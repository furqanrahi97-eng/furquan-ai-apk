import React, { useState } from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  Download,
  Film,
  FolderOpen,
  Home,
  Image as ImageIcon,
  KeyRound,
  MessageSquare,
  Mic,
  Moon,
  MoreHorizontal,
  Plus,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import type { NavTab, ThemeMode } from '../../types/os';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  primaryMobile?: boolean;
}> = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home, primaryMobile: true },
  { id: 'command', label: 'Chat', shortLabel: 'Chat', icon: MessageSquare, primaryMobile: true },
  { id: 'swarm', label: 'Agent', shortLabel: 'Agent', icon: Bot, primaryMobile: true },
  { id: 'content', label: 'Video Studio', shortLabel: 'Video', icon: Film, primaryMobile: true },
  { id: 'image', label: 'Image Studio', shortLabel: 'Image', icon: ImageIcon },
  { id: 'files', label: 'Files', shortLabel: 'Files', icon: FolderOpen, primaryMobile: true },
  { id: 'api', label: 'Models', shortLabel: 'Models', icon: KeyRound },
  { id: 'device', label: 'Phone Control', shortLabel: 'Phone', icon: Smartphone },
  { id: 'studio', label: 'Coding Studio', shortLabel: 'Code', icon: Code2 },
  { id: 'memory', label: 'Memory Vault', shortLabel: 'Memory', icon: Database },
  { id: 'releases', label: 'Downloads', shortLabel: 'APK', icon: Download },
];

const MOBILE_PRIMARY = NAV_ITEMS.filter((item) => item.primaryMobile);

export const LeftSidebar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    sidebarCollapsed,
    toggleSidebar,
    startNewMission,
    wakeWordEnabled,
    toggleWakeWord,
    themeMode,
    setThemeMode,
    setSettingsOpen,
    isAdmin,
  } = useOSStore();

  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const visibleNavItems = isAdmin
    ? [
        ...NAV_ITEMS,
        {
          id: 'admin' as NavTab,
          label: 'Admin Console',
          shortLabel: 'Admin',
          icon: ShieldCheck,
          primaryMobile: false,
        },
      ]
    : NAV_ITEMS;
  const visibleMobileSecondary = visibleNavItems.filter((item) => !item.primaryMobile);

  const cycleTheme = () => {
    const order: ThemeMode[] = ['dark', 'oled', 'light'];
    const next = order[(order.indexOf(themeMode) + 1) % order.length];
    setThemeMode(next);
  };

  const secondaryActive = visibleMobileSecondary.some((item) => item.id === activeTab);

  return (
    <>
      {/* Desktop Collapsible Sidebar (240px expanded / 72px collapsed) */}
      <aside
        className={`hidden md:flex flex-col shrink-0 cyber-panel border-y-0 border-l-0 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[240px]'
        }`}
      >
        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              void startNewMission();
              setActiveTab('command');
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-sm font-semibold transition-all cursor-pointer whitespace-nowrap"
            title="Start a fresh chat mission"
          >
            <Plus className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>New Chat</span>}
          </button>
        </div>

        <nav className="flex-1 px-2.5 py-1 space-y-1 overflow-y-auto" aria-label="Primary FURQUAN AI navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#00F0FF]/12 text-[#00F0FF] border border-[#00F0FF]/35 shadow-[0_0_16px_rgba(0,240,255,0.08)]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04] border border-transparent'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#00F0FF]' : 'text-[#94A3B8]'}`} />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Bottom Controls: Settings + Wake-Word + Theme Mode + Collapse */}
        <div className="p-2.5 border-t border-white/[0.08] space-y-1.5">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings, Voice, Avatar & Cloud Sync"
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border bg-white/[0.02] border-white/[0.06] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#00F0FF]/35 transition-colors cursor-pointer ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Settings</span>}
          </button>

          <button
            type="button"
            onClick={toggleWakeWord}
            title='Toggle Hands-Free Voice Wake-Word ("Hey Furquan")'
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              wakeWordEnabled
                ? 'bg-[#00FF88]/10 border-[#00FF88]/35 text-[#00FF88]'
                : 'bg-white/[0.02] border-white/[0.06] text-[#94A3B8] hover:text-[#F8FAFC]'
            } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
          >
            <span className="flex items-center gap-2">
              <Mic className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Wake-Word</span>}
            </span>
            {!sidebarCollapsed && (
              <span className="font-mono text-[11px]">{wakeWordEnabled ? 'ON' : 'OFF'}</span>
            )}
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            title="Switch between Dark, Ultra-OLED, and Light themes"
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              themeMode === 'light'
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-700'
                : themeMode === 'oled'
                  ? 'bg-[#0088FF]/18 border-[#0088FF]/45 text-[#93C5FD]'
                  : 'bg-white/[0.02] border-white/[0.06] text-[#94A3B8] hover:text-[#F8FAFC]'
            } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
          >
            <span className="flex items-center gap-2">
              {themeMode === 'light' ? (
                <Sun className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 shrink-0" />
              )}
              {!sidebarCollapsed && <span>Theme</span>}
            </span>
            {!sidebarCollapsed && (
              <span className="font-mono text-[11px] uppercase">{themeMode}</span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleSidebar}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04] transition-colors cursor-pointer"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile More Drawer (Secondary Workspaces & Controls) */}
      {mobileMoreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl cyber-glass border-b-0 p-4 pb-20 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Workspaces &amp; Controls
              </span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-1 text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {visibleMobileSecondary.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-medium ${
                      active
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF]/45 text-[#00F0FF]'
                        : 'bg-[#0D1117] border-white/[0.08] text-[#F8FAFC]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 text-[#00F0FF]" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setSettingsOpen(true);
                }}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border bg-[#0D1117] border-white/[0.08] text-xs font-medium text-[#F8FAFC]"
              >
                <Settings className="w-4 h-4 shrink-0 text-[#00F0FF]" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={toggleWakeWord}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-medium ${
                  wakeWordEnabled
                    ? 'bg-[#00FF88]/12 border-[#00FF88]/40 text-[#00FF88]'
                    : 'bg-[#0D1117] border-white/[0.08] text-[#94A3B8]'
                }`}
              >
                <Mic className="w-4 h-4 shrink-0" />
                <span>Wake-Word: {wakeWordEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Compact Bottom Tab Bar (56px height, 5 Primary Tabs + More Sheet) */}
      <nav
        aria-label="Mobile FURQUAN AI navigation"
        className="md:hidden fixed bottom-0 inset-x-0 h-[56px] cyber-glass border-x-0 border-b-0 z-30 flex items-center justify-around px-1"
      >
        {MOBILE_PRIMARY.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMoreOpen(false);
              }}
              className={`flex flex-col items-center justify-center flex-1 h-11 rounded-lg text-[10px] font-medium transition-colors ${
                active ? 'text-[#00F0FF]' : 'text-[#94A3B8]'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileMoreOpen((o) => !o)}
          className={`flex flex-col items-center justify-center flex-1 h-11 rounded-lg text-[10px] font-medium transition-colors ${
            mobileMoreOpen || secondaryActive ? 'text-[#00F0FF]' : 'text-[#94A3B8]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4 mb-0.5" />
          <span>More</span>
        </button>
      </nav>
    </>
  );
};
