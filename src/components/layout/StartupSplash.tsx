import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Camera, ShieldCheck } from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { optimizePortraitFile } from '../../services/imageUtils';

const BOOT_DURATION_MS = 2600;

export const StartupSplash: React.FC = () => {
  const {
    startupProfile,
    dismissSplash,
    updateStartupProfile,
    addLog,
  } = useOSStore();

  const [progress, setProgress] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [startupProfile.photoUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        dismissSplash();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissSplash]);

  useEffect(() => {
    if (paused) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReduced ? 1000 : BOOT_DURATION_MS;
    const start = performance.now();
    let rafId = 0;
    let closeTimer: number | undefined;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setProgress(pct);
      if (pct < 100) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        closeTimer = window.setTimeout(() => {
          dismissSplash();
        }, 260);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (closeTimer) window.clearTimeout(closeTimer);
    };
  }, [dismissSplash, paused]);

  const handleQuickPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setPaused(false);
      return;
    }
    setUploading(true);
    try {
      const optimized = await optimizePortraitFile(file);
      updateStartupProfile({ photoUrl: optimized });
      addLog('success', 'IDENTITY', 'Updated startup splash portrait locally.');
      setProgress(0);
    } catch (err) {
      addLog('error', 'IDENTITY', err instanceof Error ? err.message : 'Failed to load photo.');
    } finally {
      setUploading(false);
      setPaused(false);
      e.target.value = '';
    }
  };

  const statusStage =
    progress < 35
      ? 'Initializing FURQUAN AI Core'
      : progress < 72
        ? 'Mounting Local & Cloud Vault'
        : progress < 100
          ? 'Spinning Up 10 Specialized Agents'
          : 'FURQUAN AI Online';

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.03 }}
      transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-primary)] px-6 overflow-hidden select-none"
      role="dialog"
      aria-label="FURQUAN AI Startup Screen"
    >
      {/* Subtle Ambient Electric Blue & Cyan Aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(0,240,255,0.16)_0%,rgba(0,136,255,0.1)_36%,rgba(5,5,10,0)_68%)]"
      />

      {/* Top Brand Bar */}
      <div className="absolute top-6 inset-x-6 flex items-center justify-between text-xs text-[#94A3B8]">
        <div className="flex items-center gap-2 font-bold text-[#F8FAFC] tracking-tight">
          <span className="w-6 h-6 rounded-md bg-[#0D1117] border border-[#00F0FF]/45 flex items-center justify-center shadow-[0_0_12px_rgba(0,240,255,0.25)]">
            <span className="w-2 h-2 rounded-full bg-[#00F0FF]" />
          </span>
          <span>FURQUAN AI</span>
        </div>

        <button
          type="button"
          onClick={dismissSplash}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1117]/85 border border-white/[0.1] hover:border-[#00F0FF]/50 text-xs font-medium text-[#CBD5E1] hover:text-[#00F0FF] transition-colors cursor-pointer"
        >
          <span>Enter Workspace</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center Stage: Orbital Portrait Medallion + Custom Greeting */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-md w-full">
        <motion.div
          initial={{ opacity: 0, scale: 0.88 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-52 h-52 sm:w-60 sm:h-60 flex items-center justify-center"
        >
          {/* Outer Rotating Electric Cyan Ring */}
          <motion.svg
            viewBox="0 0 240 240"
            className="absolute inset-0 w-full h-full pointer-events-none"
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 14, ease: 'linear' }}
            fill="none"
          >
            <circle
              cx="120"
              cy="120"
              r="112"
              stroke="#00F0FF"
              strokeWidth="1.75"
              strokeOpacity="0.7"
              strokeDasharray="68 24 18 24"
            />
          </motion.svg>

          {/* Counter-Rotating Electric Blue Ring */}
          <motion.svg
            viewBox="0 0 240 240"
            className="absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] pointer-events-none"
            animate={{ rotate: -360 }}
            transition={{ repeat: Infinity, duration: 19, ease: 'linear' }}
            fill="none"
          >
            <circle
              cx="120"
              cy="120"
              r="108"
              stroke="#0088FF"
              strokeWidth="2"
              strokeOpacity="0.75"
              strokeDasharray="44 36"
            />
          </motion.svg>

          {/* Portrait Container */}
          <div className="relative w-40 h-40 sm:w-48 sm:h-48 rounded-full overflow-hidden border-2 border-[#00F0FF]/65 shadow-[0_0_52px_rgba(0,240,255,0.3)] bg-[#0D1117]">
            {startupProfile.photoUrl && !imgFailed ? (
              <img
                src={startupProfile.photoUrl}
                alt={startupProfile.displayName || 'Furquan Rahi'}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,rgba(0,240,255,0.18),rgba(13,17,23,1))]">
                <span className="text-4xl font-bold text-[#00F0FF] tracking-tight">
                  {(startupProfile.displayName || 'F')[0].toUpperCase()}
                </span>
              </div>
            )}
          </div>

          {/* Quick Change Photo Trigger */}
          <button
            type="button"
            onClick={() => {
              setPaused(true);
              fileInputRef.current?.click();
            }}
            title="Change startup photo"
            className="absolute bottom-3 right-3 w-9 h-9 rounded-full bg-[#0D1117]/95 border border-[#00F0FF]/45 hover:bg-[#00F0FF] text-[#00F0FF] hover:text-[#05050A] flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleQuickPhotoUpload(e)}
            className="hidden"
          />
        </motion.div>

        {/* Custom Greeting & Owner Name */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="mt-7 space-y-1.5"
        >
          <p className="text-xs font-medium tracking-wider text-[#00F0FF]">
            {startupProfile.greetingLine || 'Welcome back'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F8FAFC] text-balance">
            {startupProfile.displayName || 'Furquan Rahi'}
          </h1>
        </motion.div>

        {/* Cyber Boot Progress Bar */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.35, delay: 0.22 }}
          className="mt-7 w-full max-w-xs space-y-2"
        >
          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#00F0FF] via-[#0088FF] to-[#00FF88] transition-transform duration-75"
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#94A3B8]">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00FF88]" />
              <span>{uploading ? 'Optimizing photo...' : statusStage}</span>
            </span>
            <span className="text-[#00F0FF]">{progress}%</span>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
};
