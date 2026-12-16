import fs from 'node:fs/promises';
import path from 'node:path';

export const SPACE_ID_RE = /^[a-zA-Z0-9._-]{1,80}\/[a-zA-Z0-9._-]{1,100}$/;
const ALLOWED_HF_HOSTS = ['.hf.space', 'huggingface.co', '.huggingface.co'];

export function validateSpaceId(raw: string): string {
  const cleaned = (raw || '').trim();
  if (!SPACE_ID_RE.test(cleaned) || cleaned.includes('..')) {
    throw new Error('Invalid Hugging Face Space ID. Expected format: owner/space-name.');
  }
  return cleaned;
}

export function isAllowedHfUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_HF_HOSTS.some((suffix) =>
      suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix
    );
  } catch {
    return false;
  }
}

export function getHfHeaders(): Record<string, string> {
  const token = process.env.HF_TOKEN?.trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface SpaceRuntimeInfo {
  spaceId: string;
  stage: string;
  baseUrl: string;
}

export async function probeSpaceBaseUrl(spaceId: string): Promise<SpaceRuntimeInfo> {
  const safeId = validateSpaceId(spaceId);
  const res = await fetch(`https://huggingface.co/api/spaces/${safeId}`, {
    headers: getHfHeaders(),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Hugging Face Space ${safeId} returned HTTP ${res.status}.`);
  }
  const meta = (await res.json()) as {
    host?: string;
    runtime?: { stage?: string };
  };
  const stage = String(meta?.runtime?.stage || 'UNKNOWN');
  const slug = safeId.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  let baseUrl = meta?.host?.trim() || `https://${slug}.hf.space`;
  if (!baseUrl.startsWith('http')) baseUrl = `https://${baseUrl}`;
  if (!isAllowedHfUrl(baseUrl)) {
    throw new Error(`Blocked unexpected Space host URL: ${baseUrl}`);
  }
  return { spaceId: safeId, stage, baseUrl: baseUrl.replace(/\/+$/, '') };
}

export async function fetchSpaceApiInfo(baseUrl: string): Promise<Record<string, unknown>> {
  const infoUrl = `${baseUrl}/gradio_api/info`;
  const res = await fetch(infoUrl, {
    headers: getHfHeaders(),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Gradio API info returned HTTP ${res.status}.`);
  }
  return (await res.json()) as Record<string, unknown>;
}

export async function uploadFileToGradioSpace(
  baseUrl: string,
  fileBuffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  const safeName = path.basename(filename || 'upload.png').replace(/[^a-zA-Z0-9._-]/g, '_');
  const attemptUpload = async (prefix: '/gradio_api' | '') => {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(fileBuffer)], { type: mimeType || 'image/png' });
    form.append('files', blob, safeName);
    return fetch(`${baseUrl}${prefix}/upload`, {
      method: 'POST',
      headers: getHfHeaders(),
      body: form,
      signal: AbortSignal.timeout(25000),
    });
  };

  let res = await attemptUpload('/gradio_api');
  if (res.status === 404) {
    res = await attemptUpload('');
  }
  if (!res.ok) {
    throw new Error(`Gradio file upload failed (HTTP ${res.status}).`);
  }
  const uploaded = (await res.json()) as string[];
  if (!Array.isArray(uploaded) || typeof uploaded[0] !== 'string') {
    throw new Error('Gradio upload returned unexpected response.');
  }
  return uploaded[0];
}

function formatGradioSseError(payloadStr: string): string {
  const trimmed = (payloadStr || '').trim();
  if (!trimmed || trimmed === 'null') {
    return 'Hugging Face Space rejected the run (often due to anonymous ZeroGPU IP quota). Try FastSD CPU (No Quota) or add an optional HF_TOKEN.';
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: string; message?: string };
    if (typeof parsed?.error === 'string' && parsed.error.trim()) return parsed.error.trim();
    if (typeof parsed?.message === 'string' && parsed.message.trim()) return parsed.message.trim();
  } catch {
    // plain text payload
  }
  return trimmed.slice(0, 260);
}

export async function callGradioEndpoint(
  baseUrl: string,
  apiName: string,
  data: unknown[],
  opts?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<unknown[]> {
  const cleanEndpoint = apiName.replace(/^\/+/, '');
  let apiPrefix: '/gradio_api' | '' = '/gradio_api';

  let submitRes = await fetch(`${baseUrl}${apiPrefix}/call/${cleanEndpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getHfHeaders(),
    },
    body: JSON.stringify({ data }),
    signal: opts?.signal ?? AbortSignal.timeout(opts?.timeoutMs ?? 120000),
  });

  if (submitRes.status === 404) {
    apiPrefix = '';
    submitRes = await fetch(`${baseUrl}/call/${cleanEndpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getHfHeaders(),
      },
      body: JSON.stringify({ data }),
      signal: opts?.signal ?? AbortSignal.timeout(opts?.timeoutMs ?? 120000),
    });
  }

  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => '');
    throw new Error(`Space API error (${submitRes.status}): ${errText.slice(0, 220)}`);
  }

  const submitJson = (await submitRes.json()) as { event_id?: string };
  if (!submitJson?.event_id) {
    throw new Error('Gradio Space did not return an event_id.');
  }

  const streamRes = await fetch(`${baseUrl}${apiPrefix}/call/${cleanEndpoint}/${submitJson.event_id}`, {
    headers: getHfHeaders(),
    signal: opts?.signal ?? AbortSignal.timeout(opts?.timeoutMs ?? 180000),
  });
  if (!streamRes.ok || !streamRes.body) {
    throw new Error(`Gradio stream error (HTTP ${streamRes.status}).`);
  }

  const rawText = await streamRes.text();
  const lines = rawText.split(/\r?\n/);
  let currentEvent = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const payloadStr = line.slice(5).trim();
      if (currentEvent === 'error') {
        throw new Error(formatGradioSseError(payloadStr));
      }
      if (currentEvent === 'complete') {
        const parsed = JSON.parse(payloadStr) as unknown;
        return Array.isArray(parsed) ? parsed : [parsed];
      }
    }
  }

  throw new Error('Gradio Space stream ended without a complete event.');
}

function normalizeGradioMediaUrl(rawUrl: string, baseUrl: string): string {
  const fixedProxy = rawUrl.replace('/g/gradio_api/file=', '/gradio_api/file=');
  return fixedProxy.startsWith('http')
    ? fixedProxy
    : `${baseUrl}/gradio_api/file=${fixedProxy.replace(/^\/+/, '')}`;
}

export function extractMediaUrlFromGradioResult(result: unknown, baseUrl: string): string | null {
  if (!result) return null;
  if (typeof result === 'string') {
    const s = result.trim();
    if (s.startsWith('https://')) return normalizeGradioMediaUrl(s, baseUrl);
    if (s.startsWith('/')) return normalizeGradioMediaUrl(`${baseUrl}${s}`, baseUrl);
    if (s.includes('/file=')) return normalizeGradioMediaUrl(s, baseUrl);
    return null;
  }
  if (Array.isArray(result)) {
    for (const item of result) {
      const found = extractMediaUrlFromGradioResult(item, baseUrl);
      if (found) return found;
    }
    return null;
  }
  if (typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    if (typeof obj.path === 'string' && obj.path.trim().startsWith('/tmp/')) {
      return `${baseUrl}/gradio_api/file=${obj.path.trim()}`;
    }
    if (typeof obj.url === 'string' && obj.url.trim()) {
      return normalizeGradioMediaUrl(obj.url.trim(), baseUrl);
    }
    if (typeof obj.path === 'string' && obj.path.trim()) {
      return normalizeGradioMediaUrl(obj.path.trim(), baseUrl);
    }
    for (const v of Object.values(obj)) {
      const found = extractMediaUrlFromGradioResult(v, baseUrl);
      if (found) return found;
    }
  }
  return null;
}

export async function downloadHfMediaBuffer(mediaUrl: string): Promise<{ buffer: Buffer; contentType: string }> {
  if (!isAllowedHfUrl(mediaUrl)) {
    throw new Error('Blocked unsafe non-Hugging Face download URL.');
  }
  let res = await fetch(mediaUrl, {
    headers: getHfHeaders(),
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  });
  if (res.status === 404 && mediaUrl.includes('/gradio_api/file=')) {
    const grad4Url = mediaUrl.replace('/gradio_api/file=', '/file=');
    if (isAllowedHfUrl(grad4Url)) {
      res = await fetch(grad4Url, {
        headers: getHfHeaders(),
        redirect: 'error',
        signal: AbortSignal.timeout(60000),
      });
    }
  }
  if (!res.ok) {
    throw new Error(`Failed to download Hugging Face output (HTTP ${res.status}).`);
  }
  const arrayBuf = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

export async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true });
}
