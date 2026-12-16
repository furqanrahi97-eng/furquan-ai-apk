import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import type { Express, Request, Response } from 'express';
import {
  callGradioEndpoint,
  downloadHfMediaBuffer,
  ensureDir,
  extractMediaUrlFromGradioResult,
  probeSpaceBaseUrl,
  uploadFileToGradioSpace,
  validateSpaceId,
} from './gradioHttpClient.ts';

const DEFAULT_VIDEO_URL = 'http://127.0.0.1:8001';
const SAFE_JOB_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function resolveLocalVideoTarget(): URL {
  const raw = (process.env.VIDEO_SERVICE_URL || DEFAULT_VIDEO_URL).trim();
  const parsed = new URL(raw);
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('VIDEO_SERVICE_URL must point to local loopback (127.0.0.1 or localhost).');
  }
  return parsed;
}

const targetUrl = resolveLocalVideoTarget();
const targetPort = Number(targetUrl.port || 8001);
const targetHost = targetUrl.hostname;

let pythonProc: ChildProcess | null = null;
let startPromise: Promise<boolean> | null = null;
let pythonUnavailable = false;

function pingVideoHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: targetHost,
        port: targetPort,
        path: '/api/video/health',
        timeout: 900,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensurePythonFastApiReady(): Promise<boolean> {
  if (pythonUnavailable) return false;
  if (await pingVideoHealth()) return true;
  if (startPromise) return startPromise;

  startPromise = (async () => {
    try {
      const pythonBin = process.env.PYTHON_BIN?.trim() || 'python3';
      let spawnFailed = false;

      if (!pythonProc || pythonProc.killed || pythonProc.exitCode !== null) {
        const cwd = path.resolve(process.cwd());
        const childEnv: NodeJS.ProcessEnv = {
          PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
          HOME: process.env.HOME ?? '/tmp',
        };
        if (process.env.HF_TOKEN?.trim()) childEnv.HF_TOKEN = process.env.HF_TOKEN.trim();
        if (process.env.LTX_HF_SPACE?.trim()) childEnv.LTX_HF_SPACE = process.env.LTX_HF_SPACE.trim();
        if (process.env.WAN_HF_SPACE?.trim()) childEnv.WAN_HF_SPACE = process.env.WAN_HF_SPACE.trim();
        if (process.env.VIDEO_STORAGE_DIR?.trim()) childEnv.VIDEO_STORAGE_DIR = process.env.VIDEO_STORAGE_DIR.trim();

        pythonProc = spawn(
          pythonBin,
          ['-m', 'uvicorn', 'video_backend.main:app', '--host', targetHost, '--port', String(targetPort), '--log-level', 'warning'],
          {
            cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: childEnv,
          }
        );

        pythonProc.on('error', (err) => {
          spawnFailed = true;
          pythonUnavailable = true;
          pythonProc = null;
          console.warn('[FastAPI Video] Python runtime unavailable, using Node fallback:', err.message);
        });

        pythonProc.stderr?.on('data', (chunk: Buffer) => {
          const line = chunk.toString('utf8').trim();
          if (line && (line.includes('No module named') || line.includes('ModuleNotFoundError'))) {
            spawnFailed = true;
            pythonUnavailable = true;
          }
          if (line && !line.includes('HF_TOKEN')) {
            console.warn('[FastAPI Video]', line);
          }
        });

        pythonProc.on('exit', (code) => {
          if (code && code !== 0) {
            spawnFailed = true;
            pythonUnavailable = true;
          }
          pythonProc = null;
        });
      }

      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        if (spawnFailed || pythonUnavailable) return false;
        if (await pingVideoHealth()) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      return await pingVideoHealth();
    } catch {
      pythonUnavailable = true;
      return false;
    } finally {
      startPromise = null;
    }
  })();

  return startPromise;
}

export function stopFastApiVideoService(): void {
  if (pythonProc && !pythonProc.killed) {
    pythonProc.kill('SIGTERM');
    pythonProc = null;
  }
}

// ============================================================================
// Pure Node.js Fallback Video Engine (for Node-only Cloud Run deployments)
// ============================================================================
interface NodeVideoJob {
  job_id: string;
  provider: 'ltx' | 'wan';
  space_id: string;
  mode: 't2v' | 'i2v';
  prompt: string;
  negative_prompt: string;
  aspect_ratio: '16:9' | '9:16' | '1:1';
  duration_sec: number;
  resolution: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress_pct: number;
  status_detail: string;
  error_message: string;
  alternate_provider: 'ltx' | 'wan';
  file_size_bytes: number;
  has_video: boolean;
  download_url: string | null;
  seed: number | null;
  endpoint_used: string;
  created_at: number;
  updated_at: number;
  abortController?: AbortController;
  imageBuffer?: Buffer;
  imageMime?: string;
}

const nodeJobs = new Map<string, NodeVideoJob>();
const nodeStorageDir = path.resolve(process.cwd(), 'video_storage_data', 'outputs');
const nodeLabFile = path.resolve(process.cwd(), 'video_storage_data', 'metadata', 'furquan_custom_lab.json');

function toPublicNodeJob(j: NodeVideoJob) {
  return {
    job_id: j.job_id,
    provider: j.provider,
    space_id: j.space_id,
    mode: j.mode,
    prompt: j.prompt,
    negative_prompt: j.negative_prompt,
    aspect_ratio: j.aspect_ratio,
    duration_sec: j.duration_sec,
    resolution: j.resolution,
    status: j.status,
    progress_pct: j.progress_pct,
    status_detail: j.status_detail,
    error_message: j.error_message,
    alternate_provider: j.alternate_provider,
    file_size_bytes: j.file_size_bytes,
    has_video: j.status === 'completed',
    download_url: j.status === 'completed' ? `/api/video/download/${j.job_id}` : null,
    seed: j.seed,
    endpoint_used: j.endpoint_used,
    created_at: j.created_at,
    updated_at: j.updated_at,
  };
}

function ltxDims(ar: string, res: string): [number, number] {
  const high = res === '768p';
  if (ar === '9:16') return high ? [544, 960] : [512, 704];
  if (ar === '1:1') return high ? [640, 640] : [512, 512];
  return high ? [960, 544] : [704, 512];
}

function isValidImageMagic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return false;
}

async function runNodeVideoJob(job: NodeVideoJob): Promise<void> {
  const controller = new AbortController();
  job.abortController = controller;
  const timer = setTimeout(() => controller.abort(), 240_000);
  try {
    if (job.status === 'cancelled') return;
    job.status = 'running';
    job.progress_pct = 15;
    job.status_detail = `Connecting to ${job.space_id} via Node Gradio bridge...`;
    job.updated_at = Date.now();

    const rt = await probeSpaceBaseUrl(job.space_id);
    if (rt.stage !== 'RUNNING' && rt.stage !== 'RUNNING_APP_STARTING') {
      throw new Error(`Hugging Face Space ${job.space_id} is ${rt.stage}. Switch provider or inspect Space.`);
    }

    job.progress_pct = 30;
    job.status_detail = `Running inference on ${job.space_id}...`;
    job.updated_at = Date.now();

    let result: unknown[];
    if (job.provider === 'ltx') {
      const [w, h] = ltxDims(job.aspect_ratio, job.resolution);
      const neg = job.negative_prompt || 'worst quality, inconsistent motion, blurry, jittery, distorted';
      const frames = Math.max(9, Math.min(257, Math.round(job.duration_sec * 30)));
      if (job.mode === 'i2v' && job.imageBuffer) {
        const remotePath = await uploadFileToGradioSpace(
          rt.baseUrl,
          job.imageBuffer,
          'input.png',
          job.imageMime || 'image/png'
        );
        job.endpoint_used = '/image_to_video';
        result = await callGradioEndpoint(
          rt.baseUrl,
          'image_to_video',
          [
            job.prompt,
            neg,
            { path: remotePath },
            h,
            w,
            'image-to-video',
            Math.max(1.0, Math.min(5.0, job.duration_sec)),
            frames,
            42,
            true,
            1.0,
            true,
          ],
          { signal: controller.signal }
        );
      } else {
        job.endpoint_used = '/text_to_video';
        result = await callGradioEndpoint(
          rt.baseUrl,
          'text_to_video',
          [
            job.prompt,
            neg,
            null,
            h,
            w,
            'text-to-video',
            Math.max(1.0, Math.min(5.0, job.duration_sec)),
            frames,
            42,
            true,
            1.0,
            true,
          ],
          { signal: controller.signal }
        );
      }
    } else {
      if (!job.imageBuffer) {
        throw new Error('Wan 2.2 Image-to-Video requires a reference image.');
      }
      const remotePath = await uploadFileToGradioSpace(
        rt.baseUrl,
        job.imageBuffer,
        'input.png',
        job.imageMime || 'image/png'
      );
      job.endpoint_used = '/generate_video';
      result = await callGradioEndpoint(
        rt.baseUrl,
        'generate_video',
        [
          { path: remotePath },
          null,
          job.prompt,
          4,
          job.negative_prompt || 'blurry, low quality, chaotic, deformed, watermark',
          Math.max(2.0, Math.min(6.0, job.duration_sec)),
          1.0,
          1.0,
          42,
          true,
          job.resolution === '720p' ? 6 : 5,
          'UniPCMultistep',
          3.0,
          '16',
          false,
          true,
        ],
        { signal: controller.signal }
      );
    }

    const mediaUrl = extractMediaUrlFromGradioResult(result, rt.baseUrl);
    if (!mediaUrl) {
      throw new Error('Hugging Face Space finished without returning a video file.');
    }

    job.progress_pct = 90;
    job.status_detail = 'Downloading & verifying generated MP4...';
    job.updated_at = Date.now();

    const { buffer } = await downloadHfMediaBuffer(mediaUrl);
    if (buffer.length < 1024) {
      throw new Error('Downloaded video file was unexpectedly empty.');
    }

    await ensureDir(nodeStorageDir);
    const outPath = path.resolve(nodeStorageDir, `${job.job_id}.mp4`);
    if (!outPath.startsWith(nodeStorageDir)) throw new Error('Unsafe storage path.');
    await fs.writeFile(outPath, buffer);

    job.status = 'completed';
    job.progress_pct = 100;
    job.status_detail = 'Real MP4 video ready for playback & download.';
    job.file_size_bytes = buffer.length;
    job.has_video = true;
    job.download_url = `/api/video/download/${job.job_id}`;
    job.updated_at = Date.now();
  } catch (err) {
    if (job.status === 'cancelled' || controller.signal.aborted) {
      job.status = 'cancelled';
      job.status_detail = 'Cancelled by user.';
    } else {
      job.status = 'failed';
      job.status_detail = 'Provider queue/quota limit or Space error.';
      job.error_message = (err instanceof Error ? err.message : 'Generation failed').slice(0, 350);
    }
    job.updated_at = Date.now();
  } finally {
    clearTimeout(timer);
    job.imageBuffer = undefined;
  }
}

async function readRequestBodyBuffer(req: Request, maxBytes = 15 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += b.length;
    if (total > maxBytes) throw new Error('Request payload exceeds maximum allowed upload limit.');
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

async function handleNodeFallbackVideoRequest(req: Request, res: Response): Promise<void> {
  const urlPath = req.path.replace(/^\/+/, '');

  if (req.method === 'GET' && urlPath === 'health') {
    res.json({
      ok: true,
      service: 'furquan-node-gradio-video',
      hf_token_configured: Boolean(process.env.HF_TOKEN?.trim()),
    });
    return;
  }

  if (req.method === 'GET' && urlPath === 'providers') {
    try {
      const ltxId = validateSpaceId(String(req.query.ltx_space || process.env.LTX_HF_SPACE || 'Lightricks/ltx-video-distilled'));
      const wanId = validateSpaceId(String(req.query.wan_space || process.env.WAN_HF_SPACE || 'Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom'));
      const [ltxRt, wanRt] = await Promise.allSettled([probeSpaceBaseUrl(ltxId), probeSpaceBaseUrl(wanId)]);

      const ltxStage = ltxRt.status === 'fulfilled' ? ltxRt.value.stage : 'UNAVAILABLE';
      const wanStage = wanRt.status === 'fulfilled' ? wanRt.value.stage : 'UNAVAILABLE';

      res.json({
        providers: [
          {
            id: 'ltx',
            name: 'LTX Video (Lightricks)',
            default_space_id: 'Lightricks/ltx-video-distilled',
            active_space_id: ltxId,
            available: ltxStage === 'RUNNING' || ltxStage === 'RUNNING_APP_STARTING',
            stage: ltxStage,
            status_message: `Online via ${ltxId} (${ltxStage})`,
            text_to_video: true,
            image_to_video: true,
            supported_aspect_ratios: ['16:9', '9:16', '1:1'],
            supported_resolutions: ['512p', '768p'],
            supported_durations: [2, 3, 4, 5],
            endpoints: ['/text_to_video', '/image_to_video'],
          },
          {
            id: 'wan',
            name: 'Wan 2.2 (Alibaba Wan-AI)',
            default_space_id: 'Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom',
            active_space_id: wanId,
            available: wanStage === 'RUNNING' || wanStage === 'RUNNING_APP_STARTING',
            stage: wanStage,
            status_message: `Online via ${wanId} (${wanStage}) · Image-to-Video ready`,
            text_to_video: !wanId.toLowerCase().includes('i2v'),
            image_to_video: true,
            supported_aspect_ratios: ['16:9', '9:16', '1:1'],
            supported_resolutions: ['480p', '720p'],
            supported_durations: [3, 4, 5],
            endpoints: ['/generate_video'],
          },
        ],
        custom_model_lab_available: true,
      });
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Invalid provider config.' });
    }
    return;
  }

  if (req.method === 'GET' && urlPath === 'jobs') {
    const jobs = Array.from(nodeJobs.values())
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, 25)
      .map(toPublicNodeJob);
    res.json({ jobs });
    return;
  }

  if (req.method === 'POST' && urlPath === 'generate') {
    try {
      const rawBuf = await readRequestBodyBuffer(req);
      const ct = req.headers['content-type'] || '';
      const webReq = new Request('http://localhost/generate', {
        method: 'POST',
        headers: { 'content-type': ct },
        body: new Uint8Array(rawBuf),
      });
      const form = await webReq.formData();

      const provider = String(form.get('provider') || 'ltx').toLowerCase() === 'wan' ? 'wan' : 'ltx';
      const mode = String(form.get('mode') || 't2v').toLowerCase() === 'i2v' ? 'i2v' : 't2v';
      const prompt = String(form.get('prompt') || '').trim();
      const negative_prompt = String(form.get('negative_prompt') || '').trim().slice(0, 500);
      const arRaw = String(form.get('aspect_ratio') || '16:9');
      const aspect_ratio = arRaw === '9:16' || arRaw === '1:1' ? arRaw : '16:9';
      const duration_sec = Math.max(1, Math.min(8, Number(form.get('duration_sec') || 2)));
      const resolution = String(form.get('resolution') || '512p').slice(0, 16);
      const customSpace = String(form.get('space_id') || '').trim();
      const defaultSpace =
        provider === 'ltx'
          ? process.env.LTX_HF_SPACE?.trim() || 'Lightricks/ltx-video-distilled'
          : process.env.WAN_HF_SPACE?.trim() || 'Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom';
      const space_id = validateSpaceId(customSpace || defaultSpace);

      if (!prompt || prompt.length > 1500) {
        res.status(400).json({ detail: 'Prompt is required (1–1500 characters).' });
        return;
      }

      if (provider === 'wan' && mode === 't2v' && space_id.toLowerCase().includes('i2v')) {
        res.status(400).json({
          detail: `Selected Wan 2.2 Space (${space_id}) supports Image-to-Video only. Upload a reference image or switch to LTX Video.`,
        });
        return;
      }

      const imageField = form.get('image');
      let imageBuffer: Buffer | undefined;
      let imageMime: string | undefined;
      if (imageField && typeof imageField !== 'string') {
        if (imageField.size > MAX_UPLOAD_BYTES) {
          res.status(400).json({ detail: 'Image upload exceeds 10 MB limit.' });
          return;
        }
        const buf = Buffer.from(await imageField.arrayBuffer());
        if (!isValidImageMagic(buf)) {
          res.status(400).json({ detail: 'Uploaded file signature is not a valid PNG, JPEG, or WebP image.' });
          return;
        }
        imageBuffer = buf;
        imageMime = imageField.type || 'image/png';
      } else if (mode === 'i2v') {
        res.status(400).json({ detail: 'Image-to-Video mode requires a reference image file.' });
        return;
      }

      const now = Date.now();
      const job_id = `vid_${crypto.randomBytes(6).toString('hex')}`;
      const job: NodeVideoJob = {
        job_id,
        provider,
        space_id,
        mode,
        prompt,
        negative_prompt,
        aspect_ratio,
        duration_sec,
        resolution,
        status: 'queued',
        progress_pct: 5,
        status_detail: 'Queued for processing...',
        error_message: '',
        alternate_provider: provider === 'ltx' ? 'wan' : 'ltx',
        file_size_bytes: 0,
        has_video: false,
        download_url: null,
        seed: null,
        endpoint_used: '',
        created_at: now,
        updated_at: now,
        imageBuffer,
        imageMime,
      };
      nodeJobs.set(job_id, job);
      void runNodeVideoJob(job);
      res.json({ job: toPublicNodeJob(job) });
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Invalid video generation request.' });
    }
    return;
  }

  const statusMatch = urlPath.match(/^status\/(.+)$/);
  if (req.method === 'GET' && statusMatch) {
    const jid = statusMatch[1];
    if (!SAFE_JOB_ID_RE.test(jid)) {
      res.status(400).json({ detail: 'Invalid video job identifier.' });
      return;
    }
    const job = nodeJobs.get(jid);
    if (!job) {
      res.status(404).json({ detail: 'Video job not found.' });
      return;
    }
    res.json({ job: toPublicNodeJob(job) });
    return;
  }

  const cancelMatch = urlPath.match(/^cancel\/(.+)$/);
  if (req.method === 'POST' && cancelMatch) {
    const jid = cancelMatch[1];
    if (!SAFE_JOB_ID_RE.test(jid)) {
      res.status(400).json({ detail: 'Invalid video job identifier.' });
      return;
    }
    const job = nodeJobs.get(jid);
    if (!job) {
      res.status(404).json({ detail: 'Video job not found.' });
      return;
    }
    job.status = 'cancelled';
    job.status_detail = 'Cancelled by user.';
    job.abortController?.abort();
    job.updated_at = Date.now();
    res.json({ ok: true, job: toPublicNodeJob(job) });
    return;
  }

  const retryMatch = urlPath.match(/^retry\/(.+)$/);
  if (req.method === 'POST' && retryMatch) {
    const jid = retryMatch[1];
    if (!SAFE_JOB_ID_RE.test(jid)) {
      res.status(400).json({ detail: 'Invalid video job identifier.' });
      return;
    }
    const old = nodeJobs.get(jid);
    if (!old) {
      res.status(404).json({ detail: 'Video job not found.' });
      return;
    }
    const switchProv = req.query.switch_provider === 'true';
    const nextProv = switchProv ? (old.provider === 'ltx' ? 'wan' : 'ltx') : old.provider;
    if (old.mode === 'i2v') {
      res.status(400).json({ detail: 'Please re-upload the reference image to retry an Image-to-Video job.' });
      return;
    }
    const now = Date.now();
    const newId = `vid_${crypto.randomBytes(6).toString('hex')}`;
    const nextJob: NodeVideoJob = {
      ...old,
      job_id: newId,
      provider: nextProv,
      space_id:
        nextProv === 'ltx'
          ? process.env.LTX_HF_SPACE?.trim() || 'Lightricks/ltx-video-distilled'
          : process.env.WAN_HF_SPACE?.trim() || 'Saravutw/WAN2.2_I2V_LIGHTNING_4-8step_custom',
      status: 'queued',
      progress_pct: 5,
      status_detail: 'Retrying job...',
      error_message: '',
      file_size_bytes: 0,
      has_video: false,
      download_url: null,
      created_at: now,
      updated_at: now,
    };
    nodeJobs.set(newId, nextJob);
    void runNodeVideoJob(nextJob);
    res.json({ job: toPublicNodeJob(nextJob) });
    return;
  }

  const dlMatch = urlPath.match(/^download\/(.+)$/);
  if (req.method === 'GET' && dlMatch) {
    const jid = dlMatch[1];
    if (!SAFE_JOB_ID_RE.test(jid)) {
      res.status(400).json({ detail: 'Invalid video job identifier.' });
      return;
    }
    const mp4Path = path.resolve(nodeStorageDir, `${jid}.mp4`);
    if (!mp4Path.startsWith(nodeStorageDir)) {
      res.status(400).json({ detail: 'Unsafe file path.' });
      return;
    }
    try {
      await fs.access(mp4Path);
      const isDl = req.query.download === 'true';
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        `${isDl ? 'attachment' : 'inline'}; filename="furquan-${jid}.mp4"`
      );
      res.sendFile(mp4Path);
    } catch {
      res.status(404).json({ detail: 'Generated MP4 file not found.' });
    }
    return;
  }

  if (urlPath.startsWith('custom-models')) {
    await ensureDir(path.dirname(nodeLabFile));
    let state = { datasets: [] as Record<string, unknown>[], models: [] as Record<string, unknown>[] };
    try {
      state = JSON.parse(await fs.readFile(nodeLabFile, 'utf8'));
    } catch {
      // ignore missing
    }
    if (req.method === 'GET' && urlPath === 'custom-models') {
      res.json({
        module_status: 'preparation_only',
        trained_models_count: 0,
        notice:
          'Custom FURQUAN Video Model module is prepared for dataset curation, preprocessing rules, LoRA hyperparameters, and version registration. No custom weights have been trained yet.',
        preprocessing_presets: [
          { id: 'ltx-512', label: 'LTX Standard (704x512 @ 24fps, center-crop)' },
          { id: 'wan-720', label: 'Wan 2.2 HD (1280x720 @ 16fps, aspect-fit)' },
          { id: 'portrait-916', label: 'Shorts Vertical (512x704 @ 24fps, smart-crop)' },
        ],
        datasets: state.datasets || [],
        models: state.models || [],
      });
      return;
    }
    if (req.method === 'POST' && urlPath === 'custom-models/datasets') {
      const body = JSON.parse((await readRequestBodyBuffer(req, 1024 * 1024)).toString('utf8'));
      const entry = {
        id: `ds_${crypto.randomBytes(4).toString('hex')}`,
        name: String(body.name || 'Dataset').slice(0, 100),
        description: String(body.description || '').slice(0, 400),
        clip_count: Number(body.clip_count || 0),
        preprocessing: {
          target_resolution: String(body.target_resolution || '704x512'),
          target_fps: Number(body.target_fps || 24),
          crop_mode: String(body.crop_mode || 'center-crop'),
        },
        status: 'prepared_manifest',
        created_at: new Date().toISOString(),
      };
      state.datasets = [entry, ...(state.datasets || [])].slice(0, 30);
      await fs.writeFile(nodeLabFile, JSON.stringify(state, null, 2));
      res.json({ dataset: entry });
      return;
    }
    if (req.method === 'POST' && urlPath === 'custom-models/register') {
      const body = JSON.parse((await readRequestBodyBuffer(req, 1024 * 1024)).toString('utf8'));
      const entry = {
        id: `fqm_${crypto.randomBytes(4).toString('hex')}`,
        model_name: String(body.model_name || 'FURQUAN-Video-v1-LoRA').slice(0, 80),
        base_architecture: String(body.base_architecture || 'LTX-Video-DiT'),
        dataset_id: String(body.dataset_id || ''),
        version_tag: String(body.version_tag || 'v0.1.0-prep'),
        lora_config: {
          rank: Number(body.lora_rank || 16),
          alpha: Number(body.lora_alpha || 16),
          learning_rate: Number(body.learning_rate || 0.0001),
          train_steps: Number(body.train_steps || 1500),
        },
        training_state: 'not_trained',
        checkpoint_available: false,
        created_at: new Date().toISOString(),
      };
      state.models = [entry, ...(state.models || [])].slice(0, 30);
      await fs.writeFile(nodeLabFile, JSON.stringify(state, null, 2));
      res.json({ model: entry });
      return;
    }
  }

  res.status(404).json({ detail: 'Video endpoint not found.' });
}

export function registerVideoProxy(app: Express): void {
  process.once('SIGINT', stopFastApiVideoService);
  process.once('SIGTERM', stopFastApiVideoService);
  process.once('exit', stopFastApiVideoService);

  // Lazy non-blocking check so container healthchecks on PORT=3000 pass immediately
  app.use('/api/video', async (req: Request, res: Response) => {
    const pyReady = await ensurePythonFastApiReady().catch(() => false);
    if (!pyReady) {
      try {
        await handleNodeFallbackVideoRequest(req, res);
      } catch (err) {
        if (!res.headersSent) {
          res.status(500).json({ detail: err instanceof Error ? err.message : 'Video engine error.' });
        }
      }
      return;
    }

    const forwardHeaders: http.OutgoingHttpHeaders = { ...req.headers };
    forwardHeaders.host = `${targetHost}:${targetPort}`;

    const upstreamReq = http.request(
      {
        hostname: targetHost,
        port: targetPort,
        path: req.originalUrl,
        method: req.method,
        headers: forwardHeaders,
        timeout: 120_000,
      },
      (upstreamRes) => {
        res.status(upstreamRes.statusCode ?? 502);
        for (const [key, val] of Object.entries(upstreamRes.headers)) {
          if (val !== undefined && key.toLowerCase() !== 'transfer-encoding') {
            res.setHeader(key, val);
          }
        }
        upstreamRes.pipe(res);
      }
    );

    upstreamReq.on('error', (err) => {
      if (!res.headersSent) {
        res.status(502).json({ detail: `Video service proxy error: ${err.message}` });
      }
    });

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy();
      if (!res.headersSent) {
        res.status(504).json({ detail: 'Video service proxy timed out.' });
      }
    });

    req.pipe(upstreamReq);
  });
}
