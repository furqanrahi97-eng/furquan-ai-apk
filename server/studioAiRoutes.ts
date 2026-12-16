import { ThinkingLevel, Type, type GoogleGenAI } from '@google/genai';
import type { Express } from 'express';
import {
  cancelStudioRun,
  executeStudioAction,
  type ExecutionAction,
  type StudioFileInput,
} from './studioRunner.ts';

interface StudioRouteDeps {
  getGeminiClient: () => GoogleGenAI;
  extractUsage: (response: unknown) => { promptTokens: number; completionTokens: number; totalTokens: number };
  formatApiError: (err: unknown) => { status: number; message: string };
  validatePublicHttpsBaseUrl: (rawUrl: string) => Promise<string>;
  knownProviderBases: Record<string, string>;
  paidOnlyProviders: Set<string>;
}

const VALID_MODES = new Set(['build', 'edit', 'debug', 'explain']);
const VALID_ACTIONS = new Set<ExecutionAction>(['check', 'build', 'test', 'install', 'android_check']);

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      return JSON.parse(candidate.slice(first, last + 1)) as Record<string, unknown>;
    }
    throw new Error('AI response did not return valid structured JSON.');
  }
}

export function registerStudioRoutes(app: Express, deps: StudioRouteDeps) {
  // 1. Unified 4-Mode AI Coding Agent (Build, Edit, Debug, Explain) + Multi-Provider Support
  app.post('/api/ai/coding-agent', async (req, res) => {
    try {
      const {
        mode = 'build',
        prompt,
        targetType = 'web',
        explainLanguage = 'en',
        selectedFilePath,
        files = [],
        errors = [],
        modelPreference = 'auto',
        providerConfig,
        freeAiMode = true,
      } = req.body ?? {};

      if (!VALID_MODES.has(String(mode))) {
        res.status(400).json({ error: 'Invalid coding mode. Expected build, edit, debug, or explain.' });
        return;
      }
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12_000) {
        res.status(400).json({ error: 'A valid coding instruction (1–12,000 characters) is required.' });
        return;
      }

      const safeFiles = Array.isArray(files)
        ? (files as StudioFileInput[]).slice(0, 60).map((f) => ({
            path: String(f.path || 'file.txt').slice(0, 200),
            language: String(f.language || 'text'),
            content: String(f.content ?? '').slice(0, 40_000),
          }))
        : [];

      const safeErrors = Array.isArray(errors) ? errors.map((e) => String(e).slice(0, 500)).slice(0, 20) : [];
      const startedAt = Date.now();

      const modeInstructions: Record<string, string> = {
        build: `You are FURQUAN AI Senior Full-Stack & App Architect in BUILD MODE (${targetType}).
1. Plan the architecture cleanly (3–6 clear steps in "plan").
2. Generate complete, working, responsive, multi-file source code ("files") ready for sandboxed preview or Android compilation.
3. For web/react projects, always ensure runnable "index.html", "styles.css", and "app.js" (no broken external URLs or placeholder stubs).
4. List any suggested npm packages cleanly in "dependencies" if applicable.`,
        edit: `You are FURQUAN AI Senior Engineer in EDIT MODE.
Modify ONLY what is required by the user's request while preserving existing working files and features.
Return the full updated project files array (or changed + preserved files) and explain your changes cleanly.`,
        debug: `You are FURQUAN AI Auto-Debugger in DEBUG MODE.
Inspect all reported runtime/compiler diagnostics and source files carefully. Fix the root cause cleanly without removing features.
Return step-by-step diagnosis in "plan" and complete corrected files in "files".`,
        explain: `You are FURQUAN AI Code Mentor in EXPLAIN MODE.
Explain the selected file and project architecture clearly in ${
          explainLanguage === 'hi'
            ? 'simple, natural Hindi / Hinglish (Devanagari or easy Hindi-English terms)'
            : 'clear, simple English'
        }. Put the full Markdown explanation inside "explanation" and keep "files" empty.`,
      };

      const selectedFile = safeFiles.find((f) => f.path === selectedFilePath) ?? safeFiles[0];
      const contextPayload = `User Request: ${prompt}
Target Type: ${targetType}
Selected File: ${selectedFile?.path ?? 'none'}
${safeErrors.length > 0 ? `\nDiagnostics / Runtime Errors:\n${safeErrors.join('\n')}` : ''}

Current Project Files:
${JSON.stringify(
  safeFiles.map((f) => ({ path: f.path, language: f.language, content: f.content.slice(0, 12_000) }))
).slice(0, 32_000)}`;

      // Route A: External OpenAI-Compatible Provider (Groq / OpenRouter / Custom / Paid) when configured by user
      if (
        providerConfig &&
        typeof providerConfig === 'object' &&
        typeof providerConfig.providerId === 'string' &&
        providerConfig.providerId !== 'gemini-managed' &&
        typeof providerConfig.apiKey === 'string' &&
        providerConfig.apiKey.trim()
      ) {
        const providerId = String(providerConfig.providerId);
        const modelId = String(providerConfig.modelId || 'llama-3.3-70b-versatile');
        const apiKey = String(providerConfig.apiKey).trim();

        if (freeAiMode) {
          if (deps.paidOnlyProviders.has(providerId)) {
            res.status(403).json({
              error: `Free AI Mode is ON: blocked paid provider "${providerId}". Switch to Gemini, Groq, OpenRouter :free, or turn off Free AI Mode.`,
            });
            return;
          }
          if (providerId === 'openrouter' && !modelId.endsWith(':free')) {
            res.status(403).json({
              error: `Free AI Mode is ON: select a ":free" OpenRouter model or disable Free AI Mode.`,
            });
            return;
          }
        }

        let baseUrl = deps.knownProviderBases[providerId];
        if (providerId === 'custom-openai') {
          try {
            baseUrl = await deps.validatePublicHttpsBaseUrl(String(providerConfig.customBaseUrl ?? ''));
          } catch (urlErr) {
            res.status(400).json({
              error: urlErr instanceof Error ? urlErr.message : 'Invalid custom OpenAI base URL.',
            });
            return;
          }
        }
        if (!baseUrl) {
          res.status(400).json({ error: `Unsupported coding provider "${providerId}".` });
          return;
        }

        const jsonContract = `Respond strictly with valid JSON matching:
{
  "projectName": "string",
  "framework": "string",
  "plan": ["step 1", "step 2"],
  "summary": "short crisp summary",
  "explanation": "detailed markdown explanation (especially in explain mode)",
  "dependencies": ["optional-npm-package"],
  "files": [{ "path": "index.html", "language": "html", "content": "..." }]
}`;

        const upstream = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...(providerId === 'openrouter' ? { 'X-Title': 'FURQUAN AI Coding Studio' } : {}),
          },
          body: JSON.stringify({
            model: modelId,
            temperature: mode === 'explain' ? 0.45 : 0.25,
            messages: [
              { role: 'system', content: `${modeInstructions[mode]}\n\n${jsonContract}` },
              { role: 'user', content: contextPayload },
            ],
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(50_000),
        });

        const upJson = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          const msg = (upJson as { error?: { message?: string } })?.error?.message || `HTTP ${upstream.status}`;
          res.status(upstream.status === 429 ? 429 : 502).json({ error: `${providerId}: ${msg}` });
          return;
        }

        const rawText = String(
          (upJson as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content ?? ''
        );
        const parsed =
          mode === 'explain'
            ? {
                projectName: '',
                framework: '',
                plan: ['Inspected project context'],
                summary: 'Code explanation ready.',
                explanation: rawText,
                dependencies: [],
                files: [],
              }
            : extractJsonObject(rawText);

        const usageRaw = (upJson as { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } }).usage;
        const promptTokens = usageRaw?.prompt_tokens ?? 0;
        const completionTokens = usageRaw?.completion_tokens ?? 0;

        res.json({
          mode,
          projectName: String(parsed.projectName || ''),
          framework: String(parsed.framework || ''),
          plan: Array.isArray(parsed.plan) ? parsed.plan.map(String) : [],
          summary: String(parsed.summary || 'Coding agent completed.'),
          explanation: String(parsed.explanation || ''),
          dependencies: Array.isArray(parsed.dependencies) ? parsed.dependencies.map(String) : [],
          files: Array.isArray(parsed.files) ? parsed.files : [],
          modelUsed: `${providerId}/${modelId}`,
          latencyMs: Date.now() - startedAt,
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: usageRaw?.total_tokens ?? promptTokens + completionTokens,
          },
        });
        return;
      }

      // Route B: Built-in Server-Side Google Gemini Model
      const ai = deps.getGeminiClient();
      const chosenGemini =
        typeof modelPreference === 'string' && modelPreference.startsWith('gemini-')
          ? modelPreference
          : 'gemini-4-hydrogen';

      if (mode === 'explain') {
        const response = await ai.models.generateContent({
          model: chosenGemini,
          contents: contextPayload,
          config: {
            systemInstruction: modeInstructions.explain,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
        res.json({
          mode,
          projectName: '',
          framework: '',
          plan: ['Analyzed code structure and dependencies'],
          summary: 'Code explanation generated.',
          explanation: response.text ?? 'Unable to generate explanation.',
          dependencies: [],
          files: [],
          modelUsed: chosenGemini,
          latencyMs: Date.now() - startedAt,
          usage: deps.extractUsage(response),
        });
        return;
      }

      const response = await ai.models.generateContent({
        model: chosenGemini,
        contents: contextPayload,
        config: {
          systemInstruction: modeInstructions[mode],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              projectName: { type: Type.STRING },
              framework: { type: Type.STRING },
              plan: { type: Type.ARRAY, items: { type: Type.STRING } },
              summary: { type: Type.STRING },
              explanation: { type: Type.STRING },
              dependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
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
            required: ['projectName', 'framework', 'plan', 'summary', 'files'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      res.json({
        mode,
        ...parsed,
        modelUsed: chosenGemini,
        latencyMs: Date.now() - startedAt,
        usage: deps.extractUsage(response),
      });
    } catch (err) {
      const formatted = deps.formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Isolated Coding Studio Runner (Syntax Check, esbuild Build, Node Test, Safe npm Install, Android Check)
  app.post('/api/studio/exec', async (req, res) => {
    try {
      const { runId, action = 'check', files = [], packages = [] } = req.body ?? {};
      if (!VALID_ACTIONS.has(action as ExecutionAction)) {
        res.status(400).json({ error: 'Invalid execution action. Allowed: check, build, test, install, android_check.' });
        return;
      }
      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({ error: 'Project files array is required.' });
        return;
      }

      const result = await executeStudioAction({
        runId: typeof runId === 'string' ? runId : undefined,
        action: action as ExecutionAction,
        files: files as StudioFileInput[],
        packages: Array.isArray(packages) ? packages.map(String) : [],
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution runner error';
      res.status(400).json({ error: msg });
    }
  });

  // 3. Real Process Cancellation for Active Sandbox Runs
  app.post('/api/studio/exec/cancel', (req, res) => {
    const { runId } = req.body ?? {};
    if (typeof runId !== 'string' || !runId.trim()) {
      res.status(400).json({ error: 'runId is required.' });
      return;
    }
    const cancelled = cancelStudioRun(runId.trim());
    res.json({ ok: true, cancelled });
  });
}
