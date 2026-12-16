import React, { useState } from 'react';
import {
  Battery,
  BatteryCharging,
  ChevronDown,
  Cloud,
  CloudOff,
  Coins,
  Download,
  Laptop,
  Loader2,
  LogIn,
  OctagonX,
  PanelRight,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWA';

const MODEL_OPTIONS = [
  { id: 'auto', label: 'Smart Auto-Router', sub: 'Flash-Lite / Gemini 4 Flash' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash', sub: 'Balanced reasoning & coding' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash-Lite', sub: 'Ultra-low latency commands' },
  { id: 'ollama-local', label: 'Local Ollama', sub: 'localhost:11434 offline (₹0)' },
];

export const TopHeader: React.FC = () => {
  const {
    safetyMode,
    toggleSafetyMode,
    phoneConnected,
    laptopConnected,
    batteryLevel,
    batteryCharging,
    selectedModel,
    setSelectedModel,
    triggerKillSwitch,
    setSettingsOpen,
    setCommandPaletteOpen,
    startupProfile,
    rightDrawerOpen,
    toggleRightDrawer,
    setActiveTab,
    cloudUser,
    cloudSyncing,
    signInWithGoogle,
    syncCloudNow,
  } = useOSStore();

  const freeAiMode = useOSStore((s) => s.freeAiMode);
  const providers = useOSStore((s) => s.providers);
  const creditStatus = useOSStore((s) => s.creditStatus);
  const setCreditsModalOpen = useOSStore((s) => s.setCreditsModalOpen);
  const isAdmin = useOSStore((s) => s.isAdmin);
  const activeTab = useOSStore((s) => s.activeTab);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [modelOpen, setModelOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const dynamicModels = [
    ...MODEL_OPTIONS,
    ...(providers.find((p) => p.id === 'groq')?.hasLocalCredential
      ? [{ id: 'groq:llama-3.3-70b-versatile', label: 'Groq Llama 3.3 70B', sub: 'Free-tier developer quota · Fast LPU' }]
      : []),
    ...(providers.find((p) => p.id === 'openrouter')?.hasLocalCredential
      ? [{ id: 'openrouter:meta-llama/llama-3.3-70b-instruct:free', label: 'OpenRouter Llama 3.3 :free', sub: 'Community free route (rate-limited)' }]
      : []),
    ...(providers.find((p) => p.id === 'custom-openai')?.hasLocalCredential
      ? [{ id: 'custom-openai:custom', label: 'Custom OpenAI Endpoint', sub: 'HTTPS proxy endpoint' }]
      : []),
    ...(!freeAiMode && providers.find((p) => p.id === 'openai')?.hasLocalCredential
      ? [{ id: 'openai:gpt-4o', label: 'OpenAI GPT-4o', sub: 'Paid API key active' }]
      : []),
  ];

  const currentModel =
    dynamicModels.find((m) => m.id === selectedModel) ??
    ({ id: selectedModel, label: selectedModel, sub: 'Custom Marketplace Model' });

  return (
    <>
      <header className="h-[60px] shrink-0 cyber-glass border-x-0 border-t-0 px-3 sm:px-5 flex items-center justify-between gap-2.5 z-30">
        {/* Left: FURQUAN AI Brand + Active Mode Toggle */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] rounded-lg cursor-pointer"
          >
            <span className="w-8 h-8 rounded-lg bg-[#05050A] border border-[#00F0FF]/45 flex items-center justify-center shadow-[0_0_16px_rgba(0,240,255,0.22)]">
              <svg viewBox="0 0 32 32" className="w-5 h-5" fill="none">
                <circle cx="16" cy="16" r="11" stroke="#00F0FF" strokeWidth="1.8" strokeOpacity="0.9" />
                <ellipse cx="16" cy="16" rx="12" ry="4.5" transform="rotate(-28 16 16)" stroke="#0088FF" strokeWidth="1.5" />
                <circle cx="16" cy="16" r="3.2" fill="#00F0FF" />
              </svg>
            </span>
            <span className="text-[15px] font-bold tracking-tight text-[#F8FAFC]">FURQUAN AI</span>
          </button>

          <button
            type="button"
            onClick={toggleSafetyMode}
            title="Toggle between Safe Mode (Ask Before Action) and Fast Mode (Sensitive actions still require approval)"
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              safetyMode === 'autonomous'
                ? 'bg-[#00F0FF]/10 border-[#00F0FF]/40 text-[#00F0FF]'
                : 'bg-[#FFB800]/10 border-[#FFB800]/40 text-[#FFB800]'
            }`}
          >
            {safetyMode === 'autonomous' ? (
              <Zap className="w-3.5 h-3.5" />
            ) : (
              <Shield className="w-3.5 h-3.5" />
            )}
            <span>{safetyMode === 'autonomous' ? 'Fast Mode' : 'Safe Mode'}</span>
          </button>
        </div>

        {/* Center: Live Companion Bridge & Online Telemetry */}
        <button
          type="button"
          onClick={() => setActiveTab('device')}
          className="hidden lg:flex items-center gap-3.5 px-3.5 py-1.5 rounded-lg bg-[#05050A]/70 border border-white/[0.08] hover:border-[#00F0FF]/40 transition-colors text-xs text-[#94A3B8] whitespace-nowrap cursor-pointer"
          title="Open Device & Android Control"
        >
          <span className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                phoneConnected ? 'bg-[#00FF88] shadow-[0_0_8px_#00FF88]' : 'bg-[#64748B]'
              }`}
            />
            <Smartphone className="w-3.5 h-3.5 text-[#94A3B8]" />
            <span className={phoneConnected ? 'text-[#F8FAFC]' : 'text-[#94A3B8]'}>
              {phoneConnected ? 'Phone Live' : 'Phone Standby'}
            </span>
          </span>

          <span className="text-white/15" aria-hidden="true">/</span>

          <span className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                laptopConnected ? 'bg-[#00FF88] shadow-[0_0_8px_#00FF88]' : 'bg-[#64748B]'
              }`}
            />
            <Laptop className="w-3.5 h-3.5 text-[#94A3B8]" />
            <span className={laptopConnected ? 'text-[#F8FAFC]' : 'text-[#94A3B8]'}>
              {laptopConnected ? 'Laptop Live' : 'Laptop Standby'}
            </span>
          </span>

          <span className="text-white/15" aria-hidden="true">/</span>

          <span className="flex items-center gap-1.5 tabular-nums font-mono text-[11px]">
            {batteryCharging ? (
              <BatteryCharging className="w-3.5 h-3.5 text-[#00FF88]" />
            ) : (
              <Battery className="w-3.5 h-3.5 text-[#94A3B8]" />
            )}
            <span>{batteryLevel !== null ? `${batteryLevel}%` : 'AC'}</span>
          </span>

          <span className="flex items-center gap-1 text-[11px]">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[#00FF88]" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#FFB800]" />
            )}
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </span>
        </button>

        {/* Right: Quick Search, Cloud Sync / Google Sign-In, Model Switcher, PWA Install, Kill Switch, Drawer, Avatar */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Firebase Cloud Sync / Google Sign-In */}
          {cloudUser ? (
            <button
              type="button"
              onClick={() => void syncCloudNow()}
              title={`Firebase Cloud Sync active for ${cloudUser.email || cloudUser.displayName}. Click to sync now.`}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-[#00FF88]/10 border border-[#00FF88]/35 text-[#00FF88] hover:bg-[#00FF88]/20 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              {cloudSyncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isOnline ? (
                <Cloud className="w-3.5 h-3.5" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-[#FFB800]" />
              )}
              <span className="hidden 2xl:inline">{cloudSyncing ? 'Syncing' : 'Cloud Sync'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              title="Sign in with Google to sync memories, chats, and content plans via Firebase Firestore"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-[#0088FF]/12 border border-[#0088FF]/40 text-[#93C5FD] hover:bg-[#0088FF]/20 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Cloud Sign-In</span>
            </button>
          )}

          {/* Daily Free Credits & Voluntary Rewarded Ads Trigger */}
          <button
            type="button"
            onClick={() => setCreditsModalOpen(true)}
            title="Daily Free Credits & Rewarded Ad Bonus"
            className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-[#00F0FF]/10 border border-[#00F0FF]/35 text-[#00F0FF] hover:bg-[#00F0FF]/20 text-xs font-semibold tabular-nums whitespace-nowrap cursor-pointer"
          >
            <Coins className="w-3.5 h-3.5" />
            <span>{creditStatus.totalAvailable}</span>
            <span className="hidden xl:inline text-[11px] font-medium text-[#CBD5E1]">Credits</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              title="Owner AdMob & Monetization Admin Console"
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'admin'
                  ? 'bg-[#00FF88]/20 border-[#00FF88]/50 text-[#00FF88]'
                  : 'bg-[#0D1117] border-white/[0.1] text-[#00FF88] hover:border-[#00FF88]/45'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Admin</span>
            </button>
          )}

          {/* Ctrl+K Spotlight Quick Launcher */}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="Quick Command Palette (Ctrl+K)"
            className="inline-flex items-center gap-2 px-2.5 h-9 rounded-lg bg-[#0D1117] border border-white/[0.08] hover:border-[#00F0FF]/45 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5 text-[#00F0FF]" />
            <span className="hidden 2xl:inline">Quick Run</span>
            <kbd className="hidden sm:inline font-mono text-[10px] text-[#64748B]">⌘K</kbd>
          </button>

          {/* Model Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setModelOpen((o) => !o)}
              className="hidden md:flex items-center gap-2 px-3 h-9 rounded-lg bg-[#0D1117] border border-white/[0.08] hover:border-[#00F0FF]/45 text-xs font-medium text-[#F8FAFC] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span className="max-w-[132px] truncate">{currentModel.label}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8]" />
            </button>

            {modelOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setModelOpen(false)} />
                <div className="absolute right-0 mt-2 w-72 rounded-xl cyber-glass shadow-2xl p-1.5 z-50">
                  <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-[#94A3B8] border-b border-white/[0.06] mb-1">
                    <span>Active Model</span>
                    <span className={freeAiMode ? 'text-[#00FF88] font-mono' : 'text-[#FFB800] font-mono'}>
                      {freeAiMode ? 'FREE AI ON' : 'ALL MODELS'}
                    </span>
                  </div>
                  {dynamicModels.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSelectedModel(opt.id);
                        setModelOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                        selectedModel === opt.id
                          ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                          : 'text-[#F8FAFC] hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="text-xs font-medium">{opt.label}</div>
                      <div className="text-[11px] text-[#94A3B8]">{opt.sub}</div>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('api');
                      setModelOpen(false);
                    }}
                    className="w-full mt-1 pt-1.5 border-t border-white/[0.06] text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/10 cursor-pointer"
                  >
                    Open AI Model Marketplace &amp; Keys →
                  </button>
                </div>
              </>
            )}
          </div>

          {/* PWA Install Button */}
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-[#00F0FF]/10 border border-[#00F0FF]/35 text-[#00F0FF] hover:bg-[#00F0FF]/20 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Install App</span>
            </button>
          )}

          {/* Emergency Kill Switch */}
          <button
            type="button"
            onClick={triggerKillSwitch}
            title="Emergency Kill Switch — Immediately stop all 10 agents, voice, and bridge commands"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 h-9 rounded-lg bg-[#FF2A5F]/15 hover:bg-[#FF2A5F] border border-[#FF2A5F]/55 text-[#FF2A5F] hover:text-white text-xs font-semibold transition-all whitespace-nowrap cursor-pointer shadow-[0_0_16px_rgba(255,42,95,0.2)]"
          >
            <OctagonX className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Kill Switch</span>
          </button>

          {/* Toggle Activity Terminal */}
          <button
            type="button"
            onClick={toggleRightDrawer}
            aria-label="Toggle live activity terminal"
            title="Toggle Activity Drawer"
            className={`hidden xl:inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer ${
              rightDrawerOpen
                ? 'bg-[#00F0FF]/12 border-[#00F0FF]/40 text-[#00F0FF]'
                : 'bg-[#0D1117] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <PanelRight className="w-4 h-4" />
          </button>

          {/* Owner Avatar / Settings Shortcut */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open FURQUAN AI settings and cloud sync"
            title={`${startupProfile.displayName || 'Furquan Rahi'} · Settings & Cloud Sync`}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#0D1117] border border-white/[0.08] hover:border-[#00F0FF]/55 overflow-hidden transition-colors cursor-pointer shrink-0"
          >
            {startupProfile.photoUrl ? (
              <img
                src={startupProfile.photoUrl}
                alt={startupProfile.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <Settings className="w-4 h-4 text-[#94A3B8]" />
            )}
          </button>
        </div>
      </header>

      {/* iOS Safari Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl cyber-glass p-6">
            <h3 className="text-base font-semibold text-[#F8FAFC]">Install FURQUAN AI on iPhone / iPad</h3>
            <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">
              1. Tap the <strong className="text-[#F8FAFC]">Share</strong> icon in Safari&apos;s toolbar.
              <br />
              2. Scroll down and select <strong className="text-[#F8FAFC]">Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full py-2 rounded-lg bg-[#00F0FF] text-[#05050A] font-semibold text-sm cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
