export type AspectRatioOption = '9:16' | '16:9' | '1:1';
export type TransitionStyle = 'none' | 'fade' | 'slide';
export type MusicBedPreset = 'none' | 'cyber-ambient' | 'chill-lofi' | 'custom-audio';

export interface VideoTimelineClip {
  id: string;
  name: string;
  kind: 'video' | 'image';
  objectUrl: string;
  sourceDurationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  caption: string;
  transition: TransitionStyle;
  fitMode: 'cover' | 'contain';
}

export interface VideoRenderConfig {
  clips: VideoTimelineClip[];
  aspectRatio: AspectRatioOption;
  quality: '720p' | '1080p';
  fps?: number;
  musicPreset: MusicBedPreset;
  customAudioUrl?: string;
  musicVolume: number; // 0..1
  videoAudioVolume: number; // 0..1
  onProgress?: (pct: number, statusLabel: string) => void;
  signal?: AbortSignal;
}

export interface RenderedVideoOutput {
  blob: Blob;
  objectUrl: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  durationSec: number;
  width: number;
  height: number;
}

export function getOutputResolution(aspectRatio: AspectRatioOption, quality: '720p' | '1080p') {
  const scale = quality === '1080p' ? 1.5 : 1;
  if (aspectRatio === '9:16') {
    return { width: Math.round(720 * scale), height: Math.round(1280 * scale) };
  }
  if (aspectRatio === '16:9') {
    return { width: Math.round(1280 * scale), height: Math.round(720 * scale) };
  }
  return { width: Math.round(720 * scale), height: Math.round(720 * scale) };
}

export function computeClipDurationSec(clip: VideoTimelineClip): number {
  return Math.max(0.5, Number((clip.trimEndSec - clip.trimStartSec).toFixed(2)));
}

export function pickBestRecorderMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }
  const candidates: Array<{ mime: string; ext: 'mp4' | 'webm' }> = [
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) {
      return { mimeType: c.mime, extension: c.ext };
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

function drawMediaFrame(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  fitMode: 'cover' | 'contain',
  alpha = 1,
  offsetX = 0
) {
  if (!srcW || !srcH) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(offsetX, 0);

  const scale =
    fitMode === 'cover'
      ? Math.max(canvasW / srcW, canvasH / srcH)
      : Math.min(canvasW / srcW, canvasH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const x = (canvasW - drawW) / 2;
  const y = (canvasH - drawH) / 2;
  ctx.drawImage(source, x, y, drawW, drawH);
  ctx.restore();
}

function drawCaptionOverlay(
  ctx: CanvasRenderingContext2D,
  caption: string,
  canvasW: number,
  canvasH: number
) {
  const clean = caption.trim();
  if (!clean) return;

  ctx.save();
  const fontSize = Math.max(24, Math.round(canvasW * 0.044));
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxWidth = canvasW * 0.84;
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  const lineHeight = fontSize * 1.3;
  const boxH = lines.length * lineHeight + 28;
  const boxW = Math.min(
    canvasW * 0.9,
    Math.max(...lines.map((l) => ctx.measureText(l).width)) + 44
  );
  const boxX = (canvasW - boxW) / 2;
  const boxY = canvasH - boxH - Math.round(canvasH * 0.09);

  ctx.fillStyle = 'rgba(5, 8, 20, 0.78)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  lines.forEach((line, i) => {
    ctx.fillText(line, canvasW / 2, boxY + 14 + lineHeight * (i + 0.5));
  });
  ctx.restore();
}

function startAmbientMusicBed(
  audioCtx: AudioContext,
  dest: MediaStreamAudioDestinationNode,
  preset: 'cyber-ambient' | 'chill-lofi',
  volume: number
) {
  const master = audioCtx.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume)) * 0.25;
  master.connect(dest);

  const freqs = preset === 'cyber-ambient' ? [110, 164.81, 220, 329.63] : [130.81, 196, 246.94, 293.66];
  const oscs: OscillatorNode[] = [];
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = preset === 'cyber-ambient' ? 680 : 520;
  filter.connect(master);

  freqs.forEach((f, idx) => {
    const osc = audioCtx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.value = f;
    osc.connect(filter);
    osc.start();
    oscs.push(osc);
  });

  return () => {
    oscs.forEach((o) => {
      try {
        o.stop();
        o.disconnect();
      } catch {
        // Ignore stop race
      }
    });
    master.disconnect();
  };
}

export async function renderTimelineVideo(config: VideoRenderConfig): Promise<RenderedVideoOutput> {
  if (config.clips.length === 0) {
    throw new Error('Add at least one video or image clip to render.');
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder API is unavailable in this WebView/browser.');
  }

  const { width, height } = getOutputResolution(config.aspectRatio, config.quality);
  const fps = config.fps ?? 30;
  const { mimeType, extension } = pickBestRecorderMimeType();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize 2D canvas context.');

  const canvasStream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let stopMusicBed: (() => void) | null = null;
  let customAudioEl: HTMLAudioElement | null = null;

  try {
    audioCtx = new AudioContext();
    const audioDest = audioCtx.createMediaStreamDestination();

    if (config.musicPreset === 'cyber-ambient' || config.musicPreset === 'chill-lofi') {
      stopMusicBed = startAmbientMusicBed(audioCtx, audioDest, config.musicPreset, config.musicVolume);
    } else if (config.musicPreset === 'custom-audio' && config.customAudioUrl) {
      customAudioEl = new Audio(config.customAudioUrl);
      customAudioEl.loop = true;
      customAudioEl.volume = Math.max(0, Math.min(1, config.musicVolume));
      const srcNode = audioCtx.createMediaElementSource(customAudioEl);
      srcNode.connect(audioDest);
      await customAudioEl.play().catch(() => {});
    }

    audioDest.stream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
  } catch {
    // Proceed with video-only stream if AudioContext blocked
  }

  const recorder = new MediaRecorder(canvasStream, {
    mimeType,
    videoBitsPerSecond: config.quality === '1080p' ? 5_000_000 : 2_600_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (evt) => {
    if (evt.data && evt.data.size > 0) chunks.push(evt.data);
  };

  const recorderDone = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('Video recording stream failed.'));
  });

  const totalDurationSec = config.clips.reduce((acc, c) => acc + computeClipDurationSec(c), 0);
  let elapsedOverall = 0;

  recorder.start(250);

  try {
    for (let idx = 0; idx < config.clips.length; idx++) {
      if (config.signal?.aborted) throw new Error('Video render cancelled by user.');

      const clip = config.clips[idx];
      const clipDuration = computeClipDurationSec(clip);
      config.onProgress?.(
        Math.min(98, Math.round((elapsedOverall / Math.max(0.1, totalDurationSec)) * 100)),
        `Rendering clip ${idx + 1}/${config.clips.length}: ${clip.name}`
      );

      if (clip.kind === 'image') {
        const img = new Image();
        img.src = clip.objectUrl;
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error(`Failed to load image ${clip.name}`));
        });

        const totalFrames = Math.max(1, Math.round(clipDuration * fps));
        for (let f = 0; f < totalFrames; f++) {
          if (config.signal?.aborted) throw new Error('Video render cancelled by user.');
          const progressInClip = f / totalFrames;
          ctx.fillStyle = '#05050A';
          ctx.fillRect(0, 0, width, height);

          let alpha = 1;
          let offsetX = 0;
          if (clip.transition === 'fade' && progressInClip < 0.16) {
            alpha = progressInClip / 0.16;
          } else if (clip.transition === 'slide' && progressInClip < 0.18) {
            offsetX = (1 - progressInClip / 0.18) * (width * 0.25);
          }

          drawMediaFrame(
            ctx,
            img,
            img.naturalWidth,
            img.naturalHeight,
            width,
            height,
            clip.fitMode,
            alpha,
            offsetX
          );
          drawCaptionOverlay(ctx, clip.caption, width, height);

          elapsedOverall += 1 / fps;
          config.onProgress?.(
            Math.min(99, Math.round((elapsedOverall / totalDurationSec) * 100)),
            `Rendering clip ${idx + 1}/${config.clips.length}`
          );
          await new Promise((r) => window.setTimeout(r, 1000 / fps));
        }
      } else {
        const video = document.createElement('video');
        video.src = clip.objectUrl;
        video.muted = config.videoAudioVolume <= 0.01;
        video.volume = Math.max(0, Math.min(1, config.videoAudioVolume));
        video.playsInline = true;

        await new Promise<void>((res, rej) => {
          video.onloadeddata = () => res();
          video.onerror = () => rej(new Error(`Failed to decode video ${clip.name}`));
        });

        video.currentTime = Math.max(0, clip.trimStartSec);
        await new Promise<void>((res) => {
          video.onseeked = () => res();
          window.setTimeout(res, 250);
        });

        await video.play();
        const clipStartPerf = performance.now();

        while (true) {
          if (config.signal?.aborted) {
            video.pause();
            throw new Error('Video render cancelled by user.');
          }
          const playedSec = (performance.now() - clipStartPerf) / 1000;
          if (playedSec >= clipDuration || video.currentTime >= clip.trimEndSec || video.ended) {
            break;
          }

          ctx.fillStyle = '#05050A';
          ctx.fillRect(0, 0, width, height);
          const progressInClip = playedSec / clipDuration;
          const alpha = clip.transition === 'fade' && progressInClip < 0.14 ? progressInClip / 0.14 : 1;
          const offsetX =
            clip.transition === 'slide' && progressInClip < 0.14
              ? (1 - progressInClip / 0.14) * (width * 0.25)
              : 0;

          drawMediaFrame(
            ctx,
            video,
            video.videoWidth || width,
            video.videoHeight || height,
            width,
            height,
            clip.fitMode,
            alpha,
            offsetX
          );
          drawCaptionOverlay(ctx, clip.caption, width, height);

          config.onProgress?.(
            Math.min(99, Math.round(((elapsedOverall + playedSec) / totalDurationSec) * 100)),
            `Rendering clip ${idx + 1}/${config.clips.length}: ${clip.name}`
          );
          await new Promise((r) => window.setTimeout(r, 1000 / fps));
        }

        video.pause();
        elapsedOverall += clipDuration;
      }
    }
  } finally {
    stopMusicBed?.();
    customAudioEl?.pause();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await audioCtx?.close().catch(() => {});
  }

  const blob = await recorderDone;
  config.onProgress?.(100, 'Finalized video render');

  return {
    blob,
    objectUrl: URL.createObjectURL(blob),
    mimeType,
    extension,
    durationSec: Number(totalDurationSec.toFixed(1)),
    width,
    height,
  };
}
