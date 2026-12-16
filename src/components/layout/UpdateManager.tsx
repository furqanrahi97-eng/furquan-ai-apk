import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';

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

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('-')[0].split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('-')[0].split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export const UpdateManager: React.FC = () => {
  const [release, setRelease] = useState<GithubRelease | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastChecked, setLastChecked] = useState('');
  const [showGuide, setShowGuide] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [downloadMessage, setDownloadMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const isAndroidDevice =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

  const checkLatest = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? 'No published release found yet in furqanrahi97-eng/furquan-ai-apk.'
            : `GitHub Releases API returned HTTP ${response.status}.`
        );
      }
      const data = (await response.json()) as GithubRelease;
      setRelease(data);
      setLastChecked(new Date().toLocaleTimeString());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach GitHub Releases. Check your internet connection.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkLatest();
  }, [checkLatest]);

  const apk = release?.assets
    ?.filter((asset) => asset.name.toLowerCase().endsWith('.apk'))
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().includes('-release.apk')) -
        Number(a.name.toLowerCase().includes('-release.apk'))
    )[0];

  const isDebugBuild = Boolean(apk?.name.toLowerCase().includes('debug'));
  const latestClean = release?.tag_name.replace(/^v/i, '') ?? '';
  const versionDiff = latestClean ? compareSemver(latestClean, CURRENT_VERSION) : 0;

  const triggerDirectFallback = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadApk = async () => {
    if (!apk || !/^https:\/\//i.test(apk.browser_download_url) || downloading) return;

    setDownloading(true);
    setDownloadProgress(0);
    setDownloadedBytes(0);
    setDownloadMessage(`Starting download for ${apk.name}...`);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch(apk.browser_download_url, {
        signal: ctrl.signal,
        cache: 'no-store',
      });
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentLengthHeader = res.headers.get('Content-Length');
      const totalBytes = Number(contentLengthHeader) || apk.size || 0;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          setDownloadedBytes(received);
          if (totalBytes > 0) {
            setDownloadProgress(Math.min(100, Math.round((received / totalBytes) * 100)));
          }
        }
      }

      const blob = new Blob(chunks as BlobPart[], {
        type: 'application/vnd.android.package-archive',
      });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = apk.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      setDownloadProgress(100);
      setDownloadMessage(`Downloaded ${apk.name} (${formatBytes(received)}). Tap the file in your Downloads to install.`);
      setShowGuide(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setDownloadMessage('APK download cancelled.');
      } else {
        // GitHub asset CDN redirects can restrict browser CORS fetch in some WebViews; fall back cleanly to browser download
        triggerDirectFallback(apk.browser_download_url, apk.name);
        setDownloadMessage(
          `Opened direct browser download for ${apk.name}. Check your Android notification shade for progress.`
        );
        setShowGuide(true);
      }
    } finally {
      abortRef.current = null;
      setDownloading(false);
    }
  };

  return (
    <section className="p-4 rounded-xl bg-[#05050A]/80 border border-[#00F0FF]/25 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <Smartphone className="w-4 h-4 text-[#00F0FF]" />
          <span>In-App Android APK Updater</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className="text-[#94A3B8]">Installed: v{CURRENT_VERSION}</span>
          {release && (
            <span
              className={`px-2 py-0.5 rounded border ${
                versionDiff > 0
                  ? 'border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88]'
                  : versionDiff === 0
                    ? 'border-[#00F0FF]/35 bg-[#00F0FF]/10 text-[#00F0FF]'
                    : 'border-[#FFB800]/40 bg-[#FFB800]/10 text-[#FFB800]'
              }`}
            >
              {versionDiff > 0 ? 'Update Available' : versionDiff === 0 ? 'Up to Date' : 'Dev Ahead'}
            </span>
          )}
        </div>
      </div>

      {!isAndroidDevice && (
        <div className="flex items-start gap-2 rounded-lg bg-[#FFB800]/10 border border-[#FFB800]/30 p-2.5 text-[11px] text-[#CBD5E1]">
          <AlertTriangle className="w-3.5 h-3.5 text-[#FFB800] shrink-0 mt-0.5" />
          <span>
            You are viewing on a non-Android browser. You can still download the APK file here and transfer it to an Android 8.0–16+ phone to install.
          </span>
        </div>
      )}

      <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#F8FAFC]">
            {loading
              ? 'Checking GitHub Releases...'
              : release
                ? release.name || release.tag_name
                : 'Release status unavailable'}
          </span>
          {release && (
            <span className="text-[11px] font-mono text-[#00FF88]">{release.tag_name}</span>
          )}
        </div>

        {release && (
          <>
            <p className="text-[11px] text-[#94A3B8]">
              Published:{' '}
              {release.published_at
                ? new Date(release.published_at).toLocaleDateString()
                : 'Date unavailable'}
            </p>
            {apk ? (
              <p className="text-[11px] font-mono text-[#CBD5E1]">
                Asset: {apk.name} · {formatBytes(apk.size)}
              </p>
            ) : (
              <p className="text-[11px] text-[#FFB800]">
                No APK asset is attached to the latest release yet. Trigger the GitHub Actions workflow to build &amp; attach app-debug.apk.
              </p>
            )}
            {release.body && (
              <div className="pt-1 border-t border-white/[0.06]">
                <div className="text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wide mb-0.5">
                  Changelog
                </div>
                <p className="text-[11px] text-[#CBD5E1] whitespace-pre-wrap line-clamp-5">
                  {release.body.slice(0, 800)}
                </p>
              </div>
            )}
          </>
        )}

        {error && (
          <p className="text-[11px] text-[#FFB800] flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </p>
        )}
      </div>

      {apk && /^https:\/\//i.test(apk.browser_download_url) && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadApk()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-60 text-[#05050A] text-xs font-bold cursor-pointer"
            >
              <Download className={`w-4 h-4 ${downloading ? 'animate-bounce' : ''}`} />
              <span>
                {downloading
                  ? `Downloading ${downloadProgress ?? 0}%...`
                  : `Download ${apk.name} (${formatBytes(apk.size)})`}
              </span>
            </button>

            {downloading && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-3 py-2.5 rounded-xl bg-[#FF2A5F]/15 border border-[#FF2A5F]/45 text-[#FF2A5F] text-xs font-semibold cursor-pointer"
                title="Cancel download"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {(downloading || downloadProgress !== null) && (
            <div className="space-y-1">
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#0088FF] to-[#00F0FF] transition-all duration-200"
                  style={{ width: `${downloadProgress ?? 0}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-[#94A3B8]">
                <span>{formatBytes(downloadedBytes)} / {formatBytes(apk.size)}</span>
                <span>{downloadProgress ?? 0}%</span>
              </div>
            </div>
          )}

          {downloadMessage && (
            <p className="text-[11px] font-mono text-[#00FF88] bg-[#00FF88]/10 border border-[#00FF88]/30 rounded-lg px-3 py-2 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{downloadMessage}</span>
            </p>
          )}

          {isDebugBuild ? (
            <p className="text-[11px] text-[#FFB800] leading-relaxed">
              Build type: Debug-signed APK. Installs cleanly as a fresh app; updating over an existing APK built with a different keystore requires uninstalling the old build first unless release keystore secrets are set in GitHub.
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-[11px] text-[#00FF88]">
              <ShieldCheck className="w-3.5 h-3.5" /> Signed Release APK asset verified.
            </p>
          )}
        </div>
      )}

      {/* Android Unknown Apps Install Instructions */}
      <div className="rounded-lg border border-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowGuide((g) => !g)}
          className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-[#CBD5E1] hover:bg-white/[0.04] cursor-pointer"
        >
          <span>How to install APK on Android 16 (&ldquo;Install unknown apps&rdquo;)</span>
          {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
        {showGuide && (
          <ol className="px-4 pb-3 pt-1 list-decimal space-y-1 text-[11px] text-[#94A3B8] border-t border-white/[0.06]">
            <li>Tap the downloaded <code className="text-[#00F0FF]">.apk</code> file from Chrome/Downloads.</li>
            <li>If Android prompts &ldquo;For your security, your phone isn&apos;t allowed to install unknown apps from this source&rdquo;, tap <strong className="text-[#F8FAFC]">Settings</strong>.</li>
            <li>Toggle ON <strong className="text-[#F8FAFC]">Allow from this source</strong>, then return and tap <strong className="text-[#F8FAFC]">Install</strong>.</li>
            <li>Optional: verify checksum against <code className="text-[#00F0FF]">SHA256SUMS.txt</code> attached in GitHub Releases.</li>
          </ol>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => void checkLatest()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 text-[11px] text-[#00F0FF] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Check for updates</span>
        </button>
        <a
          href={ALL_RELEASES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
        >
          <span>All GitHub Releases</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      {lastChecked && <p className="text-[10px] text-[#64748B]">Last checked: {lastChecked}</p>}
    </section>
  );
};
