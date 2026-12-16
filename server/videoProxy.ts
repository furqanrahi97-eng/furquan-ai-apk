import http from 'node:http';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import type { Express, Request, Response } from 'express';

const DEFAULT_VIDEO_URL = 'http://127.0.0.1:8001';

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
let startPromise: Promise<void> | null = null;

function pingVideoHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: targetHost,
        port: targetPort,
        path: '/api/video/health',
        timeout: 1200,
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

async function ensurePythonFastApiReady(): Promise<void> {
  if (await pingVideoHealth()) return;
  if (startPromise) return startPromise;

  startPromise = (async () => {
    try {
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
          'python3',
          ['-m', 'uvicorn', 'video_backend.main:app', '--host', targetHost, '--port', String(targetPort), '--log-level', 'warning'],
          {
            cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: childEnv,
          }
        );

        pythonProc.stderr?.on('data', (chunk: Buffer) => {
          const line = chunk.toString('utf8').trim();
          if (line && !line.includes('HF_TOKEN')) {
            console.warn('[FastAPI Video]', line);
          }
        });

        pythonProc.on('exit', () => {
          pythonProc = null;
        });
      }

      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        if (await pingVideoHealth()) return;
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error('Python FastAPI Video Engine did not become ready in time.');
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

export function registerVideoProxy(app: Express): void {
  // Warm up FastAPI asynchronously on Express startup
  void ensurePythonFastApiReady().catch((err) => {
    console.warn('[FastAPI Video] Background warmup pending:', err instanceof Error ? err.message : err);
  });

  process.once('SIGINT', stopFastApiVideoService);
  process.once('SIGTERM', stopFastApiVideoService);
  process.once('exit', stopFastApiVideoService);

  app.use('/api/video', async (req: Request, res: Response) => {
    try {
      await ensurePythonFastApiReady();
    } catch (err) {
      res.status(503).json({
        detail: err instanceof Error ? err.message : 'Python FastAPI Video service unavailable.',
      });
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
