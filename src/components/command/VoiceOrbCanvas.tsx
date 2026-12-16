import React, { useEffect, useRef } from 'react';
import type { OrbState } from '../../types/os';

interface VoiceOrbCanvasProps {
  state: OrbState;
  audioLevel: number; // 0..1 live microphone energy
  onToggleVoice: () => void;
  isListening: boolean;
}

const STATE_PALETTES: Record<OrbState, { primary: [number, number, number]; secondary: [number, number, number]; label: string }> = {
  idle: { primary: [0, 240, 255], secondary: [123, 44, 191], label: 'Standby · Tap Orb to Speak' },
  listening: { primary: [0, 240, 255], secondary: [0, 255, 136], label: 'Listening · Speak in English, Hindi or Hinglish' },
  thinking: { primary: [123, 44, 191], secondary: [0, 240, 255], label: 'Reasoning · Routing Neural Context' },
  executing: { primary: [0, 255, 136], secondary: [0, 240, 255], label: 'Executing · Dispatching Action' },
  error: { primary: [255, 42, 95], secondary: [255, 184, 0], label: 'Halted · Kill Switch Engaged' },
};

// Precomputed 3D Fibonacci sphere points
const PARTICLE_COUNT = 220;
const SPHERE_POINTS = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
  const phi = Math.acos(1 - (2 * (i + 0.5)) / PARTICLE_COUNT);
  const theta = Math.PI * (1 + Math.sqrt(5)) * i;
  return {
    x: Math.sin(phi) * Math.cos(theta),
    y: Math.cos(phi),
    z: Math.sin(phi) * Math.sin(theta),
    phase: (i * 0.37) % (Math.PI * 2),
  };
});

export const VoiceOrbCanvas: React.FC<VoiceOrbCanvasProps> = ({
  state,
  audioLevel,
  onToggleVoice,
  isListening,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const audioRef = useRef<number>(audioLevel);

  stateRef.current = state;
  audioRef.current = audioLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let t = 0;
    let smoothLevel = 0;
    let curR = 0;
    let curG = 240;
    let curB = 255;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(220, Math.floor(rect.width));
      const h = Math.max(180, Math.floor(rect.height));

      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const st = stateRef.current;
      const palette = STATE_PALETTES[st];
      const targetAudio = audioRef.current;
      smoothLevel += (targetAudio - smoothLevel) * 0.16;

      // Smooth color interpolation
      curR += (palette.primary[0] - curR) * 0.08;
      curG += (palette.primary[1] - curG) * 0.08;
      curB += (palette.primary[2] - curB) * 0.08;

      const rCol = Math.round(curR);
      const gCol = Math.round(curG);
      const bCol = Math.round(curB);
      const sec = palette.secondary;

      const cx = w / 2;
      const cy = h / 2;
      const baseRadius = Math.min(w, h) * 0.31;
      const pulse = baseRadius * (1 + smoothLevel * 0.24 + Math.sin(t * 2.2) * 0.025);

      // Ambient radial aura
      const aura = ctx.createRadialGradient(cx, cy, pulse * 0.12, cx, cy, pulse * 1.9);
      aura.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${0.32 + smoothLevel * 0.25})`);
      aura.addColorStop(0.45, `rgba(${sec[0]}, ${sec[1]}, ${sec[2]}, ${0.14 + smoothLevel * 0.12})`);
      aura.addColorStop(1, 'rgba(5, 5, 10, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, pulse * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // Orbital energy rings
      const speedMult = st === 'thinking' ? 2.4 : st === 'executing' ? 1.8 : st === 'listening' ? 1.5 : 0.7;
      for (let ring = 0; ring < 3; ring++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * (0.28 + ring * 0.14) * (ring % 2 === 0 ? 1 : -1) * speedMult);
        ctx.beginPath();
        const rx = pulse * (1.16 + ring * 0.13 + smoothLevel * 0.12);
        const ry = pulse * (0.36 + ring * 0.11);
        ctx.ellipse(0, 0, rx, ry, ring * 0.9, 0, Math.PI * 2);
        ctx.strokeStyle =
          ring === 1
            ? `rgba(${sec[0]}, ${sec[1]}, ${sec[2]}, ${0.42 + smoothLevel * 0.3})`
            : `rgba(${rCol}, ${gCol}, ${bCol}, ${0.34 + smoothLevel * 0.3})`;
        ctx.lineWidth = ring === 0 ? 1.6 : 1.1;
        ctx.stroke();
        ctx.restore();
      }

      // Audio frequency halo ticks when listening or active
      const barCount = 48;
      for (let i = 0; i < barCount; i++) {
        const ang = (i / barCount) * Math.PI * 2 + t * 0.3;
        const wave = Math.sin(i * 0.9 + t * 6) * 0.5 + 0.5;
        const barLen = 4 + (smoothLevel * 28 + (st === 'thinking' ? 10 : 3)) * wave;
        const rStart = pulse * 1.03;
        const x1 = cx + Math.cos(ang) * rStart;
        const y1 = cy + Math.sin(ang) * rStart;
        const x2 = cx + Math.cos(ang) * (rStart + barLen);
        const y2 = cy + Math.sin(ang) * (rStart + barLen);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${0.22 + smoothLevel * 0.55})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // 3D Particle Sphere
      const rotY = t * 0.55 * speedMult;
      const rotX = Math.sin(t * 0.35) * 0.45;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      for (let i = 0; i < SPHERE_POINTS.length; i++) {
        const p = SPHERE_POINTS[i];
        const deform = 1 + Math.sin(p.phase + t * 4.5) * (0.04 + smoothLevel * 0.16);
        const px = p.x * deform;
        const py = p.y * deform;
        const pz = p.z * deform;

        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;

        const depth = (z2 + 1.8) / 2.8;
        const sx = cx + x1 * pulse * (0.72 + depth * 0.34);
        const sy = cy + y2 * pulse * (0.72 + depth * 0.34);
        const radius = Math.max(0.9, depth * (2.4 + smoothLevel * 1.5));

        const mixSec = i % 4 === 0;
        ctx.fillStyle = mixSec
          ? `rgba(${sec[0]}, ${sec[1]}, ${sec[2]}, ${0.28 + depth * 0.68})`
          : `rgba(${rCol}, ${gCol}, ${bCol}, ${0.24 + depth * 0.74})`;
        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Inner dark glass core with bright rim
      const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, pulse * 0.42);
      coreGrad.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, 0.92)`);
      coreGrad.addColorStop(0.35, `rgba(${rCol}, ${gCol}, ${bCol}, 0.25)`);
      coreGrad.addColorStop(1, 'rgba(5, 5, 10, 0.75)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, pulse * 0.42, 0, Math.PI * 2);
      ctx.fill();

      t += prefersReducedMotion ? 0.004 : 0.018;
      if (!document.hidden) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const handleVisibility = () => {
      if (!document.hidden) {
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(render);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(render);
    }
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const paletteMeta = STATE_PALETTES[state];

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center select-none">
      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
        className="relative w-full h-full flex items-center justify-center cursor-pointer focus-visible:outline-none group"
      >
        <canvas ref={canvasRef} className="w-full h-full max-w-[440px]" />
      </button>
      <div className="absolute bottom-2.5 inset-x-0 flex items-center justify-center pointer-events-none">
        <span className="text-xs font-medium tracking-wide text-[#CBD5E1] px-3 py-1 rounded-md bg-[#05050A]/75 border border-white/[0.07]">
          {paletteMeta.label}
        </span>
      </div>
    </div>
  );
};
