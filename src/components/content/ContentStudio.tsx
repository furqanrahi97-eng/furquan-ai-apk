import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Copy,
  Download,
  Film,
  Hash,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  Scissors,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  Volume2,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { nativeAndroid } from '../../services/nativeAndroidPlugin';
import { speakWithLipSync } from '../../services/ttsHelper';
import {
  computeClipDurationSec,
  renderTimelineVideo,
  type AspectRatioOption,
  type MusicBedPreset,
  type RenderedVideoOutput,
  type TransitionStyle,
  type VideoTimelineClip,
} from '../../services/videoRenderer';
import type { ContentProject, VideoJobItem } from '../../types/os';
import { AiVideoGenerator } from './AiVideoGenerator';

type StudioMode = 'ai-gen' | 'editor' | 'scripts';

function readMediaInfo(file: File, url: string): Promise<{ durationSec: number; width: number; height: number }> {
  if (file.type.startsWith('image/')) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ durationSec: 4, width: img.naturalWidth || 1080, height: img.naturalHeight || 1920 });
      img.onerror = () => resolve({ durationSec: 4, width: 1080, height: 1920 });
      img.src = url;
    });
  }
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.onloadedmetadata = () =>
      resolve({
        durationSec: Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 6,
        width: vid.videoWidth || 1080,
        height: vid.videoHeight || 1920,
      });
    vid.onerror = () => resolve({ durationSec: 6, width: 1080, height: 1920 });
    vid.src = url;
  });
}

export const ContentStudio: React.FC = () => {
  const {
    contentProjects,
    saveContentProject,
    updateContentProjectStatus,
    deleteContentProject,
    recordUsage,
    addLog,
    setSubAgent,
    createAbortController,
    ttsVoiceName,
    ttsVoiceGender,
    videoStudioQueue,
    clearVideoStudioQueue,
    addWorkspaceFiles,
  } = useOSStore();

  const [studioMode, setStudioMode] = useState<StudioMode>('ai-gen');

  // === AI VIDEO EDITOR STATE ===
  const [clips, setClips] = useState<VideoTimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [videoDescription, setVideoDescription] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [quality, setQuality] = useState<'720p' | '1080p'>('720p');
  const [editorLang, setEditorLang] = useState<'hinglish' | 'hindi' | 'english'>('hinglish');
  const [musicPreset, setMusicPreset] = useState<MusicBedPreset>('cyber-ambient');
  const [customAudioUrl, setCustomAudioUrl] = useState<string | undefined>(undefined);
  const [customAudioName, setCustomAudioName] = useState('');
  const [musicVolume, setMusicVolume] = useState(0.55);
  const [videoAudioVolume, setVideoAudioVolume] = useState(0.8);
  const [voiceoverScript, setVoiceoverScript] = useState('');
  const [storyboardTitle, setStoryboardTitle] = useState('');
  const [planningStoryboard, setPlanningStoryboard] = useState(false);

  const [rendering, setRendering] = useState(false);
  const [renderPct, setRenderPct] = useState(0);
  const [renderStatus, setRenderStatus] = useState('');
  const [renderedVideo, setRenderedVideo] = useState<RenderedVideoOutput | null>(null);
  const renderAbortRef = useRef<AbortController | null>(null);
  const mediaPickerRef = useRef<HTMLInputElement>(null);
  const audioPickerRef = useRef<HTMLInputElement>(null);

  // === SCRIPT & CALENDAR STATE (Preserved) ===
  const [topic, setTopic] = useState('');
  const [format, setFormat] = useState<'shorts' | 'reels' | 'youtube' | 'post'>('shorts');
  const [language, setLanguage] = useState<'hinglish' | 'hindi' | 'english'>('hinglish');
  const [tone, setTone] = useState('energetic');
  const [durationSec, setDurationSec] = useState(45);
  const [scheduledDate, setScheduledDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [generating, setGenerating] = useState(false);
  const [activeProject, setActiveProject] = useState<ContentProject | null>(contentProjects[0] ?? null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [speakingVoiceover, setSpeakingVoiceover] = useState(false);
  const stopTtsRef = useRef<(() => void) | null>(null);

  // Import queued clips passed from File Manager or Voice Intents
  useEffect(() => {
    if (videoStudioQueue.length === 0) return;
    const importedClips: VideoTimelineClip[] = [];
    for (const item of videoStudioQueue) {
      if ((item.kind === 'video' || item.kind === 'image') && item.objectUrl) {
        const dur = item.durationSec && item.durationSec > 0 ? item.durationSec : 4;
        importedClips.push({
          id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: item.name,
          kind: item.kind,
          objectUrl: item.objectUrl,
          sourceDurationSec: dur,
          trimStartSec: 0,
          trimEndSec: Number(Math.min(dur, item.kind === 'video' ? Math.min(dur, 15) : 4).toFixed(1)),
          caption: '',
          transition: 'fade',
          fitMode: 'cover',
        });
      } else if (item.kind === 'audio' && item.objectUrl) {
        setCustomAudioUrl(item.objectUrl);
        setCustomAudioName(item.name);
        setMusicPreset('custom-audio');
      }
    }
    if (importedClips.length > 0) {
      setClips((prev) => [...prev, ...importedClips]);
      setSelectedClipId(importedClips[0].id);
      setStudioMode('editor');
      addLog('success', 'VIDEO', `Imported ${importedClips.length} clip(s) from Secure File Manager.`);
    }
    clearVideoStudioQueue();
  }, [videoStudioQueue, clearVideoStudioQueue, addLog]);

  // Dispose rendered blob URL on replacement/unmount
  useEffect(() => {
    return () => {
      if (renderedVideo?.objectUrl) {
        URL.revokeObjectURL(renderedVideo.objectUrl);
      }
    };
  }, [renderedVideo]);

  const handlePickGalleryMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const added: VideoTimelineClip[] = [];
    for (const f of files.slice(0, 15)) {
      if (!f.type.startsWith('video/') && !f.type.startsWith('image/')) continue;
      const url = URL.createObjectURL(f);
      const info = await readMediaInfo(f, url);
      added.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: f.name,
        kind: f.type.startsWith('video/') ? 'video' : 'image',
        objectUrl: url,
        sourceDurationSec: info.durationSec,
        trimStartSec: 0,
        trimEndSec: Number(Math.min(info.durationSec, f.type.startsWith('video/') ? 12 : 4).toFixed(1)),
        caption: '',
        transition: 'fade',
        fitMode: 'cover',
      });
    }

    if (added.length > 0) {
      setClips((prev) => [...prev, ...added]);
      setSelectedClipId((cur) => cur ?? added[0].id);
      addLog('success', 'VIDEO', `Loaded ${added.length} gallery clip(s) onto timeline.`);
    }
    e.target.value = '';
  };

  const handleGenerateAiStoryboard = async () => {
    if (!videoDescription.trim() || planningStoryboard) return;
    setPlanningStoryboard(true);
    setSubAgent('content_creator', 'working', 'Designing AI Video Storyboard');
    addLog('agent', 'VIDEO', 'Generating AI storyboard & scene captions...');
    try {
      const ctrl = createAbortController();
      const res = await apiClient.generateVideoStoryboard(
        {
          description: videoDescription.trim(),
          aspectRatio,
          language: editorLang,
          clips: clips.map((c, idx) => ({
            index: idx,
            name: c.name,
            kind: c.kind,
            durationSec: computeClipDurationSec(c),
            width: aspectRatio === '9:16' ? 1080 : aspectRatio === '16:9' ? 1920 : 1080,
            height: aspectRatio === '9:16' ? 1920 : aspectRatio === '16:9' ? 1080 : 1080,
          })),
        },
        ctrl.signal
      );

      setStoryboardTitle(res.title);
      setVoiceoverScript(res.voiceoverScript);

      // Apply AI captions, transitions & durations onto timeline clips
      if (clips.length > 0 && res.scenes.length > 0) {
        setClips((prev) =>
          prev.map((clip, i) => {
            const matched = res.scenes.find((s) => s.clipIndex === i) ?? res.scenes[i % res.scenes.length];
            if (!matched) return clip;
            const tr: TransitionStyle =
              matched.transition === 'slide' || matched.transition === 'fade' || matched.transition === 'none'
                ? matched.transition
                : 'fade';
            const nextEnd =
              clip.kind === 'image'
                ? Math.max(1.5, Math.min(12, Number(matched.durationSec || 4)))
                : Math.min(clip.sourceDurationSec, clip.trimStartSec + Math.max(1.5, Number(matched.durationSec || 5)));
            return {
              ...clip,
              caption: matched.caption || clip.caption,
              transition: tr,
              trimEndSec: Number(nextEnd.toFixed(1)),
            };
          })
        );
      }

      setSubAgent('content_creator', 'done', `Storyboard ready: ${res.title}`);
      addLog('success', 'VIDEO', `AI Storyboard "${res.title}" applied (${res.latencyMs}ms).`);
      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: 'AI Video Storyboard',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Storyboard request failed';
      addLog('error', 'VIDEO', msg);
      setSubAgent('content_creator', 'error', msg);
    } finally {
      setPlanningStoryboard(false);
    }
  };

  const updateClip = (id: string, patch: Partial<VideoTimelineClip>) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const moveClip = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= clips.length) return;
    setClips((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const splitClip = (clip: VideoTimelineClip) => {
    const mid = Number(((clip.trimStartSec + clip.trimEndSec) / 2).toFixed(1));
    if (mid <= clip.trimStartSec || mid >= clip.trimEndSec) return;
    const first: VideoTimelineClip = { ...clip, trimEndSec: mid };
    const second: VideoTimelineClip = {
      ...clip,
      id: `clip_${Date.now()}_split`,
      name: `${clip.name} (Part 2)`,
      trimStartSec: clip.kind === 'video' ? mid : 0,
      trimEndSec: clip.kind === 'video' ? clip.trimEndSec : Number((clip.trimEndSec - mid).toFixed(1)),
    };
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.id === clip.id);
      if (idx < 0) return prev;
      const copy = [...prev];
      copy.splice(idx, 1, first, second);
      return copy;
    });
    addLog('info', 'VIDEO', `Split "${clip.name}" into 2 timeline clips.`);
  };

  const handleRenderExport = async () => {
    if (clips.length === 0 || rendering) return;
    setRendering(true);
    setRenderPct(2);
    setRenderStatus('Preparing canvas compositor & audio mixer...');
    const ctrl = new AbortController();
    renderAbortRef.current = ctrl;

    try {
      const out = await renderTimelineVideo({
        clips,
        aspectRatio,
        quality,
        fps: 30,
        musicPreset,
        customAudioUrl,
        musicVolume,
        videoAudioVolume,
        signal: ctrl.signal,
        onProgress: (pct, label) => {
          setRenderPct(pct);
          setRenderStatus(label);
        },
      });
      setRenderedVideo(out);
      const exportName = `${(storyboardTitle || 'furquan-video').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${out.extension}`;
      addWorkspaceFiles([
        {
          id: `wf_vid_${Date.now()}`,
          name: exportName,
          size: out.blob.size,
          mimeType: out.mimeType,
          kind: 'video',
          folderPath: 'Video Studio Exports',
          objectUrl: out.objectUrl,
          width: out.width,
          height: out.height,
          durationSec: out.durationSec,
          source: 'generated',
          modifiedAt: Date.now(),
        },
      ]);
      addLog('success', 'VIDEO', `Rendered ${out.width}x${out.height} (${out.durationSec}s, ${out.extension.toUpperCase()}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Video rendering failed.';
      setRenderStatus(msg);
      addLog('error', 'VIDEO', msg);
    } finally {
      setRendering(false);
    }
  };

  const downloadRenderedVideo = () => {
    if (!renderedVideo) return;
    const filename = `${(storyboardTitle || 'furquan-ai-video').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${renderedVideo.extension}`;
    const a = document.createElement('a');
    a.href = renderedVideo.objectUrl;
    a.download = filename;
    a.click();
    addLog('success', 'VIDEO', `Downloaded ${filename}`);
  };

  const handleSendAiVideoToTimeline = async (job: VideoJobItem) => {
    const url = apiClient.getVideoDownloadUrl(job.job_id, false);
    let clipUrl = url;
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const blob = await resp.blob();
        clipUrl = URL.createObjectURL(blob);
      }
    } catch {
      // Fallback directly to streaming endpoint
    }
    const dur = Math.max(1, Number(job.duration_sec || 2));
    const newClip: VideoTimelineClip = {
      id: `clip_ai_${job.job_id}_${Date.now()}`,
      name: `AI ${job.provider.toUpperCase()} (${job.job_id.slice(0, 8)}).mp4`,
      kind: 'video',
      objectUrl: clipUrl,
      sourceDurationSec: dur,
      trimStartSec: 0,
      trimEndSec: dur,
      caption: '',
      transition: 'fade',
      fitMode: 'cover',
    };
    setClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
    setStudioMode('editor');
    addLog('success', 'VIDEO', `Added generated MP4 (${job.job_id}) to Timeline Editor.`);
  };

  const copyField = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const playVoiceover = (text: string, lang: 'hinglish' | 'hindi' | 'english') => {
    stopTtsRef.current?.();
    stopTtsRef.current = speakWithLipSync(text, {
      lang: lang === 'hindi' ? 'hi-IN' : lang === 'hinglish' ? 'en-IN' : 'en-US',
      voiceName: ttsVoiceName,
      genderPref: ttsVoiceGender,
      onStart: () => setSpeakingVoiceover(true),
      onEnd: () => setSpeakingVoiceover(false),
    });
  };

  const stopVoiceover = () => {
    stopTtsRef.current?.();
    setSpeakingVoiceover(false);
  };

  const handleGeneratePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || generating) return;

    setGenerating(true);
    setSubAgent('content_creator', 'working', `Creating ${format} package: ${topic.slice(0, 36)}`);
    addLog('agent', 'CONTENT', `Generating ${format} (${language}) content package for "${topic}"`);

    try {
      const ctrl = createAbortController();
      const res = await apiClient.generateContentPackage(
        { topic: topic.trim(), format, language, tone, durationSec },
        ctrl.signal
      );

      const now = Date.now();
      const project: ContentProject = {
        id: `cnt_${now}`,
        title: res.title || topic.trim(),
        format,
        language,
        topic: topic.trim(),
        hook: res.hook,
        script: res.script,
        voiceoverText: res.voiceoverText,
        videoPrompt: res.videoPrompt,
        imagePrompt: res.imagePrompt,
        caption: res.caption,
        hashtags: Array.isArray(res.hashtags) ? res.hashtags : [],
        scheduledDate,
        approvalStatus: 'draft',
        createdAt: now,
        updatedAt: now,
      };

      await saveContentProject(project);
      setActiveProject(project);
      setTopic('');
      setSubAgent('content_creator', 'done', `Saved "${project.title}" (Draft)`);
      addLog('success', 'CONTENT', `Generated "${project.title}" in ${res.latencyMs}ms. Awaiting approval.`);

      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: 'AI Content Studio',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Content generation failed';
      addLog('error', 'CONTENT', msg);
      setSubAgent('content_creator', 'error', msg);
    } finally {
      setGenerating(false);
    }
  };

  const exportProjectMarkdown = (proj: ContentProject) => {
    const md = [
      `# ${proj.title}`,
      `Format: ${proj.format.toUpperCase()} | Language: ${proj.language} | Scheduled: ${proj.scheduledDate} | Status: ${proj.approvalStatus.toUpperCase()}`,
      '',
      `## Hook (0-3s)`,
      proj.hook,
      '',
      `## Full Script`,
      proj.script,
      '',
      `## Voiceover Narration`,
      proj.voiceoverText,
      '',
      `## AI Video Prompt`,
      proj.videoPrompt,
      '',
      `## AI Thumbnail / Image Prompt`,
      proj.imagePrompt,
      '',
      `## Caption`,
      proj.caption,
      '',
      `## Hashtags`,
      proj.hashtags.join(' '),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'content-pack'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    void updateContentProjectStatus(proj.id, 'exported');
    setActiveProject({ ...proj, approvalStatus: 'exported' });
  };

  const displayedProject =
    contentProjects.find((p) => p.id === activeProject?.id) ?? activeProject ?? contentProjects[0] ?? null;
  const activeClip = clips.find((c) => c.id === selectedClipId) ?? clips[0] ?? null;
  const totalTimelineSec = clips.reduce((sum, c) => sum + computeClipDurationSec(c), 0);

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">AI Video Studio &amp; Content Suite</h1>
          <p className="text-xs text-[#94A3B8]">
            Pick gallery videos/photos, generate AI storyboards, trim, split, crop (9:16 / 16:9 / 1:1), add captions &amp; music, and render real video exports.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#05050A] border border-white/[0.08] overflow-x-auto">
          <button
            type="button"
            onClick={() => setStudioMode('ai-gen')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
              studioMode === 'ai-gen' ? 'bg-[#0088FF]/20 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            AI Generator
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('editor')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
              studioMode === 'editor' ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Video Editor &amp; Export
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('scripts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
              studioMode === 'scripts' ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Scripts &amp; Calendar ({contentProjects.length})
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6">
        {studioMode === 'ai-gen' ? (
          <AiVideoGenerator onSendToTimeline={(job) => void handleSendAiVideoToTimeline(job)} />
        ) : studioMode === 'editor' ? (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 max-w-6xl">
            {/* Left Column: Media Picker, AI Storyboard, Timeline Sequence */}
            <div className="xl:col-span-7 space-y-4">
              {/* Step 1: Gallery Picker + AI Storyboard */}
              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Video className="w-4 h-4 text-[#00F0FF]" />
                    <span>1. Select Gallery Clips &amp; Describe Video</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => mediaPickerRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Videos / Images</span>
                  </button>
                  <input
                    ref={mediaPickerRef}
                    type="file"
                    multiple
                    accept="video/*,image/*"
                    onChange={(e) => void handlePickGalleryMedia(e)}
                    className="hidden"
                  />
                </div>

                <textarea
                  rows={2}
                  value={videoDescription}
                  onChange={(e) => setVideoDescription(e.target.value)}
                  placeholder="Describe your video (e.g., 'Fast-paced 9:16 travel reel in Hinglish with hype captions and smooth fade cuts')..."
                  className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                      aria-label="Aspect ratio"
                      className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                    >
                      <option value="9:16">9:16 Shorts / Reels</option>
                      <option value="16:9">16:9 YouTube Widescreen</option>
                      <option value="1:1">1:1 Square Feed</option>
                    </select>

                    <select
                      value={quality}
                      onChange={(e) => setQuality(e.target.value as '720p' | '1080p')}
                      aria-label="Export quality"
                      className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                    >
                      <option value="720p">720p HD (Fast)</option>
                      <option value="1080p">1080p Full HD</option>
                    </select>

                    <select
                      value={editorLang}
                      onChange={(e) => setEditorLang(e.target.value as 'hinglish' | 'hindi' | 'english')}
                      aria-label="Storyboard language"
                      className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                    >
                      <option value="hinglish">Hinglish</option>
                      <option value="hindi">Hindi</option>
                      <option value="english">English</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={planningStoryboard || !videoDescription.trim()}
                    onClick={() => void handleGenerateAiStoryboard()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#7B2CBF]/25 hover:bg-[#7B2CBF]/40 disabled:opacity-40 border border-[#7B2CBF]/50 text-[#E9D5FF] text-xs font-semibold cursor-pointer"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${planningStoryboard ? 'animate-spin' : ''}`} />
                    <span>{planningStoryboard ? 'Planning...' : 'AI Storyboard'}</span>
                  </button>
                </div>
              </section>

              {/* Step 2: Interactive Timeline Clips */}
              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">
                    2. Timeline Sequence ({clips.length} clip{clips.length === 1 ? '' : 's'} · {totalTimelineSec.toFixed(1)}s)
                  </h2>
                  {storyboardTitle && (
                    <span className="text-[11px] font-mono text-[#00FF88] truncate max-w-[200px]">
                      {storyboardTitle}
                    </span>
                  )}
                </div>

                {clips.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#05050A]/70 border border-dashed border-white/[0.12] text-center space-y-2">
                    <Film className="w-7 h-7 text-[#00F0FF] mx-auto opacity-75" />
                    <p className="text-xs text-[#94A3B8]">
                      No clips on timeline yet. Tap <strong>Add Videos / Images</strong> above or select files in <strong>Files</strong>.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {clips.map((clip, idx) => {
                      const selected = activeClip?.id === clip.id;
                      return (
                        <div
                          key={clip.id}
                          onClick={() => setSelectedClipId(clip.id)}
                          className={`p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            selected
                              ? 'bg-[#00F0FF]/12 border-[#00F0FF]/45'
                              : 'bg-[#05050A]/80 border-white/[0.08] hover:border-white/[0.18]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-[11px] font-mono text-[#00F0FF] w-5 shrink-0">#{idx + 1}</span>
                            {clip.kind === 'image' ? (
                              <ImageIcon className="w-4 h-4 text-[#00FF88] shrink-0" />
                            ) : (
                              <Film className="w-4 h-4 text-[#00F0FF] shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#F8FAFC] truncate">{clip.name}</div>
                              <div className="text-[11px] font-mono text-[#94A3B8] truncate">
                                {clip.trimStartSec}s–{clip.trimEndSec}s ({computeClipDurationSec(clip)}s) · {clip.transition}
                                {clip.caption ? ` · "${clip.caption}"` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => moveClip(idx, -1)}
                              disabled={idx === 0}
                              title="Move up"
                              className="p-1 text-[#94A3B8] hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveClip(idx, 1)}
                              disabled={idx === clips.length - 1}
                              title="Move down"
                              className="p-1 text-[#94A3B8] hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => splitClip(clip)}
                              title="Split clip in half"
                              className="p-1 text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                            >
                              <Scissors className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setClips((prev) => prev.filter((c) => c.id !== clip.id))}
                              title="Remove clip"
                              className="p-1 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Selected Clip Controls: Trim, Caption, Transition, Crop */}
                {activeClip && (
                  <div className="p-3.5 rounded-xl bg-[#05050A]/90 border border-white/[0.08] space-y-3 text-xs">
                    <div className="font-semibold text-[#00F0FF]">
                      Edit Clip: {activeClip.name}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] text-[#94A3B8] block mb-1">
                          Trim Start ({activeClip.trimStartSec}s)
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0.5, activeClip.trimEndSec - 0.5)}
                          step={0.5}
                          disabled={activeClip.kind === 'image'}
                          value={activeClip.trimStartSec}
                          onChange={(e) => updateClip(activeClip.id, { trimStartSec: Number(e.target.value) })}
                          className="w-full accent-[#00F0FF]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[#94A3B8] block mb-1">
                          Trim / Duration End ({activeClip.trimEndSec}s)
                        </label>
                        <input
                          type="range"
                          min={activeClip.trimStartSec + 0.5}
                          max={activeClip.kind === 'image' ? 15 : Math.max(2, activeClip.sourceDurationSec)}
                          step={0.5}
                          value={activeClip.trimEndSec}
                          onChange={(e) => updateClip(activeClip.id, { trimEndSec: Number(e.target.value) })}
                          className="w-full accent-[#00F0FF]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={activeClip.caption}
                        onChange={(e) => updateClip(activeClip.id, { caption: e.target.value })}
                        placeholder="On-screen caption text..."
                        className="sm:col-span-1 bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                      />
                      <select
                        value={activeClip.transition}
                        onChange={(e) => updateClip(activeClip.id, { transition: e.target.value as TransitionStyle })}
                        className="bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                      >
                        <option value="fade">Transition: Fade</option>
                        <option value="slide">Transition: Slide</option>
                        <option value="none">Transition: Cut</option>
                      </select>
                      <select
                        value={activeClip.fitMode}
                        onChange={(e) => updateClip(activeClip.id, { fitMode: e.target.value as 'cover' | 'contain' })}
                        className="bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                      >
                        <option value="cover">Crop: Fill Frame</option>
                        <option value="contain">Crop: Fit Inside</option>
                      </select>
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Right Column: Music Mix, AI Voiceover, Live Render & Download */}
            <div className="xl:col-span-5 space-y-4">
              {/* Step 3: Audio & Voiceover */}
              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Music className="w-4 h-4 text-[#00FF88]" />
                  <span>3. Background Music &amp; AI Voiceover</span>
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={musicPreset}
                    onChange={(e) => setMusicPreset(e.target.value as MusicBedPreset)}
                    className="flex-1 bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="cyber-ambient">Synth Bed: Cyber Ambient (Built-in)</option>
                    <option value="chill-lofi">Synth Bed: Chill Lo-Fi (Built-in)</option>
                    <option value="none">No Music Bed</option>
                    {customAudioUrl && <option value="custom-audio">Custom Audio: {customAudioName}</option>}
                  </select>

                  <button
                    type="button"
                    onClick={() => audioPickerRef.current?.click()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs text-[#CBD5E1] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Pick Audio</span>
                  </button>
                  <input
                    ref={audioPickerRef}
                    type="file"
                    accept="audio/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
                      setCustomAudioUrl(URL.createObjectURL(f));
                      setCustomAudioName(f.name);
                      setMusicPreset('custom-audio');
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 text-[11px] text-[#94A3B8]">
                  <label>
                    Music Level ({Math.round(musicVolume * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={musicVolume}
                      onChange={(e) => setMusicVolume(Number(e.target.value))}
                      className="w-full accent-[#00FF88] mt-1"
                    />
                  </label>
                  <label>
                    Clip Audio ({Math.round(videoAudioVolume * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={videoAudioVolume}
                      onChange={(e) => setVideoAudioVolume(Number(e.target.value))}
                      className="w-full accent-[#00F0FF] mt-1"
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#CBD5E1]">Voiceover Narration Script</span>
                    {voiceoverScript && (
                      <button
                        type="button"
                        onClick={() =>
                          speakingVoiceover ? stopVoiceover() : playVoiceover(voiceoverScript, editorLang)
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-[#00F0FF] cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>{speakingVoiceover ? 'Stop Voice' : 'Preview Voiceover'}</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={voiceoverScript}
                    onChange={(e) => setVoiceoverScript(e.target.value)}
                    placeholder="Optional narration line (generated by AI Storyboard or typed here)..."
                    className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl p-2.5 text-xs text-[#F8FAFC]"
                  />
                </div>
              </section>

              {/* Step 4: Render & Export Video */}
              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">4. Render &amp; Export Video</h2>
                  {rendering ? (
                    <button
                      type="button"
                      onClick={() => renderAbortRef.current?.abort()}
                      className="px-3 py-1.5 rounded-xl bg-[#FF2A5F] text-white text-xs font-semibold cursor-pointer"
                    >
                      Cancel Render
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={clips.length === 0}
                      onClick={() => void handleRenderExport()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00FF88] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Render Video</span>
                    </button>
                  )}
                </div>

                {(rendering || renderStatus) && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] font-mono text-[#00F0FF]">
                      <span className="truncate">{renderStatus}</span>
                      <span>{renderPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#05050A] overflow-hidden border border-white/[0.08]">
                      <div
                        className="h-full bg-[#00F0FF] transition-all duration-200"
                        style={{ width: `${renderPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {renderedVideo && (
                  <div className="space-y-3 pt-1">
                    <video
                      src={renderedVideo.objectUrl}
                      controls
                      className="w-full max-h-72 rounded-xl bg-black border border-white/[0.1]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-[#94A3B8]">
                        {renderedVideo.width}x{renderedVideo.height} · {renderedVideo.durationSec}s ·{' '}
                        {renderedVideo.extension.toUpperCase()}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={downloadRenderedVideo}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void nativeAndroid.shareText(
                              `Created "${storyboardTitle || 'FURQUAN AI Video'}" (${renderedVideo.durationSec}s, ${aspectRatio}) in FURQUAN AI Video Studio!`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/[0.1] text-xs text-[#F8FAFC] cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : (
          /* Preserved Script, Hooks, TTS & Content Calendar View */
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 max-w-6xl">
            <div className="xl:col-span-5 space-y-5">
              <form onSubmit={handleGeneratePackage} className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                  <Film className="w-4 h-4 text-[#00F0FF]" />
                  <span>Create New Script &amp; Prompt Package</span>
                </div>

                <textarea
                  rows={3}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Topic idea (e.g. 'Top 5 Android 16 hidden AI features every developer should try')..."
                  className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as 'shorts' | 'reels' | 'youtube' | 'post')}
                    aria-label="Content format"
                    className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="shorts">YouTube Shorts</option>
                    <option value="reels">Instagram Reels</option>
                    <option value="youtube">YouTube Video</option>
                    <option value="post">Social Post</option>
                  </select>

                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as 'hinglish' | 'hindi' | 'english')}
                    aria-label="Content language"
                    className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="hinglish">Hinglish</option>
                    <option value="hindi">Hindi (हिंदी)</option>
                    <option value="english">English</option>
                  </select>

                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    aria-label="Content tone"
                    className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="energetic">Energetic &amp; Punchy</option>
                    <option value="educational">Educational &amp; Clear</option>
                    <option value="cinematic">Cinematic Storytelling</option>
                    <option value="analytical">Tech Deep-Dive</option>
                  </select>

                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    aria-label="Scheduled publish date"
                    className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs font-mono text-[#F8FAFC]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                    Duration: ~{durationSec}s
                    <input
                      type="range"
                      min={15}
                      max={180}
                      step={15}
                      value={durationSec}
                      onChange={(e) => setDurationSec(Number(e.target.value))}
                      className="w-28 ml-2 accent-[#00F0FF] align-middle"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={generating || !topic.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                    <span>{generating ? 'Generating...' : 'Generate Package'}</span>
                  </button>
                </div>
              </form>

              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#00F0FF]" />
                    <span>Content Calendar &amp; Organizer</span>
                  </h2>
                  <span className="text-[11px] text-[#94A3B8]">Approval required before publish</span>
                </div>

                {contentProjects.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-4 text-center">
                    No scripts scheduled yet. Generate your first Shorts/Reels package above.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {contentProjects.map((proj) => {
                      const isSelected = displayedProject?.id === proj.id;
                      return (
                        <div
                          key={proj.id}
                          className={`p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-[#00F0FF]/10 border-[#00F0FF]/45'
                              : 'bg-[#05050A]/75 border-white/[0.07] hover:border-white/[0.16]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveProject(proj)}
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-[#F8FAFC] truncate">{proj.title}</div>
                            <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                              {proj.scheduledDate} · {proj.format.toUpperCase()} ·{' '}
                              <span
                                className={
                                  proj.approvalStatus === 'approved' || proj.approvalStatus === 'exported'
                                    ? 'text-[#00FF88]'
                                    : 'text-[#FFB800]'
                                }
                              >
                                {proj.approvalStatus}
                              </span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteContentProject(proj.id)}
                            title="Delete project"
                            className="p-1.5 text-[#64748B] hover:text-[#FF2A5F] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            <div className="xl:col-span-7">
              {displayedProject ? (
                <div className="cyber-panel rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
                    <div>
                      <h2 className="text-sm font-semibold text-[#F8FAFC]">{displayedProject.title}</h2>
                      <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                        {displayedProject.format.toUpperCase()} · {displayedProject.language} · Scheduled{' '}
                        {displayedProject.scheduledDate}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {displayedProject.approvalStatus === 'draft' ? (
                        <button
                          type="button"
                          onClick={() => void updateContentProjectStatus(displayedProject.id, 'approved')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00FF88]/15 hover:bg-[#00FF88]/25 border border-[#00FF88]/45 text-[#00FF88] text-xs font-semibold cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Approve for Publishing</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-[#00FF88]">
                          <Check className="w-3.5 h-3.5" />
                          <span>{displayedProject.approvalStatus.toUpperCase()}</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => exportProjectMarkdown(displayedProject)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export .md</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#00F0FF]/[0.06] border border-[#00F0FF]/30 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#00F0FF]">
                      <span>0–3s Opening Hook</span>
                      <button
                        type="button"
                        onClick={() => copyField('hook', displayedProject.hook)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#CBD5E1] hover:text-white cursor-pointer"
                      >
                        {copiedKey === 'hook' ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'hook' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-xs text-[#F8FAFC] leading-relaxed">{displayedProject.hook}</p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                      <span>Scene-by-Scene Script</span>
                      <button
                        type="button"
                        onClick={() => copyField('script', displayedProject.script)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                      >
                        {copiedKey === 'script' ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'script' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-xs text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                      {displayedProject.script}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F8FAFC]">Voiceover Narration (TTS Preview)</span>
                      <div className="flex items-center gap-1.5">
                        {speakingVoiceover ? (
                          <button
                            type="button"
                            onClick={stopVoiceover}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF2A5F]/15 border border-[#FF2A5F]/40 text-[#FDA4AF] text-[11px] cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => playVoiceover(displayedProject.voiceoverText, displayedProject.language)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-[11px] cursor-pointer"
                          >
                            <Volume2 className="w-3 h-3" />
                            <span>Preview Voice</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[#CBD5E1] leading-relaxed">{displayedProject.voiceoverText}</p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                      <span className="inline-flex items-center gap-1.5">
                        <Hash className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Caption &amp; Hashtags
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          copyField('cap', `${displayedProject.caption}\n\n${displayedProject.hashtags.join(' ')}`)
                        }
                        className="text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                      >
                        {copiedKey === 'cap' ? 'Copied' : 'Copy all'}
                      </button>
                    </div>
                    <p className="text-xs text-[#CBD5E1]">{displayedProject.caption}</p>
                    <div className="text-xs font-mono text-[#00F0FF] leading-relaxed">
                      {displayedProject.hashtags.join(' ')}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="cyber-panel rounded-2xl p-10 text-center space-y-2">
                  <Film className="w-8 h-8 text-[#00F0FF] mx-auto opacity-75" />
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">Content Workspace Ready</h2>
                  <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
                    Enter a topic on the left to generate a complete Shorts, Reels, or YouTube script package with voiceover preview and publishing approval tracking.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
