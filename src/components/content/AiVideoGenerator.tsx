import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Coins,
  Database,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { admobService } from '../../services/admobService';
import { useOSStore } from '../../store/useOSStore';
import type {
  CustomVideoLabOverview,
  VideoAspectRatio,
  VideoGenMode,
  VideoJobItem,
  VideoProviderCapability,
  VideoProviderId,
} from '../../types/os';

const SPACE_OVERRIDE_STORAGE_KEY = 'furquan_video_space_overrides_v1';

interface AiVideoGeneratorProps {
  onSendToTimeline: (job: VideoJobItem) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadSavedOverrides(): { ltx: string; wan: string } {
  try {
    const raw = window.localStorage.getItem(SPACE_OVERRIDE_STORAGE_KEY);
    if (!raw) return { ltx: '', wan: '' };
    const parsed = JSON.parse(raw) as Partial<{ ltx: string; wan: string }>;
    return {
      ltx: typeof parsed.ltx === 'string' ? parsed.ltx : '',
      wan: typeof parsed.wan === 'string' ? parsed.wan : '',
    };
  } catch {
    return { ltx: '', wan: '' };
  }
}

export const AiVideoGenerator: React.FC<AiVideoGeneratorProps> = ({ onSendToTimeline }) => {
  const {
    videoJobs,
    saveVideoJob,
    deleteVideoJob,
    addLog,
    setSubAgent,
    addWorkspaceFiles,
    consumeFeatureCredit,
    creditStatus,
    setCreditsModalOpen,
    monetizationConfig,
    adUnits,
  } = useOSStore();

  const [savedOverrides, setSavedOverrides] = useState<{ ltx: string; wan: string }>(() => loadSavedOverrides());
  const [spaceInput, setSpaceInput] = useState('');
  const [showSpaceOverride, setShowSpaceOverride] = useState(false);

  const [providers, setProviders] = useState<VideoProviderCapability[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [selectedProvider, setSelectedProvider] = useState<VideoProviderId>('ltx');
  const [mode, setMode] = useState<VideoGenMode>('t2v');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [durationSec, setDurationSec] = useState<number>(2);
  const [resolution, setResolution] = useState<string>('512p');

  const [refImageFile, setRefImageFile] = useState<File | null>(null);
  const [refImagePreview, setRefImagePreview] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<VideoJobItem | null>(null);
  const [serverJobs, setServerJobs] = useState<VideoJobItem[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Custom FURQUAN Video Model Preparation Lab
  const [labOpen, setLabOpen] = useState(false);
  const [labData, setLabData] = useState<CustomVideoLabOverview | null>(null);
  const [labLoading, setLabLoading] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [dsName, setDsName] = useState('');
  const [dsDesc, setDsDesc] = useState('');
  const [dsPreset, setDsPreset] = useState('ltx-512');
  const [dsClips, setDsClips] = useState(24);
  const [modelName, setModelName] = useState('FURQUAN-Video-v1-LoRA');
  const [modelBase, setModelBase] = useState('LTX-Video-DiT');
  const [loraRank, setLoraRank] = useState(16);
  const [trainSteps, setTrainSteps] = useState(1500);

  const recordedCompletionIds = useRef<Set<string>>(new Set());

  const activeCap = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? null,
    [providers, selectedProvider]
  );

  const loadProviders = useCallback(
    async (opts?: { ltx?: string; wan?: string; refresh?: boolean }) => {
      setLoadingProviders(true);
      setProviderError(null);
      try {
        const res = await apiClient.getVideoProviders({
          ltxSpace: opts?.ltx ?? savedOverrides.ltx,
          wanSpace: opts?.wan ?? savedOverrides.wan,
          refresh: opts?.refresh,
        });
        setProviders(res.providers);
      } catch (err) {
        setProviderError(err instanceof Error ? err.message : 'Unable to reach video engine.');
      } finally {
        setLoadingProviders(false);
      }
    },
    [savedOverrides.ltx, savedOverrides.wan]
  );

  const refreshHistory = useCallback(async () => {
    try {
      const jobs = await apiClient.listVideoJobs();
      setServerJobs(jobs);
      for (const j of jobs) {
        if (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled') {
          void saveVideoJob(j);
        }
      }
    } catch {
      // Backend might be warming up; keep local vault history
    }
  }, [saveVideoJob]);

  useEffect(() => {
    void loadProviders();
    void refreshHistory();
  }, [loadProviders, refreshHistory]);

  // Synchronize space override input when switching provider
  useEffect(() => {
    setSpaceInput(savedOverrides[selectedProvider] || '');
  }, [selectedProvider, savedOverrides]);

  // Adapt mode, aspect ratio, duration, resolution cleanly to active model's verified capabilities
  useEffect(() => {
    if (!activeCap) return;
    if (mode === 't2v' && !activeCap.text_to_video && activeCap.image_to_video) {
      setMode('i2v');
    } else if (mode === 'i2v' && !activeCap.image_to_video && activeCap.text_to_video) {
      setMode('t2v');
    }
    if (
      activeCap.supported_aspect_ratios.length > 0 &&
      !activeCap.supported_aspect_ratios.includes(aspectRatio)
    ) {
      setAspectRatio(activeCap.supported_aspect_ratios[0]);
    }
    if (activeCap.supported_durations.length > 0 && !activeCap.supported_durations.includes(durationSec)) {
      setDurationSec(activeCap.supported_durations[0]);
    }
    if (activeCap.supported_resolutions.length > 0 && !activeCap.supported_resolutions.includes(resolution)) {
      setResolution(activeCap.supported_resolutions[0]);
    }
  }, [activeCap, mode, aspectRatio, durationSec, resolution]);

  // Clean up object URL for reference image preview
  useEffect(() => {
    return () => {
      if (refImagePreview) URL.revokeObjectURL(refImagePreview);
    };
  }, [refImagePreview]);

  // Poll active running/queued job
  useEffect(() => {
    if (!activeJob || (activeJob.status !== 'queued' && activeJob.status !== 'running')) {
      return;
    }

    admobService.setAiBusy(true);
    const startTime = activeJob.created_at || Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    }, 1000);

    const poller = window.setInterval(async () => {
      try {
        const updated = await apiClient.getVideoJobStatus(activeJob.job_id);
        setActiveJob(updated);
        setServerJobs((prev) => [updated, ...prev.filter((j) => j.job_id !== updated.job_id)]);

        if (updated.status === 'completed' || updated.status === 'failed' || updated.status === 'cancelled') {
          void saveVideoJob(updated);
          if (updated.status === 'completed' && !recordedCompletionIds.current.has(updated.job_id)) {
            recordedCompletionIds.current.add(updated.job_id);
            setSubAgent('content_creator', 'done', `Generated MP4 via ${updated.provider.toUpperCase()}`);
            addLog(
              'success',
              'AI_VIDEO',
              `Real MP4 ready (${updated.provider.toUpperCase()} · ${formatBytes(updated.file_size_bytes)}).`
            );
            addWorkspaceFiles([
              {
                id: `wf_aivid_${updated.job_id}`,
                name: `furquan-${updated.job_id}.mp4`,
                size: updated.file_size_bytes || 0,
                mimeType: 'video/mp4',
                kind: 'video',
                folderPath: 'AI Video Generations',
                objectUrl: apiClient.getVideoDownloadUrl(updated.job_id, false),
                durationSec: updated.duration_sec,
                source: 'generated',
                modifiedAt: Date.now(),
              },
            ]);
            void admobService.maybeShowPostTaskInterstitial('video', monetizationConfig, adUnits);
          } else if (updated.status === 'failed') {
            setSubAgent('content_creator', 'error', updated.error_message || 'Generation failed');
            addLog('error', 'AI_VIDEO', updated.error_message || 'Video generation failed.');
          }
        }
      } catch {
        // Keep polling transiently
      }
    }, 2000);

    return () => {
      admobService.setAiBusy(false);
      window.clearInterval(timer);
      window.clearInterval(poller);
    };
  }, [activeJob, saveVideoJob, addLog, setSubAgent, addWorkspaceFiles, monetizationConfig, adUnits]);

  const handleSelectImage = (file: File | null) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setSubmitError('Unsupported reference image format. Upload PNG, JPG, or WEBP (<= 10 MB).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setSubmitError('Reference image exceeds 10 MB limit.');
      return;
    }
    if (refImagePreview) URL.revokeObjectURL(refImagePreview);
    setSubmitError(null);
    setRefImageFile(file);
    setRefImagePreview(URL.createObjectURL(file));
  };

  const clearReferenceImage = () => {
    if (refImagePreview) URL.revokeObjectURL(refImagePreview);
    setRefImageFile(null);
    setRefImagePreview(null);
  };

  const handleApplySpaceOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = spaceInput.trim();
    const next = { ...savedOverrides, [selectedProvider]: cleaned };
    setSavedOverrides(next);
    try {
      window.localStorage.setItem(SPACE_OVERRIDE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
    await loadProviders({ ltx: next.ltx, wan: next.wan, refresh: true });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || submitting) return;
    if (mode === 'i2v' && !refImageFile) {
      setSubmitError('Please upload a reference image for Image-to-Video mode.');
      return;
    }

    const hasCredit = await consumeFeatureCredit('video_gen', 2);
    if (!hasCredit) {
      setSubmitError('Daily free credits used up (Video costs 2 credits). Watch a Rewarded Ad in Credits to continue.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setElapsedSec(0);
    setSubAgent('content_creator', 'working', `Generating video (${selectedProvider.toUpperCase()})`);
    addLog('agent', 'AI_VIDEO', `Submitting ${mode.toUpperCase()} prompt to ${activeCap?.active_space_id ?? selectedProvider}`);

    try {
      const job = await apiClient.generateAiVideo({
        provider: selectedProvider,
        mode,
        prompt: prompt.trim(),
        negative_prompt: negativePrompt.trim(),
        aspect_ratio: aspectRatio,
        duration_sec: durationSec,
        resolution,
        space_id: savedOverrides[selectedProvider]?.trim() || undefined,
        image: refImageFile,
      });
      setActiveJob(job);
      setServerJobs((prev) => [job, ...prev.filter((j) => j.job_id !== job.job_id)]);
      void saveVideoJob(job);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit video generation job.';
      setSubmitError(msg);
      setSubAgent('content_creator', 'error', msg);
      addLog('error', 'AI_VIDEO', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (jobId: string) => {
    try {
      const updated = await apiClient.cancelVideoJob(jobId);
      setActiveJob(updated);
      setServerJobs((prev) => [updated, ...prev.filter((j) => j.job_id !== updated.job_id)]);
      void saveVideoJob(updated);
      addLog('warn', 'AI_VIDEO', `Cancelled job ${jobId}.`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Cancel failed.');
    }
  };

  const handleRetry = async (jobId: string, switchProvider = false) => {
    setSubmitError(null);
    setElapsedSec(0);
    try {
      const newJob = await apiClient.retryVideoJob(jobId, switchProvider);
      if (switchProvider) setSelectedProvider(newJob.provider);
      setActiveJob(newJob);
      setServerJobs((prev) => [newJob, ...prev.filter((j) => j.job_id !== newJob.job_id)]);
      void saveVideoJob(newJob);
      addLog('agent', 'AI_VIDEO', `Retrying job on ${newJob.provider.toUpperCase()} (${newJob.space_id}).`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const loadCustomLab = async () => {
    setLabLoading(true);
    setLabError(null);
    try {
      const data = await apiClient.getCustomVideoLab();
      setLabData(data);
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Failed to load Custom Model Lab.');
    } finally {
      setLabLoading(false);
    }
  };

  useEffect(() => {
    if (labOpen && !labData && !labLoading) {
      void loadCustomLab();
    }
  }, [labOpen, labData, labLoading]);

  const handleCreateDataset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dsName.trim()) return;
    setLabError(null);
    const presetConfig =
      dsPreset === 'wan-720'
        ? { res: '1280x720', fps: 16, crop: 'aspect-fit' }
        : dsPreset === 'portrait-916'
          ? { res: '512x704', fps: 24, crop: 'smart-crop' }
          : { res: '704x512', fps: 24, crop: 'center-crop' };

    try {
      await apiClient.createCustomDataset({
        name: dsName.trim(),
        description: dsDesc.trim(),
        clip_count: dsClips,
        target_resolution: presetConfig.res,
        target_fps: presetConfig.fps,
        crop_mode: presetConfig.crop,
      });
      setDsName('');
      setDsDesc('');
      await loadCustomLab();
      addLog('success', 'CUSTOM_MODEL', 'Registered dataset manifest in Custom Model Lab.');
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Could not save dataset manifest.');
    }
  };

  const handleRegisterModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const firstDatasetId = labData?.datasets[0]?.id;
    if (!firstDatasetId) {
      setLabError('Create at least one dataset manifest before registering a LoRA model version.');
      return;
    }
    setLabError(null);
    try {
      await apiClient.registerCustomVideoModel({
        model_name: modelName.trim() || 'FURQUAN-Video-v1-LoRA',
        base_architecture: modelBase,
        dataset_id: firstDatasetId,
        lora_rank: loraRank,
        lora_alpha: loraRank,
        learning_rate: 0.0001,
        train_steps: trainSteps,
        version_tag: 'v0.1.0-prep',
      });
      await loadCustomLab();
      addLog('success', 'CUSTOM_MODEL', `Registered LoRA config "${modelName}" (Not yet trained).`);
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'Could not register model config.');
    }
  };

  // Merge live server jobs with persisted Vault/Firestore metadata
  const mergedHistory = useMemo(() => {
    const map = new Map<string, VideoJobItem>();
    for (const vj of videoJobs) map.set(vj.job_id, vj);
    for (const sj of serverJobs) {
      const existing = map.get(sj.job_id);
      map.set(sj.job_id, existing ? { ...existing, ...sj } : sj);
    }
    return Array.from(map.values()).sort((a, b) => b.created_at - a.created_at);
  }, [serverJobs, videoJobs]);

  const isRunning = activeJob?.status === 'queued' || activeJob?.status === 'running';
  const alternateId: VideoProviderId = selectedProvider === 'ltx' ? 'wan' : 'ltx';
  const alternateLabel = alternateId === 'ltx' ? 'LTX Video' : 'Wan 2.2';

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Main Studio Grid: Left Controls, Right Preview & History */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left Column: Provider + Prompt + Config */}
        <form onSubmit={handleGenerate} className="xl:col-span-6 space-y-4">
          {/* Provider Selector */}
          <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0088FF]" />
                <h2 className="text-sm font-semibold text-[#F8FAFC]">1. Free Public AI Video Model</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreditsModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#00F0FF]/10 border border-[#00F0FF]/35 text-[11px] font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 whitespace-nowrap cursor-pointer"
                >
                  <Coins className="w-3 h-3" />
                  <span>{creditStatus.totalAvailable} · +Earn</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSpaceOverride((v) => !v)}
                  className="text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] whitespace-nowrap cursor-pointer"
                >
                  {showSpaceOverride ? 'Hide Space ID' : 'Custom Space ID'}
                </button>
                <button
                  type="button"
                  onClick={() => void loadProviders({ refresh: true })}
                  disabled={loadingProviders}
                  title="Refresh live Hugging Face Space availability"
                  className="p-1.5 rounded-lg bg-[#05050A] border border-white/[0.08] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingProviders ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {providerError && (
              <div className="p-2.5 rounded-lg bg-[#FF2A5F]/10 border border-[#FF2A5F]/30 text-xs text-[#FDA4AF] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF2A5F]" />
                <span>{providerError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(['ltx', 'wan'] as VideoProviderId[]).map((pid) => {
                const cap = providers.find((p) => p.id === pid);
                const selected = selectedProvider === pid;
                const label = pid === 'ltx' ? 'LTX Video' : 'Wan 2.2';
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => setSelectedProvider(pid)}
                    className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#0088FF]/12 border-[#0088FF]'
                        : 'bg-[#05050A] border-white/[0.08] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F8FAFC]">{label}</span>
                      <span
                        className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                          cap?.available
                            ? 'bg-[#00FF88]/12 text-[#00FF88]'
                            : loadingProviders
                              ? 'bg-white/[0.06] text-[#94A3B8]'
                              : 'bg-[#FF2A5F]/12 text-[#FDA4AF]'
                        }`}
                      >
                        {cap ? (cap.available ? cap.stage : 'Offline') : 'Checking'}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] font-mono text-[#94A3B8] truncate">
                      {cap?.active_space_id ?? (pid === 'ltx' ? 'Lightricks/ltx-video-distilled' : 'Saravutw/WAN2.2_I2V...')}
                    </div>
                    <div className="mt-1 text-[11px] text-[#64748B]">
                      {cap
                        ? `${cap.text_to_video ? 'Text-to-Video' : ''}${
                            cap.text_to_video && cap.image_to_video ? ' · ' : ''
                          }${cap.image_to_video ? 'Image-to-Video' : ''}`
                        : 'Inspecting Space schema...'}
                    </div>
                  </button>
                );
              })}
            </div>

            {showSpaceOverride && (
              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={spaceInput}
                  onChange={(e) => setSpaceInput(e.target.value)}
                  placeholder={`Override ${selectedProvider.toUpperCase()} Space ID (owner/space-name)`}
                  className="flex-1 min-w-[200px] bg-[#05050A] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#0088FF]"
                />
                <button
                  type="button"
                  onClick={(e) => void handleApplySpaceOverride(e)}
                  className="px-3 py-1.5 rounded-lg bg-[#0088FF] text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  Apply Space
                </button>
              </div>
            )}
          </section>

          {/* Generation Mode, Prompt & Image Upload */}
          <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F8FAFC]">2. Prompt &amp; Generation Mode</h2>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#05050A] border border-white/[0.08]">
                <button
                  type="button"
                  disabled={activeCap ? !activeCap.text_to_video : false}
                  onClick={() => setMode('t2v')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                    mode === 't2v'
                      ? 'bg-[#0088FF] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-35 disabled:cursor-not-allowed'
                  } cursor-pointer`}
                >
                  Text-to-Video
                </button>
                <button
                  type="button"
                  disabled={activeCap ? !activeCap.image_to_video : false}
                  onClick={() => setMode('i2v')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                    mode === 'i2v'
                      ? 'bg-[#0088FF] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-35 disabled:cursor-not-allowed'
                  } cursor-pointer`}
                >
                  Image-to-Video
                </button>
              </div>
            </div>

            {activeCap && !activeCap.text_to_video && (
              <div className="p-2.5 rounded-lg bg-[#05050A] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                <span>
                  <strong className="text-[#F8FAFC]">{activeCap.active_space_id}</strong> supports Image-to-Video only.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProvider('ltx');
                    setMode('t2v');
                  }}
                  className="text-[#00F0FF] hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  Switch to LTX Video for Text-to-Video
                </button>
              </div>
            )}

            <div className="space-y-2">
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                maxLength={1500}
                placeholder="Describe the scene, subject motion, lighting, and camera movement (e.g., 'Cinematic aerial tracking shot over a neon rain-slicked Tokyo alley at night, volumetric reflections, 35mm film grain')..."
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#0088FF]"
              />
              <input
                type="text"
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                maxLength={500}
                placeholder="Optional negative prompt (e.g., blurry, distorted faces, static frame, watermark)"
                className="w-full bg-[#05050A] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-[#CBD5E1] placeholder-[#64748B] focus:outline-none focus:border-[#0088FF]"
              />
            </div>

            {/* Image Upload (Required for I2V, optional for inspection) */}
            {mode === 'i2v' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#0088FF]" />
                    <span>Reference Image (PNG, JPG, WEBP · max 10 MB)</span>
                  </span>
                  {refImageFile && (
                    <button
                      type="button"
                      onClick={clearReferenceImage}
                      className="inline-flex items-center gap-1 text-[#FDA4AF] hover:text-[#FF2A5F] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                {refImagePreview ? (
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#05050A] border border-white/[0.08]">
                    <img
                      src={refImagePreview}
                      alt="Reference frame"
                      className="w-20 h-14 object-cover rounded-lg border border-white/[0.08]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[#F8FAFC] truncate">{refImageFile?.name}</div>
                      <div className="text-[11px] font-mono text-[#94A3B8]">
                        {refImageFile ? formatBytes(refImageFile.size) : ''}
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleSelectImage(e.dataTransfer.files?.[0] ?? null);
                    }}
                    className="w-full py-5 px-4 rounded-xl bg-[#05050A] border border-dashed border-white/[0.16] hover:border-[#0088FF] text-center space-y-1 cursor-pointer transition-colors"
                  >
                    <Upload className="w-5 h-5 text-[#0088FF] mx-auto" />
                    <div className="text-xs font-medium text-[#F8FAFC]">Upload or drop starting frame</div>
                    <div className="text-[11px] text-[#64748B]">Sent directly to {activeCap?.name ?? 'Hugging Face Space'}</div>
                  </button>
                )}

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    handleSelectImage(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>
            )}

            {/* Model-Driven Parameter Controls */}
            <div className="grid grid-cols-3 gap-2.5 pt-1">
              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Aspect Ratio</span>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as VideoAspectRatio)}
                  className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  {(activeCap?.supported_aspect_ratios ?? ['16:9', '9:16', '1:1']).map((ar) => (
                    <option key={ar} value={ar}>
                      {ar}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Duration</span>
                <select
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs font-mono tabular-nums text-[#F8FAFC]"
                >
                  {(activeCap?.supported_durations ?? [2, 3, 4]).map((d) => (
                    <option key={d} value={d}>
                      {d}s
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-[#94A3B8] block">Resolution</span>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs font-mono text-[#F8FAFC]"
                >
                  {(activeCap?.supported_resolutions ?? ['512p']).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {submitError && (
              <div className="p-2.5 rounded-lg bg-[#FF2A5F]/10 border border-[#FF2A5F]/30 text-xs text-[#FDA4AF]">
                {submitError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-[#64748B]">
                Free public Hugging Face ZeroGPU queue · Real MP4 output
              </span>
              {isRunning && activeJob ? (
                <button
                  type="button"
                  onClick={() => void handleCancel(activeJob.job_id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF2A5F] hover:bg-[#FF2A5F]/90 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting || !prompt.trim() || (mode === 'i2v' && !refImageFile)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0088FF] hover:bg-[#00F0FF] hover:text-[#05050A] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Video className="w-3.5 h-3.5" />
                  )}
                  <span>{submitting ? 'Submitting...' : 'Generate Video'}</span>
                </button>
              )}
            </div>
          </section>
        </form>

        {/* Right Column: Live Progress, Video Stage & Generation History */}
        <div className="xl:col-span-6 space-y-4">
          {/* Active Job / Preview Player */}
          <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Play className="w-4 h-4 text-[#0088FF]" />
                <span>3. Live Generation &amp; MP4 Stage</span>
              </h2>
              {activeJob && (
                <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                  {activeJob.provider.toUpperCase()} · {activeJob.mode.toUpperCase()}
                  {isRunning ? ` · ${elapsedSec}s elapsed` : ''}
                </span>
              )}
            </div>

            {!activeJob ? (
              <div className="aspect-video rounded-xl bg-[#05050A] border border-dashed border-white/[0.1] flex flex-col items-center justify-center p-6 text-center space-y-2">
                <Film className="w-8 h-8 text-[#0088FF]/70" />
                <div className="text-xs font-medium text-[#CBD5E1]">Ready to generate real AI video</div>
                <p className="text-[11px] text-[#64748B] max-w-sm">
                  Enter a prompt and choose LTX Video or Wan 2.2. Generated MP4 clips play directly here and can be downloaded or moved to the Timeline Editor.
                </p>
              </div>
            ) : activeJob.status === 'queued' || activeJob.status === 'running' ? (
              <div className="aspect-video rounded-xl bg-[#05050A] border border-white/[0.08] flex flex-col items-center justify-center p-6 space-y-4">
                <Loader2 className="w-8 h-8 text-[#00F0FF] animate-spin" />
                <div className="w-full max-w-sm space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#CBD5E1] truncate pr-3">{activeJob.status_detail}</span>
                    <span className="text-[#00F0FF]">{activeJob.progress_pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#0B0F17] overflow-hidden border border-white/[0.08]">
                    <div
                      className="h-full bg-[#0088FF] transition-all duration-300"
                      style={{ width: `${activeJob.progress_pct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[#64748B] text-center">
                    Space: {activeJob.space_id} · Elapsed: {elapsedSec}s
                  </div>
                </div>
              </div>
            ) : activeJob.status === 'failed' || activeJob.status === 'cancelled' ? (
              <div className="p-5 rounded-xl bg-[#05050A] border border-[#FF2A5F]/30 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#FF2A5F] shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-semibold text-[#F8FAFC]">
                      {activeJob.status === 'cancelled' ? 'Generation Cancelled' : 'Generation Failed'}
                    </div>
                    <p className="text-xs text-[#FDA4AF] break-words">
                      {activeJob.error_message || activeJob.status_detail}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRetry(activeJob.job_id, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0088FF] text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRetry(activeJob.job_id, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-[#F8FAFC] text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <span>Try {alternateLabel}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <video
                  key={activeJob.job_id}
                  src={apiClient.getVideoDownloadUrl(activeJob.job_id, false)}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full max-h-80 rounded-xl bg-black border border-white/[0.1]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    {activeJob.resolution} · {activeJob.duration_sec}s · {activeJob.aspect_ratio} ·{' '}
                    {formatBytes(activeJob.file_size_bytes)}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={apiClient.getVideoDownloadUrl(activeJob.job_id, true)}
                      download={`furquan-${activeJob.job_id}.mp4`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0088FF] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download MP4</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => onSendToTimeline(activeJob)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] hover:border-[#0088FF] text-xs font-medium text-[#F8FAFC] whitespace-nowrap cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 text-[#00F0FF]" />
                      <span>Send to Timeline</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Generation History */}
          <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F8FAFC]">
                Generation History ({mergedHistory.length})
              </h3>
              <button
                type="button"
                onClick={() => void refreshHistory()}
                className="text-[11px] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                Sync
              </button>
            </div>

            {mergedHistory.length === 0 ? (
              <div className="py-5 text-center text-xs text-[#64748B]">
                No AI video generations yet. Your completed and failed jobs will appear here.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {mergedHistory.slice(0, 15).map((item) => {
                  const selected = activeJob?.job_id === item.job_id;
                  return (
                    <div
                      key={item.job_id}
                      onClick={() => setActiveJob(item)}
                      className={`p-2.5 rounded-lg border flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0088FF]/10 border-[#0088FF]/50'
                          : 'bg-[#05050A] border-white/[0.07] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-[#F8FAFC] truncate">{item.prompt}</div>
                        <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#94A3B8] truncate">
                          {item.provider.toUpperCase()} · {item.mode.toUpperCase()} · {item.duration_sec}s ·{' '}
                          <span
                            className={
                              item.status === 'completed'
                                ? 'text-[#00FF88]'
                                : item.status === 'failed'
                                  ? 'text-[#FDA4AF]'
                                  : 'text-[#00F0FF]'
                            }
                          >
                            {item.status}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {item.status === 'completed' && (
                          <a
                            href={apiClient.getVideoDownloadUrl(item.job_id, true)}
                            download={`furquan-${item.job_id}.mp4`}
                            title="Download MP4"
                            className="p-1.5 text-[#94A3B8] hover:text-[#00F0FF]"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {item.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void handleRetry(item.job_id, false)}
                            title="Retry"
                            className="p-1.5 text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteVideoJob(item.job_id)}
                          title="Delete history entry"
                          className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Collapsible Future Custom FURQUAN Video Model Preparation Lab */}
      <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={() => setLabOpen((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Sliders className="w-4 h-4 text-[#0088FF] shrink-0" />
            <span className="text-xs font-semibold text-[#F8FAFC]">
              Custom FURQUAN Video Model Lab
            </span>
            <span className="text-[11px] font-mono text-[#94A3B8] truncate">
              Preparation Module · Not Yet Trained
            </span>
          </div>
          {labOpen ? (
            <ChevronUp className="w-4 h-4 text-[#94A3B8] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
          )}
        </button>

        {labOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] space-y-4">
            <p className="text-xs text-[#94A3B8]">
              {labData?.notice ||
                'Prepare dataset manifests, preprocessing targets, and LoRA fine-tuning specs for a future custom FURQUAN Video Model. No custom checkpoints have been trained yet.'}
            </p>

            {labError && (
              <div className="p-2.5 rounded-lg bg-[#FF2A5F]/10 border border-[#FF2A5F]/30 text-xs text-[#FDA4AF]">
                {labError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Dataset & Preprocessing Form */}
              <form onSubmit={handleCreateDataset} className="p-3.5 rounded-xl bg-[#05050A] border border-white/[0.07] space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                  <Database className="w-3.5 h-3.5 text-[#0088FF]" />
                  <span>Dataset &amp; Video Preprocessing Manifest</span>
                </div>
                <input
                  type="text"
                  value={dsName}
                  onChange={(e) => setDsName(e.target.value)}
                  placeholder="Dataset name (e.g. Furquan Cinematic B-Roll)"
                  className="w-full bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                />
                <input
                  type="text"
                  value={dsDesc}
                  onChange={(e) => setDsDesc(e.target.value)}
                  placeholder="Clip description / motion style notes"
                  className="w-full bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={dsPreset}
                    onChange={(e) => setDsPreset(e.target.value)}
                    className="bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    {(labData?.preprocessing_presets ?? [
                      { id: 'ltx-512', label: 'LTX Standard (704x512 @ 24fps)' },
                      { id: 'wan-720', label: 'Wan 2.2 HD (1280x720 @ 16fps)' },
                      { id: 'portrait-916', label: 'Shorts Vertical (512x704 @ 24fps)' },
                    ]).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={50000}
                    value={dsClips}
                    onChange={(e) => setDsClips(Number(e.target.value))}
                    className="bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC]"
                    aria-label="Planned clip count"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!dsName.trim()}
                  className="px-3 py-1.5 rounded-lg bg-[#0088FF] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                >
                  Save Dataset Manifest
                </button>
              </form>

              {/* LoRA Configuration & Version Registry */}
              <form onSubmit={handleRegisterModel} className="p-3.5 rounded-xl bg-[#05050A] border border-white/[0.07] space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                  <Sliders className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>LoRA Config &amp; Model Version Spec</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    placeholder="Model version name"
                    className="bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                  />
                  <select
                    value={modelBase}
                    onChange={(e) => setModelBase(e.target.value)}
                    className="bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                  >
                    <option value="LTX-Video-DiT">LTX-Video-DiT</option>
                    <option value="Wan-2.2-14B">Wan-2.2-14B</option>
                  </select>
                  <label className="text-[11px] text-[#94A3B8]">
                    LoRA Rank
                    <input
                      type="number"
                      min={4}
                      max={128}
                      value={loraRank}
                      onChange={(e) => setLoraRank(Number(e.target.value))}
                      className="mt-0.5 w-full bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC]"
                    />
                  </label>
                  <label className="text-[11px] text-[#94A3B8]">
                    Train Steps
                    <input
                      type="number"
                      min={100}
                      max={50000}
                      value={trainSteps}
                      onChange={(e) => setTrainSteps(Number(e.target.value))}
                      className="mt-0.5 w-full bg-[#0B0F17] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC]"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[#F8FAFC] text-xs font-medium cursor-pointer"
                >
                  Register Model Spec (Not Trained)
                </button>
              </form>
            </div>

            {labData && (labData.datasets.length > 0 || labData.models.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono text-[#94A3B8] uppercase">
                    Prepared Datasets ({labData.datasets.length})
                  </div>
                  {labData.datasets.map((ds) => (
                    <div key={ds.id} className="p-2 rounded-lg bg-[#05050A] border border-white/[0.06] flex justify-between gap-2">
                      <span className="text-[#F8FAFC] truncate">{ds.name}</span>
                      <span className="font-mono text-[#94A3B8] whitespace-nowrap">
                        {ds.preprocessing.target_resolution} · {ds.clip_count} clips
                      </span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono text-[#94A3B8] uppercase">
                    Model Specs ({labData.models.length})
                  </div>
                  {labData.models.map((m) => (
                    <div key={m.id} className="p-2 rounded-lg bg-[#05050A] border border-white/[0.06] flex justify-between gap-2">
                      <span className="text-[#F8FAFC] truncate">
                        {m.model_name} ({m.base_architecture})
                      </span>
                      <span className="font-mono text-[#94A3B8] whitespace-nowrap">
                        r={m.lora_config.rank} · {m.training_state}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
