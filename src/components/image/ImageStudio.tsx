import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Coins,
  Download,
  Eraser,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { admobService } from '../../services/admobService';
import { useOSStore } from '../../store/useOSStore';
import type { ImageGenRecord, ImageProviderCapability, ImageProviderId } from '../../types/os';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ImageStudio: React.FC = () => {
  const {
    addLog,
    addWorkspaceFiles,
    sendFilesToVideoStudio,
    setActiveTab,
    creditStatus,
    consumeFeatureCredit,
    setCreditsModalOpen,
    monetizationConfig,
    adUnits,
  } = useOSStore();

  const [providers, setProviders] = useState<ImageProviderCapability[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [selectedProvider, setSelectedProvider] = useState<ImageProviderId>('fastsd-cpu');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [steps, setSteps] = useState(2);
  const [spaceOverride, setSpaceOverride] = useState('');
  const [showSpaceInput, setShowSpaceInput] = useState(false);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<ImageGenRecord[]>([]);
  const [activeImage, setActiveImage] = useState<ImageGenRecord | null>(null);

  const activeCap = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? null,
    [providers, selectedProvider]
  );

  const loadAll = useCallback(async () => {
    setLoadingProviders(true);
    setProviderError(null);
    try {
      const [provRes, histRes] = await Promise.all([
        apiClient.getImageProviders(),
        apiClient.listImageHistory().catch(() => [] as ImageGenRecord[]),
      ]);
      setProviders(provRes.providers);
      setHistory(histRes);
      if (histRes.length > 0 && !activeImage) setActiveImage(histRes[0]);
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : 'Unable to reach Image Studio backend.');
    } finally {
      setLoadingProviders(false);
    }
  }, [activeImage]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    return () => {
      if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    };
  }, [uploadPreview]);

  const handleSelectUpload = (f: File | null) => {
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
      setErrorMsg('Upload a PNG, JPG, or WEBP image (max 10 MB).');
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      setErrorMsg('Uploaded image exceeds 10 MB.');
      return;
    }
    if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    setErrorMsg(null);
    setUploadFile(f);
    setUploadPreview(URL.createObjectURL(f));
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (generating) return;

    if (selectedProvider === 'bg-remove' && !uploadFile) {
      setErrorMsg('Upload an image to remove its background.');
      return;
    }
    if (selectedProvider !== 'bg-remove' && !prompt.trim()) {
      setErrorMsg('Enter an image prompt.');
      return;
    }

    const hasCredit = await consumeFeatureCredit('image_gen', 1);
    if (!hasCredit) {
      setErrorMsg('Daily free credits used up. Watch a voluntary Rewarded Ad in the Credits popup to earn bonus credits.');
      return;
    }

    setGenerating(true);
    admobService.setAiBusy(true);
    setErrorMsg(null);
    let completedSuccess = false;
    try {
      let item: ImageGenRecord;
      if (selectedProvider === 'bg-remove' && uploadFile) {
        addLog('agent', 'IMAGE', `Removing background via ${activeCap?.activeSpaceId ?? 'hysts-mcp/rembg'}...`);
        item = await apiClient.removeImageBackground(uploadFile, spaceOverride.trim() || undefined);
      } else {
        addLog('agent', 'IMAGE', `Generating image via ${activeCap?.name ?? selectedProvider}...`);
        item = await apiClient.generateAiImage({
          provider: selectedProvider as Exclude<ImageProviderId, 'bg-remove'>,
          prompt: prompt.trim(),
          aspectRatio,
          steps,
          spaceId: spaceOverride.trim() || undefined,
        });
      }

      setActiveImage(item);
      setHistory((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
      addWorkspaceFiles([
        {
          id: `wf_${item.id}`,
          name: `furquan-${item.id}.${item.mimeType.includes('png') ? 'png' : item.mimeType.includes('webp') ? 'webp' : 'jpg'}`,
          size: item.sizeBytes,
          mimeType: item.mimeType,
          kind: 'image',
          folderPath: 'AI Image Generations',
          objectUrl: apiClient.getImageDownloadUrl(item.id, false),
          width: item.width || undefined,
          height: item.height || undefined,
          source: 'generated',
          modifiedAt: item.createdAt,
        },
      ]);
      addLog('success', 'IMAGE', `Generated image ready (${formatBytes(item.sizeBytes)}).`);
      completedSuccess = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed.';
      setErrorMsg(msg);
      addLog('error', 'IMAGE', msg);
    } finally {
      setGenerating(false);
      admobService.setAiBusy(false);
      if (completedSuccess) {
        void admobService.maybeShowPostTaskInterstitial('image', monetizationConfig, adUnits);
      }
    }
  };

  const handleSendToVideo = (item: ImageGenRecord) => {
    sendFilesToVideoStudio([
      {
        id: `wf_img_${item.id}`,
        name: `furquan-${item.id}.png`,
        size: item.sizeBytes,
        mimeType: item.mimeType,
        kind: 'image',
        folderPath: 'AI Image Generations',
        objectUrl: apiClient.getImageDownloadUrl(item.id, false),
        width: item.width || 1024,
        height: item.height || 1024,
        durationSec: 4,
        source: 'generated',
        modifiedAt: item.createdAt,
      },
    ]);
    setActiveTab('content');
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <header className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">AI Image Studio</h1>
          <p className="text-xs text-[#94A3B8]">
            Free Text-to-Image and Background Removal powered by public Hugging Face Spaces (FLUX.1 Schnell, SDXL Lightning, RMBG).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCreditsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/10 border border-[#00F0FF]/35 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 whitespace-nowrap cursor-pointer"
          >
            <Coins className="w-3.5 h-3.5" />
            <span>{creditStatus.totalAvailable} Credits · +Earn</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSpaceInput((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-white/[0.08] text-xs text-[#94A3B8] hover:text-[#F8FAFC] whitespace-nowrap cursor-pointer"
          >
            {showSpaceInput ? 'Hide Space ID' : 'Custom Space ID'}
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loadingProviders}
            className="p-2 rounded-lg bg-[#0B0F17] border border-white/[0.08] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
            title="Refresh live Hugging Face Image Space status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingProviders ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 max-w-6xl">
          {/* Left Controls */}
          <form onSubmit={handleRun} className="xl:col-span-5 space-y-4">
            <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0088FF]" />
                <h2 className="text-sm font-semibold text-[#F8FAFC]">1. Choose Free Image Model</h2>
              </div>

              {providerError && (
                <div className="p-2.5 rounded-lg bg-[#FF2A5F]/10 border border-[#FF2A5F]/30 text-xs text-[#FDA4AF]">
                  {providerError}
                </div>
              )}

              <div className="space-y-2">
                {(providers.length > 0
                  ? providers
                  : [
                      {
                        id: 'fastsd-cpu' as ImageProviderId,
                        name: 'FastSD CPU (No Quota)',
                        defaultSpaceId: 'rupeshs/fastsdcpu',
                        activeSpaceId: 'rupeshs/fastsdcpu',
                        stage: 'CHECKING',
                        available: true,
                        mode: 't2i' as const,
                        supportsAspectRatio: false,
                        supportsSteps: true,
                      },
                      {
                        id: 'flux-schnell' as ImageProviderId,
                        name: 'FLUX.1 Schnell (ZeroGPU)',
                        defaultSpaceId: 'black-forest-labs/FLUX.1-schnell',
                        activeSpaceId: 'black-forest-labs/FLUX.1-schnell',
                        stage: 'CHECKING',
                        available: true,
                        mode: 't2i' as const,
                        supportsAspectRatio: true,
                        supportsSteps: true,
                      },
                      {
                        id: 'sdxl-lightning' as ImageProviderId,
                        name: 'SDXL Lightning (ZeroGPU)',
                        defaultSpaceId: 'ByteDance/SDXL-Lightning',
                        activeSpaceId: 'ByteDance/SDXL-Lightning',
                        stage: 'CHECKING',
                        available: true,
                        mode: 't2i' as const,
                        supportsAspectRatio: false,
                        supportsSteps: false,
                      },
                      {
                        id: 'bg-remove' as ImageProviderId,
                        name: 'Background Removal (CPU)',
                        defaultSpaceId: 'hysts-mcp/rembg',
                        activeSpaceId: 'hysts-mcp/rembg',
                        stage: 'CHECKING',
                        available: true,
                        mode: 'bg_remove' as const,
                        supportsAspectRatio: false,
                        supportsSteps: false,
                      },
                    ]
                ).map((p) => {
                  const selected = selectedProvider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProvider(p.id);
                        setErrorMsg(null);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0088FF]/12 border-[#0088FF]'
                          : 'bg-[#05050A] border-white/[0.08] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F8FAFC]">{p.name}</span>
                        <span
                          className={`text-[10px] font-mono uppercase ${
                            p.available ? 'text-[#00FF88]' : 'text-[#FDA4AF]'
                          }`}
                        >
                          {p.stage}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] font-mono text-[#94A3B8] truncate">
                        {p.activeSpaceId} · {p.mode === 'bg_remove' ? 'Transparent PNG Cutout' : 'Text-to-Image'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {showSpaceInput && (
                <input
                  type="text"
                  value={spaceOverride}
                  onChange={(e) => setSpaceOverride(e.target.value)}
                  placeholder="Optional custom HF Space ID (owner/space-name)"
                  className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#0088FF]"
                />
              )}
            </section>

            <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                {selectedProvider === 'bg-remove' ? '2. Upload Image for Cutout' : '2. Image Prompt & Settings'}
              </h2>

              {selectedProvider === 'bg-remove' ? (
                <div className="space-y-2.5">
                  {uploadPreview ? (
                    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#05050A] border border-white/[0.08]">
                      <img
                        src={uploadPreview}
                        alt="Upload preview"
                        className="w-20 h-16 object-cover rounded-lg border border-white/[0.08]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#F8FAFC] truncate">{uploadFile?.name}</div>
                        <div className="text-[11px] font-mono text-[#94A3B8]">
                          {uploadFile ? formatBytes(uploadFile.size) : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (uploadPreview) URL.revokeObjectURL(uploadPreview);
                          setUploadFile(null);
                          setUploadPreview(null);
                        }}
                        className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-6 px-4 rounded-xl bg-[#05050A] border border-dashed border-white/[0.16] hover:border-[#0088FF] text-center space-y-1 cursor-pointer"
                    >
                      <Upload className="w-5 h-5 text-[#0088FF] mx-auto" />
                      <div className="text-xs font-medium text-[#F8FAFC]">Select PNG, JPG, or WEBP</div>
                      <div className="text-[11px] text-[#64748B]">Max 10 MB · Outputs transparent PNG</div>
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      handleSelectUpload(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>
              ) : (
                <>
                  <textarea
                    rows={3}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    maxLength={1500}
                    placeholder="Describe your image, thumbnail, or poster (e.g., 'Minimalist futuristic electric blue glass monolith in obsidian desert at twilight, sharp studio lighting, 8k')..."
                    className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#0088FF]"
                  />

                  {(selectedProvider === 'flux-schnell' || selectedProvider === 'fastsd-cpu') && (
                    <div className="grid grid-cols-2 gap-2.5">
                      {selectedProvider === 'flux-schnell' ? (
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#94A3B8] block">Aspect Ratio</span>
                          <select
                            value={aspectRatio}
                            onChange={(e) => setAspectRatio(e.target.value)}
                            className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                          >
                            <option value="1:1">1:1 Square (1024x1024)</option>
                            <option value="16:9">16:9 Thumbnail (1280x720)</option>
                            <option value="9:16">9:16 Poster / Story (720x1280)</option>
                            <option value="4:3">4:3 Landscape (1024x768)</option>
                            <option value="3:4">3:4 Portrait (768x1024)</option>
                          </select>
                        </label>
                      ) : (
                        <div className="space-y-1">
                          <span className="text-[11px] text-[#94A3B8] block">Resolution</span>
                          <div className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#94A3B8]">
                            512×512 (CPU Fast)
                          </div>
                        </div>
                      )}
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#94A3B8] block">
                          Inference Steps ({selectedProvider === 'fastsd-cpu' ? Math.min(3, steps) : steps})
                        </span>
                        <input
                          type="range"
                          min={1}
                          max={selectedProvider === 'fastsd-cpu' ? 3 : 8}
                          value={selectedProvider === 'fastsd-cpu' ? Math.min(3, steps) : steps}
                          onChange={(e) => setSteps(Number(e.target.value))}
                          className="w-full mt-2 accent-[#0088FF]"
                        />
                      </label>
                    </div>
                  )}
                </>
              )}

              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-[#FF2A5F]/10 border border-[#FF2A5F]/30 text-xs text-[#FDA4AF] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF2A5F] mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={
                  generating ||
                  (selectedProvider === 'bg-remove' ? !uploadFile : !prompt.trim())
                }
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0088FF] hover:bg-[#00F0FF] hover:text-[#05050A] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
              >
                {generating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : selectedProvider === 'bg-remove' ? (
                  <Eraser className="w-4 h-4" />
                ) : (
                  <ImageIcon className="w-4 h-4" />
                )}
                <span>
                  {generating
                    ? 'Running on Hugging Face...'
                    : selectedProvider === 'bg-remove'
                      ? 'Remove Background'
                      : 'Generate Image'}
                </span>
              </button>
            </section>
          </form>

          {/* Right Preview + History */}
          <div className="xl:col-span-7 space-y-4">
            <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F8FAFC]">Generated Output</h2>
                {activeImage && (
                  <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    {activeImage.spaceId} · {formatBytes(activeImage.sizeBytes)}
                  </span>
                )}
              </div>

              {generating ? (
                <div className="aspect-square max-h-96 w-full rounded-xl bg-[#05050A] border border-white/[0.08] flex flex-col items-center justify-center gap-3 p-6">
                  <Loader2 className="w-8 h-8 text-[#00F0FF] animate-spin" />
                  <p className="text-xs text-[#CBD5E1]">Generating image on free Hugging Face ZeroGPU...</p>
                </div>
              ) : activeImage ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-[#05050A] border border-white/[0.08] p-2 flex items-center justify-center">
                    <img
                      src={apiClient.getImageDownloadUrl(activeImage.id, false)}
                      alt={activeImage.prompt}
                      referrerPolicy="no-referrer"
                      className="max-h-96 rounded-lg object-contain"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#CBD5E1] truncate max-w-md">{activeImage.prompt}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={apiClient.getImageDownloadUrl(activeImage.id, true)}
                        download={`furquan-${activeImage.id}.png`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0088FF] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleSendToVideo(activeImage)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] hover:border-[#0088FF] text-xs text-[#F8FAFC] whitespace-nowrap cursor-pointer"
                      >
                        <Film className="w-3.5 h-3.5 text-[#00F0FF]" />
                        <span>Use in Video Studio</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="aspect-video rounded-xl bg-[#05050A] border border-dashed border-white/[0.1] flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <FolderPlus className="w-8 h-8 text-[#0088FF]/70" />
                  <div className="text-xs font-medium text-[#CBD5E1]">No generated image selected</div>
                  <p className="text-[11px] text-[#64748B] max-w-sm">
                    Generate images with FLUX.1 Schnell or SDXL Lightning, or remove image backgrounds at zero cost.
                  </p>
                </div>
              )}
            </section>

            {/* Image History Grid */}
            <section className="rounded-xl bg-[#0B0F17] border border-white/[0.08] p-4 space-y-3">
              <h3 className="text-xs font-semibold text-[#F8FAFC]">Image History ({history.length})</h3>
              {history.length === 0 ? (
                <div className="py-4 text-center text-xs text-[#64748B]">
                  Generated and edited images from this session appear here.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveImage(item)}
                      className={`rounded-lg overflow-hidden border text-left transition-colors cursor-pointer ${
                        activeImage?.id === item.id
                          ? 'border-[#0088FF]'
                          : 'border-white/[0.08] hover:border-white/[0.2]'
                      }`}
                    >
                      <img
                        src={apiClient.getImageDownloadUrl(item.id, false)}
                        alt={item.prompt}
                        referrerPolicy="no-referrer"
                        className="w-full h-24 object-cover bg-[#05050A]"
                      />
                      <div className="p-1.5 bg-[#05050A] text-[10px] text-[#CBD5E1] truncate">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
