import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { useOSStore } from './store/useOSStore';
import { useOnlineStatus } from './hooks/usePWA';
import { useWakeWordListener } from './hooks/useWakeWord';
import { bridgeClient } from './services/bridgeClient';
import { TopHeader } from './components/layout/TopHeader';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { RightActivityDrawer } from './components/layout/RightActivityDrawer';
import { SettingsModal } from './components/layout/SettingsModal';
import { StartupSplash } from './components/layout/StartupSplash';
import { CommandPalette } from './components/layout/CommandPalette';
import { CommandHub } from './components/command/CommandHub';
import { DeviceRemote } from './components/device/DeviceRemote';
import { DevStudio } from './components/studio/DevStudio';
import { AgentSwarm } from './components/swarm/AgentSwarm';
import { MemoryVault } from './components/memory/MemoryVault';
import { ApiHub } from './components/api/ApiHub';

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export default function App() {
  const activeTab = useOSStore((s) => s.activeTab);
  const showSplash = useOSStore((s) => s.showSplash);
  const hydrateFromVault = useOSStore((s) => s.hydrateFromVault);
  const setBatteryInfo = useOSStore((s) => s.setBatteryInfo);
  const setBridgeConnection = useOSStore((s) => s.setBridgeConnection);
  const addLog = useOSStore((s) => s.addLog);
  const isOnline = useOnlineStatus();
  useWakeWordListener();

  useEffect(() => {
    void hydrateFromVault();

    // Real Browser Battery API telemetry (when supported by Chromium / Android)
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    let batteryRef: BatteryManagerLike | null = null;
    const syncBattery = () => {
      if (!batteryRef) return;
      setBatteryInfo(Math.round(batteryRef.level * 100), batteryRef.charging);
    };

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          batteryRef = bat;
          syncBattery();
          bat.addEventListener('levelchange', syncBattery);
          bat.addEventListener('chargingchange', syncBattery);
        })
        .catch(() => {});
    }

    // Companion Bridge WebSocket event stream
    const unsub = bridgeClient.subscribe((evt) => {
      if (evt.type === 'message' && evt.payload) {
        if (evt.payload.device === 'phone') setBridgeConnection('phone', true);
        if (evt.payload.device === 'laptop') setBridgeConnection('laptop', true);
        if (evt.payload.output) {
          addLog('info', 'BRIDGE', String(evt.payload.output).slice(0, 220));
        }
      } else if (evt.type === 'disconnected') {
        setBridgeConnection('laptop', false);
        setBridgeConnection('phone', false);
      }
    });

    return () => {
      unsub();
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', syncBattery);
        batteryRef.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, [hydrateFromVault, setBatteryInfo, setBridgeConnection, addLog]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* Zone 1: Fixed 60px Top Header Bar */}
      <TopHeader />

      {/* Main 3-Column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Zone 2: Collapsible Left Navigation Sidebar (+ Mobile Bottom Tab Bar) */}
        <LeftSidebar />

        {/* Zone 3: Center Dynamic Main Stage */}
        <main className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="h-full w-full"
            >
              {activeTab === 'command' && <CommandHub />}
              {activeTab === 'device' && <DeviceRemote />}
              {activeTab === 'studio' && <DevStudio />}
              {activeTab === 'swarm' && <AgentSwarm />}
              {activeTab === 'memory' && <MemoryVault />}
              {activeTab === 'api' && <ApiHub />}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Zone 4: Toggleable 300px Right Activity Drawer */}
        <RightActivityDrawer />
      </div>

      {/* Personalized Cyber Startup Splash Screen */}
      <AnimatePresence>
        {showSplash && <StartupSplash />}
      </AnimatePresence>

      {/* Global Ctrl+K Spotlight Command Palette */}
      <CommandPalette />

      {/* Settings & Guardrails Modal */}
      <SettingsModal />

      {/* PWA Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#FFB800] px-3.5 py-2 text-xs font-semibold text-[#05050A] shadow-xl">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline Mode — Local Vault &amp; cached workspace active</span>
        </div>
      )}
    </div>
  );
}
