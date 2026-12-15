import React, { useRef, useState } from 'react';
import { Camera, Play, RotateCcw, Server, Shield, Trash2, X } from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { optimizePortraitFile } from '../../services/imageUtils';
import { apiClient, getSavedApiBaseUrl, setSavedApiBaseUrl } from '../../services/apiClient';
import type { PersonaId } from '../../types/os';

const PERSONAS: Array<{ id: PersonaId; name: string; desc: string }> = [
  { id: 'jarvis', name: 'JARVIS', desc: 'Calm, proactive personal OS supporting English, Hindi, and Hinglish.' },
  { id: 'boss', name: 'Boss Assistant', desc: 'Crisp executive chief-of-staff with structured action plans.' },
  { id: 'coder', name: 'Strict Coder', desc: 'Precision-focused systems architect with zero-fluff engineering output.' },
  { id: 'tutor', name: 'Friendly Tutor', desc: 'Step-by-step mentor with clear explanations and examples.' },
];

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    startupProfile,
    updateStartupProfile,
    resetStartupPhoto,
    replaySplash,
    persona,
    setPersona,
    safetyMode,
    toggleSafetyMode,
    voiceLanguage,
    setVoiceLanguage,
    ttsEnabled,
    toggleTts,
    ultraOled,
    toggleUltraOled,
    bridgeUrl,
    setBridgeUrl,
    addLog,
  } = useOSStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadErr, setUploadErr] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [apiBaseInput, setApiBaseInput] = useState(() => getSavedApiBaseUrl());
  const [apiStatusMsg, setApiStatusMsg] = useState('');
  const [testingApi, setTestingApi] = useState(false);

  const handleSaveAndTestApi = async () => {
    setTestingApi(true);
    setApiStatusMsg('');
    try {
      const saved = setSavedApiBaseUrl(apiBaseInput);
      setApiBaseInput(saved);
      const res = await apiClient.checkHealth(saved || undefined);
      setApiStatusMsg(
        res.ok
          ? `Connected! Backend healthy (${res.geminiReady ? 'Gemini Engine Active' : 'Standby'}).`
          : 'Backend responded with an unexpected status.'
      );
      addLog('success', 'BACKEND', `Verified AetherOS AI server (${saved || 'local origin'}).`);
    } catch (err) {
      setApiStatusMsg(err instanceof Error ? err.message : 'Unable to reach backend URL.');
    } finally {
      setTestingApi(false);
    }
  };

  if (!settingsOpen) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErr('');
    try {
      const optimized = await optimizePortraitFile(file);
      updateStartupProfile({ photoUrl: optimized });
      setImgFailed(false);
      addLog('success', 'IDENTITY', 'Saved new startup portrait to local storage.');
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg rounded-2xl cyber-glass p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
          <h2 className="text-base font-semibold text-[#F8FAFC]">AetherOS Preferences &amp; Guardrails</h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-5 mt-5">
          {/* Startup Splash & Identity */}
          <section className="p-4 rounded-xl bg-[#05050A]/75 border border-white/[0.08] space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F8FAFC]">Startup Splash &amp; Identity</span>
              <button
                type="button"
                onClick={replaySplash}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-[11px] font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Preview Splash</span>
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-[#00F0FF]/55 bg-[#0D1117] shrink-0 flex items-center justify-center">
                {startupProfile.photoUrl && !imgFailed ? (
                  <img
                    src={startupProfile.photoUrl}
                    alt={startupProfile.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span className="text-lg font-bold text-[#00F0FF]">
                    {(startupProfile.displayName || 'A')[0].toUpperCase()}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetStartupPhoto();
                    setImgFailed(false);
                    addLog('info', 'IDENTITY', 'Restored default startup portrait.');
                  }}
                  title="Restore default portrait"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-[#CBD5E1] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Default</span>
                </button>
                {startupProfile.photoUrl && (
                  <button
                    type="button"
                    onClick={() => updateStartupProfile({ photoUrl: '' })}
                    title="Remove photo"
                    className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handlePhotoUpload(e)}
                  className="hidden"
                />
              </div>
            </div>

            {uploadErr && <p className="text-xs text-[#FF2A5F]">{uploadErr}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">Display Name</label>
                <input
                  type="text"
                  value={startupProfile.displayName}
                  onChange={(e) => updateStartupProfile({ displayName: e.target.value })}
                  placeholder="Your Name"
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">Welcome Greeting</label>
                <input
                  type="text"
                  value={startupProfile.greetingLine}
                  onChange={(e) => updateStartupProfile({ greetingLine: e.target.value })}
                  placeholder="Welcome back"
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-[#94A3B8]">Show cyber splash on app launch</span>
              <button
                type="button"
                onClick={() =>
                  updateStartupProfile({ splashEnabled: !startupProfile.splashEnabled })
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer ${
                  startupProfile.splashEnabled
                    ? 'bg-[#00FF88]/12 border-[#00FF88]/40 text-[#00FF88]'
                    : 'bg-white/[0.03] border-white/[0.1] text-[#64748B]'
                }`}
              >
                {startupProfile.splashEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </section>

          {/* AI Persona */}
          <div>
            <label className="block text-xs font-semibold text-[#F8FAFC] mb-2">Active AI Persona</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PERSONAS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersona(p.id)}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    persona === p.id
                      ? 'bg-[#00F0FF]/12 border-[#00F0FF]/45 text-[#F8FAFC]'
                      : 'bg-[#05050A]/70 border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#F8FAFC]">{p.name}</div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5 leading-snug">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Safety Mode */}
          <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#05050A]/70 border border-white/[0.08]">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                <Shield className="w-3.5 h-3.5 text-[#FFB800]" />
                <span>Safety &amp; Permission Guardrails</span>
              </div>
              <p className="text-[11px] text-[#94A3B8] mt-0.5">
                {safetyMode === 'safe'
                  ? 'Safe Mode active: asks before placing calls, sending messages, or running laptop commands.'
                  : 'Autonomous Mode active: executes routine commands without confirmation prompts.'}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleSafetyMode}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                safetyMode === 'safe'
                  ? 'bg-[#FFB800]/15 border-[#FFB800]/45 text-[#FFB800]'
                  : 'bg-[#00F0FF]/15 border-[#00F0FF]/45 text-[#00F0FF]'
              }`}
            >
              {safetyMode === 'safe' ? 'Safe Mode' : 'Autonomous'}
            </button>
          </div>

          {/* Voice & Display */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Voice Recognition &amp; TTS Language
              </label>
              <select
                value={voiceLanguage}
                onChange={(e) => setVoiceLanguage(e.target.value as 'en-IN' | 'hi-IN' | 'en-US')}
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              >
                <option value="en-IN">Hinglish / English (India)</option>
                <option value="hi-IN">Hindi (भारत)</option>
                <option value="en-US">English (US)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Companion Bridge WebSocket URL
              </label>
              <input
                type="text"
                value={bridgeUrl}
                onChange={(e) => setBridgeUrl(e.target.value)}
                placeholder="ws://127.0.0.1:8765"
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
          </div>

          {/* Android APK / Remote Cloud Backend Connector */}
          <div className="p-3.5 rounded-xl bg-[#05050A]/70 border border-white/[0.08] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
              <Server className="w-3.5 h-3.5 text-[#00F0FF]" />
              <span>AI Cloud Backend URL (For Standalone Android APK)</span>
            </div>
            <p className="text-[11px] text-[#94A3B8]">
              Leave blank on web. When running the installed Android APK, enter your hosted AetherOS server URL to connect cloud Gemini AI.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={apiBaseInput}
                onChange={(e) => setApiBaseInput(e.target.value)}
                placeholder="https://your-aetheros-server.run.app"
                className="flex-1 bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="button"
                disabled={testingApi}
                onClick={() => void handleSaveAndTestApi()}
                className="px-3 py-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {testingApi ? 'Testing...' : 'Save & Test'}
              </button>
            </div>
            {apiStatusMsg && (
              <p className="text-[11px] font-mono text-[#CBD5E1]">{apiStatusMsg}</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={toggleTts}
              className="text-xs text-[#CBD5E1] hover:text-[#00F0FF] cursor-pointer"
            >
              Spoken TTS Replies: <strong className="font-mono">{ttsEnabled ? 'ON' : 'OFF'}</strong>
            </button>
            <button
              type="button"
              onClick={toggleUltraOled}
              className="text-xs text-[#CBD5E1] hover:text-[#00F0FF] cursor-pointer"
            >
              Ultra-OLED Black: <strong className="font-mono">{ultraOled ? 'ON' : 'OFF'}</strong>
            </button>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
