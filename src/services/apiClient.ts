import type {
  ActionProposal,
  AdUnitConfig,
  ChatSource,
  CreditStatus,
  CustomVideoDataset,
  CustomVideoLabOverview,
  CustomVideoModelSpec,
  DevFile,
  ImageGenRecord,
  ImageProviderCapability,
  ImageProviderId,
  MonetizationAnalytics,
  RemoteAdConfig,
  SubAgentRole,
  VideoAspectRatio,
  VideoGenMode,
  VideoJobItem,
  VideoProviderCapability,
  VideoProviderId,
} from '../types/os';
import { auth } from '../firebase';

const DEVICE_ID_STORAGE_KEY = 'furquan_device_id_v1';

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'dev_ssr_guest';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,128}$/.test(existing)) {
      return existing;
    }
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    const nextId = `fq_${randomPart}`.slice(0, 64);
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, nextId);
    return nextId;
  } catch {
    return 'fq_ephemeral_guest';
  }
}

async function getMonetizationHeaders(json = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'x-furquan-device-id': getOrCreateDeviceId(),
  };
  if (json) headers['Content-Type'] = 'application/json';
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // fallback to device id header when unauthenticated
  }
  return headers;
}

function normalizeVideoJob(raw: Record<string, unknown>): VideoJobItem {
  const jobId = String(raw.job_id ?? raw.id ?? '');
  return {
    ...(raw as unknown as VideoJobItem),
    id: jobId,
    job_id: jobId,
  };
}

async function parseApiError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string' && data.detail) return data.detail;
    if (typeof data?.error === 'string' && data.error) return data.error;
  } catch {
    // ignore json parse failure
  }
  return `${fallback} (HTTP ${res.status})`;
}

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

  runCodingAgent: (
    payload: {
      mode: 'build' | 'edit' | 'debug' | 'explain';
      prompt: string;
      targetType: 'web' | 'react' | 'android' | 'capacitor' | 'python';
      explainLanguage?: 'en' | 'hi';
      selectedFilePath?: string;
      files: DevFile[];
      errors?: string[];
      modelPreference?: string;
      freeAiMode?: boolean;
      providerConfig?: {
        providerId: string;
        modelId: string;
        apiKey: string;
        customBaseUrl?: string;
      };
    },
    signal?: AbortSignal
  ) =>
    postJson<{
      mode: 'build' | 'edit' | 'debug' | 'explain';
      projectName: string;
      framework: string;
      plan: string[];
      summary: string;
      explanation: string;
      dependencies: string[];
      files: DevFile[];
      modelUsed: string;
      latencyMs: number;
      usage: TokenUsage;
    }>('/api/ai/coding-agent', payload, signal),

  execStudio: (
    payload: {
      runId?: string;
      action: 'check' | 'build' | 'test' | 'install' | 'android_check';
      files: DevFile[];
      packages?: string[];
    },
    signal?: AbortSignal
  ) =>
    postJson<{
      runId: string;
      action: string;
      status: 'passed' | 'failed' | 'cancelled' | 'timeout';
      exitCode: number;
      durationMs: number;
      logs: string[];
      diagnostics: Array<{ file: string; line: number; column: number; severity: 'error' | 'warning'; message: string }>;
      updatedFiles?: DevFile[];
    }>('/api/studio/exec', payload, signal),

  cancelStudioExec: (runId: string) =>
    postJson<{ ok: boolean; cancelled: boolean }>('/api/studio/exec/cancel', { runId }),

  githubStatus: async () => {
    const res = await fetch(resolveApiUrl('/api/auth/github/status'), { credentials: 'include' });
    return res.json() as Promise<{
      connected: boolean;
      configured: boolean;
      callbackUrl: string;
      user: { login: string; name: string; avatarUrl: string } | null;
    }>;
  },

  githubAuthUrl: async () => {
    const res = await fetch(resolveApiUrl('/api/auth/github/url'), { credentials: 'include' });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || 'GitHub auth error'), data);
    return data as { url: string };
  },

  githubLogout: async () => {
    const res = await fetch(resolveApiUrl('/api/auth/github/logout'), {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Logout failed');
    return res.json();
  },

  githubRepos: async () => {
    const res = await fetch(resolveApiUrl('/api/github/repos'), { credentials: 'include' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to fetch repositories');
    return data as {
      repos: Array<{
        id: number;
        name: string;
        fullName: string;
        owner: string;
        defaultBranch: string;
        isPrivate: boolean;
        updatedAt: string;
      }>;
    };
  },

  githubImportRepo: async (owner: string, repo: string, branch?: string) => {
    const qs = new URLSearchParams({ owner, repo, ...(branch ? { branch } : {}) });
    const res = await fetch(resolveApiUrl(`/api/github/repo-contents?${qs.toString()}`), {
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Import failed');
    return data as { projectName: string; branch: string; branches: string[]; files: DevFile[] };
  },

  githubCommits: async (owner: string, repo: string, branch: string) => {
    const qs = new URLSearchParams({ owner, repo, branch });
    const res = await fetch(resolveApiUrl(`/api/github/commits?${qs.toString()}`), {
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load commits');
    return data as {
      commits: Array<{ sha: string; fullSha: string; message: string; author: string; date: string; url: string }>;
    };
  },

  githubCreateBranch: async (payload: { owner: string; repo: string; newBranch: string; baseBranch: string }) => {
    const res = await fetch(resolveApiUrl('/api/github/branch'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Branch creation failed');
    return data as { ok: boolean; branch: string };
  },

  githubCommitPush: async (payload: {
    owner: string;
    repo: string;
    branch: string;
    message: string;
    files: DevFile[];
  }) => {
    const res = await fetch(resolveApiUrl('/api/github/commit-push'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Push failed');
    return data as { ok: boolean; sha: string; url: string; filesPushed: number };
  },

  githubCreateRelease: async (payload: {
    owner: string;
    repo: string;
    tagName: string;
    title: string;
    notes: string;
    targetBranch: string;
  }) => {
    const res = await fetch(resolveApiUrl('/api/github/release'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Release creation failed');
    return data as { ok: boolean; tagName: string; url: string };
  },

  githubWorkflows: async (owner: string, repo: string) => {
    const qs = new URLSearchParams({ owner, repo });
    const res = await fetch(resolveApiUrl(`/api/github/workflows?${qs.toString()}`), {
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load workflows');
    return data as {
      runs: Array<{
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        branch: string;
        createdAt: string;
        url: string;
      }>;
      artifacts: Array<{
        id: number;
        name: string;
        sizeInBytes: number;
        expired: boolean;
        createdAt: string;
      }>;
    };
  },

  githubArtifactUrl: (owner: string, repo: string, artifactId: number) =>
    resolveApiUrl(
      `/api/github/artifact-download?${new URLSearchParams({
        owner,
        repo,
        artifactId: String(artifactId),
      }).toString()}`
    ),

  // --- AI Video Generator & Custom Model Lab ---

  getVideoProviders: async (opts?: { ltxSpace?: string; wanSpace?: string; refresh?: boolean }) => {
    const qs = new URLSearchParams();
    if (opts?.ltxSpace?.trim()) qs.set('ltx_space', opts.ltxSpace.trim());
    if (opts?.wanSpace?.trim()) qs.set('wan_space', opts.wanSpace.trim());
    if (opts?.refresh) qs.set('refresh', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(resolveApiUrl(`/api/video/providers${suffix}`));
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to inspect video providers'));
    return (await res.json()) as {
      providers: VideoProviderCapability[];
      custom_model_lab_available: boolean;
    };
  },

  generateAiVideo: async (payload: {
    provider: VideoProviderId;
    mode: VideoGenMode;
    prompt: string;
    negative_prompt?: string;
    aspect_ratio: VideoAspectRatio;
    duration_sec: number;
    resolution: string;
    space_id?: string;
    image?: File | null;
  }) => {
    const form = new FormData();
    form.append('provider', payload.provider);
    form.append('mode', payload.mode);
    form.append('prompt', payload.prompt);
    form.append('negative_prompt', payload.negative_prompt ?? '');
    form.append('aspect_ratio', payload.aspect_ratio);
    form.append('duration_sec', String(payload.duration_sec));
    form.append('resolution', payload.resolution);
    if (payload.space_id?.trim()) form.append('space_id', payload.space_id.trim());
    if (payload.image) form.append('image', payload.image);

    const res = await fetch(resolveApiUrl('/api/video/generate'), {
      method: 'POST',
      body: form,
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Video generation request failed'));
    const data = await res.json();
    return normalizeVideoJob(data.job as Record<string, unknown>);
  },

  getVideoJobStatus: async (jobId: string) => {
    const res = await fetch(resolveApiUrl(`/api/video/status/${encodeURIComponent(jobId)}`));
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to fetch video job status'));
    const data = await res.json();
    return normalizeVideoJob(data.job as Record<string, unknown>);
  },

  listVideoJobs: async () => {
    const res = await fetch(resolveApiUrl('/api/video/jobs'));
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to load video generation history'));
    const data = await res.json();
    const list = Array.isArray(data.jobs) ? (data.jobs as Record<string, unknown>[]) : [];
    return list.map(normalizeVideoJob);
  },

  cancelVideoJob: async (jobId: string) => {
    const res = await fetch(resolveApiUrl(`/api/video/cancel/${encodeURIComponent(jobId)}`), {
      method: 'POST',
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to cancel video job'));
    const data = await res.json();
    return normalizeVideoJob(data.job as Record<string, unknown>);
  },

  retryVideoJob: async (jobId: string, switchProvider = false) => {
    const qs = switchProvider ? '?switch_provider=true' : '';
    const res = await fetch(resolveApiUrl(`/api/video/retry/${encodeURIComponent(jobId)}${qs}`), {
      method: 'POST',
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to retry video job'));
    const data = await res.json();
    return normalizeVideoJob(data.job as Record<string, unknown>);
  },

  getVideoDownloadUrl: (jobId: string, download = false) =>
    resolveApiUrl(`/api/video/download/${encodeURIComponent(jobId)}${download ? '?download=true' : ''}`),

  getCustomVideoLab: async () => {
    const res = await fetch(resolveApiUrl('/api/video/custom-models'));
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to load Custom Model Lab'));
    return (await res.json()) as CustomVideoLabOverview;
  },

  createCustomDataset: async (payload: {
    name: string;
    description: string;
    clip_count: number;
    target_resolution: string;
    target_fps: number;
    crop_mode: string;
  }) => {
    const res = await fetch(resolveApiUrl('/api/video/custom-models/datasets'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to register dataset manifest'));
    const data = await res.json();
    return data.dataset as CustomVideoDataset;
  },

  registerCustomVideoModel: async (payload: {
    model_name: string;
    base_architecture: string;
    dataset_id: string;
    lora_rank: number;
    lora_alpha: number;
    learning_rate: number;
    train_steps: number;
    version_tag: string;
  }) => {
    const res = await fetch(resolveApiUrl('/api/video/custom-models/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to register custom model spec'));
    const data = await res.json();
    return data.model as CustomVideoModelSpec;
  },

  // --- AI Image Studio ---

  getImageProviders: async (opts?: { fluxSpace?: string; sdxlSpace?: string; bgSpace?: string }) => {
    const qs = new URLSearchParams();
    if (opts?.fluxSpace?.trim()) qs.set('flux_space', opts.fluxSpace.trim());
    if (opts?.sdxlSpace?.trim()) qs.set('sdxl_space', opts.sdxlSpace.trim());
    if (opts?.bgSpace?.trim()) qs.set('bg_space', opts.bgSpace.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(resolveApiUrl(`/api/image/providers${suffix}`));
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to inspect image providers'));
    return (await res.json()) as { providers: ImageProviderCapability[] };
  },

  listImageHistory: async () => {
    const res = await fetch(resolveApiUrl('/api/image/history'));
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to load image history'));
    const data = await res.json();
    return (data.items ?? []) as ImageGenRecord[];
  },

  generateAiImage: async (payload: {
    provider: Exclude<ImageProviderId, 'bg-remove'>;
    prompt: string;
    aspectRatio: string;
    steps: number;
    spaceId?: string;
  }) => {
    const res = await fetch(resolveApiUrl('/api/image/generate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Image generation failed'));
    const data = await res.json();
    return data.item as ImageGenRecord;
  },

  removeImageBackground: async (file: File, spaceId?: string) => {
    const form = new FormData();
    form.append('image', file);
    if (spaceId?.trim()) form.append('spaceId', spaceId.trim());
    const res = await fetch(resolveApiUrl('/api/image/remove-bg'), {
      method: 'POST',
      body: form,
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Background removal failed'));
    const data = await res.json();
    return data.item as ImageGenRecord;
  },

  getImageDownloadUrl: (id: string, download = false) =>
    resolveApiUrl(`/api/image/download/${encodeURIComponent(id)}${download ? '?download=true' : ''}`),

  // --- Google AdMob Monetization, Daily Free Credits & Admin ---

  getMonetizationConfig: async () => {
    const res = await fetch(resolveApiUrl('/api/monetization/config'), {
      headers: await getMonetizationHeaders(false),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to load AdMob remote config'));
    return (await res.json()) as {
      config: RemoteAdConfig;
      adUnits: AdUnitConfig;
      admobReportingConfigured: boolean;
      ssvStrictMode: boolean;
      ssvCallbackPath: string;
    };
  },

  getCreditStatus: async () => {
    const res = await fetch(resolveApiUrl('/api/monetization/credits'), {
      headers: await getMonetizationHeaders(false),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to load credit balance'));
    return (await res.json()) as CreditStatus;
  },

  consumeCredits: async (amount = 1, feature = 'ai_task') => {
    const res = await fetch(resolveApiUrl('/api/monetization/credits/consume'), {
      method: 'POST',
      headers: await getMonetizationHeaders(true),
      body: JSON.stringify({ amount, feature }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw Object.assign(new Error(data.error || `Insufficient credits (${res.status})`), data, {
        status: res.status,
      });
    }
    return data as {
      ok: boolean;
      consumed: number;
      dailyFreeRemaining: number;
      bonusCredits: number;
      totalAvailable: number;
    };
  },

  createRewardSession: async (placement = 'credits_hub') => {
    const res = await fetch(resolveApiUrl('/api/monetization/reward/session'), {
      method: 'POST',
      headers: await getMonetizationHeaders(true),
      body: JSON.stringify({ placement }),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Unable to start reward ad session'));
    return (await res.json()) as {
      rewardNonce: string;
      actorKey: string;
      rewardAmount: number;
      expiresInSec: number;
    };
  },

  claimRewardCredits: async (rewardNonce: string, adRewardVerified: boolean) => {
    const res = await fetch(resolveApiUrl('/api/monetization/reward/claim'), {
      method: 'POST',
      headers: await getMonetizationHeaders(true),
      body: JSON.stringify({ rewardNonce, adRewardVerified }),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Reward credit claim failed'));
    return (await res.json()) as {
      ok: boolean;
      grantedCredits: number;
      ssvVerified: boolean;
      dailyFreeRemaining: number;
      bonusCredits: number;
      totalAvailable: number;
      rewardsClaimedToday: number;
      dailyRewardLimit: number;
      remainingRewardsToday: number;
    };
  },

  recordAdTelemetry: async (
    eventType:
      | 'banner_impression'
      | 'interstitial_impression'
      | 'app_open_impression'
      | 'feature_usage'
      | 'active_ping',
    placement = 'general'
  ) => {
    const res = await fetch(resolveApiUrl('/api/monetization/telemetry'), {
      method: 'POST',
      headers: await getMonetizationHeaders(true),
      body: JSON.stringify({ eventType, placement }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean };
  },

  checkAdminStatus: async () => {
    const res = await fetch(resolveApiUrl('/api/monetization/admin/me'), {
      headers: await getMonetizationHeaders(false),
    });
    if (!res.ok) {
      return { authenticated: false, email: null as string | null, emailVerified: false, isAdmin: false };
    }
    return (await res.json()) as {
      authenticated: boolean;
      email: string | null;
      emailVerified: boolean;
      isAdmin: boolean;
    };
  },

  updateAdminConfig: async (patch: Partial<RemoteAdConfig>) => {
    const res = await fetch(resolveApiUrl('/api/monetization/admin/config'), {
      method: 'PUT',
      headers: await getMonetizationHeaders(true),
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to update AdMob remote config'));
    return (await res.json()) as { config: RemoteAdConfig; adUnits: AdUnitConfig };
  },

  getAdminAnalytics: async () => {
    const res = await fetch(resolveApiUrl('/api/monetization/admin/analytics'), {
      headers: await getMonetizationHeaders(false),
    });
    if (!res.ok) throw new Error(await parseApiError(res, 'Failed to load admin analytics'));
    return (await res.json()) as MonetizationAnalytics;
  },
};

