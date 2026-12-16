import type { ActionProposal, ChatSource, DevFile, SubAgentRole } from '../types/os';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CommandResponse {
  reply: string;
  spokenSummary: string;
  routedIntent: string;
  actions: Array<Omit<ActionProposal, 'status'>>;
  modelUsed: string;
  routeReason: string;
  latencyMs: number;
  usage: TokenUsage;
}

export interface ResearchResponse {
  summary: string;
  sources: ChatSource[];
  modelUsed: string;
  latencyMs: number;
  usage: TokenUsage;
}

export interface VisionResponse {
  analysis: string;
  modelUsed: string;
  latencyMs: number;
  usage: TokenUsage;
}

export interface DevGenerateResponse {
  projectName: string;
  framework: string;
  summary: string;
  files: DevFile[];
  modelUsed: string;
  latencyMs: number;
  usage: TokenUsage;
}

export interface AndroidGenerateResponse {
  projectName: string;
  packageName: string;
  minSdk: number;
  targetSdk: number;
  summary: string;
  buildNotes: string;
  files: DevFile[];
  modelUsed: string;
  latencyMs: number;
  usage: TokenUsage;
}

export interface SwarmStepResponse {
  role: SubAgentRole;
  label: string;
  output: string;
  sources: ChatSource[];
  modelUsed: string;
  latencyMs: number;
  usage: TokenUsage;
}

export interface ContentStudioResponse {
  title: string;
  hook: string;
  script: string;
  voiceoverText: string;
  videoPrompt: string;
  imagePrompt: string;
  caption: string;
  hashtags: string[];
  modelUsed: string;
  latencyMs: number;
  usage: TokenUsage;
}

const API_BASE_STORAGE_KEY = 'aetheros_api_base_url_v1';

export function getSavedApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(API_BASE_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function setSavedApiBaseUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  if (!cleaned) {
    window.localStorage.removeItem(API_BASE_STORAGE_KEY);
    return '';
  }
  const parsed = new URL(cleaned);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Server URL must start with https:// or http://');
  }
  window.localStorage.setItem(API_BASE_STORAGE_KEY, parsed.origin);
  return parsed.origin;
}

function resolveApiUrl(path: string): string {
  const saved = getSavedApiBaseUrl();
  if (saved) return `${saved}${path}`;
  return path;
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(resolveApiUrl(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const apiClient = {
  checkHealth: async (overrideBase?: string) => {
    const base = overrideBase ? overrideBase.trim().replace(/\/+$/, '') : getSavedApiBaseUrl();
    const target = base ? `${base}/api/health` : '/api/health';
    const res = await fetch(target);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<{ ok: boolean; app?: string; version?: string; geminiReady: boolean }>;
  },

  sendCommand: (
    payload: {
      prompt: string;
      history: Array<{ role: string; text: string }>;
      persona: string;
      safetyMode: string;
      modelPreference: string;
      memoryContext: string;
      deviceContext: string;
      attachment?: { mimeType: string; data: string };
    },
    signal?: AbortSignal
  ) => postJson<CommandResponse>('/api/ai/command', payload, signal),

  runResearch: (payload: { query: string; extractTable?: boolean }, signal?: AbortSignal) =>
    postJson<ResearchResponse>('/api/ai/research', payload, signal),

  analyzeVision: (
    payload: { imageBase64: string; mimeType: string; prompt?: string },
    signal?: AbortSignal
  ) => postJson<VisionResponse>('/api/ai/vision', payload, signal),

  generateDevProject: (
    payload: {
      prompt: string;
      targetType: 'web' | 'react' | 'mobile';
      existingFiles?: DevFile[];
      consoleErrors?: string[];
    },
    signal?: AbortSignal
  ) => postJson<DevGenerateResponse>('/api/ai/dev-generate', payload, signal),

  generateAndroidProject: (
    payload: {
      prompt: string;
      packageName?: string;
      existingFiles?: DevFile[];
      buildErrorLog?: string;
    },
    signal?: AbortSignal
  ) => postJson<AndroidGenerateResponse>('/api/ai/android-generate', payload, signal),

  runSwarmStep: (
    payload: { agentRole: SubAgentRole; goal: string; priorOutputs: string },
    signal?: AbortSignal
  ) => postJson<SwarmStepResponse>('/api/ai/swarm', payload, signal),

  generateContentPackage: (
    payload: {
      topic: string;
      format: 'shorts' | 'reels' | 'youtube' | 'post';
      language: 'hinglish' | 'hindi' | 'english';
      tone?: string;
      durationSec?: number;
    },
    signal?: AbortSignal
  ) => postJson<ContentStudioResponse>('/api/ai/content-studio', payload, signal),

  generateVideoStoryboard: (
    payload: {
      description: string;
      aspectRatio: '9:16' | '16:9' | '1:1';
      language: 'hinglish' | 'hindi' | 'english';
      clips: Array<{ index: number; name: string; kind: 'video' | 'image'; durationSec: number; width: number; height: number }>;
    },
    signal?: AbortSignal
  ) =>
    postJson<{
      title: string;
      voiceoverScript: string;
      musicMood: string;
      scenes: Array<{
        clipIndex: number;
        caption: string;
        transition: string;
        durationSec: number;
        directionNote: string;
      }>;
      modelUsed: string;
      latencyMs: number;
      usage: TokenUsage;
    }>('/api/ai/video-storyboard', payload, signal),

  draftReply: (
    payload: { sender: string; message: string; language: string; tone?: string },
    signal?: AbortSignal
  ) =>
    postJson<{ draft: string; modelUsed: string; latencyMs: number; usage: TokenUsage }>(
      '/api/ai/draft-reply',
      payload,
      signal
    ),

  streamCommand: async (
    payload: {
      prompt: string;
      history: Array<{ role: string; text: string }>;
      persona: string;
      modelPreference: string;
      memoryContext: string;
      deviceContext: string;
    },
    handlers: {
      onMeta?: (meta: { modelUsed: string; routeReason: string }) => void;
      onChunk: (delta: string) => void;
    },
    signal?: AbortSignal
  ): Promise<{
    reply: string;
    modelUsed: string;
    routeReason: string;
    latencyMs: number;
    usage: TokenUsage;
  }> => {
    const res = await fetch(resolveApiUrl('/api/ai/command/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      throw new Error((errData as { error?: string }).error || `Streaming request failed (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalPayload: {
      reply: string;
      modelUsed: string;
      routeReason: string;
      latencyMs: number;
      usage: TokenUsage;
    } | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine);
        if (eventName === 'meta') {
          handlers.onMeta?.(parsed);
        } else if (eventName === 'chunk' && typeof parsed.delta === 'string') {
          handlers.onChunk(parsed.delta);
        } else if (eventName === 'error') {
          throw new Error(parsed.error || 'Stream error');
        } else if (eventName === 'done') {
          finalPayload = parsed;
        }
      }
    }

    if (!finalPayload) {
      throw new Error('Stream ended before completion.');
    }
    return finalPayload;
  },

  testProvider: (
    payload: { providerId: string; apiKey?: string; customBaseUrl?: string },
    signal?: AbortSignal
  ) =>
    postJson<{ ok: boolean; latencyMs: number; models: string[]; message: string }>(
      '/api/ai/provider-test',
      payload,
      signal
    ),

  sendProviderChat: (
    payload: {
      providerId: string;
      modelId: string;
      prompt: string;
      history: Array<{ role: string; text: string }>;
      persona: string;
      apiKey: string;
      customBaseUrl?: string;
      freeAiMode: boolean;
    },
    signal?: AbortSignal
  ) =>
    postJson<{
      reply: string;
      modelUsed: string;
      routeReason: string;
      latencyMs: number;
      usage: TokenUsage;
    }>('/api/ai/provider-chat', payload, signal),
};
