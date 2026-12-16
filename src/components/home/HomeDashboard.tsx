import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Code2,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  Send,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { routeAssistantIntent } from '../../services/intentRouter';
import { speakWithLipSync } from '../../services/ttsHelper';
import { playConfirmChime, playWakeChime } from '../../services/soundFx';
import { FemaleAvatar3D } from '../assistant/FemaleAvatar3D';
import { VoiceOrbCanvas } from '../command/VoiceOrbCanvas';
import { AdBannerSlot } from '../monetization/AdBannerSlot';
import { admobService } from '../../services/admobService';
import type { AvatarConfig } from '../../types/os';

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
      isFinal: boolean;
    };
    length: number;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const HomeDashboard: React.FC = () => {
  const {
    startupProfile,
    assistantMood,
    setAssistantMood,
    orbState,
    setOrbState,
    avatarConfig,
    updateAvatarConfig,
    isSpeaking,
    setIsSpeaking,
    speechPulse,
    setSpeechPulse,
    voiceLanguage,
    setVoiceLanguage,
    ttsEnabled,
    toggleTts,
    ttsVoiceName,
    ttsVoiceGender,
    setTtsVoiceGender,
    wakeWordEnabled,
    toggleWakeWord,
    conversations,
    selectConversation,
    setActiveTab,
    startNewMission,
    workspaceFiles,
    sendFilesToVideoStudio,
    setDevPromptDraft,
    queueCommand,
    subAgents,
    memories,
    deviceControls,
    selectedModel,
    persona,
    addLog,
    addMessage,
    createAbortController,
  } = useOSStore();

  const [promptInput, setPromptInput] = useState('');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [liveReply, setLiveReply] = useState<string>('');
  const [isSending, setIsSending] = useState(false);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const stopTtsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setAssistantMood('greeting');
    const timer = window.setTimeout(() => {
      if (useOSStore.getState().assistantMood === 'greeting') {
        setAssistantMood('idle');
      }
    }, 2400);
    return () => {
      window.clearTimeout(timer);
      stopMicMeter();
      recRef.current?.stop();
      stopTtsRef.current?.();
    };
  }, [setAssistantMood]);

  const stopMicMeter = () => {
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  };

  const startMicMeter = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setMicLevel(Math.min(1, sum / data.length / 170));
        rafRef.current = window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Optional meter if browser denies hardware visualization
    }
  };

  const speakAssistant = (text: string) => {
    if (!ttsEnabled || !text.trim()) return;
    stopTtsRef.current?.();
    stopTtsRef.current = speakWithLipSync(text, {
      lang: voiceLanguage,
      voiceName: ttsVoiceName,
      genderPref: ttsVoiceGender,
      onStart: () => {
        setIsSpeaking(true);
        setAssistantMood('talking');
      },
      onSyllable: (energy) => setSpeechPulse(energy),
      onEnd: () => {
        setIsSpeaking(false);
        setSpeechPulse(0);
        setAssistantMood('idle');
      },
    });
  };

  const stopListening = () => {
    recRef.current?.stop();
    stopMicMeter();
    setIsListening(false);
    setOrbState('idle');
    setAssistantMood('idle');
  };

  const startListening = () => {
    if (isListening) {
      stopListening();
      return;
    }
    const Ctor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!Ctor) {
      addLog('warn', 'VOICE', 'SpeechRecognition API is unavailable in this browser. Type your command below.');
      setAssistantMood('error');
      return;
    }

    stopTtsRef.current?.();
    const rec = new Ctor();
    rec.lang = voiceLanguage;
    rec.continuous = false;
    rec.interimResults = true;

    rec.onresult = (evt) => {
      const idx = evt.results.length - 1;
      const result = evt.results[idx];
      const text = result?.[0]?.transcript ?? '';
      setPromptInput(text);
      if (result?.isFinal && text.trim()) {
        stopListening();
        void executeCommand(text.trim());
      }
    };

    rec.onerror = () => {
      stopListening();
      setAssistantMood('error');
    };

    rec.onend = () => {
      stopMicMeter();
      setIsListening(false);
    };

    recRef.current = rec;
    try {
      playWakeChime();
      rec.start();
      setIsListening(true);
      setOrbState('listening');
      setAssistantMood('listening');
      void startMicMeter();
    } catch {
      setIsListening(false);
    }
  };

  const executeCommand = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || isSending) return;

    setPromptInput('');
    setLiveReply('');
    setAssistantMood('thinking');
    setOrbState('thinking');

    // 1. Check intelligent voice/text intent router first
    const routed = await routeAssistantIntent(clean, {
      workspaceFiles,
      setActiveTab,
      startNewMission,
      sendFilesToVideoStudio,
      setDevPromptDraft,
      queueCommand,
      addLog,
    });

    if (routed.handled) {
      setLiveReply(routed.spokenResponse);
      setAssistantMood('completed');
      playConfirmChime();
      speakAssistant(routed.spokenResponse);
      return;
    }

    // 2. Otherwise stream/respond cleanly via built-in AI & log into active Chat
    setIsSending(true);
    admobService.setAiBusy(true);
    addMessage({
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: Date.now(),
    });

    try {
      const ctrl = createAbortController();
      let streamed = '';
      const res = await apiClient.streamCommand(
        {
          prompt: clean,
          history: [],
          persona,
          modelPreference: selectedModel.includes(':') ? 'auto' : selectedModel,
          memoryContext: memories.slice(0, 4).map((m) => `${m.title}: ${m.content}`).join('\n'),
          deviceContext: `Battery/Controls: Wi-Fi=${deviceControls.wifi}, DND=${deviceControls.dnd}`,
        },
        {
          onChunk: (delta) => {
            streamed += delta;
            setLiveReply(streamed);
          },
        },
        ctrl.signal
      );

      const finalReply = res.reply || streamed || 'Completed.';
      setLiveReply(finalReply);
      addMessage({
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: finalReply,
        timestamp: Date.now(),
        modelUsed: res.modelUsed,
        routeReason: res.routeReason,
        latencyMs: res.latencyMs,
      });
      setAssistantMood('completed');
      setOrbState('idle');
      speakAssistant(finalReply.replace(/[#`*]/g, '').slice(0, 320));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI engine right now.';
      setLiveReply(msg);
      setAssistantMood('error');
      setOrbState('error');
      addLog('error', 'HOME', msg);
    } finally {
      setIsSending(false);
      admobService.setAiBusy(false);
    }
  };

  const activeAudioEnergy = isSpeaking ? speechPulse : isListening ? micLevel : 0;
  const activeAgentsCount = subAgents.filter((a) => a.status === 'working').length;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-4 pb-20 md:pb-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Hero Assistant Stage */}
        <section className="relative cyber-panel rounded-3xl overflow-hidden border border-[#00F0FF]/20 bg-gradient-to-b from-[#070B16] via-[#05050A] to-[#05050A] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-mono tracking-widest uppercase text-[#00F0FF]">
                FURQUAN AI · PERSONAL AGENT
              </span>
              <h1 className="text-lg sm:text-xl font-bold text-[#F8FAFC] mt-0.5">
                {startupProfile.greetingLine || 'Welcome back'}, {startupProfile.displayName || 'Furquan'}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={voiceLanguage}
                onChange={(e) => setVoiceLanguage(e.target.value as 'en-IN' | 'hi-IN' | 'en-US')}
                aria-label="Assistant voice language"
                className="bg-[#05050A] border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-xs text-[#F8FAFC]"
              >
                <option value="en-IN">English (India)</option>
                <option value="hi-IN">Hindi (हिंदी)</option>
                <option value="en-US">English (US)</option>
              </select>

              <button
                type="button"
                onClick={toggleTts}
                title={ttsEnabled ? 'Mute voice output' : 'Enable voice output'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer ${
                  ttsEnabled
                    ? 'bg-[#00F0FF]/12 border-[#00F0FF]/35 text-[#00F0FF]'
                    : 'bg-[#05050A] border-white/[0.1] text-[#94A3B8]'
                }`}
              >
                {ttsEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{ttsEnabled ? 'Voice On' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setCustomizeOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer ${
                  customizeOpen
                    ? 'bg-[#0088FF]/20 border-[#0088FF]/45 text-[#93C5FD]'
                    : 'bg-white/[0.04] border-white/[0.1] text-[#CBD5E1] hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Customize</span>
              </button>
            </div>
          </div>

          {/* Avatar Customization Panel */}
          {customizeOpen && (
            <div className="mt-4 p-4 rounded-2xl bg-[#05050A]/90 border border-white/[0.1] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-[#94A3B8] mb-1">3D Female Avatar</div>
                <button
                  type="button"
                  onClick={() => updateAvatarConfig({ enabled: !avatarConfig.enabled })}
                  className={`w-full py-2 rounded-lg font-semibold border cursor-pointer ${
                    avatarConfig.enabled
                      ? 'bg-[#00FF88]/15 border-[#00FF88]/40 text-[#00FF88]'
                      : 'bg-white/[0.04] border-white/[0.1] text-[#CBD5E1]'
                  }`}
                >
                  {avatarConfig.enabled ? 'Avatar Enabled' : 'Avatar Disabled (Orb)'}
                </button>
              </div>

              <div>
                <label className="text-[11px] text-[#94A3B8] block mb-1">Avatar Style</label>
                <select
                  value={avatarConfig.style}
                  onChange={(e) => updateAvatarConfig({ style: e.target.value as AvatarConfig['style'] })}
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="cyber-suit">Cyber Suit</option>
                  <option value="holo-core">Holo Core</option>
                  <option value="pearl-tech">Pearl Tech</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-[#94A3B8] block mb-1">Hologram Aura</label>
                <select
                  value={avatarConfig.auraColor}
                  onChange={(e) => updateAvatarConfig({ auraColor: e.target.value as AvatarConfig['auraColor'] })}
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="cyan">Electric Cyan</option>
                  <option value="electric-blue">Deep Blue</option>
                  <option value="violet">Neon Violet</option>
                  <option value="emerald">Emerald</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-[#94A3B8] block mb-1">Hair Finish</label>
                <select
                  value={avatarConfig.hairTint}
                  onChange={(e) => updateAvatarConfig({ hairTint: e.target.value as AvatarConfig['hairTint'] })}
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="midnight">Midnight</option>
                  <option value="silver">Silver Chrome</option>
                  <option value="sapphire">Sapphire</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-[#94A3B8] block mb-1">Voice Persona</label>
                <div className="flex gap-1.5">
                  <select
                    value={ttsVoiceGender}
                    onChange={(e) => setTtsVoiceGender(e.target.value as 'auto' | 'female' | 'male')}
                    className="flex-1 bg-[#0D1117] border border-white/[0.1] rounded-lg px-2 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="auto">Device Auto</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      speakAssistant(
                        voiceLanguage === 'hi-IN'
                          ? 'नमस्ते! मैं फुरकान एआई हूँ, आपकी मदद के लिए तैयार हूँ।'
                          : 'Hello! I am FURQUAN AI, your personal assistant. How can we help today?'
                      )
                    }
                    className="px-2.5 py-2 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] font-semibold cursor-pointer"
                  >
                    Test
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Center 3D Female AI Assistant Stage */}
          <div className="mt-3 h-[280px] sm:h-[330px] w-full flex items-center justify-center relative">
            {avatarConfig.enabled ? (
              <FemaleAvatar3D
                mood={assistantMood}
                audioLevel={activeAudioEnergy}
                config={avatarConfig}
              />
            ) : (
              <div className="flex flex-col items-center justify-center">
                <VoiceOrbCanvas
                  state={orbState}
                  audioLevel={activeAudioEnergy}
                  isListening={isListening}
                  onToggleVoice={startListening}
                />
                <span className="mt-2 text-[11px] font-mono text-[#00F0FF] uppercase">
                  Holographic Voice Orb · {orbState}
                </span>
              </div>
            )}
          </div>

          {/* Voice Activity Bar + Stop / Wake Controls */}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
            {isListening ? (
              <button
                type="button"
                onClick={stopListening}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF2A5F] text-white text-xs font-semibold shadow-[0_0_20px_rgba(255,42,95,0.35)] cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Listening</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startListening}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/45 text-[#00F0FF] text-xs font-semibold cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Speak ({voiceLanguage === 'hi-IN' ? 'हिंदी' : 'EN/HI'})</span>
              </button>
            )}

            {isSpeaking && (
              <button
                type="button"
                onClick={() => {
                  stopTtsRef.current?.();
                  setIsSpeaking(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFB800]/15 border border-[#FFB800]/40 text-[#FFB800] text-xs font-semibold cursor-pointer"
              >
                <MicOff className="w-3.5 h-3.5" />
                <span>Stop Voice</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleWakeWord}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                wakeWordEnabled
                  ? 'bg-[#00FF88]/12 border-[#00FF88]/40 text-[#00FF88]'
                  : 'bg-[#05050A] border-white/[0.1] text-[#94A3B8]'
              }`}
              title='Foreground Voice Wake-Word ("Hey Furquan")'
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Wake-Word: {wakeWordEnabled ? 'ON' : 'OFF'}</span>
            </button>

            {/* Live Voice Activity Meter */}
            <div className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#05050A] border border-white/[0.08]" aria-label="Voice activity meter">
              {[0.2, 0.45, 0.7, 0.9, 0.65, 0.35].map((thresh, i) => (
                <span
                  key={i}
                  className="w-1 rounded-full transition-all duration-100"
                  style={{
                    height: `${Math.round(6 + (activeAudioEnergy > thresh * 0.5 ? activeAudioEnergy * 14 : 2))}px`,
                    backgroundColor: isListening ? '#00FF88' : isSpeaking ? '#00F0FF' : '#334155',
                  }}
                />
              ))}
            </div>
          </div>

          {/* Text Command Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeCommand(promptInput);
            }}
            className="mt-4 flex items-center gap-2 max-w-3xl mx-auto"
          >
            <input
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder='Ask anything or say "Open YouTube", "Find my video", "Create a website", "Start a new chat"...'
              className="flex-1 bg-[#05050A] border border-white/[0.12] rounded-2xl px-4 py-3 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#00F0FF]"
            />
            <button
              type="submit"
              disabled={isSending || !promptInput.trim()}
              className="inline-flex items-center gap-1.5 px-5 py-3 rounded-2xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-40 text-[#05050A] text-sm font-semibold cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>{isSending ? 'Running' : 'Send'}</span>
            </button>
          </form>

          {liveReply && (
            <div className="mt-3 max-w-3xl mx-auto p-3.5 rounded-2xl bg-[#05050A]/90 border border-[#00F0FF]/30 text-xs text-[#E2E8F0] leading-relaxed whitespace-pre-wrap">
              {liveReply}
            </div>
          )}
        </section>

        {/* Quick Task Shortcuts */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'AI Chat', sub: 'Stream & Search', icon: MessageSquare, color: '#00F0FF', tab: 'command' as const },
            { label: 'Agent Team', sub: `${activeAgentsCount > 0 ? `${activeAgentsCount} active` : '10 specialists'}`, icon: Bot, color: '#C084FC', tab: 'swarm' as const },
            { label: 'Image Studio', sub: 'FLUX, SDXL & Cutout', icon: ImageIcon, color: '#22D3EE', tab: 'image' as const },
            { label: 'Video Studio', sub: 'Edit & Render MP4', icon: Film, color: '#00FF88', tab: 'content' as const },
            { label: 'Coding Studio', sub: 'IDE, Preview & GitHub', icon: Code2, color: '#F472B6', tab: 'studio' as const },
            { label: 'File Manager', sub: `${workspaceFiles.length} local items`, icon: FolderOpen, color: '#38BDF8', tab: 'files' as const },
            { label: 'Phone Control', sub: 'Kotlin & Intents', icon: Smartphone, color: '#FFB800', tab: 'device' as const },
            { label: 'Downloads', sub: 'APK & Releases', icon: Download, color: '#34D399', tab: 'releases' as const },
          ].map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.tab}
                type="button"
                onClick={() => setActiveTab(tile.tab)}
                className="cyber-panel cyber-hover-border rounded-2xl p-3.5 text-left cursor-pointer space-y-1.5"
              >
                <Icon className="w-5 h-5" style={{ color: tile.color }} />
                <div className="text-xs font-semibold text-[#F8FAFC]">{tile.label}</div>
                <div className="text-[11px] text-[#94A3B8] truncate">{tile.sub}</div>
              </button>
            );
          })}
        </section>

        {/* Agent Status + Recent Conversations */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-5 cyber-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#00F0FF]" />
                <span>Live Agent Status</span>
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('swarm')}
                className="text-xs text-[#00F0FF] hover:underline cursor-pointer"
              >
                Open Agent Studio →
              </button>
            </div>
            <div className="space-y-2">
              {subAgents.slice(0, 4).map((ag) => (
                <div
                  key={ag.role}
                  className="p-2.5 rounded-xl bg-[#05050A]/80 border border-white/[0.06] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC] truncate">{ag.name}</div>
                    <div className="text-[11px] text-[#94A3B8] truncate">{ag.task}</div>
                  </div>
                  <span
                    className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded ${
                      ag.status === 'working'
                        ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                        : ag.status === 'done'
                          ? 'bg-[#00FF88]/15 text-[#00FF88]'
                          : 'bg-white/[0.05] text-[#94A3B8]'
                    }`}
                  >
                    {ag.status}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-7 cyber-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#00FF88]" />
                <span>Recent Conversations</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  void startNewMission();
                  setActiveTab('command');
                }}
                className="text-xs text-[#00F0FF] hover:underline cursor-pointer"
              >
                + New Chat
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {conversations.slice(0, 4).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    selectConversation(conv.id);
                    setActiveTab('command');
                  }}
                  className="p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07] hover:border-[#00F0FF]/45 text-left transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-[#F8FAFC] truncate">{conv.title}</div>
                  <div className="text-[11px] text-[#94A3B8] mt-1 truncate">
                    {conv.messages[conv.messages.length - 1]?.text || 'No messages'}
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Non-intrusive Home Banner Slot */}
        <AdBannerSlot placement="home" />
      </div>
    </div>
  );
};
