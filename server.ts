import 'dotenv/config';
import dns from 'node:dns/promises';
import net from 'node:net';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { registerGitHubRoutes } from './server/githubRoutes.ts';
import { registerStudioRoutes } from './server/studioAiRoutes.ts';
import { registerVideoProxy } from './server/videoProxy.ts';
import { registerImageRoutes } from './server/imageRoutes.ts';
import { registerMonetizationRoutes } from './server/monetizationRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// CORS allowlist for Capacitor APK WebView & local development origins
const EXTRA_ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

function isAllowedOrigin(origin: string): boolean {
  if (
    origin === 'capacitor://localhost' ||
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    /^http:\/\/localhost:\d+$/.test(origin) ||
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
    EXTRA_ALLOWED_ORIGINS.has(origin)
  ) {
    return true;
  }
  return false;
}

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-furquan-device-id');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Mount raw streaming proxy for /api/video/* BEFORE express.json() so multipart uploads & MP4 streams pass intact
registerVideoProxy(app);
app.use(express.json({ limit: '16mb' }));
app.use(cookieParser());

// --- Security: SSRF Validation for User-Supplied OpenAI-Compatible Base URLs ---
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) return isPrivateOrReservedIpv4(normalized);
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
    }
    return false;
  }
  return true;
}

async function validatePublicHttpsBaseUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid custom endpoint URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Custom remote endpoints must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL credentials are not allowed in custom endpoints.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Private or internal hostnames are blocked for security.');
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    throw new Error('Private or loopback IP addresses are blocked.');
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
      throw new Error('Endpoint resolves to a private or non-routable IP address.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('blocked')) throw err;
    if (err instanceof Error && err.message.includes('private')) throw err;
    throw new Error('Unable to resolve custom endpoint hostname.');
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

const KNOWN_PROVIDER_BASES: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com/v1',
  mistral: 'https://api.mistral.ai/v1',
  perplexity: 'https://api.perplexity.ai',
};

const PAID_ONLY_PROVIDERS = new Set(['openai', 'anthropic', 'deepseek', 'perplexity']);

// --- Security: Sliding-Window Rate Limiter on /api/ai/* ---
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 60;
const rateBuckets = new Map<string, number[]>();

function aiRateLimiter(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || 'local';
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    res.setHeader('Retry-After', '30');
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a few seconds before sending another request.' });
    return;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  next();
}

app.use('/api/ai', aiRateLimiter);

// --- Security: Strict Server-Side Action Allowlist & Independent Permission Policy ---
// Never trust client-supplied safetyMode to bypass approval for consequential actions.
const ALLOWED_ACTION_TYPES = new Set([
  'dial_call',
  'send_sms',
  'send_whatsapp',
  'toggle_system',
  'launch_app',
  'laptop_command',
  'clipboard_sync',
  'open_dev_studio',
  'web_research',
  'save_memory',
  'run_macro',
  'delete_file',
  'publish_content',
]);

const ALWAYS_REQUIRE_PERMISSION = new Set([
  'dial_call',
  'send_sms',
  'send_whatsapp',
  'laptop_command',
  'delete_file',
  'publish_content',
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function selectModel(preference?: string, complexity: 'fast' | 'standard' | 'deep' = 'standard'): string {
  if (preference === 'gemini-3.5-flash-lite') return 'gemini-3.5-flash-lite';
  if (preference === 'gemini-4-hydrogen') return 'gemini-4-hydrogen';
  if (complexity === 'fast') return 'gemini-3.5-flash-lite';
  return 'gemini-4-hydrogen';
}

function classifyComplexity(prompt: string, hasAttachment: boolean): 'fast' | 'standard' | 'deep' {
  if (hasAttachment) return 'standard';
  const lower = prompt.toLowerCase();
  const deepKeywords = [
    'build', 'create app', 'website', 'react', 'kotlin', 'android', 'code', 'architect',
    'debug', 'research', 'analyze', 'compare', 'plan', 'swarm', 'workflow', 'strategy', 'script',
  ];
  if (deepKeywords.some((k) => lower.includes(k)) || prompt.length > 160) {
    return 'deep';
  }
  const fastKeywords = [
    'call ', 'dial ', 'wifi', 'bluetooth', 'flashlight', 'volume', 'brightness',
    'dnd', 'open ', 'sms ', 'whatsapp', 'mute', 'battery', 'clipboard', 'time',
  ];
  if (fastKeywords.some((k) => lower.includes(k)) && prompt.length < 90) {
    return 'fast';
  }
  return 'standard';
}

function extractUsage(response: {
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
}) {
  const meta = response.usageMetadata;
  const promptTokens = meta?.promptTokenCount ?? 0;
  const completionTokens = meta?.candidatesTokenCount ?? 0;
  const totalTokens = meta?.totalTokenCount ?? promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

function formatApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'Unexpected server error';
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return { status: 403, message: 'API authentication failed. Verify your API key or quota settings.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.toLowerCase().includes('quota')) {
    return { status: 429, message: 'Free-tier quota or rate limit reached. Wait briefly or switch provider.' };
  }
  return { status: 500, message: msg };
}

const PERSONA_PROMPTS: Record<string, string> = {
  jarvis:
    'You are FURQUAN AI (JARVIS Mode): a calm, razor-sharp, helpful personal AI assistant. Never pretend to be human. Support English, Hindi, and Hinglish naturally matching the user, and propose concrete safe actions when relevant.',
  boss:
    'You are FURQUAN AI (Executive Mode): direct, structured chief-of-staff AI assistant. Prioritize concise bulleted execution plans and practical next steps.',
  coder:
    'You are FURQUAN AI (Principal Architect Mode): strict, precision-focused Android, Web, and AI systems engineer. Deliver clean, runnable TypeScript, React, Kotlin, and Python code.',
  tutor:
    'You are FURQUAN AI (Mentor Mode): patient, clear AI tutor who explains concepts step-by-step in English or Hinglish with practical examples.',
};

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'FURQUAN AI',
    version: '2.5.0',
    geminiReady: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

// 1. Autonomous Command Hub endpoint (Text + Multimodal + Server-Enforced Action Policy)
app.post('/api/ai/command', async (req, res) => {
  try {
    const {
      prompt,
      history = [],
      persona = 'jarvis',
      modelPreference = 'auto',
      memoryContext = '',
      deviceContext = '',
      attachment,
    } = req.body ?? {};

    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12_000) {
      res.status(400).json({ error: 'A valid prompt (1–12,000 characters) is required.' });
      return;
    }

    const ai = getGeminiClient();
    const complexity = classifyComplexity(prompt, Boolean(attachment?.data));
    const model = selectModel(modelPreference === 'auto' ? undefined : modelPreference, complexity);

    const personaPrompt = PERSONA_PROMPTS[persona] ?? PERSONA_PROMPTS.jarvis;
    const systemInstruction = `${personaPrompt}

You operate inside FURQUAN AI, a local-first personal AI assistant for Android and Web.
Security Policy (Server-Enforced): Consequential actions (calls, SMS/WhatsApp, deleting files, laptop shell commands, publishing content) ALWAYS require explicit user approval before execution. Never claim an unapproved action was already executed.

User Controlled Memory Context:
${String(memoryContext).slice(0, 2500) || 'No saved memories yet.'}

Live Device Context:
${String(deviceContext).slice(0, 800) || 'Web/PWA runtime active.'}

Respond with valid JSON matching the schema.
- In "reply", provide a clear, well-structured response (Markdown supported; match English, Hindi, or Hinglish).
- In "spokenSummary", write a concise 1–2 sentence summary suitable for Text-to-Speech.
- In "actions", return 0 to 3 concrete action proposals ONLY when the user explicitly requests an action.
  Allowed action types: dial_call, send_sms, send_whatsapp, toggle_system, launch_app, laptop_command, clipboard_sync, open_dev_studio, web_research, save_memory, run_macro.`;

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'User' : 'FURQUAN AI'}: ${String(m.text ?? '').slice(0, 600)}`)
          .join('\n')
      : '';

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (attachment && typeof attachment.data === 'string' && typeof attachment.mimeType === 'string') {
      const cleanedBase64 = attachment.data.includes(',') ? attachment.data.split(',')[1] : attachment.data;
      parts.push({
        inlineData: {
          mimeType: attachment.mimeType,
          data: cleanedBase64,
        },
      });
    }

    parts.push({
      text: recentHistory ? `Conversation context:\n${recentHistory}\n\nCurrent user request: ${prompt}` : prompt,
    });

    const config: Record<string, unknown> = {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          spokenSummary: { type: Type.STRING },
          routedIntent: { type: Type.STRING },
          actions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                label: { type: Type.STRING },
                detail: { type: Type.STRING },
                device: { type: Type.STRING },
                requiresPermission: { type: Type.BOOLEAN },
                payloadJson: { type: Type.STRING },
              },
              required: ['type', 'label', 'detail', 'requiresPermission', 'payloadJson'],
            },
          },
        },
        required: ['reply', 'spokenSummary', 'routedIntent', 'actions'],
      },
    };

    if (model === 'gemini-4-hydrogen') {
      config.thinkingConfig = {
        thinkingLevel: complexity === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      };
    }

    const startedAt = Date.now();
    const response = await ai.models.generateContent({
      model,
      contents: { parts },
      config,
    });

    const rawText = (response.text ?? '{}').trim();
    let parsed: {
      reply: string;
      spokenSummary: string;
      routedIntent: string;
      actions: Array<{
        type: string;
        label: string;
        detail: string;
        device?: string;
        requiresPermission: boolean;
        payloadJson?: string;
      }>;
    };

    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = {
        reply: rawText || 'Request processed.',
        spokenSummary: rawText.slice(0, 160),
        routedIntent: 'conversation',
        actions: [],
      };
    }

    // Independent server-side allowlist & mandatory permission enforcement
    const normalizedActions = (parsed.actions ?? [])
      .filter((a) => ALLOWED_ACTION_TYPES.has(a.type))
      .slice(0, 3)
      .map((a, index) => {
        let payload: Record<string, unknown> = {};
        if (a.payloadJson) {
          try {
            payload = JSON.parse(a.payloadJson);
          } catch {
            payload = { raw: a.payloadJson };
          }
        }
        const serverMandatoryApproval = ALWAYS_REQUIRE_PERMISSION.has(a.type);
        return {
          id: `act_${Date.now()}_${index}`,
          type: a.type,
          label: a.label,
          detail: a.detail,
          device: a.device ?? 'system',
          // Server independently enforces permission on all consequential actions
          requiresPermission: serverMandatoryApproval || Boolean(a.requiresPermission),
          payload,
        };
      });

    res.json({
      reply: parsed.reply,
      spokenSummary: parsed.spokenSummary,
      routedIntent: parsed.routedIntent,
      actions: normalizedActions,
      modelUsed: model,
      routeReason:
        modelPreference === 'auto'
          ? complexity === 'fast'
            ? 'Smart Auto-Router: Low-latency route'
            : complexity === 'deep'
              ? 'Smart Auto-Router: Deep reasoning & engineering'
              : 'Smart Auto-Router: Balanced multimodal route'
          : `Selected model: ${model}`,
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Live Web Researcher with Google Search Grounding
app.post('/api/ai/research', async (req, res) => {
  try {
    const { query, extractTable = false } = req.body ?? {};
    if (typeof query !== 'string' || !query.trim() || query.length > 2000) {
      res.status(400).json({ error: 'A valid research query is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();
    const promptText = extractTable
      ? `Research this topic thoroughly using live Google Search. Return:
1) Executive summary (3–5 crisp bullets)
2) A clean Markdown comparison/data table with verified facts or metrics
3) Key actionable takeaways.

Topic: ${query}`
      : `Research this topic using live Google Search and provide a clear, factual briefing.\n\nTopic: ${query}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources: Array<{ title: string; uri: string }> = [];
    const seen = new Set<string>();
    for (const chunk of rawChunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && !seen.has(web.uri)) {
        seen.add(web.uri);
        sources.push({ title: web.title || web.uri, uri: web.uri });
      }
    }

    res.json({
      summary: response.text ?? 'No research summary returned.',
      sources,
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Live Screen Vision (OCR) & Document/Media Analyzer
app.post('/api/ai/vision', async (req, res) => {
  try {
    const {
      imageBase64,
      mimeType = 'image/png',
      prompt = 'Analyze this image or document, extract text (OCR), identify UI controls or key points, and suggest next steps.',
    } = req.body ?? {};

    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'Media payload is required.' });
      return;
    }

    const cleanedBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const ai = getGeminiClient();
    const startedAt = Date.now();

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          { inlineData: { mimeType, data: cleanedBase64 } },
          { text: String(prompt).slice(0, 2000) },
        ],
      },
      config: {
        systemInstruction:
          'You are FURQUAN AI Vision & Document Analyzer. Extract accurate OCR text, identify visible controls or document structure, and give concise practical guidance.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    res.json({
      analysis: response.text ?? 'Unable to extract insights from the uploaded file.',
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. AI Web Builder & Self-Healing Debugger
app.post('/api/ai/dev-generate', async (req, res) => {
  try {
    const { prompt, targetType = 'web', existingFiles, consoleErrors } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Project prompt is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();
    const isDebugMode = Array.isArray(consoleErrors) && consoleErrors.length > 0 && Array.isArray(existingFiles);

    const instruction = isDebugMode
      ? 'You are FURQUAN AI Self-Healing Debugger. Fix all reported console/runtime errors cleanly without removing working features. Return the complete updated files array.'
      : `You are FURQUAN AI Web Builder Architect. Generate a complete, visually polished, responsive, interactive ${
          targetType === 'react' ? 'React + HTML/CSS/JS' : 'HTML5 + CSS3 + JavaScript'
        } website ready to run immediately in a sandboxed browser preview.
RULES:
- Include runnable "index.html", "styles.css", and "app.js" (plus optional "App.tsx" / "README.md" when React is selected).
- Ensure "index.html" works immediately inside a sandboxed preview with zero broken CDN imports or placeholders.`;

    const userContent = isDebugMode
      ? `Goal: ${prompt}\n\nDetected console errors:\n${consoleErrors.join('\n')}\n\nCurrent files:\n${JSON.stringify(existingFiles).slice(0, 18000)}`
      : `Build this web project: ${prompt}${
          Array.isArray(existingFiles) && existingFiles.length > 0
            ? `\n\nExisting files to iterate on:\n${JSON.stringify(existingFiles).slice(0, 12000)}`
            : ''
        }`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userContent,
      config: {
        systemInstruction: instruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            projectName: { type: Type.STRING },
            framework: { type: Type.STRING },
            summary: { type: Type.STRING },
            files: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  language: { type: Type.STRING },
                  content: { type: Type.STRING },
                },
                required: ['path', 'language', 'content'],
              },
            },
          },
          required: ['projectName', 'framework', 'summary', 'files'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({
      ...parsed,
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 5. Phase 8: Native Android Project Generator (Kotlin + Jetpack Compose + Gradle + Build Workflow)
app.post('/api/ai/android-generate', async (req, res) => {
  try {
    const { prompt, packageName = 'com.furquan.generatedapp', existingFiles, buildErrorLog } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Android app idea or build error prompt is required.' });
      return;
    }

    const safePkg = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(String(packageName))
      ? String(packageName)
      : 'com.furquan.generatedapp';
    const pkgPath = safePkg.replace(/\./g, '/');

    const ai = getGeminiClient();
    const startedAt = Date.now();
    const isDiagnose = typeof buildErrorLog === 'string' && buildErrorLog.trim().length > 0;

    const instruction = isDiagnose
      ? `You are FURQUAN AI Android Build Engineer. Diagnose the Gradle/Kotlin build error log and return corrected native Android Kotlin/Jetpack Compose source files and clear fix notes.`
      : `You are FURQUAN AI Native Android Developer Architect (Kotlin + Jetpack Compose + Material 3, targeting Android 16 / SDK 36).
Generate a genuine, clean, well-structured native Android Kotlin project (NOT a web wrapper).
Include at least these real files:
1. "settings.gradle.kts"
2. "app/build.gradle.kts"
3. "app/src/main/AndroidManifest.xml"
4. "app/src/main/java/${pkgPath}/MainActivity.kt" (complete working Jetpack Compose UI with real state & handlers)
5. "app/src/main/java/${pkgPath}/ui/Theme.kt"
6. "README.md" (exact Android Studio & Gradle assembleDebug build instructions).`;

    const content = isDiagnose
      ? `App description: ${prompt}\nPackage: ${safePkg}\nBuild Error Log:\n${buildErrorLog.slice(0, 6000)}\nExisting Files:\n${JSON.stringify(existingFiles ?? []).slice(0, 14000)}`
      : `Generate a native Android Kotlin + Jetpack Compose app for: ${prompt}\nApplication Package ID: ${safePkg}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: content,
      config: {
        systemInstruction: instruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            projectName: { type: Type.STRING },
            packageName: { type: Type.STRING },
            minSdk: { type: Type.INTEGER },
            targetSdk: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            buildNotes: { type: Type.STRING },
            files: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  language: { type: Type.STRING },
                  content: { type: Type.STRING },
                },
                required: ['path', 'language', 'content'],
              },
            },
          },
          required: ['projectName', 'packageName', 'minSdk', 'targetSdk', 'summary', 'buildNotes', 'files'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({
      ...parsed,
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 6. Phase 5: 10-Agent Specialized Multi-Agent Orchestrator
const AGENT_ROLE_INSTRUCTIONS: Record<string, { label: string; useSearch?: boolean; system: string }> = {
  orchestrator: {
    label: 'Main Orchestrator',
    system: 'You are the Main Orchestrator of FURQUAN AI. Clarify the objective, define success criteria, and direct downstream specialist agents with crisp priorities.',
  },
  task_planner: {
    label: 'Task Planning Agent',
    system: 'You are the Task Planning Agent. Break the mission into a numbered, dependency-ordered execution checklist with realistic milestones.',
  },
  research: {
    label: 'Research Agent',
    useSearch: true,
    system: 'You are the Research Agent. Use live Google Search to gather verified, up-to-date facts, benchmarks, and references for the mission.',
  },
  browser_research: {
    label: 'Browser Research Assistant',
    useSearch: true,
    system: 'You are the Browser Research Assistant. Search official docs, comparisons, and web sources, returning structured tables and key links.',
  },
  coding: {
    label: 'Coding Agent',
    system: 'You are the Coding Agent. Produce clean, idiomatic, production-ready TypeScript, Python, or Node.js modules with clear interfaces and error handling.',
  },
  web_builder: {
    label: 'Website Builder Agent',
    system: 'You are the Website Builder Agent. Architect responsive UI structure, layout tokens, interactive flows, and clean HTML/CSS/React implementation specs.',
  },
  android_dev: {
    label: 'Android Developer Agent',
    system: 'You are the Android Developer Agent targeting Android 16. Provide Kotlin/Jetpack Compose or Capacitor integration specs, Android runtime permissions, and Gradle notes without bypassing Android security.',
  },
  file_assistant: {
    label: 'File Assistant',
    system: 'You are the File Assistant. Design safe file organization, naming conventions, backup/export schemas, and path-confined automation steps.',
  },
  content_creator: {
    label: 'Content Creation Agent',
    system: 'You are the Content Creation Agent. Write engaging Shorts/Reels hooks, scripts, visual prompts, captions, and hashtag sets ready for user approval.',
  },
  qa_agent: {
    label: 'Quality Assurance Agent',
    system: 'You are the Quality Assurance & Security Reviewer Agent. Audit all previous agent outputs for bugs, security risks, Android permission limits, and missing edge cases, then produce a crisp Completion & Approval Checklist.',
  },
};

app.post('/api/ai/swarm', async (req, res) => {
  try {
    const { agentRole, goal, priorOutputs = '' } = req.body ?? {};
    if (typeof goal !== 'string' || !goal.trim()) {
      res.status(400).json({ error: 'Mission goal is required.' });
      return;
    }

    const roleKey = typeof agentRole === 'string' && AGENT_ROLE_INSTRUCTIONS[agentRole] ? agentRole : 'orchestrator';
    const spec = AGENT_ROLE_INSTRUCTIONS[roleKey];
    const ai = getGeminiClient();
    const startedAt = Date.now();

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Mission Goal: ${goal.slice(0, 3000)}\n\nPrior Agent Outputs:\n${String(priorOutputs).slice(0, 12000) || 'None yet.'}`,
      config: {
        systemInstruction: spec.system,
        ...(spec.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const sources: Array<{ title: string; uri: string }> = [];
    if (spec.useSearch) {
      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const chunk of rawChunks) {
        const web = (chunk as { web?: { uri?: string; title?: string } }).web;
        if (web?.uri) {
          sources.push({ title: web.title || web.uri, uri: web.uri });
        }
      }
    }

    res.json({
      role: roleKey,
      label: spec.label,
      output: response.text ?? '',
      sources,
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Phase 9: AI Content Studio Generator
app.post('/api/ai/content-studio', async (req, res) => {
  try {
    const {
      topic,
      format = 'shorts',
      language = 'hinglish',
      tone = 'energetic',
      durationSec = 45,
    } = req.body ?? {};

    if (typeof topic !== 'string' || !topic.trim() || topic.length > 2000) {
      res.status(400).json({ error: 'Content topic is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Create a complete ${format} content package for topic: "${topic}".
Language: ${language}
Tone: ${tone}
Target duration: ~${Number(durationSec) || 45} seconds.
Return valid JSON matching the schema with:
- title: catchy project title
- hook: 0–3 second scroll-stopping opening hook
- script: full scene-by-scene spoken script with timing cues
- voiceoverText: clean spoken narration ready for Text-to-Speech (no brackets or stage directions)
- videoPrompt: detailed cinematic AI video generation prompt
- imagePrompt: detailed thumbnail / cover image prompt
- caption: platform-ready post caption
- hashtags: array of 8–12 relevant hashtags (each starting with #).`,
      config: {
        systemInstruction:
          'You are FURQUAN AI Content Studio Director. Produce original, high-retention creator scripts and prompts in English, Hindi, or natural Hinglish.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            hook: { type: Type.STRING },
            script: { type: Type.STRING },
            voiceoverText: { type: Type.STRING },
            videoPrompt: { type: Type.STRING },
            imagePrompt: { type: Type.STRING },
            caption: { type: Type.STRING },
            hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['title', 'hook', 'script', 'voiceoverText', 'videoPrompt', 'imagePrompt', 'caption', 'hashtags'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({
      ...parsed,
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 8. SMS / WhatsApp Smart Auto-Reply Drafter (Hindi / Hinglish / English)
app.post('/api/ai/draft-reply', async (req, res) => {
  try {
    const { sender, message, language = 'hinglish', tone = 'natural' } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Incoming message text is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: `Incoming message from ${String(sender || 'Contact').slice(0, 80)}: "${message.slice(0, 1000)}"\nDraft a concise ${tone} reply in ${language} (if Hinglish, use natural conversational Roman Hindi + English). Return only the reply text.`,
    });

    res.json({
      draft: (response.text ?? '').trim(),
      modelUsed: 'gemini-3.5-flash-lite',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 9. SSE Streaming Command Hub Endpoint (Token-by-Token Streaming + Client Abort Support)
app.post('/api/ai/command/stream', async (req, res) => {
  const {
    prompt,
    history = [],
    persona = 'jarvis',
    modelPreference = 'auto',
    memoryContext = '',
    deviceContext = '',
  } = req.body ?? {};

  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12_000) {
    res.status(400).json({ error: 'A valid prompt (1–12,000 characters) is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
  });

  const writeEvent = (event: string, data: unknown) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const ai = getGeminiClient();
    const complexity = classifyComplexity(prompt, false);
    const model = selectModel(modelPreference === 'auto' ? undefined : modelPreference, complexity);
    const personaPrompt = PERSONA_PROMPTS[persona] ?? PERSONA_PROMPTS.jarvis;

    const systemInstruction = `${personaPrompt}

You operate inside FURQUAN AI, a local-first personal AI assistant for Android and Web.
Respond naturally in clear Markdown (supporting English, Hindi, or Hinglish matching the user).
Security Policy: Never claim an unapproved device action (calls, SMS, deletion, shell execution) was already performed.

User Controlled Memory Context:
${String(memoryContext).slice(0, 2500) || 'No saved memories yet.'}

Live Device Context:
${String(deviceContext).slice(0, 800) || 'Web/PWA runtime active.'}`;

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'User' : 'FURQUAN AI'}: ${String(m.text ?? '').slice(0, 600)}`)
          .join('\n')
      : '';

    const userText = recentHistory
      ? `Conversation context:\n${recentHistory}\n\nCurrent user request: ${prompt}`
      : prompt;

    const routeReason =
      modelPreference === 'auto'
        ? complexity === 'fast'
          ? 'Smart Auto-Router: Streaming low-latency'
          : complexity === 'deep'
            ? 'Smart Auto-Router: Streaming deep reasoning'
            : 'Smart Auto-Router: Streaming balanced route'
        : `Streaming model: ${model}`;

    writeEvent('meta', { modelUsed: model, routeReason });

    const startedAt = Date.now();
    const streamController = new AbortController();
    const streamTimeout = setTimeout(() => streamController.abort(), 35_000);
    req.on('close', () => {
      clientClosed = true;
      streamController.abort();
      clearTimeout(streamTimeout);
    });

    const stream = await ai.interactions.create(
      {
        model,
        input: userText,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : complexity === 'deep' ? 'medium' : 'low',
        },
        stream: true,
        store: false,
      },
      { signal: streamController.signal }
    );

    let fullReply = '';
    let lastUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    for await (const event of stream) {
      if (clientClosed) break;
      if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
        fullReply += event.delta.text;
        writeEvent('chunk', { delta: event.delta.text });
      } else if (event.event_type === 'interaction.completed' && event.interaction?.usage) {
        const u = event.interaction.usage as {
          total_input_tokens?: number;
          total_output_tokens?: number;
          total_tokens?: number;
        };
        const promptTokens = u.total_input_tokens ?? 0;
        const completionTokens = u.total_output_tokens ?? 0;
        lastUsage = {
          promptTokens,
          completionTokens,
          totalTokens: u.total_tokens ?? promptTokens + completionTokens,
        };
      }
    }
    clearTimeout(streamTimeout);

    if (!clientClosed) {
      writeEvent('done', {
        reply: fullReply,
        modelUsed: model,
        routeReason,
        latencyMs: Date.now() - startedAt,
        usage: lastUsage,
      });
      res.end();
    }
  } catch (err) {
    const formatted = formatApiError(err);
    writeEvent('error', { status: formatted.status, error: formatted.message });
    if (!res.writableEnded) res.end();
  }
});

// 9b. AI Video Studio Storyboard & Scene Planner (Real Media Clip Sequence Generator)
app.post('/api/ai/video-storyboard', async (req, res) => {
  try {
    const {
      description,
      aspectRatio = '9:16',
      language = 'hinglish',
      clips = [],
    } = req.body ?? {};

    if (typeof description !== 'string' || !description.trim() || description.length > 4000) {
      res.status(400).json({ error: 'A video description (1–4,000 characters) is required.' });
      return;
    }

    const clipSummary = Array.isArray(clips) && clips.length > 0
      ? clips
          .slice(0, 20)
          .map(
            (c: { index?: number; name?: string; kind?: string; durationSec?: number; width?: number; height?: number }, i: number) =>
              `Clip ${c.index ?? i}: "${String(c.name || `Media ${i + 1}`).slice(0, 80)}" (${c.kind || 'image'}, ${Number(c.durationSec || 4).toFixed(1)}s, ${c.width || 1080}x${c.height || 1920})`
          )
          .join('\n')
      : 'No gallery clips attached yet — generate a conceptual visual storyboard.';

    const ai = getGeminiClient();
    const startedAt = Date.now();
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Create a tight, ready-to-render video storyboard for:
Description: ${description.trim()}
Aspect Ratio: ${aspectRatio}
Language: ${language}
Available Gallery Clips:
${clipSummary}`,
      system_instruction:
        'You are an expert mobile & social video director inside FURQUAN AI Video Studio. Map the available clips into an engaging sequence with concise on-screen captions, smooth transitions, pacing durations, and a natural voiceover narration script matching the requested language.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            voiceoverScript: { type: 'string' },
            musicMood: { type: 'string' },
            scenes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  clipIndex: { type: 'integer' },
                  caption: { type: 'string' },
                  transition: { type: 'string' },
                  durationSec: { type: 'number' },
                  directionNote: { type: 'string' },
                },
                required: ['clipIndex', 'caption', 'transition', 'durationSec', 'directionNote'],
              },
            },
          },
          required: ['title', 'voiceoverScript', 'musicMood', 'scenes'],
        },
      },
    });

    const parsed = JSON.parse((interaction.output_text ?? '{}').trim() || '{}');
    const u = interaction.usage as
      | { total_input_tokens?: number; total_output_tokens?: number; total_tokens?: number }
      | undefined;
    const promptTokens = u?.total_input_tokens ?? 0;
    const completionTokens = u?.total_output_tokens ?? 0;

    res.json({
      title: parsed.title || 'AI Edited Video',
      voiceoverScript: parsed.voiceoverScript || '',
      musicMood: parsed.musicMood || 'cyber-ambient',
      scenes: Array.isArray(parsed.scenes) ? parsed.scenes : [],
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: u?.total_tokens ?? promptTokens + completionTokens,
      },
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 10. Multi-Provider Connection Test Proxy (Never logs or stores user API keys)
app.post('/api/ai/provider-test', async (req, res) => {
  try {
    const { providerId, apiKey, customBaseUrl } = req.body ?? {};
    if (typeof providerId !== 'string' || !providerId.trim()) {
      res.status(400).json({ error: 'providerId is required.' });
      return;
    }

    if (providerId === 'gemini-managed') {
      const ready = Boolean(process.env.GEMINI_API_KEY);
      res.json({
        ok: ready,
        latencyMs: 1,
        models: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        message: ready
          ? 'Built-in Google Gemini Server Engine is configured and active.'
          : 'GEMINI_API_KEY is not set on server.',
      });
      return;
    }

    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ error: 'API key is required to test this provider.' });
      return;
    }

    const startedAt = Date.now();
    if (providerId === 'anthropic') {
      const testRes = await fetch('https://api.anthropic.com/v1/models', {
        method: 'GET',
        headers: {
          'x-api-key': apiKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      const body = await testRes.json().catch(() => ({}));
      if (!testRes.ok) {
        const errMsg = (body as { error?: { message?: string } })?.error?.message || `HTTP ${testRes.status}`;
        res.status(testRes.status).json({ error: `Anthropic test failed: ${errMsg}` });
        return;
      }
      const models = Array.isArray((body as { data?: Array<{ id?: string }> }).data)
        ? (body as { data: Array<{ id?: string }> }).data.map((m) => m.id).filter(Boolean).slice(0, 12)
        : ['claude-3-7-sonnet-latest'];
      res.json({
        ok: true,
        latencyMs: Date.now() - startedAt,
        models,
        message: `Connected to Anthropic (${models.length} models listed in ${Date.now() - startedAt}ms).`,
      });
      return;
    }

    let baseUrl = KNOWN_PROVIDER_BASES[providerId];
    if (providerId === 'custom-openai') {
      if (typeof customBaseUrl !== 'string' || !customBaseUrl.trim()) {
        res.status(400).json({ error: 'HTTPS base URL is required for custom OpenAI-compatible endpoint.' });
        return;
      }
      baseUrl = await validatePublicHttpsBaseUrl(customBaseUrl);
    }

    if (!baseUrl) {
      res.status(400).json({ error: `Unsupported provider: ${providerId}` });
      return;
    }

    if (providerId === 'perplexity') {
      res.json({
        ok: true,
        latencyMs: Date.now() - startedAt,
        models: ['sonar', 'sonar-pro'],
        message: 'Key accepted for Perplexity Sonar API (verified on first chat completion).',
      });
      return;
    }

    const upstream = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const upstreamMsg =
        (data as { error?: { message?: string } })?.error?.message ||
        `Provider returned HTTP ${upstream.status}`;
      res.status(upstream.status === 401 || upstream.status === 403 ? 403 : 502).json({
        error: `Connection failed (${upstream.status}): ${String(upstreamMsg).slice(0, 220)}`,
      });
      return;
    }

    const models = Array.isArray((data as { data?: Array<{ id?: string }> }).data)
      ? (data as { data: Array<{ id?: string }> }).data
          .map((m) => String(m.id ?? ''))
          .filter(Boolean)
          .slice(0, 24)
      : [];

    res.json({
      ok: true,
      latencyMs: Date.now() - startedAt,
      models,
      message: `Connected in ${Date.now() - startedAt}ms (${models.length} model(s) discovered).`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection test failed.';
    res.status(400).json({ error: msg });
  }
});

// 11. Multi-Provider Chat Completion Proxy (Groq, OpenRouter, Custom OpenAI-Compatible, etc.)
app.post('/api/ai/provider-chat', async (req, res) => {
  try {
    const {
      providerId,
      modelId,
      prompt,
      history = [],
      persona = 'jarvis',
      apiKey,
      customBaseUrl,
      freeAiMode = true,
    } = req.body ?? {};

    if (typeof providerId !== 'string' || typeof modelId !== 'string' || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'providerId, modelId, and non-empty prompt are required.' });
      return;
    }
    if (prompt.length > 16_000) {
      res.status(400).json({ error: 'Prompt exceeds 16,000 character limit.' });
      return;
    }
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ error: `No API key provided for ${providerId}. Add your key in AI Brain & Models.` });
      return;
    }

    if (freeAiMode) {
      if (PAID_ONLY_PROVIDERS.has(providerId)) {
        res.status(403).json({
          error: `Free AI Mode is ON: blocked paid provider "${providerId}". Disable Free AI Mode in AI Models or switch to Gemini / Groq / OpenRouter :free / Ollama.`,
        });
        return;
      }
      if (providerId === 'openrouter' && !modelId.endsWith(':free')) {
        res.status(403).json({
          error: `Free AI Mode is ON: OpenRouter model "${modelId}" may incur charges. Choose a ":free" model or turn off Free AI Mode.`,
        });
        return;
      }
    }

    const personaPrompt = PERSONA_PROMPTS[persona] ?? PERSONA_PROMPTS.jarvis;
    const chatMessages = [
      { role: 'system', content: `${personaPrompt}\nRespond cleanly in Markdown.` },
      ...(Array.isArray(history)
        ? history
            .slice(-8)
            .filter((m: { role?: string; text?: string }) => m.role === 'user' || m.role === 'assistant')
            .map((m: { role: string; text?: string }) => ({
              role: m.role as 'user' | 'assistant',
              content: String(m.text ?? '').slice(0, 2000),
            }))
        : []),
      { role: 'user', content: prompt },
    ];

    const startedAt = Date.now();

    if (providerId === 'anthropic') {
      const upstream = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: modelId,
          max_tokens: 2048,
          system: personaPrompt,
          messages: chatMessages.filter((m) => m.role !== 'system'),
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(45_000),
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        const msg = (data as { error?: { message?: string } })?.error?.message || `HTTP ${upstream.status}`;
        res.status(upstream.status).json({ error: `Anthropic error: ${String(msg).slice(0, 240)}` });
        return;
      }
      const blocks = (data as { content?: Array<{ text?: string }> }).content ?? [];
      const reply = blocks.map((b) => b.text ?? '').join('\n').trim() || 'Empty response.';
      const usageRaw = (data as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
      const promptTokens = usageRaw?.input_tokens ?? 0;
      const completionTokens = usageRaw?.output_tokens ?? 0;
      res.json({
        reply,
        modelUsed: `${providerId}/${modelId}`,
        routeReason: `Provider: Anthropic (${modelId})`,
        latencyMs: Date.now() - startedAt,
        usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
      });
      return;
    }

    let baseUrl = KNOWN_PROVIDER_BASES[providerId];
    if (providerId === 'custom-openai') {
      if (typeof customBaseUrl !== 'string' || !customBaseUrl.trim()) {
        res.status(400).json({ error: 'Custom OpenAI-compatible HTTPS URL is required.' });
        return;
      }
      baseUrl = await validatePublicHttpsBaseUrl(customBaseUrl);
    }

    if (!baseUrl) {
      res.status(400).json({ error: `Unsupported provider "${providerId}".` });
      return;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    };
    if (providerId === 'openrouter') {
      headers['X-Title'] = 'FURQUAN AI';
    }

    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelId,
        messages: chatMessages,
        temperature: 0.6,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const msg =
        (data as { error?: { message?: string } })?.error?.message ||
        (data as { message?: string })?.message ||
        `HTTP ${upstream.status}`;
      const statusOut = upstream.status === 429 ? 429 : upstream.status === 401 || upstream.status === 403 ? 403 : 502;
      res.status(statusOut).json({
        error:
          upstream.status === 429
            ? `Provider quota/rate limit reached (${providerId}): ${String(msg).slice(0, 180)}`
            : `${providerId} error (${upstream.status}): ${String(msg).slice(0, 220)}`,
      });
      return;
    }

    const reply =
      (data as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content?.trim() ||
      'No reply returned from provider.';
    const usageRaw = (data as { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } }).usage;
    const promptTokens = usageRaw?.prompt_tokens ?? 0;
    const completionTokens = usageRaw?.completion_tokens ?? 0;
    const totalTokens = usageRaw?.total_tokens ?? promptTokens + completionTokens;

    res.json({
      reply,
      modelUsed: `${providerId}/${modelId}`,
      routeReason: `Provider: ${providerId} (${modelId})`,
      latencyMs: Date.now() - startedAt,
      usage: { promptTokens, completionTokens, totalTokens },
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 12. Coding Studio 4-Mode AI Agent + Isolated Execution Runner + GitHub OAuth/Repo Routes
registerStudioRoutes(app, {
  getGeminiClient,
  extractUsage: (response) => extractUsage(response as Parameters<typeof extractUsage>[0]),
  formatApiError,
  validatePublicHttpsBaseUrl,
  knownProviderBases: KNOWN_PROVIDER_BASES,
  paidOnlyProviders: PAID_ONLY_PROVIDERS,
});
registerGitHubRoutes(app);
registerImageRoutes(app);
registerMonetizationRoutes(app);

async function startServer() {
  const PORT =
    process.env.NODE_ENV === 'production'
      ? Number(process.env.PORT) || 3000
      : 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // Prevent Vite 8's /@vite/client from opening a failing HMR WebSocket when HMR is disabled
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  try {
    const pathname = url.replace(/[?#].*$/, '');
    const { search, hash } = new URL(url, 'http://vite.dev');
    return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
  } catch {
    return url;
  }
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FURQUAN AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
