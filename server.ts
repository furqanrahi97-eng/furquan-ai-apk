import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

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
app.use(express.json({ limit: '16mb' }));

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
    return { status: 403, message: 'Gemini API authentication error. Verify GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: 'API quota or rate limit reached. Wait briefly or switch provider.' };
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

async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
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
