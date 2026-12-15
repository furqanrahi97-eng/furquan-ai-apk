import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '18mb' }));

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
  // Smart Auto-Model Router
  if (complexity === 'fast') return 'gemini-3.5-flash-lite';
  return 'gemini-4-hydrogen';
}

function classifyComplexity(prompt: string, hasAttachment: boolean): 'fast' | 'standard' | 'deep' {
  if (hasAttachment) return 'standard';
  const lower = prompt.toLowerCase();
  const deepKeywords = [
    'build', 'create app', 'website', 'react', 'code', 'architect', 'debug',
    'research', 'analyze', 'compare', 'plan', 'swarm', 'workflow', 'strategy',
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

function extractUsage(response: { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } }) {
  const meta = response.usageMetadata;
  const promptTokens = meta?.promptTokenCount ?? 0;
  const completionTokens = meta?.candidatesTokenCount ?? 0;
  const totalTokens = meta?.totalTokenCount ?? promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

function formatApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'Unexpected server error';
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return { status: 403, message: 'Gemini API authentication error. Check your API key in Settings > Secrets.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: 'API rate limit reached. Please wait a moment and retry.' };
  }
  return { status: 500, message: msg };
}

const PERSONA_PROMPTS: Record<string, string> = {
  jarvis:
    'You are AetherOS (JARVIS Persona): calm, razor-sharp, proactive personal AI operating system. Speak concisely, support English, Hindi, and Hinglish naturally when the user uses them, and propose concrete device or coding actions when relevant.',
  boss:
    'You are AetherOS (Executive Assistant Persona): direct, structured, action-oriented chief of staff. Prioritize clarity, bulleted execution plans, and crisp time-saving actions.',
  coder:
    'You are AetherOS (Principal Architect Persona): strict, precision-focused systems engineer. Write clean, modern TypeScript/React/Python code with zero placeholders and tight engineering rigor.',
  tutor:
    'You are AetherOS (Friendly Tutor Persona): patient, clear, encouraging mentor who explains concepts step-by-step in English or Hinglish with practical examples.',
};

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiReady: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

// 1. Autonomous Command Hub endpoint (Text + Multimodal + Action Extraction)
app.post('/api/ai/command', async (req, res) => {
  try {
    const {
      prompt,
      history = [],
      persona = 'jarvis',
      safetyMode = 'safe',
      modelPreference = 'auto',
      memoryContext = '',
      deviceContext = '',
      attachment,
    } = req.body ?? {};

    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const ai = getGeminiClient();
    const complexity = classifyComplexity(prompt, Boolean(attachment?.data));
    const model = selectModel(modelPreference === 'auto' ? undefined : modelPreference, complexity);

    const personaPrompt = PERSONA_PROMPTS[persona] ?? PERSONA_PROMPTS.jarvis;
    const systemInstruction = `${personaPrompt}

You operate inside AetherOS, a local-first personal AI OS connected to a Mobile & Laptop Companion Bridge and a live Dev Studio.
Active Safety Mode: ${safetyMode === 'autonomous' ? 'AUTONOMOUS (execute routine commands immediately)' : 'SAFE MODE (flag sensitive actions like calls, SMS/WhatsApp, deleting files, or terminal commands as requiresPermission=true)'}.

User Long-Term Memory Vault Context:
${memoryContext || 'No saved memories yet.'}

Live Device & Bridge Context:
${deviceContext || 'Browser workspace active; local companion bridge standby.'}

Respond with valid JSON matching the schema.
- In "reply", write a helpful, natural response (supports English, Hindi, or Hinglish matching the user's language).
- In "spokenSummary", write a concise 1-2 sentence version suitable for Text-to-Speech readout.
- In "actions", return 0 to 3 concrete executable OS actions ONLY when the user is asking to do something on their phone, laptop, clipboard, Dev Studio, web research, or memory vault.
  Supported action types:
  "dial_call" (target: contact/number),
  "send_sms" (target: contact/number, message),
  "send_whatsapp" (target: contact/number, message),
  "toggle_system" (setting: wifi|bluetooth|flashlight|dnd|volume|brightness, value),
  "launch_app" (appName, device: phone|laptop),
  "laptop_command" (command, description),
  "clipboard_sync" (text),
  "open_dev_studio" (appPrompt),
  "web_research" (query),
  "save_memory" (category, title, content),
  "run_macro" (macroName).
- Mark sensitive actions (dial_call, send_sms, send_whatsapp, laptop_command) with requiresPermission: true when Safety Mode is Safe Mode.`;

    const recentHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'User' : 'AetherOS'}: ${String(m.text ?? '').slice(0, 600)}`)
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
      text: recentHistory ? `Conversation context:\n${recentHistory}\n\nCurrent user command: ${prompt}` : prompt,
    });

    const config: Record<string, unknown> = {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING, description: 'Full markdown-formatted reply to the user.' },
          spokenSummary: { type: Type.STRING, description: 'Short natural spoken summary for TTS.' },
          routedIntent: {
            type: Type.STRING,
            description: 'One of: device_control, coding, research, memory, conversation, vision',
          },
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
                payloadJson: {
                  type: Type.STRING,
                  description: 'JSON-encoded string of parameters for this action.',
                },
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
        reply: rawText || 'Command processed.',
        spokenSummary: rawText.slice(0, 160),
        routedIntent: 'conversation',
        actions: [],
      };
    }

    const normalizedActions = (parsed.actions ?? []).map((a, index) => {
      let payload: Record<string, unknown> = {};
      if (a.payloadJson) {
        try {
          payload = JSON.parse(a.payloadJson);
        } catch {
          payload = { raw: a.payloadJson };
        }
      }
      return {
        id: `act_${Date.now()}_${index}`,
        type: a.type,
        label: a.label,
        detail: a.detail,
        device: a.device ?? 'system',
        requiresPermission: safetyMode === 'safe' ? Boolean(a.requiresPermission) : false,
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
            ? 'Smart Auto-Router: Low-latency device command'
            : complexity === 'deep'
              ? 'Smart Auto-Router: Deep reasoning & coding'
              : 'Smart Auto-Router: Balanced multimodal reasoning'
          : `Manual selection: ${model}`,
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Live Web Researcher with Real Google Search Grounding
app.post('/api/ai/research', async (req, res) => {
  try {
    const { query, extractTable = false } = req.body ?? {};
    if (typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'Research query is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();
    const promptText = extractTable
      ? `Research the following topic thoroughly using live web search. Provide:
1) An executive summary (3-5 crisp points)
2) A clean Markdown comparison/data table of key facts, specs, or metrics
3) Actionable takeaways.

Topic: ${query}`
      : `Research the following topic using live web search. Provide a concise, verified briefing with key facts, dates, and insights.\n\nTopic: ${query}`;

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
        sources.push({
          title: web.title || web.uri,
          uri: web.uri,
        });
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

// 3. Live Screen Vision (OCR + UI Guidance) & Document/Media Analyzer
app.post('/api/ai/vision', async (req, res) => {
  try {
    const { imageBase64, mimeType = 'image/png', prompt = 'Analyze this screen or document, extract key text (OCR), identify clickable controls, and suggest next actions.' } = req.body ?? {};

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
          {
            inlineData: {
              mimeType,
              data: cleanedBase64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        systemInstruction:
          'You are AetherOS Live Screen Vision & Document Analyzer. Extract accurate OCR text, identify visible UI elements or key document sections, and give crisp actionable steps.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    res.json({
      analysis: response.text ?? 'Unable to extract insights from the media.',
      modelUsed: 'gemini-4-hydrogen',
      latencyMs: Date.now() - startedAt,
      usage: extractUsage(response),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Dev Studio: Prompt-to-Full-App Generator & Self-Healing Auto-Debugger
app.post('/api/ai/dev-generate', async (req, res) => {
  try {
    const {
      prompt,
      targetType = 'web',
      existingFiles,
      consoleErrors,
    } = req.body ?? {};

    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Project prompt is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();

    const isDebugMode = Array.isArray(consoleErrors) && consoleErrors.length > 0 && Array.isArray(existingFiles);

    const instruction = isDebugMode
      ? `You are AetherOS Self-Healing Code Debugger. Fix the runtime/syntax errors reported from the live preview sandbox without breaking working features. Return the complete updated files array.`
      : `You are AetherOS Autonomous Dev Studio Architect. Generate a complete, visually stunning, fully interactive, production-grade ${
          targetType === 'mobile' ? 'mobile-first web / React Native companion' : 'web'
        } application ready to run immediately inside a browser live-preview sandbox.
CRITICAL REQUIREMENTS:
- Always include at least 3 clean files: "index.html", "styles.css", and "app.js" (plus optional "README.md" or framework blueprint like "App.tsx" / "App.jsx" when requested).
- The live preview renders "index.html" with "styles.css" and "app.js" injected directly into it, so make sure "index.html" uses clean HTML5, links "./styles.css" and "./app.js", and has ZERO broken external imports or unbundled ESM errors.
- Make every button, tab, form, calculation, and interactive state 100% functional with rich polish and zero placeholder lorem ipsum.`;

    const userContent = isDebugMode
      ? `User goal: ${prompt}\n\nDetected sandbox errors:\n${consoleErrors.join('\n')}\n\nCurrent project files:\n${JSON.stringify(existingFiles).slice(0, 18000)}`
      : `Build this application: ${prompt}${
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

// 5. Multi-Agent Swarm Step Runner (Planner -> Researcher -> Coder -> Device Executor)
app.post('/api/ai/swarm', async (req, res) => {
  try {
    const { agentRole, goal, priorOutputs = '' } = req.body ?? {};
    if (typeof goal !== 'string' || !goal.trim()) {
      res.status(400).json({ error: 'Swarm mission goal is required.' });
      return;
    }

    const ai = getGeminiClient();
    const startedAt = Date.now();

    const roleInstructions: Record<string, string> = {
      planner:
        'You are the PLANNER Agent in AetherOS Swarm. Break the mission into a crisp, numbered 4-step execution blueprint specifying what Web Researcher, Coder, and Device Executor should deliver.',
      researcher:
        'You are the WEB RESEARCHER Agent in AetherOS Swarm. Use live Google Search to verify facts, best practices, APIs, or current data needed for the mission. Keep findings concise and factual.',
      coder:
        'You are the CODER Agent in AetherOS Swarm. Produce concrete, ready-to-use code snippets, scripts, automation payloads, or architecture specs that fulfill the mission.',
      executor:
        'You are the DEVICE EXECUTOR Agent in AetherOS Swarm. Convert the previous agents’ plan, research, and code into concrete step-by-step device commands, verification checks, and a final mission completion report.',
    };

    const role = typeof agentRole === 'string' && roleInstructions[agentRole] ? agentRole : 'planner';
    const useSearch = role === 'researcher';

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Mission Goal: ${goal}\n\nPrior Agent Outputs:\n${priorOutputs || 'None yet (you are first).'}`,
      config: {
        systemInstruction: roleInstructions[role],
        ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const sources: Array<{ title: string; uri: string }> = [];
    if (useSearch) {
      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const chunk of rawChunks) {
        const web = (chunk as { web?: { uri?: string; title?: string } }).web;
        if (web?.uri) {
          sources.push({ title: web.title || web.uri, uri: web.uri });
        }
      }
    }

    res.json({
      role,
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

// 6. SMS / WhatsApp Smart Auto-Reply Drafter (Hindi / Hinglish / English)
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
      contents: `Incoming message from ${sender || 'Contact'}: "${message}"\nDraft a concise ${tone} reply in ${language} (if Hinglish, use natural conversational Roman Hindi + English). Return only the reply text.`,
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
      server: { middlewareMode: true, hmr: false },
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
    console.log(`AetherOS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
