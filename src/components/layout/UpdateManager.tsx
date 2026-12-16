import React, { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';

const RELEASES_API = 'https://api.github.com/repos/furqanrahi97-eng/furquan-ai-apk/releases/latest';
const ALL_RELEASES_URL = 'https://github.com/furqanrahi97-eng/furquan-ai-apk/releases';
const CURRENT_VERSION = '2.5.0';

type ReleaseAsset = {
  name: string;
  browser_download_url: string;
  size: number;
};

type GithubRelease = {
  tag_name: string;
  name: string;
  html_url: string;
  published_at: string;
  body: string;
  assets: ReleaseAsset[];
};

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Unknown size';
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(0)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const UpdateManager: React.FC = () => {
  const [release, setRelease] = useState<GithubRelease | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastChecked, setLastChecked] = useState('');

  const checkLatest = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(response.status === 404 ? 'No published release found yet.' : `GitHub returned HTTP ${response.status}.`);
      }
      const data = (await response.json()) as GithubRelease;
      setRelease(data);
      setLastChecked(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check GitHub Releases.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkLatest();
  }, [checkLatest]);

  const apk = release?.assets
    ?.filter((asset) => asset.name.toLowerCase().endsWith('.apk'))
    .sort((a, b) => Number(b.name.toLowerCase().includes('-release.apk')) - Number(a.name.toLowerCase().includes('-release.apk')))[0];
  const isDebugBuild = Boolean(apk?.name.toLowerCase().includes('-debug'));
  const hasRelease = Boolean(release);
  const isSameVersion = release?.tag_name.replace(/^v/, '') === CURRENT_VERSION;

  return (
    <section className="p-4 rounded-xl bg-[#05050A]/80 border border-[#00F0FF]/20 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <Download className="w-4 h-4 text-[#00F0FF]" />
          <span>App Updates</span>
        </div>
        <span className="text-[10px] font-mono text-[#94A3B8]">Installed v{CURRENT_VERSION}</span>
      </div>

      <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#F8FAFC]">{loading ? 'Checking GitHub Releases…' : hasRelease ? (isSameVersion ? 'Latest published build' : 'Latest version available') : 'Release status'}</span>
          {release && <span className="text-[10px] font-mono text-[#00FF88]">{release.tag_name}</span>}
        </div>
        {release && (
          <>
            <p className="text-[11px] text-[#94A3B8]">{release.name || release.tag_name} · {release.published_at ? new Date(release.published_at).toLocaleDateString() : 'Date unavailable'}</p>
            {apk ? (
              <p className="text-[11px] text-[#CBD5E1]">APK: {apk.name} · {formatBytes(apk.size)}</p>
            ) : (
              <p className="text-[11px] text-[#FFB800]">No APK asset is attached to the latest release yet. A release APK must be built and uploaded first.</p>
            )}
            {release.body && <p className="text-[11px] text-[#94A3B8] whitespace-pre-wrap line-clamp-4">{release.body.slice(0, 700)}</p>}
          </>
        )}
        {error && <p className="text-[11px] text-[#FFB800]">{error}</p>}
      </div>

      {apk && /^https:\/\//i.test(apk.browser_download_url) && (
        <>
          <a
            href={apk.browser_download_url}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-bold"
          >
            <Download className="w-4 h-4" /> Download APK
          </a>
          {isDebugBuild && (
            <p className="text-[10px] text-[#FFB800] leading-relaxed">This is a debug-signed APK. It can be installed as a fresh install, but updating an existing installation may fail unless the same signing key is used for every build. Configure a persistent release keystore for reliable in-place updates.</p>
          )}
          {!isDebugBuild && <p className="flex items-center gap-1.5 text-[10px] text-[#00FF88]"><ShieldCheck className="w-3.5 h-3.5" /> Release APK asset found.</p>}
        </>
      )}

      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => void checkLatest()} disabled={loading} className="inline-flex items-center gap-1.5 text-[11px] text-[#00F0FF] disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Check for updates
        </button>
        <a href={ALL_RELEASES_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8]">
          All versions <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      {lastChecked && <p className="text-[10px] text-[#64748B]">Last checked: {lastChecked}</p>}
    </section>
  );
};
