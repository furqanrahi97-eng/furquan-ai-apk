import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Code2,
  Database,
  Film,
  FolderOpen,
  Home,
  KeyRound,
  Moon,
  OctagonX,
  PhoneCall,
  Play,
  Radio,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { bridgeClient } from '../../services/bridgeClient';
import { playConfirmChime } from '../../services/soundFx';

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveTab,
    macros,
    markMacroTriggered,
    contacts,
    deviceControls,
    updateDeviceControl,
    themeMode,
    setThemeMode,
    toggleSafetyMode,
    replaySplash,
    setSettingsOpen,
    triggerKillSwitch,
    queueCommand,
    addLog,
  } = useOSStore();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const close = () => setCommandPaletteOpen(false);
    const items: PaletteAction[] = [
      // Workspaces
      { id: 'nav-home', group: 'Navigate', label: 'Open Assistant Home', hint: '3D Female Assistant, Voice & Quick Tasks', icon: Home, run: () => { setActiveTab('home'); close(); } },
      { id: 'nav-command', group: 'Navigate', label: 'Open AI Chat', hint: 'Voice Orb & Multi-Chat AI', icon: Radio, run: () => { setActiveTab('command'); close(); } },
      { id: 'nav-swarm', group: 'Navigate', label: 'Open Autonomous Agent', hint: 'Multi-Agent Pipeline & Research', icon: Bot, run: () => { setActiveTab('swarm'); close(); } },
      { id: 'nav-content', group: 'Navigate', label: 'Open AI Video Studio', hint: 'Gallery Clips, Timeline, Music & Video Export', icon: Film, run: () => { setActiveTab('content'); close(); } },
      { id: 'nav-files', group: 'Navigate', label: 'Open Secure File Manager', hint: 'Photos, Videos, PDFs, Docs & Exports', icon: FolderOpen, run: () => { setActiveTab('files'); close(); } },
      { id: 'nav-device', group: 'Navigate', label: 'Open Phone Control', hint: 'Permissions, Apps, Accessibility & Bridge', icon: Smartphone, run: () => { setActiveTab('device'); close(); } },
      { id: 'nav-studio', group: 'Navigate', label: 'Open Coding Studio & App Builder', hint: 'CodeMirror IDE, Live Preview, GitHub & Android', icon: Code2, run: () => { setActiveTab('studio'); close(); } },
      { id: 'nav-memory', group: 'Navigate', label: 'Open Memory Vault', hint: 'IndexedDB + Firebase Cloud Memory', icon: Database, run: () => { setActiveTab('memory'); close(); } },
      { id: 'nav-api', group: 'Navigate', label: 'Open AI Models & Keys', hint: 'Smart Router, Pricing Tiers & Token Usage', icon: KeyRound, run: () => { setActiveTab('api'); close(); } },

      // Quick Controls
      {
        id: 'act-dnd',
        group: 'System',
        label: deviceControls.dnd ? 'Disable Do Not Disturb' : 'Enable Do Not Disturb',
        hint: `Currently ${deviceControls.dnd ? 'ON' : 'OFF'}`,
        icon: Moon,
        run: () => {
          updateDeviceControl('dnd', !deviceControls.dnd);
          playConfirmChime();
          close();
        },
      },
      {
        id: 'act-wifi',
        group: 'System',
        label: deviceControls.wifi ? 'Turn Off Wi-Fi' : 'Turn On Wi-Fi',
        hint: `Currently ${deviceControls.wifi ? 'ON' : 'OFF'}`,
        icon: Wifi,
        run: () => {
          updateDeviceControl('wifi', !deviceControls.wifi);
          playConfirmChime();
          close();
        },
      },
      {
        id: 'act-theme',
        group: 'System',
        label: 'Cycle Theme (Dark / Ultra-OLED / Light)',
        hint: `Current: ${themeMode.toUpperCase()}`,
        icon: Moon,
        run: () => {
          const next = themeMode === 'dark' ? 'oled' : themeMode === 'oled' ? 'light' : 'dark';
          setThemeMode(next);
          close();
        },
      },
      {
        id: 'act-safety',
        group: 'System',
        label: 'Switch Safe Mode / Fast Mode',
        hint: 'Toggle permission guardrails',
        icon: Shield,
        run: () => {
          toggleSafetyMode();
          close();
        },
      },
      {
        id: 'act-splash',
        group: 'System',
        label: 'Replay Startup Splash Screen',
        hint: 'Preview your cyber boot intro',
        icon: Play,
        run: () => {
          close();
          replaySplash();
        },
      },
      {
        id: 'act-settings',
        group: 'System',
        label: 'Open Settings, Cloud Sync & Audit Log',
        hint: 'Google Sync, Voice, Permissions, Privacy',
        icon: Settings,
        run: () => {
          close();
          setSettingsOpen(true);
        },
      },
      {
        id: 'act-kill',
        group: 'System',
        label: 'Trigger Emergency Kill Switch',
        hint: 'Abort all running agents & audio',
        icon: OctagonX,
        run: () => {
          close();
          triggerKillSwitch();
        },
      },
    ];

    macros.forEach((m) => {
      items.push({
        id: `macro-${m.id}`,
        group: 'Macros',
        label: `Run Macro: ${m.name}`,
        hint: m.steps.join(' · '),
        icon: Zap,
        run: () => {
          void markMacroTriggered(m.id);
          addLog('success', 'MACRO', `Spotlight executed "${m.name}"`);
          playConfirmChime();
          close();
        },
      });
    });

    contacts.slice(0, 4).forEach((c) => {
      items.push({
        id: `call-${c.id}`,
        group: 'Contacts',
        label: `Call ${c.name}`,
        hint: `${c.phone} · ${c.relation}`,
        icon: PhoneCall,
        run: () => {
          void bridgeClient.sendCommand('dial_call', { name: c.name, phone: c.phone });
          addLog('agent', 'PHONE', `Spotlight initiated call to ${c.name} (${c.phone})`);
          setActiveTab('device');
          close();
        },
      });
    });

    return items;
  }, [
    setCommandPaletteOpen,
    setActiveTab,
    macros,
    markMacroTriggered,
    contacts,
    deviceControls,
    updateDeviceControl,
    themeMode,
    setThemeMode,
    toggleSafetyMode,
    replaySplash,
    setSettingsOpen,
    triggerKillSwitch,
    addLog,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.hint.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q)
    );
  }, [actions, query]);

  const hasAskFallback = query.trim().length > 0;
  const totalCount = filtered.length + (hasAskFallback ? 1 : 0);

  if (!commandPaletteOpen) return null;

  const runSelected = (idx: number) => {
    if (idx < filtered.length) {
      filtered[idx].run();
    } else if (hasAskFallback) {
      setActiveTab('command');
      queueCommand(query.trim());
      setCommandPaletteOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-[12vh] px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-2xl cyber-glass shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-[#00F0FF] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => (i + 1) % Math.max(1, totalCount));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => (i - 1 + Math.max(1, totalCount)) % Math.max(1, totalCount));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runSelected(selectedIndex);
              }
            }}
            placeholder="Jump to workspace, run macro, call contact, or ask FURQUAN AI..."
            className="flex-1 bg-transparent text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            aria-label="Close command palette"
            className="p-1 rounded-md text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[54vh] overflow-y-auto p-2 space-y-0.5">
          {filtered.map((item, idx) => {
            const Icon = item.icon;
            const active = idx === selectedIndex;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => item.run()}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                  active ? 'bg-[#00F0FF]/12 text-[#F8FAFC]' : 'text-[#CBD5E1] hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#00F0FF]' : 'text-[#94A3B8]'}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{item.label}</div>
                    <div className="text-[11px] text-[#94A3B8] truncate">{item.hint}</div>
                  </div>
                </div>
                <span className="text-[10px] font-mono text-[#64748B] shrink-0">{item.group}</span>
              </button>
            );
          })}

          {hasAskFallback && (
            <button
              type="button"
              onMouseEnter={() => setSelectedIndex(filtered.length)}
              onClick={() => runSelected(filtered.length)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                selectedIndex === filtered.length
                  ? 'bg-[#0088FF]/25 text-[#F8FAFC]'
                  : 'text-[#CBD5E1] hover:bg-white/[0.04]'
              }`}
            >
              <Sparkles className="w-4 h-4 text-[#00F0FF] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">
                  Ask FURQUAN AI: &ldquo;{query.trim()}&rdquo;
                </div>
                <div className="text-[11px] text-[#94A3B8]">Send directly to Command Hub AI</div>
              </div>
            </button>
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-[#64748B]">
          <span>↑↓ Navigate · Enter Execute · Esc Close</span>
          <span>Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
