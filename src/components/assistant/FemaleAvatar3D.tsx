import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { AssistantMood, AvatarConfig } from '../../types/os';

interface FemaleAvatar3DProps {
  mood: AssistantMood;
  audioLevel: number; // 0..1 from mic or TTS speechPulse
  config: AvatarConfig;
  className?: string;
}

const AURA_HEX: Record<AvatarConfig['auraColor'], number> = {
  cyan: 0x00f0ff,
  'electric-blue': 0x0088ff,
  violet: 0xa855f7,
  emerald: 0x00ff88,
};

const HAIR_HEX: Record<AvatarConfig['hairTint'], number> = {
  midnight: 0x111827,
  silver: 0xcbd5e1,
  sapphire: 0x1e3a8a,
};

const MOOD_LABELS: Record<AssistantMood, { badge: string; accent: string }> = {
  idle: { badge: 'ONLINE · STANDBY', accent: '#00F0FF' },
  talking: { badge: 'SPEAKING · LIP-SYNC', accent: '#00F0FF' },
  listening: { badge: 'LISTENING · MIC ACTIVE', accent: '#00FF88' },
  thinking: { badge: 'PROCESSING · REASONING', accent: '#C084FC' },
  greeting: { badge: 'WELCOME · READY', accent: '#00F0FF' },
  completed: { badge: 'TASK COMPLETED', accent: '#00FF88' },
  error: { badge: 'ATTENTION · CHECK INPUT', accent: '#FF2A5F' },
};

export const FemaleAvatar3D: React.FC<FemaleAvatar3DProps> = ({
  mood,
  audioLevel,
  config,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const moodRef = useRef<AssistantMood>(mood);
  const audioRef = useRef<number>(audioLevel);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const greetingStartRef = useRef<number>(performance.now());

  useEffect(() => {
    moodRef.current = mood;
    if (mood === 'greeting' || mood === 'completed' || mood === 'error') {
      greetingStartRef.current = performance.now();
    }
  }, [mood]);

  useEffect(() => {
    audioRef.current = audioLevel;
  }, [audioLevel]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth || 320, 220);
    const height = Math.max(container.clientHeight || 320, 220);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const gl = renderer.getContext();
    const debugInfo = gl?.getExtension('WEBGL_debug_renderer_info');
    const rendererString = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
      : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererString);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    container.replaceChildren(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0, 0.35, 3.85);
    camera.lookAt(0, 0.2, 0);

    // Three-point Studio Lighting
    const ambient = new THREE.AmbientLight(0x93c5fd, 0.65);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.55);
    keyLight.position.set(2.2, 3.2, 3.0);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    fillLight.position.set(-2.6, 1.0, 2.2);
    scene.add(fillLight);

    const auraColorHex = AURA_HEX[config.auraColor];
    const rimLight = new THREE.PointLight(auraColorHex, 2.2, 8);
    rimLight.position.set(0, 1.4, -2.0);
    scene.add(rimLight);

    // Materials customized by AvatarConfig
    const suitBaseHex =
      config.style === 'pearl-tech'
        ? 0xe2e8f0
        : config.style === 'holo-core'
          ? 0x09152b
          : 0x0f172a;
    const skinHex = config.style === 'holo-core' ? 0xdbeafe : 0xf2d3c4;

    const skinMat = new THREE.MeshPhysicalMaterial({
      color: skinHex,
      roughness: config.style === 'holo-core' ? 0.25 : 0.42,
      metalness: config.style === 'holo-core' ? 0.35 : 0.04,
      clearcoat: config.style === 'holo-core' ? 0.7 : 0.15,
      emissive: config.style === 'holo-core' ? auraColorHex : 0x000000,
      emissiveIntensity: config.style === 'holo-core' ? 0.14 : 0,
    });

    const suitMat = new THREE.MeshStandardMaterial({
      color: suitBaseHex,
      roughness: 0.32,
      metalness: 0.72,
    });

    const hairMat = new THREE.MeshStandardMaterial({
      color: HAIR_HEX[config.hairTint],
      roughness: 0.38,
      metalness: 0.28,
    });

    const accentMat = new THREE.MeshStandardMaterial({
      color: auraColorHex,
      emissive: auraColorHex,
      emissiveIntensity: 1.45,
      roughness: 0.18,
      metalness: 0.3,
    });

    const irisMat = new THREE.MeshStandardMaterial({
      color: auraColorHex,
      emissive: auraColorHex,
      emissiveIntensity: 1.8,
      roughness: 0.1,
    });

    const lipMat = new THREE.MeshStandardMaterial({
      color: config.style === 'holo-core' ? auraColorHex : 0xc96b7b,
      emissive: config.style === 'holo-core' ? auraColorHex : 0x45121d,
      emissiveIntensity: config.style === 'holo-core' ? 0.65 : 0.2,
      roughness: 0.3,
    });

    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x080c14,
      roughness: 0.6,
    });

    // Root Character Rig
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const torsoGroup = new THREE.Group();
    rootGroup.add(torsoGroup);

    // Sculpted Shoulders & Cyber-Collar
    const chestGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.75, 28);
    const chestMesh = new THREE.Mesh(chestGeo, suitMat);
    chestMesh.position.set(0, -0.58, 0);
    chestMesh.scale.set(1.18, 1, 0.68);
    torsoGroup.add(chestMesh);

    const collarGeo = new THREE.TorusGeometry(0.32, 0.042, 14, 36);
    const collarMesh = new THREE.Mesh(collarGeo, accentMat);
    collarMesh.position.set(0, -0.22, 0.03);
    collarMesh.rotation.x = Math.PI / 2 - 0.18;
    torsoGroup.add(collarMesh);

    const coreEmblemGeo = new THREE.OctahedronGeometry(0.085, 1);
    const coreEmblem = new THREE.Mesh(coreEmblemGeo, accentMat);
    coreEmblem.position.set(0, -0.5, 0.36);
    coreEmblem.scale.set(1, 1.35, 0.5);
    torsoGroup.add(coreEmblem);

    // Graceful Neck
    const neckGeo = new THREE.CylinderGeometry(0.115, 0.145, 0.34, 24);
    const neckMesh = new THREE.Mesh(neckGeo, skinMat);
    neckMesh.position.set(0, -0.06, -0.02);
    torsoGroup.add(neckMesh);

    // Articulated Head Pivot
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.36, 0);
    torsoGroup.add(headGroup);

    // Sculpted Oval Female Head + Chin Taper
    const craniumGeo = new THREE.SphereGeometry(0.33, 32, 32);
    const cranium = new THREE.Mesh(craniumGeo, skinMat);
    cranium.scale.set(0.86, 1.08, 0.92);
    headGroup.add(cranium);

    const jawGeo = new THREE.SphereGeometry(0.24, 24, 20);
    const jawMesh = new THREE.Mesh(jawGeo, skinMat);
    jawMesh.position.set(0, -0.13, 0.05);
    jawMesh.scale.set(0.82, 0.92, 0.88);
    headGroup.add(jawMesh);

    // Nose Sculpt
    const noseGeo = new THREE.ConeGeometry(0.032, 0.11, 12);
    const noseMesh = new THREE.Mesh(noseGeo, skinMat);
    noseMesh.position.set(0, -0.03, 0.31);
    noseMesh.rotation.x = Math.PI * 0.2;
    headGroup.add(noseMesh);

    // Styled Futuristic Hair Crown + Side Locks
    const hairCapGeo = new THREE.SphereGeometry(0.355, 28, 24, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const hairCap = new THREE.Mesh(hairCapGeo, hairMat);
    hairCap.position.set(0, 0.03, -0.03);
    hairCap.scale.set(0.9, 1.07, 0.98);
    hairCap.rotation.x = -0.22;
    headGroup.add(hairCap);

    const leftHairGeo = new THREE.CapsuleGeometry(0.095, 0.36, 8, 16);
    const leftHair = new THREE.Mesh(leftHairGeo, hairMat);
    leftHair.position.set(-0.27, -0.06, -0.02);
    leftHair.rotation.z = -0.14;
    headGroup.add(leftHair);

    const rightHair = new THREE.Mesh(leftHairGeo, hairMat);
    rightHair.position.set(0.27, -0.06, -0.02);
    rightHair.rotation.z = 0.14;
    headGroup.add(rightHair);

    const backHairGeo = new THREE.CapsuleGeometry(0.24, 0.34, 8, 16);
    const backHair = new THREE.Mesh(backHairGeo, hairMat);
    backHair.position.set(0, -0.09, -0.16);
    backHair.scale.set(1.15, 1, 0.72);
    headGroup.add(backHair);

    // Eyes (Left & Right Groups for Blinking + Gaze)
    const eyeGroups: THREE.Group[] = [];
    const irisMeshes: THREE.Mesh[] = [];
    [-0.105, 0.105].forEach((xPos) => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(xPos, 0.04, 0.255);

      const scleraGeo = new THREE.SphereGeometry(0.052, 16, 16);
      const sclera = new THREE.Mesh(
        scleraGeo,
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 })
      );
      sclera.scale.set(1.15, 0.72, 0.55);
      eyeGroup.add(sclera);

      const irisGeo = new THREE.SphereGeometry(0.028, 14, 14);
      const iris = new THREE.Mesh(irisGeo, irisMat);
      iris.position.set(0, 0, 0.022);
      iris.scale.set(1, 1, 0.5);
      eyeGroup.add(iris);
      irisMeshes.push(iris);

      const pupilGeo = new THREE.SphereGeometry(0.013, 12, 12);
      const pupil = new THREE.Mesh(pupilGeo, darkMat);
      pupil.position.set(0, 0, 0.032);
      eyeGroup.add(pupil);

      // Subtle brow arc
      const browGeo = new THREE.CapsuleGeometry(0.009, 0.075, 4, 8);
      const brow = new THREE.Mesh(browGeo, hairMat);
      brow.position.set(0, 0.068, 0.01);
      brow.rotation.z = xPos < 0 ? 1.46 : -1.46;
      eyeGroup.add(brow);

      headGroup.add(eyeGroup);
      eyeGroups.push(eyeGroup);
    });

    // Articulated Lips & Mouth Cavity (Real-Time Lip Sync)
    const mouthCavityGeo = new THREE.SphereGeometry(0.048, 14, 12);
    const mouthCavity = new THREE.Mesh(mouthCavityGeo, darkMat);
    mouthCavity.position.set(0, -0.155, 0.258);
    mouthCavity.scale.set(1.25, 0.12, 0.4);
    headGroup.add(mouthCavity);

    const upperLipGeo = new THREE.CapsuleGeometry(0.013, 0.068, 6, 12);
    const upperLip = new THREE.Mesh(upperLipGeo, lipMat);
    upperLip.position.set(0, -0.145, 0.278);
    upperLip.rotation.z = Math.PI / 2;
    headGroup.add(upperLip);

    const lowerLip = new THREE.Mesh(upperLipGeo, lipMat);
    lowerLip.position.set(0, -0.165, 0.274);
    lowerLip.rotation.z = Math.PI / 2;
    headGroup.add(lowerLip);

    // Cyber Visor Earpiece Rings
    const earGeo = new THREE.TorusGeometry(0.065, 0.014, 10, 24);
    [-0.315, 0.315].forEach((xSide) => {
      const earRing = new THREE.Mesh(earGeo, accentMat);
      earRing.position.set(xSide, 0.02, -0.02);
      earRing.rotation.y = Math.PI / 2;
      headGroup.add(earRing);
    });

    // Floating Holographic Orbital Rings
    const outerRingGeo = new THREE.TorusGeometry(1.12, 0.012, 12, 72);
    const outerRing = new THREE.Mesh(outerRingGeo, accentMat);
    outerRing.position.set(0, 0.12, -0.35);
    scene.add(outerRing);

    const innerRingGeo = new THREE.TorusGeometry(0.86, 0.008, 10, 64);
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0088ff,
      emissiveIntensity: 0.9,
      transparent: true,
      opacity: 0.65,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.position.set(0, 0.12, -0.25);
    scene.add(innerRing);

    // Lightweight Ambient Hologram Particles (36 points)
    const particleCount = 36;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2;
      const radius = 0.85 + Math.random() * 0.65;
      pPositions[i * 3] = Math.cos(angle) * radius;
      pPositions[i * 3 + 1] = (Math.random() - 0.35) * 1.6;
      pPositions[i * 3 + 2] = Math.sin(angle) * radius * 0.45 - 0.25;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: auraColorHex,
      size: 0.032,
      transparent: true,
      opacity: 0.72,
    });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerRef.current.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    };
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 180);
      const h = Math.max(entry.contentRect.height, 180);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let paused = document.hidden;
    const onVisibility = () => {
      paused = document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const startTime = performance.now();
    let smoothedMouth = 0;
    let blinkTimer = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      if (paused) return;

      const now = performance.now();
      const t = (now - startTime) * 0.001;
      const sinceState = (now - greetingStartRef.current) * 0.001;
      const activeMood = moodRef.current;
      const lvl = Math.min(1, Math.max(0, audioRef.current));

      // State-specific aura tint & emissive intensity
      const targetAuraHex =
        activeMood === 'listening'
          ? 0x00ff88
          : activeMood === 'completed'
            ? 0x00ff88
            : activeMood === 'error'
              ? 0xff2a5f
              : activeMood === 'thinking'
                ? 0xc084fc
                : auraColorHex;

      const desiredColor = new THREE.Color(targetAuraHex);
      accentMat.color.lerp(desiredColor, 0.08);
      accentMat.emissive.lerp(desiredColor, 0.08);
      irisMat.color.lerp(desiredColor, 0.12);
      irisMat.emissive.lerp(desiredColor, 0.12);
      rimLight.color.lerp(desiredColor, 0.1);
      pMat.color.lerp(desiredColor, 0.08);

      // Subtle Breathing Motion
      torsoGroup.position.y = Math.sin(t * 1.65) * 0.022;
      coreEmblem.rotation.y = t * 0.9;
      coreEmblem.scale.setScalar(1 + (activeMood === 'talking' ? lvl * 0.28 : Math.sin(t * 2.5) * 0.06));

      // Natural Blinking every ~3.4s
      blinkTimer += 0.016;
      const blinkCycle = blinkTimer % 3.4;
      const blinkScale =
        blinkCycle > 3.24 && blinkCycle < 3.38
          ? Math.max(0.08, Math.abs(Math.sin(((blinkCycle - 3.24) / 0.14) * Math.PI * 2)))
          : 1;
      eyeGroups.forEach((eg) => {
        eg.scale.y = THREE.MathUtils.lerp(eg.scale.y, blinkScale, 0.55);
      });

      // Head Choreography by Mood
      let targetYaw = pointerRef.current.x * 0.18 + Math.sin(t * 0.65) * 0.06;
      let targetPitch = -pointerRef.current.y * 0.1 + Math.sin(t * 0.9) * 0.03;
      let targetRoll = Math.sin(t * 0.45) * 0.025;

      if (activeMood === 'listening') {
        targetPitch = 0.06 + Math.sin(t * 2.2) * 0.025;
        targetRoll = 0.08;
      } else if (activeMood === 'thinking') {
        targetYaw = 0.16 + Math.sin(t * 1.4) * 0.08;
        targetPitch = -0.09;
        targetRoll = -0.06;
      } else if (activeMood === 'greeting') {
        targetPitch = sinceState < 1.2 ? Math.sin(sinceState * Math.PI * 2.5) * 0.12 : 0.02;
        targetRoll = Math.sin(t * 1.8) * 0.05;
      } else if (activeMood === 'completed') {
        targetPitch = sinceState < 0.9 ? Math.sin(sinceState * Math.PI * 3) * 0.14 : 0;
      } else if (activeMood === 'error') {
        targetYaw = sinceState < 0.85 ? Math.sin(sinceState * Math.PI * 6) * 0.18 : 0;
      } else if (activeMood === 'talking') {
        targetPitch = Math.sin(t * 4.2) * (0.04 + lvl * 0.06);
        targetYaw = Math.sin(t * 1.9) * 0.08;
      }

      headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, targetYaw, 0.08);
      headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, targetPitch, 0.08);
      headGroup.rotation.z = THREE.MathUtils.lerp(headGroup.rotation.z, targetRoll, 0.08);

      // Real-Time Lip Synchronization
      const targetMouth =
        activeMood === 'talking'
          ? Math.min(1, Math.max(0.18, lvl * 0.95 + Math.abs(Math.sin(t * 15)) * 0.28))
          : activeMood === 'listening'
            ? 0.05
            : 0;
      smoothedMouth = THREE.MathUtils.lerp(smoothedMouth, targetMouth, 0.36);

      lowerLip.position.y = -0.165 - smoothedMouth * 0.036;
      upperLip.position.y = -0.145 + smoothedMouth * 0.01;
      mouthCavity.scale.y = 0.12 + smoothedMouth * 0.92;

      // Orbital Halo Rings & Particles
      const ringSpeed = activeMood === 'thinking' ? 1.5 : activeMood === 'listening' ? 1.1 : 0.38;
      outerRing.rotation.z = t * ringSpeed * 0.35;
      outerRing.rotation.x = Math.sin(t * 0.5) * 0.12;
      innerRing.rotation.z = -t * ringSpeed * 0.55;
      innerRing.rotation.y = Math.cos(t * 0.45) * 0.14;
      particles.rotation.y = t * 0.14;

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, [config.auraColor, config.hairTint, config.style]);

  const statusMeta = MOOD_LABELS[mood];

  if (webglFailed) {
    // Graceful Holographic SVG Fallback when WebGL is disabled
    return (
      <div className={`relative flex items-center justify-center ${className}`}>
        <div className="relative w-52 h-52 rounded-full border border-[#00F0FF]/45 bg-[#050814]/85 flex flex-col items-center justify-center shadow-[0_0_50px_rgba(0,240,255,0.2)]">
          <div className="w-20 h-20 rounded-full bg-gradient-to-b from-[#00F0FF]/40 to-[#0088FF]/30 border border-[#00F0FF]/60 animate-pulse" />
          <span className="mt-3 text-[11px] font-mono tracking-wider text-[#00F0FF]">
            {statusMeta.badge}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full select-none ${className}`}>
      <div ref={containerRef} className="w-full h-full" />
      <div
        className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/10 text-[10px] font-mono tracking-wider whitespace-nowrap flex items-center gap-1.5"
        style={{ color: statusMeta.accent }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full animate-pulse"
          style={{ backgroundColor: statusMeta.accent }}
        />
        <span>{statusMeta.badge}</span>
      </div>
    </div>
  );
};
