import React from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  Film,
  KeyRound,
  Mic,
  Moon,
  Plus,
  Radio,
  Smartphone,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import type { NavTab } from '../../types/os';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'command', label: 'Command Hub', shortLabel: 'Hub', icon: Radio },
  { id: 'swarm', label: '10-Agent Swarm', shortLabel: 'Swarm', icon: Bot },
  { id: 'studio', label: 'App Studio', shortLabel: 'Studio', icon: Code2 },
  { id: 'content', label: 'Content Studio', shortLabel: 'Content', icon: Film },
  { id: 'device', label: 'Device & Android', shortLabel: 'Device', icon: Smartphone },
  { id: 'memory', label: 'Memory Vault', shortLabel: 'Vault', icon: Database },
  { id: 'api', label: 'AI Brain & API', shortLabel: 'Brain', icon: KeyRound },
];

export const LeftSidebar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    sidebarCollapsed,
    toggleSidebar,
    startNewMission,
    wakeWordEnabled,
    toggleWakeWord,
    ultraOled,
    toggleUltraOled,
  } = useOSStore();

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
            onClick={() => void startNewMission()}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-sm font-semibold transition-all cursor-pointer whitespace-nowrap"
            title="Start a fresh mission"
          >
            <Plus className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>New Mission</span>}
          </button>
        </div>

        <nav className="flex-1 px-2.5 py-1 space-y-1 overflow-y-auto" aria-label="Primary FURQUAN AI navigation">
          {NAV_ITEMS.map((item) => {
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

        {/* Bottom Controls: Wake-Word + Ultra-OLED + Collapse */}
        <div className="p-2.5 border-t border-white/[0.08] space-y-1.5">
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
            onClick={toggleUltraOled}
            title="Toggle Ultra-OLED Pure Black Theme"
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              ultraOled
                ? 'bg-[#0088FF]/18 border-[#0088FF]/45 text-[#93C5FD]'
                : 'bg-white/[0.02] border-white/[0.06] text-[#94A3B8] hover:text-[#F8FAFC]'
            } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
          >
            <span className="flex items-center gap-2">
              <Moon className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Ultra-OLED</span>}
            </span>
            {!sidebarCollapsed && (
              <span className="font-mono text-[11px]">{ultraOled ? 'ON' : 'OFF'}</span>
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

      {/* Mobile Compact Bottom Tab Bar (56px height, scrollable horizontally across 7 tabs) */}
      <nav
        aria-label="Mobile FURQUAN AI navigation"
        className="md:hidden fixed bottom-0 inset-x-0 h-[56px] cyber-glass border-x-0 border-b-0 z-30 flex items-center justify-between overflow-x-auto px-1 gap-0.5"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center min-w-[50px] flex-1 h-11 rounded-lg text-[10px] font-medium transition-colors shrink-0 ${
                active ? 'text-[#00F0FF]' : 'text-[#94A3B8]'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
