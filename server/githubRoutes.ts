import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getRedirectUri,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from './oauthHelpers.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_SCOPE = 'repo read:user';

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

const OWNER_REPO_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const REF_RE = /^[a-zA-Z0-9._/-]{1,120}$/;
const TEXT_CODE_EXT_RE = /\.(html?|css|scss|js|mjs|jsx|ts|tsx|json|md|txt|py|kt|kts|java|xml|gradle|ya?ml|sh|gitignore)$/i;

function validateOwnerRepo(owner: unknown, repo: unknown): { owner: string; repo: string } | null {
  if (typeof owner !== 'string' || typeof repo !== 'string') return null;
  const o = owner.trim();
  const r = repo.trim();
  if (!OWNER_REPO_RE.test(o) || !OWNER_REPO_RE.test(r)) return null;
  return { owner: o, repo: r };
}

function validateRef(ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  const r = ref.trim();
  if (!r || r.includes('..') || !REF_RE.test(r)) return null;
  return r;
}

async function githubFetch(token: string, apiPath: string, init?: RequestInit) {
  return fetch(`https://api.github.com${apiPath}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'FURQUAN-AI-Studio/2.5',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(25_000),
  });
}

function requireOrigin(req: Request, res: Response): boolean {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden request origin.' });
    return false;
  }
  return true;
}

export function registerGitHubRoutes(app: Express) {
  app.get('/api/auth/github/url', (_req, res) => {
    const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
    const callbackUrl = getRedirectUri('/auth/callback');
    if (!clientId) {
      res.status(400).json({
        setupRequired: true,
        callbackUrl,
        error: 'GITHUB_CLIENT_ID is not configured in Settings > Secrets.',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: GITHUB_SCOPE,
      state,
    });
    res.json({ url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
      return;
    }

    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: process.env['GITHUB_CLIENT_ID'] || '',
          client_secret: process.env['GITHUB_CLIENT_SECRET'] || '',
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        error_description?: string;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveSessionToken(sessionId, tokenData.access_token);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub token exchange failed';
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, msg));
    }
  });

  app.get('/api/auth/github/status', async (req, res) => {
    const configured = Boolean(process.env['GITHUB_CLIENT_ID']?.trim() && process.env['GITHUB_CLIENT_SECRET']?.trim());
    const callbackUrl = getRedirectUri('/auth/callback');
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const token = getSessionToken(sid);
    if (!token) {
      res.json({ connected: false, configured, callbackUrl, user: null });
      return;
    }
    try {
      const uRes = await githubFetch(token, '/user');
      if (!uRes.ok) {
        deleteSessionToken(sid);
        res.json({ connected: false, configured, callbackUrl, user: null });
        return;
      }
      const u = (await uRes.json()) as { login: string; name?: string; avatar_url?: string };
      res.json({
        connected: true,
        configured,
        callbackUrl,
        user: { login: u.login, name: u.name || u.login, avatarUrl: u.avatar_url || '' },
      });
    } catch {
      res.json({ connected: true, configured, callbackUrl, user: null });
    }
  });

  app.post('/api/auth/github/logout', (req, res) => {
    if (!requireOrigin(req, res)) return;
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteSessionToken(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.get('/api/github/repos', async (req, res) => {
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub account first.' });
      return;
    }
    try {
      const r = await githubFetch(token, '/user/repos?sort=updated&per_page=30');
      const data = await r.json();
      if (!r.ok) {
        res.status(r.status).json({ error: (data as { message?: string }).message || 'Failed to list repositories.' });
        return;
      }
      const repos = (data as Array<{
        id: number;
        name: string;
        full_name: string;
        owner: { login: string };
        default_branch: string;
        private: boolean;
        updated_at: string;
      }>).map((repo) => ({
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        owner: repo.owner.login,
        defaultBranch: repo.default_branch,
        isPrivate: repo.private,
        updatedAt: repo.updated_at,
      }));
      res.json({ repos });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'GitHub request failed' });
    }
  });

  app.get('/api/github/repo-contents', async (req, res) => {
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const target = validateOwnerRepo(req.query['owner'], req.query['repo']);
    if (!target) {
      res.status(400).json({ error: 'Valid owner and repo parameters are required.' });
      return;
    }

    try {
      const [repoResp, branchesResp] = await Promise.all([
        githubFetch(token, `/repos/${target.owner}/${target.repo}`),
        githubFetch(token, `/repos/${target.owner}/${target.repo}/branches?per_page=30`),
      ]);
      if (!repoResp.ok) {
        res.status(repoResp.status).json({ error: 'Repository not found or inaccessible.' });
        return;
      }
      const repoJson = (await repoResp.json()) as { default_branch: string; name: string };
      const branchesJson = branchesResp.ok
        ? ((await branchesResp.json()) as Array<{ name: string }>).map((b) => b.name)
        : [repoJson.default_branch];

      const requestedBranch = validateRef(req.query['branch']) || repoJson.default_branch;
      const treeResp = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/git/trees/${encodeURIComponent(requestedBranch)}?recursive=1`
      );
      if (!treeResp.ok) {
        res.status(treeResp.status).json({ error: `Unable to read branch "${requestedBranch}" tree.` });
        return;
      }
      const treeData = (await treeResp.json()) as {
        tree: Array<{ path: string; type: 'blob' | 'tree'; size?: number; sha: string }>;
      };

      const blobs = (treeData.tree ?? [])
        .filter((item) => item.type === 'blob' && TEXT_CODE_EXT_RE.test(item.path) && (item.size ?? 0) <= 180_000)
        .slice(0, 60);

      const files: Array<{ path: string; language: string; content: string }> = [];
      for (const blob of blobs) {
        const blobRes = await githubFetch(
          token,
          `/repos/${target.owner}/${target.repo}/git/blobs/${encodeURIComponent(blob.sha)}`
        );
        if (!blobRes.ok) continue;
        const blobJson = (await blobRes.json()) as { content?: string; encoding?: string };
        const content =
          blobJson.encoding === 'base64' && blobJson.content
            ? Buffer.from(blobJson.content.replace(/\n/g, ''), 'base64').toString('utf8')
            : blobJson.content ?? '';
        const ext = blob.path.split('.').pop()?.toLowerCase() ?? 'text';
        const langMap: Record<string, string> = {
          html: 'html',
          htm: 'html',
          css: 'css',
          js: 'javascript',
          mjs: 'javascript',
          jsx: 'jsx',
          ts: 'typescript',
          tsx: 'tsx',
          json: 'json',
          py: 'python',
          kt: 'kotlin',
          kts: 'kotlin',
          java: 'java',
          md: 'markdown',
          xml: 'xml',
        };
        files.push({
          path: blob.path,
          language: langMap[ext] ?? ext,
          content,
        });
      }

      res.json({
        projectName: repoJson.name,
        branch: requestedBranch,
        branches: branchesJson,
        files,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Repository import failed.' });
    }
  });

  app.get('/api/github/commits', async (req, res) => {
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const target = validateOwnerRepo(req.query['owner'], req.query['repo']);
    const branch = validateRef(req.query['branch']) || 'main';
    if (!target) {
      res.status(400).json({ error: 'Valid owner and repo are required.' });
      return;
    }
    try {
      const r = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/commits?sha=${encodeURIComponent(branch)}&per_page=15`
      );
      const data = await r.json();
      if (!r.ok) {
        res.status(r.status).json({ error: (data as { message?: string }).message || 'Failed to load commits.' });
        return;
      }
      const commits = (data as Array<{
        sha: string;
        html_url: string;
        commit: { message: string; author: { name: string; date: string } };
      }>).map((c) => ({
        sha: c.sha.slice(0, 7),
        fullSha: c.sha,
        message: c.commit.message.split('\n')[0],
        author: c.commit.author?.name ?? 'Unknown',
        date: c.commit.author?.date ?? '',
        url: c.html_url,
      }));
      res.json({ commits });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to fetch commits' });
    }
  });

  app.post('/api/github/branch', async (req, res) => {
    if (!requireOrigin(req, res)) return;
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const { owner, repo, newBranch, baseBranch } = req.body ?? {};
    const target = validateOwnerRepo(owner, repo);
    const nb = validateRef(newBranch);
    const bb = validateRef(baseBranch) || 'main';
    if (!target || !nb) {
      res.status(400).json({ error: 'Valid repository and branch name are required.' });
      return;
    }

    try {
      const refRes = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/git/ref/heads/${encodeURIComponent(bb)}`
      );
      const refJson = (await refRes.json()) as { object?: { sha: string }; message?: string };
      if (!refRes.ok || !refJson.object?.sha) {
        res.status(400).json({ error: refJson.message || `Base branch "${bb}" not found.` });
        return;
      }

      const createRes = await githubFetch(token, `/repos/${target.owner}/${target.repo}/git/refs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: `refs/heads/${nb}`, sha: refJson.object.sha }),
      });
      const created = (await createRes.json()) as { message?: string };
      if (!createRes.ok) {
        res.status(createRes.status).json({ error: created.message || 'Failed to create branch.' });
        return;
      }
      res.json({ ok: true, branch: nb });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Branch creation failed' });
    }
  });

  app.post('/api/github/commit-push', async (req, res) => {
    if (!requireOrigin(req, res)) return;
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const { owner, repo, branch, message, files } = req.body ?? {};
    const target = validateOwnerRepo(owner, repo);
    const br = validateRef(branch);
    if (!target || !br || typeof message !== 'string' || !message.trim() || !Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'Repository, branch, commit message, and files are required.' });
      return;
    }

    try {
      const refRes = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/git/ref/heads/${encodeURIComponent(br)}`
      );
      const refJson = (await refRes.json()) as { object?: { sha: string }; message?: string };
      if (!refRes.ok || !refJson.object?.sha) {
        res.status(400).json({ error: refJson.message || `Branch "${br}" not found.` });
        return;
      }
      const headCommitSha = refJson.object.sha;

      const commitRes = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/git/commits/${headCommitSha}`
      );
      const commitJson = (await commitRes.json()) as { tree?: { sha: string } };
      const baseTreeSha = commitJson.tree?.sha;
      if (!baseTreeSha) {
        res.status(400).json({ error: 'Could not resolve base tree SHA.' });
        return;
      }

      const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
      for (const f of (files as Array<{ path: string; content: string }>).slice(0, 80)) {
        const cleanPath = String(f.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!cleanPath || cleanPath.includes('..')) continue;
        const blobRes = await githubFetch(token, `/repos/${target.owner}/${target.repo}/git/blobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: String(f.content ?? ''), encoding: 'utf-8' }),
        });
        const blobJson = (await blobRes.json()) as { sha?: string };
        if (blobRes.ok && blobJson.sha) {
          treeEntries.push({ path: cleanPath, mode: '100644', type: 'blob', sha: blobJson.sha });
        }
      }

      const newTreeRes = await githubFetch(token, `/repos/${target.owner}/${target.repo}/git/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
      });
      const newTreeJson = (await newTreeRes.json()) as { sha?: string; message?: string };
      if (!newTreeRes.ok || !newTreeJson.sha) {
        res.status(400).json({ error: newTreeJson.message || 'Failed to create Git tree.' });
        return;
      }

      const newCommitRes = await githubFetch(token, `/repos/${target.owner}/${target.repo}/git/commits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: message.trim().slice(0, 240),
          tree: newTreeJson.sha,
          parents: [headCommitSha],
        }),
      });
      const newCommitJson = (await newCommitRes.json()) as { sha?: string; html_url?: string; message?: string };
      if (!newCommitRes.ok || !newCommitJson.sha) {
        res.status(400).json({ error: newCommitJson.message || 'Failed to create commit.' });
        return;
      }

      const updateRefRes = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/git/refs/heads/${encodeURIComponent(br)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sha: newCommitJson.sha }),
        }
      );
      if (!updateRefRes.ok) {
        res.status(updateRefRes.status).json({ error: 'Failed to advance branch pointer.' });
        return;
      }

      res.json({
        ok: true,
        sha: newCommitJson.sha.slice(0, 7),
        url: newCommitJson.html_url || `https://github.com/${target.owner}/${target.repo}/commit/${newCommitJson.sha}`,
        filesPushed: treeEntries.length,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'GitHub push failed' });
    }
  });

  app.post('/api/github/release', async (req, res) => {
    if (!requireOrigin(req, res)) return;
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const { owner, repo, tagName, title, notes, targetBranch } = req.body ?? {};
    const target = validateOwnerRepo(owner, repo);
    const tag = validateRef(tagName);
    if (!target || !tag || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Repository, valid tag name, and release title are required.' });
      return;
    }

    try {
      const r = await githubFetch(token, `/repos/${target.owner}/${target.repo}/releases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tag_name: tag,
          target_commitish: validateRef(targetBranch) || 'main',
          name: title.trim().slice(0, 120),
          body: typeof notes === 'string' ? notes.slice(0, 4000) : '',
          draft: false,
          prerelease: false,
        }),
      });
      const data = (await r.json()) as { html_url?: string; tag_name?: string; message?: string };
      if (!r.ok) {
        res.status(r.status).json({ error: data.message || 'Release creation failed.' });
        return;
      }
      res.json({ ok: true, tagName: data.tag_name, url: data.html_url });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Release request failed' });
    }
  });

  app.get('/api/github/workflows', async (req, res) => {
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const target = validateOwnerRepo(req.query['owner'], req.query['repo']);
    if (!target) {
      res.status(400).json({ error: 'Valid owner and repo are required.' });
      return;
    }
    try {
      const [runsRes, artifactsRes] = await Promise.all([
        githubFetch(token, `/repos/${target.owner}/${target.repo}/actions/runs?per_page=8`),
        githubFetch(token, `/repos/${target.owner}/${target.repo}/actions/artifacts?per_page=10`),
      ]);
      const runsJson = runsRes.ok ? ((await runsRes.json()) as { workflow_runs?: Array<Record<string, unknown>> }) : { workflow_runs: [] };
      const artJson = artifactsRes.ok ? ((await artifactsRes.json()) as { artifacts?: Array<Record<string, unknown>> }) : { artifacts: [] };

      res.json({
        runs: (runsJson.workflow_runs ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          status: r.status,
          conclusion: r.conclusion,
          branch: r.head_branch,
          createdAt: r.created_at,
          url: r.html_url,
        })),
        artifacts: (artJson.artifacts ?? []).map((a) => ({
          id: a.id,
          name: a.name,
          sizeInBytes: a.size_in_bytes,
          expired: a.expired,
          createdAt: a.created_at,
        })),
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load workflows' });
    }
  });

  app.get('/api/github/artifact-download', async (req, res) => {
    const token = getSessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    if (!token) {
      res.status(401).json({ error: 'GitHub connection required.' });
      return;
    }
    const target = validateOwnerRepo(req.query['owner'], req.query['repo']);
    const artifactId = typeof req.query['artifactId'] === 'string' && /^\d+$/.test(req.query['artifactId']) ? req.query['artifactId'] : null;
    if (!target || !artifactId) {
      res.status(400).json({ error: 'Valid owner, repo, and artifactId are required.' });
      return;
    }
    try {
      const upstream = await githubFetch(
        token,
        `/repos/${target.owner}/${target.repo}/actions/artifacts/${artifactId}/zip`
      );
      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status).json({ error: 'Unable to download artifact archive.' });
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="furquan-artifact-${artifactId}.zip"`);
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Artifact download failed' });
    }
  });
}
