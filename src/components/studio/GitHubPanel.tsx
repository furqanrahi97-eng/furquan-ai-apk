import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommit,
  LogOut,
  PackageCheck,
  RefreshCw,
  Rocket,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { DevFile } from '../../types/os';

interface GitHubPanelProps {
  open: boolean;
  onClose: () => void;
  files: DevFile[];
  projectName: string;
  onImportProject: (files: DevFile[], repoName: string) => void;
  onExportZip: () => void;
  onLog: (level: 'info' | 'success' | 'warn' | 'error' | 'agent', source: string, msg: string) => void;
}

export const GitHubPanel: React.FC<GitHubPanelProps> = ({
  open,
  onClose,
  files,
  projectName,
  onImportProject,
  onExportZip,
  onLog,
}) => {
  const [status, setStatus] = useState<{
    connected: boolean;
    configured: boolean;
    callbackUrl: string;
    user: { login: string; name: string; avatarUrl: string } | null;
  } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repos, setRepos] = useState<
    Array<{ id: number; name: string; fullName: string; owner: string; defaultBranch: string; isPrivate: boolean }>
  >([]);
  const [selectedRepoFull, setSelectedRepoFull] = useState('');
  const [branch, setBranch] = useState('main');
  const [branches, setBranches] = useState<string[]>(['main']);
  const [commits, setCommits] = useState<
    Array<{ sha: string; message: string; author: string; date: string; url: string }>
  >([]);
  const [workflows, setWorkflows] = useState<
    Array<{ id: number; name: string; status: string; conclusion: string | null; branch: string; url: string }>
  >([]);
  const [artifacts, setArtifacts] = useState<
    Array<{ id: number; name: string; sizeInBytes: number; expired: boolean }>
  >([]);

  const [newBranchName, setNewBranchName] = useState('');
  const [commitMessage, setCommitMessage] = useState('Update files from FURQUAN AI Coding Studio');
  const [confirmPush, setConfirmPush] = useState(false);
  const [releaseTag, setReleaseTag] = useState('v1.0.0');
  const [releaseTitle, setReleaseTitle] = useState(`${projectName} Release`);
  const [releaseNotes, setReleaseNotes] = useState('Published via FURQUAN AI Coding Studio.');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const loadStatusAndRepos = useCallback(async () => {
    try {
      const st = await apiClient.githubStatus();
      setStatus(st);
      if (st.connected) {
        const res = await apiClient.githubRepos();
        setRepos(res.repos);
        if (!selectedRepoFull && res.repos.length > 0) {
          setSelectedRepoFull(res.repos[0].fullName);
          setBranch(res.repos[0].defaultBranch);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check GitHub status.');
    }
  }, [selectedRepoFull]);

  useEffect(() => {
    if (open) {
      void loadStatusAndRepos();
    }
  }, [open, loadStatusAndRepos]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        onLog('success', 'GITHUB', 'GitHub OAuth session connected securely.');
        void loadStatusAndRepos();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        popupRef.current = null;
        setConnecting(false);
        setError(event.data.error || 'GitHub authorization cancelled.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
  }, [loadStatusAndRepos, onLog]);

  if (!open) return null;

  const [selOwner, selRepo] = selectedRepoFull.split('/');

  const handleConnect = async () => {
    setError(null);
    setConnecting(true);
    try {
      const { url } = await apiClient.githubAuthUrl();
      const win = window.open(url, 'github_oauth_popup', 'width=640,height=720');
      if (!win) {
        setConnecting(false);
        setError('Popups were blocked by your browser. Please allow popups for this site.');
        return;
      }
      popupRef.current = win;
      pollRef.current = window.setInterval(() => {
        if (win.closed) {
          if (pollRef.current !== null) window.clearInterval(pollRef.current);
          popupRef.current = null;
          setConnecting(false);
          void loadStatusAndRepos();
        }
      }, 600);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'Unable to start GitHub OAuth');
    }
  };

  const handleLoadRepoDetails = async (importIntoEditor = false) => {
    if (!selOwner || !selRepo) return;
    setBusyAction(importIntoEditor ? 'Importing repository...' : 'Refreshing repository...');
    setError(null);
    try {
      const data = await apiClient.githubImportRepo(selOwner, selRepo, branch);
      setBranches(data.branches.length > 0 ? data.branches : [data.branch]);
      setBranch(data.branch);
      const [cRes, wRes] = await Promise.all([
        apiClient.githubCommits(selOwner, selRepo, data.branch),
        apiClient.githubWorkflows(selOwner, selRepo),
      ]);
      setCommits(cRes.commits);
      setWorkflows(wRes.runs);
      setArtifacts(wRes.artifacts);
      if (importIntoEditor) {
        onImportProject(data.files, `${selOwner}/${selRepo}`);
        onLog('success', 'GITHUB', `Imported ${data.files.length} files from ${selOwner}/${selRepo}@${data.branch}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Repository sync failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateBranch = async () => {
    if (!selOwner || !selRepo || !newBranchName.trim()) return;
    setBusyAction('Creating branch...');
    setError(null);
    try {
      const res = await apiClient.githubCreateBranch({
        owner: selOwner,
        repo: selRepo,
        newBranch: newBranchName.trim(),
        baseBranch: branch,
      });
      setBranches((prev) => Array.from(new Set([...prev, res.branch])));
      setBranch(res.branch);
      setNewBranchName('');
      onLog('success', 'GITHUB', `Created branch "${res.branch}" on ${selOwner}/${selRepo}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Branch creation failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePush = async () => {
    if (!selOwner || !selRepo || !confirmPush || !commitMessage.trim()) return;
    setBusyAction('Committing & pushing...');
    setError(null);
    try {
      const res = await apiClient.githubCommitPush({
        owner: selOwner,
        repo: selRepo,
        branch,
        message: commitMessage.trim(),
        files,
      });
      setConfirmPush(false);
      onLog('success', 'GITHUB', `Pushed ${res.filesPushed} file(s) to ${selOwner}/${selRepo}@${branch} (${res.sha}).`);
      void handleLoadRepoDetails(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Push failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRelease = async () => {
    if (!selOwner || !selRepo || !releaseTag.trim() || !releaseTitle.trim()) return;
    setBusyAction('Publishing release...');
    setError(null);
    try {
      const res = await apiClient.githubCreateRelease({
        owner: selOwner,
        repo: selRepo,
        tagName: releaseTag.trim(),
        title: releaseTitle.trim(),
        notes: releaseNotes,
        targetBranch: branch,
      });
      onLog('success', 'GITHUB', `Created GitHub Release ${res.tagName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Release creation failed');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] rounded-2xl cyber-glass flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FolderGit2 className="w-4 h-4 text-[#00F0FF]" />
            <h3 className="text-sm font-semibold text-[#F8FAFC]">
              GitHub OAuth Integration &amp; CI Release Manager
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-[#94A3B8] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* OAuth Status Banner */}
          <div className="p-4 rounded-xl bg-[#05050A] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            {status?.connected && status.user ? (
              <div className="flex items-center gap-3">
                {status.user.avatarUrl && (
                  <img
                    src={status.user.avatarUrl}
                    alt={status.user.login}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full border border-[#00FF88]/40"
                  />
                )}
                <div>
                  <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#00FF88]" />
                    <span>Connected as @{status.user.login}</span>
                  </div>
                  <div className="text-[11px] text-[#94A3B8]">
                    OAuth token kept strictly server-side in HttpOnly session storage.
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <div className="text-xs font-semibold text-[#F8FAFC]">Connect GitHub via OAuth 2.0</div>
                <div className="text-[11px] text-[#94A3B8] mt-0.5">
                  Import repositories, browse commits, create branches, push edits, and download CI APK artifacts.
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportZip}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-[#F8FAFC] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
                <span>Download ZIP</span>
              </button>

              {status?.connected ? (
                <button
                  type="button"
                  onClick={() => void apiClient.githubLogout().then(() => void loadStatusAndRepos())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF2A5F]/15 border border-[#FF2A5F]/40 text-[#FDA4AF] text-xs font-semibold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleConnect()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00F0FF] disabled:opacity-50 text-[#05050A] text-xs font-semibold cursor-pointer"
                >
                  <FolderGit2 className="w-3.5 h-3.5" />
                  <span>{connecting ? 'Authorizing...' : 'Connect GitHub'}</span>
                </button>
              )}
            </div>
          </div>

          {!status?.configured && (
            <div className="p-3.5 rounded-xl bg-[#FFB800]/10 border border-[#FFB800]/35 text-xs text-[#FDE68A] space-y-1.5">
              <div className="font-semibold">GitHub OAuth Setup Required in AI Studio Secrets</div>
              <p className="text-[11px] leading-relaxed">
                Create an OAuth App in GitHub Developer Settings with Callback URL{' '}
                <code className="text-[#00F0FF] font-mono">{status?.callbackUrl || `${window.location.origin}/auth/callback`}</code>{' '}
                and save <code className="font-mono">GITHUB_CLIENT_ID</code> and{' '}
                <code className="font-mono">GITHUB_CLIENT_SECRET</code> in Settings → Secrets.
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-[#FF2A5F]/12 border border-[#FF2A5F]/40 text-xs text-[#FDA4AF]">
              {error}
            </div>
          )}

          {status?.connected && (
            <div className="space-y-4">
              {/* Repository & Branch Selector */}
              <div className="p-4 rounded-xl bg-[#05050A] border border-white/[0.08] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={selectedRepoFull}
                    onChange={(e) => {
                      const full = e.target.value;
                      setSelectedRepoFull(full);
                      const found = repos.find((r) => r.fullName === full);
                      if (found) setBranch(found.defaultBranch);
                    }}
                    className="sm:col-span-2 bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-[#F8FAFC]"
                  >
                    {repos.map((r) => (
                      <option key={r.id} value={r.fullName}>
                        {r.fullName} {r.isPrivate ? '(private)' : ''}
                      </option>
                    ))}
                  </select>

                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-[#00F0FF]"
                  >
                    {branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleLoadRepoDetails(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Import Repo into Editor</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleLoadRepoDetails(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.1] text-xs text-[#CBD5E1] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Load Commits &amp; CI Runs</span>
                  </button>
                  <div className="flex items-center gap-1 ml-auto">
                    <input
                      type="text"
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="feature/new-branch"
                      className="w-36 bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC]"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || !newBranchName.trim()}
                      onClick={() => void handleCreateBranch()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0088FF]/20 border border-[#0088FF]/40 text-xs text-[#93C5FD] cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>Branch</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Commit & Push with Confirmation */}
              <div className="p-4 rounded-xl bg-[#05050A] border border-white/[0.08] space-y-2.5">
                <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <UploadCloud className="w-4 h-4 text-[#00FF88]" />
                  <span>Commit &amp; Push {files.length} Workspace File(s) to {branch}</span>
                </div>
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  placeholder="Commit message..."
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-[#F8FAFC]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmPush}
                      onChange={(e) => setConfirmPush(e.target.checked)}
                    />
                    <span>I confirm pushing changes to remote branch {branch}</span>
                  </label>
                  <button
                    type="button"
                    disabled={!confirmPush || Boolean(busyAction)}
                    onClick={() => void handlePush()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#00FF88] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    Commit &amp; Push
                  </button>
                </div>
              </div>

              {/* Commits & CI APK Artifacts */}
              {(commits.length > 0 || artifacts.length > 0 || workflows.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#05050A] border border-white/[0.08] space-y-2">
                    <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                      <GitCommit className="w-3.5 h-3.5 text-[#00F0FF]" />
                      <span>Recent Commits</span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {commits.map((c) => (
                        <a
                          key={c.sha}
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block p-2 rounded-lg bg-[#0D1117] hover:bg-white/[0.05] text-[11px]"
                        >
                          <div className="flex items-center justify-between text-[#00F0FF] font-mono">
                            <span>{c.sha}</span>
                            <span className="text-[#64748B]">{c.author}</span>
                          </div>
                          <div className="text-[#CBD5E1] truncate mt-0.5">{c.message}</div>
                        </a>
                      ))}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#05050A] border border-white/[0.08] space-y-2">
                    <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                      <PackageCheck className="w-3.5 h-3.5 text-[#00FF88]" />
                      <span>CI Workflows &amp; APK Artifacts</span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {artifacts.map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#0D1117] text-[11px]">
                          <span className="font-mono text-[#00FF88] truncate">{a.name}</span>
                          {!a.expired && selOwner && selRepo && (
                            <a
                              href={apiClient.githubArtifactUrl(selOwner, selRepo, a.id)}
                              className="px-2 py-1 rounded bg-[#00FF88]/15 text-[#00FF88] font-semibold shrink-0"
                            >
                              Download
                            </a>
                          )}
                        </div>
                      ))}
                      {workflows.map((w) => (
                        <a
                          key={w.id}
                          href={w.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between p-2 rounded-lg bg-[#0D1117] text-[11px] text-[#CBD5E1]"
                        >
                          <span className="truncate">{w.name} ({w.branch})</span>
                          <span className="font-mono text-[#00F0FF] flex items-center gap-1 shrink-0">
                            {w.conclusion || w.status}
                            <ExternalLink className="w-3 h-3" />
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Create Release */}
              <div className="p-4 rounded-xl bg-[#05050A] border border-white/[0.08] space-y-2.5">
                <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Rocket className="w-4 h-4 text-[#00F0FF]" />
                  <span>Create GitHub Release</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={releaseTag}
                    onChange={(e) => setReleaseTag(e.target.value)}
                    placeholder="v1.0.0"
                    className="bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs font-mono text-[#00F0FF]"
                  />
                  <input
                    type="text"
                    value={releaseTitle}
                    onChange={(e) => setReleaseTitle(e.target.value)}
                    placeholder="Release title"
                    className="sm:col-span-2 bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={releaseNotes}
                    onChange={(e) => setReleaseNotes(e.target.value)}
                    placeholder="Release notes..."
                    className="flex-1 bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleRelease()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    Publish Release
                  </button>
                </div>
              </div>
            </div>
          )}

          {busyAction && (
            <div className="text-xs font-mono text-[#00F0FF]">{busyAction}</div>
          )}
        </div>
      </div>
    </div>
  );
};
