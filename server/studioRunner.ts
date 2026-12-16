import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import * as esbuild from 'esbuild';

export interface StudioFileInput {
  path: string;
  language?: string;
  content: string;
}

export interface StudioDiagnostic {
  file: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export type ExecutionAction = 'check' | 'build' | 'test' | 'install' | 'android_check';

export interface ExecutionResult {
  runId: string;
  action: ExecutionAction;
  status: 'passed' | 'failed' | 'cancelled' | 'timeout';
  exitCode: number;
  durationMs: number;
  logs: string[];
  diagnostics: StudioDiagnostic[];
  updatedFiles?: StudioFileInput[];
}

const activeProcesses = new Map<string, { proc?: ChildProcess; cancelled: boolean }>();
const VALID_NPM_PKG_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(?:@[a-z0-9.^~*-]+)?$/;

export function sanitizeRelativePath(baseDir: string, relPath: string): string {
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) {
    throw new Error(`Invalid file path: ${relPath}`);
  }
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error(`Blocked path traversal attempt: ${relPath}`);
  }
  return resolved;
}

async function materializeWorkspace(files: StudioFileInput[]): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'furquan-studio-'));
  for (const f of files.slice(0, 120)) {
    const dest = sanitizeRelativePath(dir, f.path);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, String(f.content ?? '').slice(0, 500_000), 'utf8');
  }
  return dir;
}

function runSpawnedCommand(
  runId: string,
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean; cancelled: boolean }> {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, {
      cwd,
      shell: false,
      env: {
        PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
        HOME: os.tmpdir(),
        NODE_ENV: 'test',
      },
    });

    const entry = activeProcesses.get(runId) ?? { cancelled: false };
    entry.proc = proc;
    activeProcesses.set(runId, entry);

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
    }, timeoutMs);

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 48_000) stdout += chunk.toString('utf8');
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 48_000) stderr += chunk.toString('utf8');
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      const st = activeProcesses.get(runId);
      activeProcesses.delete(runId);
      resolve({
        stdout,
        stderr,
        exitCode: typeof code === 'number' ? code : 1,
        timedOut,
        cancelled: Boolean(st?.cancelled),
      });
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      activeProcesses.delete(runId);
      resolve({
        stdout,
        stderr: stderr + '\n' + err.message,
        exitCode: 1,
        timedOut: false,
        cancelled: false,
      });
    });
  });
}

export function cancelStudioRun(runId: string): boolean {
  const entry = activeProcesses.get(runId);
  if (!entry) return false;
  entry.cancelled = true;
  if (entry.proc && !entry.proc.killed) {
    entry.proc.kill('SIGKILL');
  }
  return true;
}

async function runEsbuildChecks(
  sandboxDir: string,
  files: StudioFileInput[],
  bundleMode: boolean
): Promise<{ logs: string[]; diagnostics: StudioDiagnostic[]; passed: boolean }> {
  const logs: string[] = [];
  const diagnostics: StudioDiagnostic[] = [];

  // 1. Validate JSON files
  for (const f of files) {
    if (f.path.toLowerCase().endsWith('.json')) {
      try {
        JSON.parse(f.content);
        logs.push(`[OK] JSON valid: ${f.path}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid JSON';
        diagnostics.push({ file: f.path, line: 1, column: 1, severity: 'error', message: msg });
        logs.push(`[ERR] JSON parse failed in ${f.path}: ${msg}`);
      }
    }
  }

  // 2. Parse/Transform/Bundle JS/TS/JSX/TSX via esbuild
  const codeFiles = files.filter((f) => /\.(js|mjs|jsx|ts|tsx)$/i.test(f.path));
  for (const f of codeFiles) {
    const ext = path.extname(f.path).toLowerCase().slice(1) as 'js' | 'mjs' | 'jsx' | 'ts' | 'tsx';
    const loader = ext === 'mjs' ? 'js' : ext;
    try {
      await esbuild.transform(f.content, { loader, sourcefile: f.path });
      logs.push(`[OK] Syntax verified (${loader.toUpperCase()}): ${f.path}`);
    } catch (err) {
      const e = err as { errors?: Array<{ text: string; location?: { line?: number; column?: number } }>; message?: string };
      if (Array.isArray(e.errors) && e.errors.length > 0) {
        for (const item of e.errors) {
          const line = item.location?.line ?? 1;
          const col = item.location?.column ?? 1;
          diagnostics.push({
            file: f.path,
            line,
            column: col,
            severity: 'error',
            message: item.text,
          });
          logs.push(`[ERR] ${f.path}:${line}:${col} — ${item.text}`);
        }
      } else {
        diagnostics.push({
          file: f.path,
          line: 1,
          column: 1,
          severity: 'error',
          message: e.message ?? 'Syntax error',
        });
        logs.push(`[ERR] ${f.path}: ${e.message ?? 'Syntax error'}`);
      }
    }
  }

  // 3. CSS & HTML structural checks
  for (const f of files) {
    if (f.path.toLowerCase().endsWith('.css')) {
      const opens = (f.content.match(/\{/g) || []).length;
      const closes = (f.content.match(/\}/g) || []).length;
      if (opens !== closes) {
        const msg = `Unbalanced CSS braces (${opens} '{' vs ${closes} '}')`;
        diagnostics.push({ file: f.path, line: 1, column: 1, severity: 'error', message: msg });
        logs.push(`[ERR] ${f.path}: ${msg}`);
      } else {
        logs.push(`[OK] CSS syntax structure valid: ${f.path}`);
      }
    }
    if (f.path.toLowerCase().endsWith('.html')) {
      if (!/<body/i.test(f.content) && !/<div/i.test(f.content) && !/<main/i.test(f.content)) {
        diagnostics.push({
          file: f.path,
          line: 1,
          column: 1,
          severity: 'warning',
          message: 'HTML file has no <body> or root element.',
        });
        logs.push(`[WARN] ${f.path}: Missing <body> or container tag.`);
      } else {
        logs.push(`[OK] HTML document structure checked: ${f.path}`);
      }
    }
  }

  // 4. Real esbuild bundle step when action === 'build'
  if (bundleMode && diagnostics.filter((d) => d.severity === 'error').length === 0 && codeFiles.length > 0) {
    const entryFile =
      codeFiles.find((f) => /(?:^|\/)(?:main|index|app)\.(tsx?|jsx?|mjs)$/i.test(f.path)) ?? codeFiles[0];
    const absEntry = sanitizeRelativePath(sandboxDir, entryFile.path);
    const outDir = path.join(sandboxDir, '.furquan-dist');
    try {
      const result = await esbuild.build({
        entryPoints: [absEntry],
        bundle: true,
        write: true,
        outdir: outDir,
        format: 'esm',
        platform: 'browser',
        logLevel: 'silent',
        external: ['react', 'react-dom', 'lucide-react', 'three'],
      });
      const builtFiles = await fs.readdir(outDir).catch(() => []);
      logs.push(
        `[BUILD] Bundled entry "${entryFile.path}" -> ${builtFiles.join(', ') || 'bundle ready'} (${result.warnings.length} warning(s)).`
      );
    } catch (err) {
      const e = err as { errors?: Array<{ text: string; location?: { file?: string; line?: number; column?: number } }>; message?: string };
      const firstErr = e.errors?.[0];
      const msg = firstErr?.text ?? e.message ?? 'Bundle failed';
      diagnostics.push({
        file: firstErr?.location?.file || entryFile.path,
        line: firstErr?.location?.line ?? 1,
        column: firstErr?.location?.column ?? 1,
        severity: 'error',
        message: msg,
      });
      logs.push(`[ERR] Build failed: ${msg}`);
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  return { logs, diagnostics, passed: !hasErrors };
}

export async function executeStudioAction(params: {
  runId?: string;
  action: ExecutionAction;
  files: StudioFileInput[];
  packages?: string[];
}): Promise<ExecutionResult> {
  const runId = params.runId || `run_${crypto.randomUUID().slice(0, 8)}`;
  const startedAt = Date.now();
  const sandboxDir = await materializeWorkspace(params.files);
  activeProcesses.set(runId, { cancelled: false });

  try {
    if (params.action === 'check' || params.action === 'build') {
      const { logs, diagnostics, passed } = await runEsbuildChecks(
        sandboxDir,
        params.files,
        params.action === 'build'
      );
      return {
        runId,
        action: params.action,
        status: passed ? 'passed' : 'failed',
        exitCode: passed ? 0 : 1,
        durationMs: Date.now() - startedAt,
        logs: [
          `[RUNNER] Isolated sandbox: ${path.basename(sandboxDir)}`,
          ...logs,
          passed ? `[DONE] ${params.action.toUpperCase()} completed with 0 errors.` : `[FAIL] Found ${diagnostics.length} diagnostic(s).`,
        ],
        diagnostics,
      };
    }

    if (params.action === 'android_check') {
      const logs: string[] = [`[ANDROID-CHECK] Validating ${params.files.length} Kotlin / Gradle / XML project files...`];
      const diagnostics: StudioDiagnostic[] = [];

      const hasSettings = params.files.some((f) => f.path.endsWith('settings.gradle.kts') || f.path.endsWith('settings.gradle'));
      const hasBuildGradle = params.files.some((f) => f.path.includes('build.gradle'));
      const manifest = params.files.find((f) => f.path.endsWith('AndroidManifest.xml'));

      if (!hasSettings) diagnostics.push({ file: 'settings.gradle.kts', line: 1, column: 1, severity: 'warning', message: 'Missing settings.gradle.kts' });
      if (!hasBuildGradle) diagnostics.push({ file: 'app/build.gradle.kts', line: 1, column: 1, severity: 'error', message: 'Missing app/build.gradle.kts' });
      if (!manifest) {
        diagnostics.push({ file: 'app/src/main/AndroidManifest.xml', line: 1, column: 1, severity: 'error', message: 'Missing AndroidManifest.xml' });
      } else if (!manifest.content.includes('<manifest') || !manifest.content.includes('<application')) {
        diagnostics.push({ file: manifest.path, line: 1, column: 1, severity: 'error', message: 'AndroidManifest.xml missing <manifest> or <application> tag.' });
      }

      for (const f of params.files.filter((x) => x.path.endsWith('.kt') || x.path.endsWith('.java'))) {
        const opens = (f.content.match(/\{/g) || []).length;
        const closes = (f.content.match(/\}/g) || []).length;
        if (opens !== closes) {
          diagnostics.push({ file: f.path, line: 1, column: 1, severity: 'error', message: `Unbalanced braces (${opens} '{' vs ${closes} '}')` });
          logs.push(`[ERR] ${f.path}: Unbalanced braces`);
        } else if (!/^\s*package\s+[a-z0-9_.]+/m.test(f.content)) {
          diagnostics.push({ file: f.path, line: 1, column: 1, severity: 'warning', message: 'Missing package declaration.' });
          logs.push(`[WARN] ${f.path}: Missing package declaration`);
        } else {
          logs.push(`[OK] Verified ${f.path}`);
        }
      }
      logs.push('[INFO] Note: Full APK compilation (./gradlew assembleDebug) runs via GitHub Actions CI or Android Studio.');
      const passed = !diagnostics.some((d) => d.severity === 'error');
      return {
        runId,
        action: 'android_check',
        status: passed ? 'passed' : 'failed',
        exitCode: passed ? 0 : 1,
        durationMs: Date.now() - startedAt,
        logs,
        diagnostics,
      };
    }

    if (params.action === 'install') {
      const requested = (params.packages ?? []).map((p) => p.trim()).filter(Boolean);
      if (requested.length === 0 || requested.length > 10) {
        return {
          runId,
          action: 'install',
          status: 'failed',
          exitCode: 1,
          durationMs: Date.now() - startedAt,
          logs: ['[ERR] Provide 1–10 valid npm package names (e.g. canvas-confetti, dayjs).'],
          diagnostics: [],
        };
      }
      for (const pkg of requested) {
        if (!VALID_NPM_PKG_RE.test(pkg)) {
          return {
            runId,
            action: 'install',
            status: 'failed',
            exitCode: 1,
            durationMs: Date.now() - startedAt,
            logs: [`[ERR] Rejected unsafe package identifier: "${pkg}"`],
            diagnostics: [],
          };
        }
      }

      const pkgJsonPath = path.join(sandboxDir, 'package.json');
      try {
        await fs.access(pkgJsonPath);
      } catch {
        await fs.writeFile(
          pkgJsonPath,
          JSON.stringify({ name: 'furquan-studio-app', private: true, version: '1.0.0', type: 'module', dependencies: {} }, null, 2),
          'utf8'
        );
      }

      const cmdRes = await runSpawnedCommand(
        runId,
        'npm',
        ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...requested],
        sandboxDir,
        35_000
      );

      let updatedPkgContent: string | undefined;
      try {
        updatedPkgContent = await fs.readFile(pkgJsonPath, 'utf8');
      } catch {
        // Ignore
      }

      const logLines = [
        `[NPM] Running isolated install (--ignore-scripts): ${requested.join(' ')}`,
        ...cmdRes.stdout.split('\n').filter(Boolean),
        ...cmdRes.stderr.split('\n').filter(Boolean),
      ];

      if (cmdRes.cancelled) {
        return { runId, action: 'install', status: 'cancelled', exitCode: 130, durationMs: Date.now() - startedAt, logs: [...logLines, '[CANCELLED] Install aborted by user.'], diagnostics: [] };
      }
      if (cmdRes.timedOut) {
        return { runId, action: 'install', status: 'timeout', exitCode: 124, durationMs: Date.now() - startedAt, logs: [...logLines, '[TIMEOUT] Install exceeded 35s limit.'], diagnostics: [] };
      }

      return {
        runId,
        action: 'install',
        status: cmdRes.exitCode === 0 ? 'passed' : 'failed',
        exitCode: cmdRes.exitCode,
        durationMs: Date.now() - startedAt,
        logs: logLines,
        diagnostics: [],
        updatedFiles:
          cmdRes.exitCode === 0 && updatedPkgContent
            ? [{ path: 'package.json', language: 'json', content: updatedPkgContent }]
            : undefined,
      };
    }

    // params.action === 'test'
    const testFiles = params.files.filter((f) => /\.(test|spec)\.(js|mjs)$/i.test(f.path));
    if (testFiles.length === 0) {
      // Fallback: run syntax checks + automated HTML/JS contract verification
      const { logs, diagnostics, passed } = await runEsbuildChecks(sandboxDir, params.files, false);
      return {
        runId,
        action: 'test',
        status: passed ? 'passed' : 'failed',
        exitCode: passed ? 0 : 1,
        durationMs: Date.now() - startedAt,
        logs: [
          '[TEST] No *.test.js / *.test.mjs suites found — running automated project integrity checks:',
          ...logs,
          passed ? '[TEST] All automated integrity checks passed.' : '[TEST] Integrity check reported errors.',
        ],
        diagnostics,
      };
    }

    const cmdRes = await runSpawnedCommand(
      runId,
      process.execPath,
      ['--test', ...testFiles.map((f) => f.path)],
      sandboxDir,
      20_000
    );

    const logLines = [
      `[NODE-TEST] Executing ${testFiles.length} test file(s) with 20s timeout...`,
      ...cmdRes.stdout.split('\n').filter(Boolean),
      ...cmdRes.stderr.split('\n').filter(Boolean),
    ];
    if (cmdRes.cancelled) {
      return { runId, action: 'test', status: 'cancelled', exitCode: 130, durationMs: Date.now() - startedAt, logs: [...logLines, '[CANCELLED] Test run cancelled by user.'], diagnostics: [] };
    }
    if (cmdRes.timedOut) {
      return { runId, action: 'test', status: 'timeout', exitCode: 124, durationMs: Date.now() - startedAt, logs: [...logLines, '[TIMEOUT] Test execution exceeded 20s limit.'], diagnostics: [] };
    }

    return {
      runId,
      action: 'test',
      status: cmdRes.exitCode === 0 ? 'passed' : 'failed',
      exitCode: cmdRes.exitCode,
      durationMs: Date.now() - startedAt,
      logs: logLines,
      diagnostics: [],
    };
  } finally {
    activeProcesses.delete(runId);
    await fs.rm(sandboxDir, { recursive: true, force: true }).catch(() => {});
  }
}
