import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Cloud,
  Database,
  Download,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Shield,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { optimizePortraitFile } from '../../services/imageUtils';
import { apiClient, getSavedApiBaseUrl, setSavedApiBaseUrl } from '../../services/apiClient';
import { admobService } from '../../services/admobService';
import { vaultDb } from '../../services/vaultDb';
import type { PersonaId } from '../../types/os';
import { UpdateManager } from './UpdateManager';

type SettingsTab = 'identity' | 'ai' | 'audit' | 'privacy' | 'about';

const PERSONAS: Array<{ id: PersonaId; name: string; desc: string }> = [
  { id: 'jarvis', name: 'JARVIS', desc: 'Calm, proactive personal AI supporting English, Hindi, and Hinglish.' },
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
    ttsVoiceName,
    setTtsVoiceName,
    themeMode,
    setThemeMode,
    bridgeUrl,
    setBridgeUrl,
    auditLogs,
    clearLocalVault,
    cloudUser,
    cloudSyncing,
    cloudLastSynced,
    cloudError,
    signInWithGoogle,
    signOutGoogle,
    syncCloudNow,
    addLog,
  } = useOSStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTab>('identity');
  const [uploadErr, setUploadErr] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [apiBaseInput, setApiBaseInput] = useState(() => getSavedApiBaseUrl());
  const [apiStatusMsg, setApiStatusMsg] = useState('');
  const [testingApi, setTestingApi] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [adPrivacyStatus, setAdPrivacyStatus] = useState('');

  useEffect(() => {
    if (!settingsOpen || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      setVoices(window.speechSynthesis.getVoices());
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [settingsOpen]);

  const handleSaveAndTestApi = async () => {
    setTestingApi(true);
    setApiStatusMsg('');
    try {
      const saved = setSavedApiBaseUrl(apiBaseInput);
      setApiBaseInput(saved);
      const res = await apiClient.checkHealth(saved || undefined);
      setApiStatusMsg(
        res.ok
          ? `Connected! ${res.app || 'FURQUAN AI'} ${res.version || ''} (${res.geminiReady ? 'Gemini Engine Active' : 'Standby'}).`
          : 'Backend responded with an unexpected status.'
      );
      addLog('success', 'BACKEND', `Verified FURQUAN AI server (${saved || 'local origin'}).`);
    } catch (err) {
      setApiStatusMsg(err instanceof Error ? err.message : 'Unable to reach backend URL.');
    } finally {
      setTestingApi(false);
    }
  };

  const handleExportFullVault = async () => {
    const dump = await vaultDb.exportAllData();
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `furquan-ai-vault-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addLog('success', 'PRIVACY', 'Exported complete local IndexedDB vault backup.');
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

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'identity', label: 'Identity & Cloud' },
    { id: 'ai', label: 'AI & Voice' },
    { id: 'audit', label: `Audit (${auditLogs.length})` },
    { id: 'privacy', label: 'Privacy & Data' },
    { id: 'about', label: 'About' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl rounded-2xl cyber-glass flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <h2 className="text-base font-semibold text-[#F8FAFC]">FURQUAN AI Settings &amp; Guardrails</h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-white/[0.06] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF] border border-[#00F0FF]/35'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'identity' && (
            <>
              {/* Firebase Cloud Sync Account */}
              <section className="p-4 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                    <Cloud className="w-4 h-4 text-[#00F0FF]" />
                    <span>Firebase Cloud Sync (Google Account)</span>
                  </div>
                  <span className={`text-[11px] font-mono ${cloudUser ? 'text-[#00FF88]' : 'text-[#94A3B8]'}`}>
                    {cloudUser ? 'Connected' : 'Local Only'}
                  </span>
                </div>

                {cloudUser ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {cloudUser.photoURL ? (
                          <img
                            src={cloudUser.photoURL}
                            alt={cloudUser.displayName}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full border border-[#00FF88]/45 object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#00F0FF]/15 border border-[#00F0FF]/40 flex items-center justify-center text-sm font-bold text-[#00F0FF] shrink-0">
                            {(cloudUser.displayName || 'F')[0].toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                            {cloudUser.displayName}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">{cloudUser.email}</div>
                          {cloudLastSynced && (
                            <div className="text-[10px] font-mono text-[#64748B]">
                              Last synced: {new Date(cloudLastSynced).toLocaleTimeString()}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={cloudSyncing}
                          onClick={() => void syncCloudNow()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer"
                        >
                          {cloudSyncing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>Sync Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void signOutGoogle()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-[#FF2A5F]/15 border border-white/[0.08] text-xs text-[#CBD5E1] hover:text-[#FF2A5F] cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#94A3B8]">
                      Memories, chat history, content plans, and append-only security audit logs sync securely to your private Firebase Firestore scope while staying cached offline in IndexedDB.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-[#94A3B8] leading-relaxed">
                      Sign in with Google to enable cross-device Firebase Firestore sync between your phone and desktop. Without signing in, all data stays 100% local in your browser&apos;s IndexedDB.
                    </p>
                    <button
                      type="button"
                      onClick={() => void signInWithGoogle()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign In with Google</span>
                    </button>
                  </div>
                )}

                {cloudError && (
                  <p className="text-[11px] font-mono text-[#FFB800] bg-[#FFB800]/10 border border-[#FFB800]/30 rounded-lg px-3 py-2">
                    {cloudError}
                  </p>
                )}
              </section>

              {/* Startup Splash & Identity */}
              <section className="p-4 rounded-xl bg-[#05050A]/75 border border-white/[0.08] space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F8FAFC]">Startup Splash &amp; Owner Portrait</span>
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
                        {(startupProfile.displayName || 'F')[0].toUpperCase()}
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
                      placeholder="Furquan Rahi"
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
            </>
          )}

          {activeTab === 'ai' && (
            <>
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
                      ? 'Safe Mode: asks confirmation before every device or workflow action.'
                      : 'Fast Mode: skips prompts for low-risk UI toggles; calls, SMS, commands, and publishing STILL require explicit approval.'}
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
                  {safetyMode === 'safe' ? 'Safe Mode' : 'Fast Mode'}
                </button>
              </div>

              {/* Voice, TTS Voice Selection & Bridge */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Voice Recognition &amp; Language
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
                  <label className="block text-xs font-medium text-[#94A3B8] mb-1.5 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <span>TTS Voice Selection</span>
                  </label>
                  <select
                    value={ttsVoiceName}
                    onChange={(e) => setTtsVoiceName(e.target.value)}
                    className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                  >
                    <option value="">System Default Voice</option>
                    {voices.map((v) => (
                      <option key={`${v.name}-${v.lang}`} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Companion Bridge + Cloud Backend */}
              <div className="p-3.5 rounded-xl bg-[#05050A]/70 border border-white/[0.08] space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#94A3B8] mb-1">
                    Companion Bridge WebSocket URL
                  </label>
                  <input
                    type="text"
                    value={bridgeUrl}
                    onChange={(e) => setBridgeUrl(e.target.value)}
                    placeholder="ws://127.0.0.1:8765"
                    className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                    <Server className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <span>AI Cloud Backend URL (For Standalone Android APK)</span>
                  </div>
                  <p className="text-[11px] text-[#94A3B8]">
                    Leave blank on web. When running the installed Android APK, point to your hosted FURQUAN AI server URL.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={apiBaseInput}
                      onChange={(e) => setApiBaseInput(e.target.value)}
                      placeholder="https://your-furquan-ai-server.run.app"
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
              </div>

              <div className="p-3.5 rounded-xl bg-[#05050A]/70 border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#F8FAFC]">Appearance Theme</div>
                    <p className="text-[11px] text-[#94A3B8]">
                      Switch cleanly between Premium Black, Ultra-OLED, and crisp Light Mode.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1117] border border-white/[0.08]">
                    {(['dark', 'oled', 'light'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setThemeMode(mode)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium uppercase cursor-pointer ${
                          themeMode === mode
                            ? 'bg-[#00F0FF] text-[#05050A] font-semibold'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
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
                    onClick={() => setActiveTab('about')}
                    className="text-xs text-[#00F0FF] hover:underline cursor-pointer"
                  >
                    Check Android APK Updates →
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'audit' && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-[#F8FAFC]">Permission &amp; Security Audit Log</h3>
                  <p className="text-[11px] text-[#94A3B8]">
                    Immutable log of every approved, denied, blocked, or kill-switched action. Synced append-only when signed in.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-[#94A3B8]">{auditLogs.length} records</span>
              </div>

              {auditLogs.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#05050A]/75 border border-white/[0.08] text-center text-xs text-[#94A3B8]">
                  No sensitive action decisions logged yet. Approve or deny an action proposal in Command Hub or Content Studio to see audit trails here.
                </div>
              ) : (
                <div className="space-y-2 max-h-[44vh] overflow-y-auto pr-1">
                  {auditLogs.map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F8FAFC] truncate">
                          {a.actionType} · {a.target}
                        </span>
                        <span
                          className={`text-[11px] font-mono uppercase shrink-0 ${
                            a.decision === 'approved'
                              ? 'text-[#00FF88]'
                              : a.decision === 'kill_switch'
                                ? 'text-[#FF2A5F]'
                                : 'text-[#FFB800]'
                          }`}
                        >
                          {a.decision}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#CBD5E1]">{a.detail}</p>
                      <div className="text-[10px] font-mono text-[#64748B]">
                        {new Date(a.timestamp).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'privacy' && (
            <section className="space-y-4">
              <div className="p-4 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                  <Database className="w-4 h-4 text-[#00F0FF]" />
                  <span>Your Data &amp; Storage Control</span>
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  All chats, memories, projects, and optional third-party provider keys (encrypted with Web Crypto AES-256-GCM) are stored locally in IndexedDB. Firebase Cloud Sync only activates when you explicitly sign in with Google and is strictly isolated to your authenticated user ID.
                </p>
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExportFullVault()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Full Vault JSON</span>
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                  <Shield className="w-4 h-4 text-[#00FF88]" />
                  <span>AdMob Privacy &amp; Consent (UMP / GDPR)</span>
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  FURQUAN AI is 100% free and ad-supported via Google AdMob. Manage your personalized or non-personalized ad consent preferences anytime.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await admobService.openPrivacyOptions();
                      setAdPrivacyStatus(res.message);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00FF88]/12 border border-[#00FF88]/35 text-[#00FF88] text-xs font-semibold cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Manage Ad Privacy Preferences</span>
                  </button>
                  {adPrivacyStatus && (
                    <span className="text-[11px] text-[#CBD5E1]">{adPrivacyStatus}</span>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FF2A5F]/5 border border-[#FF2A5F]/30 space-y-2.5">
                <div className="text-xs font-semibold text-[#FF2A5F]">Clear Local Device Data</div>
                <p className="text-xs text-[#94A3B8]">
                  Removes local conversations, memories, usage ledger, swarm history, and content projects from this browser&apos;s IndexedDB.
                </p>
                {confirmClear ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void clearLocalVault();
                        setConfirmClear(false);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-[#FF2A5F] text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirm Clear Local Vault
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.05] text-xs text-[#CBD5E1] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF2A5F]/15 border border-[#FF2A5F]/45 text-[#FF2A5F] text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Local Data</span>
                  </button>
                )}
              </div>
            </section>
          )}

          {activeTab === 'about' && (
            <section className="space-y-3 text-xs text-[#CBD5E1] leading-relaxed">
              <div className="p-4 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#F8FAFC]">
                  <Info className="w-4 h-4 text-[#00F0FF]" />
                  <span>FURQUAN AI · v2.5.0</span>
                </div>
                <p className="text-[#94A3B8]">
                  Personal AI Assistant Workspace for Web, PWA, and Android 16 (Capacitor APK).
                </p>
              </div>

              <UpdateManager />

              <div className="p-4 rounded-xl bg-[#05050A]/75 border border-white/[0.08] space-y-2">
                <div className="font-semibold text-[#F8FAFC]">Honest AI Provider &amp; Platform Disclosures</div>
                <ul className="list-disc pl-4 space-y-1.5 text-[#94A3B8]">
                  <li>
                    <strong className="text-[#CBD5E1]">No unlimited free AI claims:</strong> Built-in Gemini uses free-tier quota-limited models via the server-side proxy; local Ollama runs at ₹0 on your own hardware; commercial cloud providers (OpenAI, Anthropic, DeepSeek, Perplexity) require paid billing.
                  </li>
                  <li>
                    <strong className="text-[#CBD5E1]">Android 16 privacy boundaries:</strong> Standard web/Capacitor apps cannot silently override system settings, intercept third-party app UIs, or bypass Android runtime permissions without explicit user consent or a user-installed local Companion Bridge.
                  </li>
                  <li>
                    <strong className="text-[#CBD5E1]">Native Kotlin Export vs Web Preview:</strong> HTML/JS/React prototypes preview live in-browser; Native Android Jetpack Compose projects export complete Gradle + Kotlin source code and a GitHub Actions workflow to compile a real APK.
                  </li>
                </ul>
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] flex justify-end shrink-0">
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
