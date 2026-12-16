import { lazy, Suspense, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, WifiOff, Wrench } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';
import { useOSStore } from './store/useOSStore';
import { useOnlineStatus } from './hooks/usePWA';
import { useWakeWordListener } from './hooks/useWakeWord';
import { bridgeClient } from './services/bridgeClient';
import { admobService } from './services/admobService';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { TopHeader } from './components/layout/TopHeader';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { RightActivityDrawer } from './components/layout/RightActivityDrawer';
import { SettingsModal } from './components/layout/SettingsModal';
import { StartupSplash } from './components/layout/StartupSplash';
import { CommandPalette } from './components/layout/CommandPalette';
import { CreditsRewardModal } from './components/monetization/CreditsRewardModal';
import { CommandHub } from './components/command/CommandHub';

// Lazy-load secondary workspaces to keep initial bundle snappy on Android WebView & mobile
const HomeDashboard = lazy(() =>
  import('./components/home/HomeDashboard').then((m) => ({ default: m.HomeDashboard }))
);
const FileManagerWorkspace = lazy(() =>
  import('./components/files/FileManagerWorkspace').then((m) => ({ default: m.FileManagerWorkspace }))
);
const DeviceRemote = lazy(() =>
  import('./components/device/DeviceRemote').then((m) => ({ default: m.DeviceRemote }))
);
const DevStudio = lazy(() =>
  import('./components/studio/DevStudio').then((m) => ({ default: m.DevStudio }))
);
const AgentSwarm = lazy(() =>
  import('./components/swarm/AgentSwarm').then((m) => ({ default: m.AgentSwarm }))
);
const ContentStudio = lazy(() =>
  import('./components/content/ContentStudio').then((m) => ({ default: m.ContentStudio }))
);
const MemoryVault = lazy(() =>
  import('./components/memory/MemoryVault').then((m) => ({ default: m.MemoryVault }))
);
const ApiHub = lazy(() =>
  import('./components/api/ApiHub').then((m) => ({ default: m.ApiHub }))
);
const ImageStudio = lazy(() =>
  import('./components/image/ImageStudio').then((m) => ({ default: m.ImageStudio }))
);
const ReleasesHub = lazy(() =>
  import('./components/layout/ReleasesHub').then((m) => ({ default: m.ReleasesHub }))
);
const AdminMonetizationDashboard = lazy(() =>
  import('./components/monetization/AdminMonetizationDashboard').then((m) => ({
    default: m.AdminMonetizationDashboard,
  }))
);

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

const WorkspaceFallback = () => (
  <div className="h-full w-full flex items-center justify-center text-xs text-[#94A3B8] gap-2">
    <Loader2 className="w-4 h-4 text-[#00F0FF] animate-spin" />
    <span>Loading workspace...</span>
  </div>
);

export default function App() {
  const activeTab = useOSStore((s) => s.activeTab);
  const showSplash = useOSStore((s) => s.showSplash);
  const hydrateFromVault = useOSStore((s) => s.hydrateFromVault);
  const setCloudAuthState = useOSStore((s) => s.setCloudAuthState);
  const setBatteryInfo = useOSStore((s) => s.setBatteryInfo);
  const setBridgeConnection = useOSStore((s) => s.setBridgeConnection);
  const addLog = useOSStore((s) => s.addLog);
  const refreshMonetization = useOSStore((s) => s.refreshMonetization);
  const monetizationConfig = useOSStore((s) => s.monetizationConfig);
  const isAdmin = useOSStore((s) => s.isAdmin);
  const signInWithGoogle = useOSStore((s) => s.signInWithGoogle);
  const setActiveTab = useOSStore((s) => s.setActiveTab);
  const isOnline = useOnlineStatus();
  useWakeWordListener();

  useEffect(() => {
    void hydrateFromVault();
    void refreshMonetization().then(() => {
      const state = useOSStore.getState();
      void admobService.maybeShowAppOpenAd(state.monetizationConfig, state.adUnits);
    });

    // Firebase Auth state listener — gates all Firestore reads/writes until authReady
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        setCloudAuthState(
          {
            uid: fbUser.uid,
            displayName: fbUser.displayName ?? 'Furquan Rahi',
            email: fbUser.email ?? '',
            photoURL: fbUser.photoURL ?? '',
            emailVerified: fbUser.emailVerified,
          },
          true
        );
      } else {
        setCloudAuthState(null, true);
      }
    });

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
    const unsubBridge = bridgeClient.subscribe((evt) => {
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
      unsubAuth();
      unsubBridge();
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', syncBattery);
        batteryRef.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, [hydrateFromVault, refreshMonetization, setCloudAuthState, setBatteryInfo, setBridgeConnection, addLog]);

  return (
    <ErrorBoundary>
      <div className="h-dvh w-screen flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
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
                <Suspense fallback={<WorkspaceFallback />}>
                  {activeTab === 'home' && <HomeDashboard />}
                  {activeTab === 'command' && <CommandHub />}
                  {activeTab === 'device' && <DeviceRemote />}
                  {activeTab === 'studio' && <DevStudio />}
                  {activeTab === 'swarm' && <AgentSwarm />}
                  {activeTab === 'content' && <ContentStudio />}
                  {activeTab === 'image' && <ImageStudio />}
                  {activeTab === 'files' && <FileManagerWorkspace />}
                  {activeTab === 'memory' && <MemoryVault />}
                  {activeTab === 'api' && <ApiHub />}
                  {activeTab === 'releases' && <ReleasesHub />}
                  {activeTab === 'admin' && <AdminMonetizationDashboard />}
                </Suspense>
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

        {/* Tabbed Settings, Cloud Sync & Audit Log Modal */}
        <SettingsModal />

        {/* Daily Free Credits & Voluntary Rewarded Ad Modal */}
        <CreditsRewardModal />

        {/* Remote Maintenance Mode Gate (Owner Admin retains access to disable maintenance) */}
        {monetizationConfig.maintenanceMode && !isAdmin && (
          <div className="fixed inset-0 z-50 bg-[#05050A]/95 backdrop-blur-md flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl cyber-panel border border-[#FFB800]/40 p-6 text-center space-y-4">
              <Wrench className="w-10 h-10 text-[#FFB800] mx-auto" />
              <h2 className="text-lg font-bold text-[#F8FAFC]">Scheduled Maintenance</h2>
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                {monetizationConfig.maintenanceMessage}
              </p>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('admin');
                  void signInWithGoogle();
                }}
                className="text-[11px] text-[#00F0FF] hover:underline cursor-pointer"
              >
                Owner Admin Sign-In
              </button>
            </div>
          </div>
        )}

        {/* PWA Offline Indicator */}
        {!isOnline && (
          <div className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#FFB800] px-3.5 py-2 text-xs font-semibold text-[#05050A] shadow-xl">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Offline Mode — Local Vault &amp; cached workspace active</span>
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
