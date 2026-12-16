import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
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

type ImageProviderId = 'fastsd-cpu' | 'flux-schnell' | 'sdxl-lightning' | 'bg-remove';

interface ImageRecord {
  id: string;
  provider: ImageProviderId;
  spaceId: string;
  mode: 't2i' | 'bg_remove';
  prompt: string;
  aspectRatio: string;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  downloadUrl: string;
  createdAt: number;
}

const IMAGE_DIR = path.resolve(process.cwd(), 'image_storage_data', 'outputs');
const SAFE_IMG_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const imageRecords = new Map<string, ImageRecord>();

function aspectToDims(ar: string): [number, number] {
  switch (ar) {
    case '16:9':
      return [1280, 720];
    case '9:16':
      return [720, 1280];
    case '4:3':
      return [1024, 768];
    case '3:4':
      return [768, 1024];
    default:
      return [1024, 1024];
  }
}

function isValidImageMagic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return false;
}

function detectImageFormat(buf: Buffer, fallbackType = 'image/png'): { ext: string; mimeType: string } {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  return {
    ext: 'jpg',
    mimeType: fallbackType.startsWith('image/') ? fallbackType : 'image/jpeg',
  };
}

async function readBodyBuffer(req: Request, maxBytes = 12 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += b.length;
    if (total > maxBytes) throw new Error('Image upload exceeds 12 MB limit.');
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

const DEFAULT_SPACES: Record<ImageProviderId, { name: string; spaceId: string; mode: 't2i' | 'bg_remove' }> = {
  'fastsd-cpu': {
    name: 'FastSD CPU (No Quota)',
    spaceId: 'rupeshs/fastsdcpu',
    mode: 't2i',
  },
  'flux-schnell': {
    name: 'FLUX.1 Schnell (ZeroGPU)',
    spaceId: 'black-forest-labs/FLUX.1-schnell',
    mode: 't2i',
  },
  'sdxl-lightning': {
    name: 'SDXL Lightning (ZeroGPU)',
    spaceId: 'ByteDance/SDXL-Lightning',
    mode: 't2i',
  },
  'bg-remove': {
    name: 'Background Removal (CPU)',
    spaceId: 'hysts-mcp/rembg',
    mode: 'bg_remove',
  },
};

export function registerImageRoutes(app: Express): void {
  app.get('/api/image/providers', async (req, res) => {
    try {
      const fastsdSpace = validateSpaceId(String(req.query.fastsd_space || DEFAULT_SPACES['fastsd-cpu'].spaceId));
      const fluxSpace = validateSpaceId(String(req.query.flux_space || DEFAULT_SPACES['flux-schnell'].spaceId));
      const sdxlSpace = validateSpaceId(String(req.query.sdxl_space || DEFAULT_SPACES['sdxl-lightning'].spaceId));
      const bgSpace = validateSpaceId(String(req.query.bg_space || DEFAULT_SPACES['bg-remove'].spaceId));

      const [r0, r1, r2, r3] = await Promise.allSettled([
        probeSpaceBaseUrl(fastsdSpace),
        probeSpaceBaseUrl(fluxSpace),
        probeSpaceBaseUrl(sdxlSpace),
        probeSpaceBaseUrl(bgSpace),
      ]);

      const stageOf = (r: PromiseSettledResult<{ stage: string }>) =>
        r.status === 'fulfilled' ? r.value.stage : 'UNAVAILABLE';
      const isUp = (stage: string) => stage === 'RUNNING' || stage === 'RUNNING_APP_STARTING';

      const s0 = stageOf(r0);
      const s1 = stageOf(r1);
      const s2 = stageOf(r2);
      const s3 = stageOf(r3);

      res.json({
        providers: [
          {
            id: 'fastsd-cpu',
            name: 'FastSD CPU (No Quota)',
            defaultSpaceId: DEFAULT_SPACES['fastsd-cpu'].spaceId,
            activeSpaceId: fastsdSpace,
            stage: s0,
            available: isUp(s0),
            mode: 't2i',
            supportsAspectRatio: false,
            supportsSteps: true,
          },
          {
            id: 'flux-schnell',
            name: 'FLUX.1 Schnell (ZeroGPU)',
            defaultSpaceId: DEFAULT_SPACES['flux-schnell'].spaceId,
            activeSpaceId: fluxSpace,
            stage: s1,
            available: isUp(s1),
            mode: 't2i',
            supportsAspectRatio: true,
            supportsSteps: true,
          },
          {
            id: 'sdxl-lightning',
            name: 'SDXL Lightning (ZeroGPU)',
            defaultSpaceId: DEFAULT_SPACES['sdxl-lightning'].spaceId,
            activeSpaceId: sdxlSpace,
            stage: s2,
            available: isUp(s2),
            mode: 't2i',
            supportsAspectRatio: false,
            supportsSteps: false,
          },
          {
            id: 'bg-remove',
            name: 'Background Removal (CPU)',
            defaultSpaceId: DEFAULT_SPACES['bg-remove'].spaceId,
            activeSpaceId: bgSpace,
            stage: s3,
            available: isUp(s3),
            mode: 'bg_remove',
            supportsAspectRatio: false,
            supportsSteps: false,
          },
        ],
      });
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Invalid Space ID.' });
    }
  });

  app.get('/api/image/history', (_req, res) => {
    const items = Array.from(imageRecords.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30);
    res.json({ items });
  });

  app.post('/api/image/generate', async (req, res) => {
    try {
      const {
        provider = 'fastsd-cpu',
        prompt = '',
        aspectRatio = '1:1',
        steps = 2,
        spaceId,
      } = req.body ?? {};

      const pid: ImageProviderId =
        provider === 'flux-schnell' || provider === 'sdxl-lightning' || provider === 'fastsd-cpu'
          ? provider
          : 'fastsd-cpu';
      const cleanPrompt = String(prompt).trim();
      if (!cleanPrompt || cleanPrompt.length > 1500) {
        res.status(400).json({ detail: 'Prompt is required (1–1500 characters).' });
        return;
      }

      const activeSpaceId = validateSpaceId(
        String(spaceId || DEFAULT_SPACES[pid].spaceId)
      );
      const rt = await probeSpaceBaseUrl(activeSpaceId);
      if (rt.stage !== 'RUNNING' && rt.stage !== 'RUNNING_APP_STARTING') {
        res.status(503).json({
          detail: `Space ${activeSpaceId} is currently ${rt.stage}. Try switching providers or check Hugging Face status.`,
        });
        return;
      }

      const [width, height] = aspectToDims(String(aspectRatio));
      const clampedSteps =
        pid === 'fastsd-cpu'
          ? Math.max(1, Math.min(3, Number(steps) || 2))
          : Math.max(1, Math.min(8, Number(steps) || 4));

      let rawResult: unknown[];
      if (pid === 'fastsd-cpu') {
        const seed = Math.floor(Math.random() * 2_000_000_000);
        rawResult = await callGradioEndpoint(rt.baseUrl, 'predict', [
          cleanPrompt,
          clampedSteps,
          seed,
          true,
        ]);
      } else if (pid === 'flux-schnell') {
        rawResult = await callGradioEndpoint(rt.baseUrl, 'infer', [
          cleanPrompt,
          0,
          true,
          width,
          height,
          clampedSteps,
        ]);
      } else {
        rawResult = await callGradioEndpoint(rt.baseUrl, 'generate_image', [
          cleanPrompt,
          '4-Step',
        ]);
      }

      const mediaUrl = extractMediaUrlFromGradioResult(rawResult, rt.baseUrl);
      if (!mediaUrl) {
        res.status(502).json({ detail: 'Hugging Face Space returned no image output.' });
        return;
      }

      const { buffer, contentType } = await downloadHfMediaBuffer(mediaUrl);
      if (buffer.length < 256) {
        res.status(502).json({ detail: 'Generated image file was empty.' });
        return;
      }

      const { ext, mimeType } = detectImageFormat(buffer, contentType);
      await ensureDir(IMAGE_DIR);
      const id = `img_${crypto.randomBytes(6).toString('hex')}`;
      const outPath = path.resolve(IMAGE_DIR, `${id}.${ext}`);
      if (!outPath.startsWith(IMAGE_DIR)) {
        res.status(400).json({ detail: 'Unsafe output path.' });
        return;
      }
      await fs.writeFile(outPath, buffer);

      const record: ImageRecord = {
        id,
        provider: pid,
        spaceId: activeSpaceId,
        mode: 't2i',
        prompt: cleanPrompt,
        aspectRatio: pid === 'flux-schnell' ? String(aspectRatio) : '1:1',
        width: pid === 'flux-schnell' ? width : pid === 'fastsd-cpu' ? 512 : 1024,
        height: pid === 'flux-schnell' ? height : pid === 'fastsd-cpu' ? 512 : 1024,
        mimeType,
        sizeBytes: buffer.length,
        downloadUrl: `/api/image/download/${id}`,
        createdAt: Date.now(),
      };
      imageRecords.set(id, record);
      res.json({ item: record });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed.';
      const status = msg.toLowerCase().includes('quota') || msg.includes('429') ? 429 : 502;
      res.status(status).json({ detail: msg });
    }
  });

  app.post('/api/image/remove-bg', async (req, res) => {
    try {
      const rawBuf = await readBodyBuffer(req);
      const ct = req.headers['content-type'] || '';
      const webReq = new Request('http://localhost/remove-bg', {
        method: 'POST',
        headers: { 'content-type': ct },
        body: new Uint8Array(rawBuf),
      });
      const form = await webReq.formData();
      const imageField = form.get('image');
      if (!imageField || typeof imageField === 'string') {
        res.status(400).json({ detail: 'Image upload is required for background removal.' });
        return;
      }
      if (imageField.size > 10 * 1024 * 1024) {
        res.status(400).json({ detail: 'Uploaded image exceeds 10 MB limit.' });
        return;
      }
      const buf = Buffer.from(await imageField.arrayBuffer());
      if (!isValidImageMagic(buf)) {
        res.status(400).json({ detail: 'Uploaded file is not a valid PNG, JPEG, or WebP image.' });
        return;
      }

      const customSpace = String(form.get('spaceId') || '').trim();
      const activeSpaceId = validateSpaceId(customSpace || DEFAULT_SPACES['bg-remove'].spaceId);
      const rt = await probeSpaceBaseUrl(activeSpaceId);
      if (rt.stage !== 'RUNNING' && rt.stage !== 'RUNNING_APP_STARTING') {
        res.status(503).json({ detail: `Background removal Space ${activeSpaceId} is ${rt.stage}.` });
        return;
      }

      const remotePath = await uploadFileToGradioSpace(
        rt.baseUrl,
        buf,
        imageField.name || 'input.png',
        imageField.type || 'image/png'
      );
      const endpointName = activeSpaceId.toLowerCase().includes('not-lain') ? 'png' : 'remove_background';
      const rawResult = await callGradioEndpoint(rt.baseUrl, endpointName, [
        { path: remotePath, meta: { _type: 'gradio.FileData' } },
      ]);
      const mediaUrl = extractMediaUrlFromGradioResult(rawResult, rt.baseUrl);
      if (!mediaUrl) {
        res.status(502).json({ detail: 'Background removal Space returned no output file.' });
        return;
      }

      const { buffer, contentType } = await downloadHfMediaBuffer(mediaUrl);
      const { ext, mimeType } = detectImageFormat(buffer, contentType);
      await ensureDir(IMAGE_DIR);
      const id = `img_${crypto.randomBytes(6).toString('hex')}`;
      const outPath = path.resolve(IMAGE_DIR, `${id}.${ext}`);
      if (!outPath.startsWith(IMAGE_DIR)) {
        res.status(400).json({ detail: 'Unsafe output path.' });
        return;
      }
      await fs.writeFile(outPath, buffer);

      const record: ImageRecord = {
        id,
        provider: 'bg-remove',
        spaceId: activeSpaceId,
        mode: 'bg_remove',
        prompt: `Background Removed (${imageField.name || 'image'})`,
        aspectRatio: 'Original',
        width: 0,
        height: 0,
        mimeType,
        sizeBytes: buffer.length,
        downloadUrl: `/api/image/download/${id}`,
        createdAt: Date.now(),
      };
      imageRecords.set(id, record);
      res.json({ item: record });
    } catch (err) {
      res.status(502).json({ detail: err instanceof Error ? err.message : 'Background removal failed.' });
    }
  });

  app.get('/api/image/download/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!SAFE_IMG_ID_RE.test(id)) {
      res.status(400).json({ detail: 'Invalid image identifier.' });
      return;
    }
    const record = imageRecords.get(id);
    const candidates = ['png', 'webp', 'jpg'].map((ext) => path.resolve(IMAGE_DIR, `${id}.${ext}`));
    for (const candidate of candidates) {
      if (!candidate.startsWith(IMAGE_DIR)) continue;
      try {
        await fs.access(candidate);
        const ext = path.extname(candidate).slice(1);
        const mime = record?.mimeType || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg');
        const isDl = req.query.download === 'true';
        res.setHeader('Content-Type', mime);
        res.setHeader(
          'Content-Disposition',
          `${isDl ? 'attachment' : 'inline'}; filename="furquan-${id}.${ext}"`
        );
        res.sendFile(candidate);
        return;
      } catch {
        // Try next extension
      }
    }
    res.status(404).json({ detail: 'Generated image not found.' });
  });
}
