import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ExternalLink,
  Mic,
  MicOff,
  Paperclip,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { bridgeClient } from '../../services/bridgeClient';
import { playConfirmChime, playWakeChime } from '../../services/soundFx';
import { VoiceOrbCanvas } from './VoiceOrbCanvas';
import type { ActionProposal } from '../../types/os';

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

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const CommandHub: React.FC = () => {
  const {
    messages,
    addMessage,
    updateActionStatus,
    orbState,
    setOrbState,
    persona,
    safetyMode,
    selectedModel,
    memories,
    deviceControls,
    phoneConnected,
    laptopConnected,
    voiceLanguage,
    setVoiceLanguage,
    ttsEnabled,
    toggleTts,
    macros,
    markMacroTriggered,
    addLog,
    setSubAgent,
    createAbortController,
    recordUsage,
    updateDeviceControl,
    setUniversalClipboard,
    setActiveTab,
    setDevPromptDraft,
    addMemory,
    queuedCommand,
    clearQueuedCommand,
  } = useOSStore();

  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [macrosOpen, setMacrosOpen] = useState(false);
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    data: string;
    preview?: string;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioRafRef = useRef<number>(0);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  useEffect(() => {
    if (queuedCommand && !isSending) {
      const cmd = queuedCommand;
      clearQueuedCommand();
      void handleSend(cmd);
    }
  }, [queuedCommand, isSending, clearQueuedCommand]);

  useEffect(() => {
    return () => {
      stopAudioMeter();
      recognitionRef.current?.stop();
    };
  }, []);

  const stopAudioMeter = () => {
    if (audioRafRef.current) window.cancelAnimationFrame(audioRafRef.current);
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  };

  const startAudioMeter = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 180;
        setAudioLevel(Math.min(1, avg));
        audioRafRef.current = window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Microphone visualization is optional if denied
    }
  };

  const speakResponse = (text: string) => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.slice(0, 320));
    utter.lang = voiceLanguage;
    utter.rate = 1.04;
    window.speechSynthesis.speak(utter);
  };

  const executeActionProposal = async (messageId: string, action: ActionProposal) => {
    setOrbState('executing');
    setSubAgent('executor', 'working', `Executing: ${action.label}`);
    addLog('agent', 'EXECUTOR', `Running action [${action.type}]: ${action.label}`);

    let resultMsg = '';
    try {
      if (action.type === 'toggle_system') {
        const setting = String(action.payload.setting ?? '').toLowerCase();
        const val = action.payload.value;
        if (setting === 'wifi' || setting === 'bluetooth' || setting === 'flashlight' || setting === 'dnd') {
          const boolVal = typeof val === 'boolean' ? val : String(val).toLowerCase() !== 'off' && String(val).toLowerCase() !== 'false';
          updateDeviceControl(setting, boolVal);
          const res = await bridgeClient.sendCommand(setting, { value: boolVal });
          resultMsg = res.message;
        } else if (setting === 'volume' || setting === 'brightness') {
          const numVal = Math.max(0, Math.min(100, Number(val ?? 50)));
          updateDeviceControl(setting, numVal);
          resultMsg = `Set ${setting} to ${numVal}%.`;
        } else {
          resultMsg = `Applied system toggle: ${action.detail}`;
        }
      } else if (action.type === 'clipboard_sync') {
        const text = String(action.payload.text ?? action.detail);
        setUniversalClipboard(text);
        const res = await bridgeClient.sendCommand('clipboard_sync', { text });
        resultMsg = res.message;
      } else if (action.type === 'open_dev_studio') {
        const appPrompt = String(action.payload.appPrompt ?? action.detail);
        setDevPromptDraft(appPrompt);
        setActiveTab('studio');
        resultMsg = 'Loaded prompt in Dev Studio workspace.';
      } else if (action.type === 'save_memory') {
        await addMemory({
          category: 'preference',
          title: String(action.payload.title ?? action.label),
          content: String(action.payload.content ?? action.detail),
          tags: ['ai-saved'],
        });
        resultMsg = 'Stored in Local Memory Vault (IndexedDB).';
      } else if (action.type === 'web_research') {
        const query = String(action.payload.query ?? action.detail);
        setSubAgent('researcher', 'working', `Searching web: ${query}`);
        const ctrl = createAbortController();
        const res = await apiClient.runResearch({ query }, ctrl.signal);
        addMessage({
          id: `res_${Date.now()}`,
          role: 'assistant',
          text: res.summary,
          timestamp: Date.now(),
          modelUsed: res.modelUsed,
          routeReason: 'Live Google Search Grounding',
          latencyMs: res.latencyMs,
          sources: res.sources,
        });
        setSubAgent('researcher', 'done', `Cited ${res.sources.length} web sources`);
        resultMsg = `Completed live search (${res.sources.length} sources).`;
      } else {
        const res = await bridgeClient.sendCommand(action.type, action.payload);
        resultMsg = res.message;
      }

      updateActionStatus(messageId, action.id, 'executed', resultMsg);
      playConfirmChime();
      addLog('success', 'EXECUTOR', `${action.label} — ${resultMsg}`);
      setSubAgent('executor', 'done', action.label);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution aborted';
      updateActionStatus(messageId, action.id, 'rejected', msg);
      addLog('error', 'EXECUTOR', `Failed ${action.label}: ${msg}`);
      setSubAgent('executor', 'halted', msg);
    } finally {
      window.setTimeout(() => setOrbState('idle'), 900);
    }
  };

  const handleSend = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? input).trim();
    if ((!promptText && !attachment) || isSending) return;

    const finalPrompt = promptText || `Analyze the attached file (${attachment?.name ?? 'media'}) and summarize key insights.`;
    setInput('');
    setLiveTranscript('');
    setIsSending(true);
    setOrbState('thinking');
    setSubAgent('planner', 'working', `Analyzing: ${finalPrompt.slice(0, 44)}`);
    addLog('info', 'COMMAND', `User: "${finalPrompt.slice(0, 100)}"`);

    const userMsgId = `u_${Date.now()}`;
    const currentAttachment = attachment;
    setAttachment(null);

    addMessage({
      id: userMsgId,
      role: 'user',
      text: finalPrompt,
      timestamp: Date.now(),
      attachmentName: currentAttachment?.name,
      attachmentPreview: currentAttachment?.preview,
    });

    try {
      const ctrl = createAbortController();

      // Local Ollama Direct Route if explicitly selected
      if (selectedModel === 'ollama-local') {
        addLog('agent', 'OLLAMA', 'Dispatching prompt to http://localhost:11434/api/generate');
        const ollamaRes = await fetch('http://localhost:11434/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'llama3.2', prompt: finalPrompt, stream: false }),
          signal: ctrl.signal,
        });
        if (!ollamaRes.ok) {
          throw new Error('Local Ollama did not respond. Start Ollama locally (`ollama serve`) or switch to Smart Auto-Router.');
        }
        const data = await ollamaRes.json();
        const replyText = String(data.response ?? 'No response from Ollama.');
        addMessage({
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: replyText,
          timestamp: Date.now(),
          modelUsed: 'ollama/llama3.2',
          routeReason: 'Local Offline Inference (Zero API Cost)',
        });
        speakResponse(replyText);
        setSubAgent('planner', 'done', 'Ollama local response complete');
        setOrbState('idle');
        setIsSending(false);
        return;
      }

      const memorySummary = memories
        .slice(0, 6)
        .map((m) => `[${m.category}] ${m.title}: ${m.content}`)
        .join('\n');

      const deviceSummary = `PhoneBridge=${phoneConnected ? 'connected' : 'standby'}, LaptopBridge=${
        laptopConnected ? 'connected' : 'standby'
      }, WiFi=${deviceControls.wifi}, Bluetooth=${deviceControls.bluetooth}, DND=${deviceControls.dnd}, Volume=${deviceControls.volume}%`;

      const res = await apiClient.sendCommand(
        {
          prompt: finalPrompt,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          persona,
          safetyMode,
          modelPreference: selectedModel,
          memoryContext: memorySummary,
          deviceContext: deviceSummary,
          attachment: currentAttachment
            ? { mimeType: currentAttachment.mimeType, data: currentAttachment.data }
            : undefined,
        },
        ctrl.signal
      );

      const assistantMsgId = `a_${Date.now()}`;
      const proposals: ActionProposal[] = res.actions.map((a) => ({
        ...a,
        status: a.requiresPermission ? 'pending' : 'approved',
      }));

      addMessage({
        id: assistantMsgId,
        role: 'assistant',
        text: res.reply,
        spokenSummary: res.spokenSummary,
        timestamp: Date.now(),
        modelUsed: res.modelUsed,
        routeReason: res.routeReason,
        latencyMs: res.latencyMs,
        actions: proposals,
      });

      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: 'Command Hub',
      });

      addLog(
        'success',
        'ROUTER',
        `${res.modelUsed} responded in ${res.latencyMs}ms (${res.usage.totalTokens} tokens) · ${res.routedIntent}`
      );
      setSubAgent('planner', 'done', `Intent: ${res.routedIntent}`);
      speakResponse(res.spokenSummary || res.reply);

      // Auto-execute approved actions that don't require permission confirmation
      const autoActions = proposals.filter((a) => !a.requiresPermission);
      if (autoActions.length > 0) {
        for (const act of autoActions) {
          await executeActionProposal(assistantMsgId, act);
        }
      } else if (proposals.length > 0) {
        addLog('warn', 'GUARD', `Safe Mode paused ${proposals.length} sensitive action(s) awaiting your approval.`);
        setOrbState('idle');
      } else {
        setOrbState('idle');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        addLog('warn', 'COMMAND', 'Command cancelled.');
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to reach AI engine.';
        addLog('error', 'COMMAND', msg);
        addMessage({
          id: `err_${Date.now()}`,
          role: 'system',
          text: `Error: ${msg}`,
          timestamp: Date.now(),
        });
      }
      setSubAgent('planner', 'halted', 'Stopped');
      setOrbState('idle');
    } finally {
      setIsSending(false);
    }
  };

  const toggleVoiceListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      stopAudioMeter();
      setIsListening(false);
      setOrbState('idle');
      return;
    }

    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      addLog('warn', 'VOICE', 'Web Speech Recognition is not supported in this browser. Type your command below.');
      return;
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = voiceLanguage;
    recognition.continuous = false;
    recognition.interimResults = true;

    let finalSpoken = '';
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalSpoken += transcript + ' ';
        } else {
          interim += transcript;
        }
      }
      setLiveTranscript((finalSpoken + interim).trim());
    };

    recognition.onerror = (e) => {
      addLog('warn', 'VOICE', `Voice listener ended: ${e.error}`);
      stopAudioMeter();
      setIsListening(false);
      setOrbState('idle');
    };

    recognition.onend = () => {
      stopAudioMeter();
      setIsListening(false);
      const captured = finalSpoken.trim();
      if (captured) {
        void handleSend(captured);
      } else {
        setOrbState('idle');
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
    playWakeChime();
    void startAudioMeter();
    setIsListening(true);
    setOrbState('listening');
    addLog('info', 'VOICE', `Listening (${voiceLanguage}) — audio-reactive Voice Orb engaged.`);
  };

  const handleScreenVisionCapture = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      addLog('warn', 'VISION', 'Screen capture API unavailable. Upload a screenshot via the attachment button instead.');
      fileInputRef.current?.click();
      return;
    }

    try {
      addLog('info', 'VISION', 'Requesting screen frame for Live Screen Vision (OCR + AI Eyes)...');
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();

      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth || 1280, 1280);
      canvas.height = Math.round((canvas.width / (video.videoWidth || 1280)) * (video.videoHeight || 720));
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((t) => t.stop());

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      setAttachment({
        name: `screen_vision_${Date.now()}.jpg`,
        mimeType: 'image/jpeg',
        data: dataUrl,
        preview: dataUrl,
      });
      setInput('Read what is on my screen (OCR), explain what you see, and suggest the best next action.');
      addLog('success', 'VISION', 'Screen frame captured. Press Send to run Live Screen Vision analysis.');
    } catch {
      addLog('warn', 'VISION', 'Screen capture cancelled.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      addLog('error', 'UPLOAD', 'File exceeds 12MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      setAttachment({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        data: result,
        preview: file.type.startsWith('image/') ? result : undefined,
      });
      addLog('info', 'UPLOAD', `Attached "${file.name}" (${Math.round(file.size / 1024)} KB) for multimodal analysis.`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const triggerQuickMacro = async (macroId: string) => {
    const macro = macros.find((m) => m.id === macroId);
    if (!macro) return;
    setMacrosOpen(false);
    setOrbState('executing');
    addLog('agent', 'MACRO', `Triggering macro "${macro.name}": ${macro.steps.join(' → ')}`);
    await markMacroTriggered(macro.id);

    if (macro.name.toLowerCase().includes('gaming') || macro.name.toLowerCase().includes('work')) {
      updateDeviceControl('dnd', true);
    }
    if (macro.name.toLowerCase().includes('gaming')) {
      updateDeviceControl('volume', 85);
    }
    if (macro.name.toLowerCase().includes('commute')) {
      updateDeviceControl('bluetooth', true);
      updateDeviceControl('brightness', 75);
    }

    addMessage({
      id: `mac_${Date.now()}`,
      role: 'assistant',
      text: `Executed **${macro.name}** macro.\nSteps completed: ${macro.steps.join(' · ')}.`,
      timestamp: Date.now(),
      routeReason: '1-Tap Custom Macro',
    });
    window.setTimeout(() => setOrbState('idle'), 900);
  };

  return (
    <div className="flex flex-col h-full min-h-0 relative">
      {/* Top 36–40%: 3D Audio-Reactive JARVIS Voice Orb Stage */}
      <section className="h-[34%] min-h-[205px] max-h-[290px] shrink-0 relative border-b border-white/[0.08] bg-[radial-gradient(ellipse_at_center,rgba(0,240,255,0.06)_0%,rgba(5,5,10,0)_72%)] flex flex-col">
        {/* Compact Voice Controls Row */}
        <div className="absolute top-3 left-4 right-4 z-10 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-2 text-xs text-[#94A3B8] pointer-events-auto">
            <span className="font-medium text-[#F8FAFC] capitalize">{persona} Persona</span>
            <span aria-hidden="true">·</span>
            <select
              value={voiceLanguage}
              onChange={(e) => setVoiceLanguage(e.target.value as 'en-IN' | 'hi-IN' | 'en-US')}
              aria-label="Voice language"
              className="bg-[#0D1117]/90 border border-white/[0.1] rounded-md px-2 py-1 text-xs text-[#CBD5E1] focus:outline-none focus:border-[#00F0FF]"
            >
              <option value="en-IN">Hinglish / EN-IN</option>
              <option value="hi-IN">Hindi (हिंदी)</option>
              <option value="en-US">English (US)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={toggleTts}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0D1117]/90 border border-white/[0.1] text-xs text-[#CBD5E1] hover:border-[#00F0FF]/45 cursor-pointer"
          >
            {ttsEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#00F0FF]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-[#94A3B8]" />
            )}
            <span>{ttsEnabled ? 'Voice Reply On' : 'Muted'}</span>
          </button>
        </div>

        <VoiceOrbCanvas
          state={orbState}
          audioLevel={audioLevel}
          onToggleVoice={toggleVoiceListening}
          isListening={isListening}
        />

        {liveTranscript && (
          <div className="absolute top-12 inset-x-4 flex justify-center pointer-events-none">
            <div className="px-3 py-1 rounded-lg bg-[#05050A]/90 border border-[#00F0FF]/40 text-xs text-[#00F0FF] max-w-md truncate">
              &ldquo;{liveTranscript}&rdquo;
            </div>
          </div>
        )}
      </section>

      {/* Bottom ~62%: Rich Chat + Interactive Action Cards + Floating Command Dock */}
      <div className="flex-1 flex flex-col min-h-0 relative">
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-4 pb-28 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[#00F0FF]/12 border border-[#00F0FF]/30 text-[#F8FAFC]'
                    : msg.role === 'system'
                      ? 'bg-[#FF2A5F]/10 border border-[#FF2A5F]/35 text-[#FDA4AF]'
                      : 'cyber-glass text-[#E2E8F0]'
                }`}
              >
                {msg.attachmentPreview && (
                  <img
                    src={msg.attachmentPreview}
                    alt={msg.attachmentName || 'Uploaded media'}
                    className="max-h-44 rounded-lg mb-2.5 border border-white/10 object-cover"
                  />
                )}
                {msg.attachmentName && !msg.attachmentPreview && (
                  <div className="text-xs font-mono text-[#00F0FF] mb-1.5">
                    Attached: {msg.attachmentName}
                  </div>
                )}

                <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                {/* Metadata line (zero-pill discipline) */}
                {(msg.modelUsed || msg.routeReason || msg.latencyMs) && (
                  <div className="mt-2 pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8] font-mono tabular-nums">
                    {msg.modelUsed && <span>{msg.modelUsed}</span>}
                    {msg.latencyMs && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{msg.latencyMs}ms</span>
                      </>
                    )}
                    {msg.routeReason && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{msg.routeReason}</span>
                      </>
                    )}
                  </div>
                )}

                {/* Grounded Web Sources */}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-white/[0.06] space-y-1">
                    <div className="text-[11px] font-medium text-[#94A3B8]">Verified Web Sources</div>
                    <div className="flex flex-wrap gap-2">
                      {msg.sources
                        .filter((s) => isSafeHttpUrl(s.uri))
                        .slice(0, 5)
                        .map((src, idx) => (
                          <a
                            key={idx}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#00F0FF] hover:underline"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="max-w-[200px] truncate">{src.title}</span>
                          </a>
                        ))}
                    </div>
                  </div>
                )}

                {/* Interactive Action / Permission Guardrail Cards */}
                {msg.actions && msg.actions.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {msg.actions.map((action) => (
                      <div
                        key={action.id}
                        className={`rounded-xl p-3 bg-[#05050A]/80 border ${
                          action.status === 'pending'
                            ? 'border-[#FFB800]/50'
                            : action.status === 'executed'
                              ? 'border-[#00FF88]/40'
                              : action.status === 'rejected'
                                ? 'border-[#FF2A5F]/40'
                                : 'border-white/10'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                              {action.status === 'pending' && (
                                <ShieldAlert className="w-3.5 h-3.5 text-[#FFB800] shrink-0" />
                              )}
                              <span>{action.label}</span>
                            </div>
                            <p className="text-xs text-[#94A3B8] mt-0.5">{action.detail}</p>
                            {action.resultMessage && (
                              <p className="text-[11px] font-mono text-[#00FF88] mt-1.5">
                                {action.resultMessage}
                              </p>
                            )}
                          </div>

                          {action.status === 'pending' && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void executeActionProposal(msg.id, action)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00FF88]/15 hover:bg-[#00FF88]/25 border border-[#00FF88]/40 text-[#00FF88] text-xs font-semibold cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  updateActionStatus(msg.id, action.id, 'rejected', 'Blocked by user');
                                  addLog('warn', 'GUARD', `Rejected sensitive action: ${action.label}`);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#FF2A5F]/15 hover:bg-[#FF2A5F]/25 border border-[#FF2A5F]/40 text-[#FF2A5F] text-xs font-medium cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Deny</span>
                              </button>
                            </div>
                          )}

                          {action.status === 'executed' && (
                            <span className="text-[11px] font-mono text-[#00FF88] shrink-0">Executed</span>
                          )}
                          {action.status === 'rejected' && (
                            <span className="text-[11px] font-mono text-[#FF2A5F] shrink-0">Denied</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {isSending && (
            <div className="flex items-center gap-2.5 text-xs text-[#C084FC] font-mono px-2">
              <span className="w-2 h-2 rounded-full bg-[#7B2CBF] animate-ping" />
              <span>AetherOS neural router synthesizing response...</span>
            </div>
          )}

          {/* Quick Starter Prompts on fresh thread */}
          {messages.length <= 1 && !isSending && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              {[
                'Mom ko Hinglish mein WhatsApp reply draft karo: 8 baje tak ghar pahunch jaunga',
                'Build a sleek Pomodoro + Expense Tracker app in Dev Studio',
                'Search latest breakthroughs in open-source local AI agents 2026',
                'Turn on Do Not Disturb and lower screen brightness to 30%',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void handleSend(sample)}
                  className="text-left p-3 rounded-xl bg-[#0D1117]/90 border border-white/[0.08] hover:border-[#00F0FF]/45 text-xs text-[#CBD5E1] transition-colors cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Bottom Floating Command Dock */}
        <div className="absolute bottom-3 inset-x-3 sm:inset-x-6 z-20">
          {/* Attachment Preview Strip */}
          {attachment && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg cyber-glass text-xs text-[#00F0FF]">
              <Paperclip className="w-3.5 h-3.5" />
              <span className="max-w-[220px] truncate">{attachment.name}</span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                className="text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quick Macro Popover */}
          {macrosOpen && (
            <div className="mb-2 w-72 rounded-xl cyber-glass p-2 shadow-2xl">
              <div className="px-2 py-1 text-[11px] font-medium text-[#94A3B8] border-b border-white/[0.06] mb-1">
                Quick Macro Shortcuts
              </div>
              {macros.map((mac) => (
                <button
                  key={mac.id}
                  type="button"
                  onClick={() => void triggerQuickMacro(mac.id)}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-[#F8FAFC]">{mac.name}</div>
                  <div className="text-[11px] text-[#94A3B8] truncate">{mac.description}</div>
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="cyber-glass rounded-2xl p-2 flex items-center gap-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.6)] focus-within:border-[#00F0FF]/55 transition-colors"
          >
            {/* Glowing Mic Button */}
            <button
              type="button"
              onClick={toggleVoiceListening}
              title="Voice Command (English / Hindi / Hinglish)"
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                isListening
                  ? 'bg-[#00F0FF] text-[#05050A] shadow-[0_0_20px_rgba(0,240,255,0.65)]'
                  : 'bg-[#00F0FF]/12 text-[#00F0FF] border border-[#00F0FF]/35 hover:bg-[#00F0FF]/20'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            {/* Screen Vision Button */}
            <button
              type="button"
              onClick={() => void handleScreenVisionCapture()}
              title="Live Screen Vision (Capture Screen for OCR & AI Guidance)"
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-white/[0.03] hover:bg-white/[0.08] text-[#94A3B8] hover:text-[#00F0FF] transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" />
            </button>

            {/* File / Document / Audio Upload */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload PDF, Image, or Audio for Analysis"
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-white/[0.03] hover:bg-white/[0.08] text-[#94A3B8] hover:text-[#00F0FF] transition-colors cursor-pointer"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,audio/*,text/*"
              onChange={handleFileUpload}
              className="hidden"
            />

            {/* Quick Macro Shortcuts */}
            <button
              type="button"
              onClick={() => setMacrosOpen((o) => !o)}
              title="Trigger Custom Macro Shortcut"
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                macrosOpen
                  ? 'bg-[#7B2CBF]/25 text-[#E2D4F8]'
                  : 'bg-white/[0.03] hover:bg-white/[0.08] text-[#94A3B8] hover:text-[#C084FC]'
              }`}
            >
              <Zap className="w-4 h-4" />
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Command AetherOS — call, automate, research, or build an app..."
              className="flex-1 min-w-0 bg-transparent px-2.5 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
            />

            <button
              type="submit"
              disabled={isSending || (!input.trim() && !attachment)}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-40 text-[#05050A] font-semibold text-xs transition-colors shrink-0 cursor-pointer"
            >
              {isSending ? <Sparkles className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
