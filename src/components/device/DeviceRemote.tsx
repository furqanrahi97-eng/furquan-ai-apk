import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bluetooth,
  Camera,
  Check,
  ClipboardCopy,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileCode,
  FileText,
  Flashlight,
  FolderOpen,
  Image as ImageIcon,
  Laptop,
  MessageSquare,
  Mic,
  Moon,
  Phone,
  PhoneCall,
  Plug,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Upload,
  Volume2,
  Wifi,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { bridgeClient } from '../../services/bridgeClient';
import { nativeAndroid, type NativePermissionStates } from '../../services/nativeAndroidPlugin';
import {
  ANDROID_TERMUX_BRIDGE_SCRIPT,
  LAPTOP_NODE_BRIDGE_SCRIPT,
  LAPTOP_PYTHON_BRIDGE_SCRIPT,
} from '../../services/bridgeScripts';

type RemoteSubTab = 'dashboard' | 'comms' | 'vision' | 'permissions' | 'files' | 'bridge';

interface PermissionRow {
  name: string;
  label: string;
  why: string;
  state: string;
}

interface PhoneActionHistoryItem {
  id: string;
  action: string;
  via: string;
  status: 'ok' | 'info' | 'blocked';
  timestamp: string;
}

export const DeviceRemote: React.FC = () => {
  const {
    contacts,
    notifications,
    markNotificationReplied,
    deviceControls,
    updateDeviceControl,
    universalClipboard,
    setUniversalClipboard,
    remoteFiles,
    addRemoteFile,
    deleteRemoteFile,
    bridgeUrl,
    setBridgeUrl,
    phoneConnected,
    laptopConnected,
    setBridgeConnection,
    addLog,
    recordUsage,
    createAbortController,
  } = useOSStore();

  const auditLogs = useOSStore((s) => s.auditLogs);
  const recordAuditLog = useOSStore((s) => s.recordAuditLog);
  const [subTab, setSubTab] = useState<RemoteSubTab>('dashboard');
  const [contactSearch, setContactSearch] = useState('');
  const [activeCall, setActiveCall] = useState<{ name: string; phone: string; speaker: boolean } | null>(null);
  const [msgTarget, setMsgTarget] = useState(contacts[0]?.name ?? 'Mom');
  const [msgChannel, setMsgChannel] = useState<'WhatsApp' | 'SMS'>('WhatsApp');
  const [msgLang, setMsgLang] = useState<'hinglish' | 'hindi' | 'english'>('hinglish');
  const [msgText, setMsgText] = useState('');
  const [draftingId, setDraftingId] = useState<string | null>(null);

  // Vision OCR + Camera state
  const [visionImage, setVisionImage] = useState<string | null>(null);
  const [visionPrompt, setVisionPrompt] = useState(
    'Read all visible text (OCR), identify clickable controls on screen, and guide the next action.'
  );
  const [visionOutput, setVisionOutput] = useState('');
  const [visionLoading, setVisionLoading] = useState(false);
  const visionFileRef = useRef<HTMLInputElement>(null);

  // Laptop & Files state
  const [fileDeviceFilter, setFileDeviceFilter] = useState<'all' | 'phone' | 'laptop'>('all');
  const [fileSearch, setFileSearch] = useState('');
  const [laptopCmd, setLaptopCmd] = useState('uptime');
  const [laptopOutput, setLaptopOutput] = useState('');
  const localDocPickerRef = useRef<HTMLInputElement>(null);

  // Bridge Setup state
  const [bridgeConnecting, setBridgeConnecting] = useState(false);
  const [bridgeStatusMsg, setBridgeStatusMsg] = useState('');
  const [selectedScript, setSelectedScript] = useState<'node' | 'python' | 'android'>('node');
  const [copiedScript, setCopiedScript] = useState(false);

  // Android / Web Permissions & Native Phone Control Dashboard state
  const [permRows, setPermRows] = useState<PermissionRow[]>([]);
  const [nativeState, setNativeState] = useState<NativePermissionStates | null>(null);
  const [permActionMsg, setPermActionMsg] = useState('');
  const [shareText, setShareText] = useState('Shared from FURQUAN AI Assistant');
  const [shareStatus, setShareStatus] = useState('');
  const [phoneHistory, setPhoneHistory] = useState<PhoneActionHistoryItem[]>([]);
  const [customPackage, setCustomPackage] = useState('');

  const pushPhoneHistory = (action: string, via: string, status: PhoneActionHistoryItem['status'] = 'ok') => {
    setPhoneHistory((prev) => [
      {
        id: `pa_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        action,
        via,
        status,
        timestamp: new Date().toLocaleTimeString('en-GB', { hour12: false }),
      },
      ...prev.slice(0, 14),
    ]);
  };

  const inspectPermissions = async () => {
    const ns = await nativeAndroid.getPermissionStates();
    setNativeState(ns);
    const rows: PermissionRow[] = [
      {
        name: 'microphone',
        label: 'Microphone',
        why: 'Required for Hindi/English Voice Orb, Wake-Word, and voice tasks.',
        state: ns.microphone,
      },
      {
        name: 'camera',
        label: 'Camera',
        why: 'Required for live photo capture into Screen Vision OCR.',
        state: ns.camera,
      },
      {
        name: 'notifications',
        label: 'Notifications',
        why: 'Used to display completion alerts and scheduled reminders.',
        state: ns.notifications,
      },
      {
        name: 'accessibility',
        label: 'Accessibility Helper (Opt-In)',
        why: 'Enables explicit user-triggered Android navigation actions (never reads passwords).',
        state: ns.accessibilityEnabled ? 'granted' : ns.isNativeAndroid ? 'off-in-settings' : 'android-apk-only',
      },
      {
        name: 'notification_listener',
        label: 'Notification Listener (Opt-In)',
        why: 'Reads recent alerts only when explicitly toggled on in Android Notification Access.',
        state: ns.notificationListenerEnabled ? 'granted' : ns.isNativeAndroid ? 'off-in-settings' : 'android-apk-only',
      },
    ];
    setPermRows(rows);
  };

  useEffect(() => {
    void inspectPermissions();
  }, []);

  const handleLaunchAndroidApp = async (app: string) => {
    const res = await nativeAndroid.launchApp(app);
    setPermActionMsg(res.message);
    pushPhoneHistory(`Launch ${app}`, res.via, res.ok ? 'ok' : 'info');
    addLog(res.ok ? 'success' : 'info', 'ANDROID', res.message);
    await recordAuditLog({
      actionType: 'launch_app',
      target: app,
      decision: res.ok ? 'approved' : 'blocked',
      detail: res.message,
    });
  };

  const handleOpenAndroidSettings = async (
    section: 'main' | 'wifi' | 'bluetooth' | 'sound' | 'display' | 'accessibility' | 'notification_listener' | 'app_details'
  ) => {
    const res = await nativeAndroid.openSystemSettings(section);
    setPermActionMsg(res.message);
    pushPhoneHistory(`Open Settings (${section})`, nativeAndroid.isNative() ? 'android_native' : 'web_info', res.ok ? 'ok' : 'info');
    addLog(res.ok ? 'success' : 'info', 'SETTINGS', res.message);
  };

  const handleRequestNotificationTest = async () => {
    if (typeof Notification === 'undefined') {
      setPermActionMsg('Notifications API unavailable in this WebView/browser.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      await inspectPermissions();
      if (perm === 'granted') {
        new Notification('FURQUAN AI', {
          body: 'Notification test succeeded! Android/Web alerts are ready.',
        });
        setPermActionMsg('Notification permission granted and test alert sent.');
        addLog('success', 'NOTIFY', 'Sent live notification test.');
      } else {
        setPermActionMsg(`Notification permission status: ${perm}.`);
      }
    } catch {
      setPermActionMsg('Unable to trigger system notification in this browser context.');
    }
  };

  const handleTestMicrophone = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermActionMsg('Microphone media API unavailable.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      await inspectPermissions();
      setPermActionMsg('Microphone access verified and released cleanly.');
      addLog('success', 'MIC', 'Verified microphone runtime permission.');
    } catch {
      setPermActionMsg('Microphone permission denied or no mic hardware found.');
    }
  };

  const handleCameraSnapshot = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      visionFileRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth || 1280, 1280);
      canvas.height = Math.round((canvas.width / (video.videoWidth || 1280)) * (video.videoHeight || 720));
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((t) => t.stop());
      setVisionImage(canvas.toDataURL('image/jpeg', 0.85));
      setSubTab('vision');
      addLog('success', 'CAMERA', 'Captured camera photo into Vision OCR workspace.');
    } catch {
      addLog('warn', 'CAMERA', 'Camera access denied or cancelled — you can upload a photo instead.');
    }
  };

  const handlePickLocalDocuments = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    files.forEach((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const type: 'doc' | 'code' | 'image' | 'archive' = file.type.startsWith('image/')
        ? 'image'
        : ['ts', 'tsx', 'js', 'py', 'kt', 'json', 'html', 'css'].includes(ext)
          ? 'code'
          : ['zip', 'tar', 'gz'].includes(ext)
            ? 'archive'
            : 'doc';
      addRemoteFile({
        name: file.name,
        device: 'phone',
        path: `picked://${file.name}`,
        size: `${Math.max(1, Math.round(file.size / 1024))} KB`,
        type,
        modified: 'Just picked',
      });
    });
    if (files.length > 0) {
      addLog('success', 'FILES', `Added ${files.length} picked local document(s) to explorer.`);
    }
    e.target.value = '';
  };

  const handleNativeShare = async () => {
    if (!shareText.trim()) return;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'FURQUAN AI', text: shareText.trim() });
        setShareStatus('Shared via system share sheet.');
        addLog('success', 'SHARE', 'Completed native Android/Web share intent.');
      } catch {
        setShareStatus('Share cancelled.');
      }
    } else {
      await navigator.clipboard.writeText(shareText.trim()).catch(() => {});
      setShareStatus('Native share sheet unavailable in this browser — copied to clipboard.');
    }
  };

  const filteredContacts = contacts.filter(
    (c) =>
      c.name.toLowerCase().includes(contactSearch.toLowerCase()) ||
      c.phone.includes(contactSearch)
  );

  const filteredFiles = remoteFiles.filter((f) => {
    const matchDevice = fileDeviceFilter === 'all' || f.device === fileDeviceFilter;
    const matchQuery = f.name.toLowerCase().includes(fileSearch.toLowerCase());
    return matchDevice && matchQuery;
  });

  const handleDial = async (name: string, phone: string) => {
    setActiveCall({ name, phone, speaker: false });
    const res = await bridgeClient.sendCommand('dial_call', { name, phone });
    addLog('agent', 'PHONE', `Dialing ${name} (${phone}) — ${res.message}`);
  };

  const handleSendMessage = async () => {
    if (!msgText.trim()) return;
    const contact = contacts.find((c) => c.name === msgTarget);
    const res = await bridgeClient.sendCommand(
      msgChannel === 'WhatsApp' ? 'send_whatsapp' : 'send_sms',
      { target: msgTarget, phone: contact?.phone, message: msgText }
    );
    addLog('success', msgChannel.toUpperCase(), `Sent to ${msgTarget}: "${msgText}" (${res.dispatchedVia})`);
    setMsgText('');
  };

  const handleAiAutoReply = async (notifId: string, sender: string, preview: string) => {
    setDraftingId(notifId);
    try {
      const ctrl = createAbortController();
      const res = await apiClient.draftReply(
        { sender, message: preview, language: msgLang },
        ctrl.signal
      );
      markNotificationReplied(notifId, res.draft);
      await bridgeClient.sendCommand('send_whatsapp', { target: sender, message: res.draft });
      addLog('success', 'AUTO-REPLY', `Replied to ${sender} (${msgLang}): "${res.draft}"`);
      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.1,
        feature: 'Notification Auto-Reply',
      });
    } catch (err) {
      addLog('error', 'AUTO-REPLY', err instanceof Error ? err.message : 'Failed to draft reply');
    } finally {
      setDraftingId(null);
    }
  };

  const handleReadAloud = (text: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-IN';
      window.speechSynthesis.speak(u);
      addLog('info', 'TTS', 'Reading notification aloud.');
    }
  };

  const handleCaptureScreen = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      visionFileRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth || 1280, 1280);
      canvas.height = Math.round((canvas.width / (video.videoWidth || 1280)) * (video.videoHeight || 720));
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((t) => t.stop());
      setVisionImage(canvas.toDataURL('image/jpeg', 0.84));
      addLog('success', 'VISION', 'Captured live screen snapshot.');
    } catch {
      addLog('warn', 'VISION', 'Screen capture cancelled.');
    }
  };

  const handleVisionUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setVisionImage(String(reader.result ?? ''));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runVisionAnalysis = async () => {
    if (!visionImage || visionLoading) return;
    setVisionLoading(true);
    setVisionOutput('');
    addLog('agent', 'VISION', 'Running Gemini Live Screen Vision (OCR + UI element inspection)...');
    try {
      const ctrl = createAbortController();
      const mimeMatch = visionImage.match(/^data:(.*?);base64,/);
      const res = await apiClient.analyzeVision(
        {
          imageBase64: visionImage,
          mimeType: mimeMatch?.[1] || 'image/jpeg',
          prompt: visionPrompt,
        },
        ctrl.signal
      );
      setVisionOutput(res.analysis);
      addLog('success', 'VISION', `OCR & AI Eyes analysis complete (${res.latencyMs}ms).`);
      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: 'Screen Vision OCR',
      });
    } catch (err) {
      setVisionOutput(err instanceof Error ? err.message : 'Vision request failed.');
      addLog('error', 'VISION', 'Screen Vision analysis failed.');
    } finally {
      setVisionLoading(false);
    }
  };

  const handleToggleControl = async (key: 'wifi' | 'bluetooth' | 'flashlight' | 'dnd') => {
    const next = !deviceControls[key];
    updateDeviceControl(key, next);
    await bridgeClient.sendCommand(key, { value: next });
  };

  const handleSyncClipboard = async () => {
    const res = await bridgeClient.sendCommand('clipboard_sync', { text: universalClipboard });
    addLog('success', 'CLIPBOARD', res.message);
  };

  const handlePullClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setUniversalClipboard(text);
    } catch {
      addLog('warn', 'CLIPBOARD', 'Browser clipboard read permission required.');
    }
  };

  const handleLaptopCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!laptopCmd.trim()) return;
    const res = await bridgeClient.sendCommand('run_command', { command: laptopCmd.trim() });
    setLaptopOutput(
      res.dispatchedVia === 'live_ws'
        ? `[Bridge WS] Command "${laptopCmd}" dispatched to Laptop daemon. Check terminal log for stdout.`
        : `[Local Standby] "${laptopCmd}" queued. Start aether-laptop-bridge.mjs locally to execute live OS shell commands.`
    );
    addLog('agent', 'LAPTOP', `Command "${laptopCmd}" (${res.dispatchedVia})`);
  };

  const handleConnectBridge = async () => {
    setBridgeConnecting(true);
    setBridgeStatusMsg('Connecting to local Companion Bridge...');
    const ok = await bridgeClient.connect(bridgeUrl);
    setBridgeConnecting(false);
    if (ok) {
      setBridgeConnection('laptop', true);
      setBridgeStatusMsg(`Connected live to ${bridgeUrl}`);
      addLog('success', 'BRIDGE', `WebSocket handshake established at ${bridgeUrl}`);
    } else {
      setBridgeConnection('laptop', false);
      setBridgeStatusMsg(
        `No daemon listening at ${bridgeUrl}. Download and start one of the scripts below on your laptop or Android Termux.`
      );
      addLog('warn', 'BRIDGE', `Bridge unreachable at ${bridgeUrl} — running in local PWA mode.`);
    }
  };

  const scriptMap = {
    node: { filename: 'aether-laptop-bridge.mjs', label: 'Laptop (Node.js WS)', content: LAPTOP_NODE_BRIDGE_SCRIPT },
    python: { filename: 'aether_laptop_bridge.py', label: 'Laptop (Python PyAutoGUI)', content: LAPTOP_PYTHON_BRIDGE_SCRIPT },
    android: { filename: 'aether-android-termux.sh', label: 'Android (Termux:API)', content: ANDROID_TERMUX_BRIDGE_SCRIPT },
  };

  const activeScriptObj = scriptMap[selectedScript];

  const downloadScript = () => {
    const blob = new Blob([activeScriptObj.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeScriptObj.filename;
    a.click();
    URL.revokeObjectURL(url);
    addLog('success', 'BRIDGE', `Downloaded ${activeScriptObj.filename}`);
  };

  const copyScript = async () => {
    await navigator.clipboard.writeText(activeScriptObj.content).catch(() => {});
    setCopiedScript(true);
    window.setTimeout(() => setCopiedScript(false), 1800);
  };

  const isAnyBridgeConnected = phoneConnected || laptopConnected;

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      {/* Sub-Header & Segmented Tabs */}
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">Phone Control Dashboard &amp; Android 16 Bridge</h1>
          <p className="text-xs text-[#94A3B8]">
            Manage Kotlin Capacitor permissions, launch permitted apps &amp; settings, capture screen/camera OCR, and run Companion Bridge.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#05050A] border border-white/[0.08] overflow-x-auto">
          {(
            [
              { id: 'dashboard', label: 'Control Dashboard' },
              { id: 'comms', label: 'Calls & SMS' },
              { id: 'vision', label: 'Vision & Toggles' },
              { id: 'permissions', label: 'Permissions & Android' },
              { id: 'files', label: 'Laptop & Files' },
              { id: 'bridge', label: 'Bridge Setup' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Workspace Body */}
      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6">
        {subTab === 'dashboard' && (
          <div className="space-y-5 max-w-6xl">
            {/* Connected Services Overview */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="cyber-panel rounded-2xl p-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                  <span>Capacitor Kotlin Module</span>
                  <span className={`font-mono ${nativeState?.isNativeAndroid ? 'text-[#00FF88]' : 'text-[#00F0FF]'}`}>
                    {nativeState?.isNativeAndroid ? `SDK ${nativeState.androidSdk}` : 'WEB RUNTIME'}
                  </span>
                </div>
                <div className="text-sm font-semibold text-[#F8FAFC]">
                  {nativeState?.isNativeAndroid ? 'FurquanControlPlugin Active' : 'Browser / PWA Mode'}
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  {nativeState?.isNativeAndroid
                    ? `${nativeState.deviceModel} · Official Android Intents, SAF & MediaStore ready.`
                    : 'Using browser Web APIs + app deep links. Build APK for full Kotlin PackageManager & Settings Intents.'}
                </p>
              </div>

              <div className="cyber-panel rounded-2xl p-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                  <span>Permission Guard Status</span>
                  <span className="font-mono text-[#00FF88]">
                    {permRows.filter((r) => r.state === 'granted').length}/{permRows.length || 5} GRANTED
                  </span>
                </div>
                <div className="text-sm font-semibold text-[#F8FAFC]">Android 16 Safe Permissions</div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleTestMicrophone()}
                    className="px-2 py-1 rounded-md bg-[#00F0FF]/12 text-[#00F0FF] text-[11px] font-medium cursor-pointer"
                  >
                    Grant Mic
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRequestNotificationTest()}
                    className="px-2 py-1 rounded-md bg-[#00FF88]/12 text-[#00FF88] text-[11px] font-medium cursor-pointer"
                  >
                    Grant Alerts
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('permissions')}
                    className="px-2 py-1 rounded-md bg-white/[0.05] text-[#CBD5E1] text-[11px] cursor-pointer"
                  >
                    Manage All →
                  </button>
                </div>
              </div>

              <div className="cyber-panel rounded-2xl p-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                  <span>Connected Companion Bridge</span>
                  <span className={`font-mono ${isAnyBridgeConnected ? 'text-[#00FF88]' : 'text-[#FFB800]'}`}>
                    {isAnyBridgeConnected ? 'CONNECTED' : 'STANDBY'}
                  </span>
                </div>
                <div className="text-sm font-semibold text-[#F8FAFC]">
                  {laptopConnected ? 'Laptop Bridge Live' : phoneConnected ? 'Termux Bridge Live' : 'Local Control Ready'}
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('bridge')}
                  className="text-[11px] text-[#00F0FF] hover:underline cursor-pointer"
                >
                  Configure WebSocket Bridge ({bridgeUrl}) →
                </button>
              </div>
            </div>

            {permActionMsg && (
              <div className="px-4 py-2.5 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/35 text-xs font-mono text-[#00F0FF]">
                {permActionMsg}
              </div>
            )}

            {/* Available Native Phone Actions + Settings Launchers */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <section className="lg:col-span-7 cyber-panel rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[#00F0FF]" />
                    <span>Available Phone Actions &amp; App Launchers</span>
                  </h2>
                  <span className="text-[11px] font-mono text-[#94A3B8]">Permitted Intents Only</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'youtube', label: 'YouTube' },
                    { id: 'whatsapp', label: 'WhatsApp' },
                    { id: 'gallery', label: 'Gallery / Photos' },
                    { id: 'camera', label: 'Camera' },
                    { id: 'chrome', label: 'Chrome Browser' },
                    { id: 'gmail', label: 'Gmail' },
                    { id: 'maps', label: 'Google Maps' },
                    { id: 'settings', label: 'Android Settings' },
                  ].map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => void handleLaunchAndroidApp(app.id)}
                      className="px-3 py-2.5 rounded-xl bg-[#05050A]/85 border border-white/[0.08] hover:border-[#00F0FF]/45 text-left transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-[#F8FAFC]">{app.label}</div>
                      <div className="text-[10px] font-mono text-[#00F0FF] mt-0.5">Launch App</div>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customPackage}
                    onChange={(e) => setCustomPackage(e.target.value)}
                    placeholder="Launch installed Android package (e.g. com.spotify.music)..."
                    className="flex-1 bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                  />
                  <button
                    type="button"
                    disabled={!customPackage.trim()}
                    onClick={() => void handleLaunchAndroidApp(customPackage.trim())}
                    className="px-3.5 py-2 rounded-xl bg-[#00F0FF] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    Open Package
                  </button>
                </div>

                <div className="pt-2 border-t border-white/[0.06] space-y-2">
                  <div className="text-[11px] font-medium text-[#94A3B8]">
                    Open Supported Android System Settings
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'wifi', label: 'Wi-Fi Settings' },
                        { id: 'bluetooth', label: 'Bluetooth' },
                        { id: 'display', label: 'Display' },
                        { id: 'sound', label: 'Sound' },
                        { id: 'accessibility', label: 'Accessibility Helper' },
                        { id: 'notification_listener', label: 'Notification Access' },
                        { id: 'app_details', label: 'FURQUAN App Info' },
                      ] as const
                    ).map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => void handleOpenAndroidSettings(sec.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#05050A] border border-white/[0.08] hover:border-[#00FF88]/45 text-xs text-[#CBD5E1] cursor-pointer"
                      >
                        {sec.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Recent Actions & Activity History */}
              <section className="lg:col-span-5 cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">Recent Actions &amp; Audit History</h2>
                  <span className="text-[11px] font-mono text-[#94A3B8]">
                    {phoneHistory.length + auditLogs.length} events
                  </span>
                </div>

                <div className="space-y-2 max-h-[340px] overflow-y-auto">
                  {phoneHistory.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-xl bg-[#05050A]/80 border border-white/[0.07] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#F8FAFC] truncate">{item.action}</div>
                        <div className="text-[10px] font-mono text-[#94A3B8]">via {item.via}</div>
                      </div>
                      <span className="text-[10px] font-mono text-[#00F0FF] shrink-0">{item.timestamp}</span>
                    </div>
                  ))}

                  {auditLogs.slice(0, 10).map((log) => (
                    <div
                      key={log.id}
                      className="p-2.5 rounded-xl bg-[#05050A]/65 border border-white/[0.06] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#CBD5E1] truncate">
                          {log.actionType}: {log.target}
                        </div>
                        <div className="text-[10px] text-[#94A3B8] truncate">{log.detail}</div>
                      </div>
                      <span
                        className={`text-[10px] font-mono uppercase shrink-0 ${
                          log.decision === 'approved'
                            ? 'text-[#00FF88]'
                            : log.decision === 'kill_switch'
                              ? 'text-[#FF2A5F]'
                              : 'text-[#FFB800]'
                        }`}
                      >
                        {log.decision}
                      </span>
                    </div>
                  ))}

                  {phoneHistory.length === 0 && auditLogs.length === 0 && (
                    <p className="text-xs text-[#64748B] py-6 text-center">
                      No recent phone actions yet. Launch an app, capture vision, or trigger a permission check above.
                    </p>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {subTab === 'comms' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Autonomous Phone Dialer & Contacts */}
            <section className="cyber-panel rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#00F0FF]" />
                  <span>Phone Dialer &amp; Quick Contacts</span>
                </h2>
                <span className="text-xs text-[#94A3B8]">
                  {phoneConnected ? 'Android Bridge Live' : 'Standard Dial Intent'}
                </span>
              </div>

              {activeCall && (
                <div className="p-3.5 rounded-xl bg-[#00FF88]/10 border border-[#00FF88]/35 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#F8FAFC]">{activeCall.name}</div>
                    <div className="text-xs font-mono text-[#00FF88]">{activeCall.phone} · Call Dispatched</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveCall((c) => (c ? { ...c, speaker: !c.speaker } : null))}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        activeCall.speaker
                          ? 'bg-[#00F0FF]/20 border-[#00F0FF]/45 text-[#00F0FF]'
                          : 'bg-[#05050A] border-white/10 text-[#94A3B8]'
                      }`}
                    >
                      Speaker {activeCall.speaker ? 'On' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        addLog('info', 'PHONE', `Ended call with ${activeCall.name}.`);
                        setActiveCall(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FF2A5F] text-white text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}

              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Search contacts or number..."
                className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#00F0FF]"
              />

              <div className="divide-y divide-white/[0.06]">
                {filteredContacts.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F8FAFC] truncate">{c.name}</div>
                      <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                        {c.phone} · {c.relation}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleDial(c.name, c.phone)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00FF88]/12 hover:bg-[#00FF88]/20 border border-[#00FF88]/35 text-[#00FF88] text-xs font-medium cursor-pointer"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMsgTarget(c.name);
                          setMsgChannel(c.whatsapp ? 'WhatsApp' : 'SMS');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[#CBD5E1] cursor-pointer"
                      >
                        Message
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* SMS & WhatsApp Automation + Notification Reader */}
            <div className="space-y-5">
              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#00F0FF]" />
                    <span>SMS &amp; WhatsApp Draft / Dispatch</span>
                  </h2>
                  <div className="flex items-center gap-1.5 text-xs">
                    <select
                      value={msgChannel}
                      onChange={(e) => setMsgChannel(e.target.value as 'WhatsApp' | 'SMS')}
                      className="bg-[#05050A] border border-white/[0.1] rounded-md px-2 py-1 text-xs text-[#F8FAFC]"
                    >
                      <option value="WhatsApp">WhatsApp</option>
                      <option value="SMS">SMS</option>
                    </select>
                    <select
                      value={msgLang}
                      onChange={(e) => setMsgLang(e.target.value as 'hinglish' | 'hindi' | 'english')}
                      className="bg-[#05050A] border border-white/[0.1] rounded-md px-2 py-1 text-xs text-[#F8FAFC]"
                    >
                      <option value="hinglish">Hinglish</option>
                      <option value="hindi">Hindi</option>
                      <option value="english">English</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={msgTarget}
                    onChange={(e) => setMsgTarget(e.target.value)}
                    className="bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    {contacts.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder={`Draft ${msgChannel} message in ${msgLang}...`}
                    className="flex-1 bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendMessage()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </div>
              </section>

              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#C084FC]" />
                    <span>Notification Inbox &amp; 1-Click AI Reply</span>
                  </h2>
                  <span className="text-xs font-mono text-[#94A3B8] tabular-nums">
                    {notifications.filter((n) => !n.read).length} unread
                  </span>
                </div>

                <div className="space-y-2.5">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F8FAFC]">
                          {n.sender}{' '}
                          <span className="font-normal text-[#94A3B8]">· {n.app} · {n.time}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleReadAloud(`${n.app} from ${n.sender}: ${n.preview}`)}
                          className="text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                          title="Read aloud"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-[#CBD5E1]">{n.preview}</p>
                      {n.replied ? (
                        <p className="text-[11px] font-mono text-[#00FF88]">
                          Replied: &ldquo;{n.replied}&rdquo;
                        </p>
                      ) : (
                        <button
                          type="button"
                          disabled={draftingId === n.id}
                          onClick={() => void handleAiAutoReply(n.id, n.sender, n.preview)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#7B2CBF]/20 hover:bg-[#7B2CBF]/35 border border-[#7B2CBF]/45 text-[#E2D4F8] text-xs font-medium cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {draftingId === n.id ? 'Drafting reply...' : `AI Auto-Reply (${msgLang})`}
                          </span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {subTab === 'vision' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Live Screen Vision (OCR + Camera + AI Eyes) */}
            <section className="cyber-panel rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[#00F0FF]" />
                  <span>Live Vision (Screen, Camera &amp; OCR)</span>
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCameraSnapshot()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00FF88]/12 border border-[#00FF88]/35 text-[#00FF88] text-xs font-medium cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCaptureScreen()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-medium cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Screen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => visionFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[#CBD5E1] text-xs cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>
                  <input
                    ref={visionFileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleVisionUpload}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="aspect-video rounded-xl bg-[#05050A] border border-white/[0.08] overflow-hidden flex items-center justify-center">
                {visionImage ? (
                  <img
                    src={visionImage}
                    alt="Captured screen or camera photo for Vision OCR"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-center px-6">
                    <Eye className="w-7 h-7 text-[#64748B] mx-auto mb-2" />
                    <p className="text-xs text-[#94A3B8]">
                      Snap with Camera, capture browser screen, or upload a screenshot to extract text and UI guidance.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={visionPrompt}
                  onChange={(e) => setVisionPrompt(e.target.value)}
                  className="flex-1 bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
                <button
                  type="button"
                  disabled={!visionImage || visionLoading}
                  onClick={() => void runVisionAnalysis()}
                  className="px-3.5 py-2 rounded-xl bg-[#00F0FF] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {visionLoading ? 'Scanning...' : 'Analyze Eyes'}
                </button>
              </div>

              {visionOutput && (
                <div className="p-3.5 rounded-xl bg-[#05050A]/90 border border-[#00F0FF]/25 text-xs text-[#E2E8F0] whitespace-pre-wrap max-h-56 overflow-y-auto leading-relaxed">
                  {visionOutput}
                </div>
              )}
            </section>

            {/* System Controls & Universal Clipboard */}
            <div className="space-y-5">
              <section className="cyber-panel rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">System Controls &amp; Quick Toggles</h2>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                      isAnyBridgeConnected
                        ? 'bg-[#00FF88]/12 border-[#00FF88]/40 text-[#00FF88]'
                        : 'bg-white/[0.04] border-white/[0.1] text-[#94A3B8]'
                    }`}
                  >
                    {isAnyBridgeConnected ? 'Companion Bridge Live' : 'Local UI State (Connect Bridge for OS)'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { key: 'wifi', label: 'Wi-Fi', icon: Wifi },
                      { key: 'bluetooth', label: 'Bluetooth', icon: Bluetooth },
                      { key: 'flashlight', label: 'Flashlight', icon: Flashlight },
                      { key: 'dnd', label: 'Do Not Disturb', icon: Moon },
                    ] as const
                  ).map((ctrl) => {
                    const Icon = ctrl.icon;
                    const active = deviceControls[ctrl.key];
                    return (
                      <button
                        key={ctrl.key}
                        type="button"
                        onClick={() => void handleToggleControl(ctrl.key)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#00F0FF]/12 border-[#00F0FF]/45 text-[#00F0FF]'
                            : 'bg-[#05050A]/80 border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <Icon className="w-4 h-4 mb-2" />
                        <div className="text-xs font-semibold text-[#F8FAFC]">{ctrl.label}</div>
                        <div className="text-[11px] font-mono">{active ? 'ON' : 'OFF'}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-3 pt-1">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[#94A3B8] flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5" /> Master Volume
                      </span>
                      <span className="font-mono tabular-nums text-[#F8FAFC]">{deviceControls.volume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={deviceControls.volume}
                      onChange={(e) => updateDeviceControl('volume', Number(e.target.value))}
                      className="w-full accent-[#00F0FF]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[#94A3B8] flex items-center gap-1.5">
                        <Sun className="w-3.5 h-3.5" /> Display Brightness
                      </span>
                      <span className="font-mono tabular-nums text-[#F8FAFC]">{deviceControls.brightness}%</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={deviceControls.brightness}
                      onChange={(e) => updateDeviceControl('brightness', Number(e.target.value))}
                      className="w-full accent-[#00F0FF]"
                    />
                  </div>
                </div>
              </section>

              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <ClipboardCopy className="w-4 h-4 text-[#00FF88]" />
                    <span>Cross-Device Universal Clipboard</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => void handlePullClipboard()}
                    className="text-xs text-[#00F0FF] hover:underline cursor-pointer"
                  >
                    Read Local
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={universalClipboard}
                  onChange={(e) => setUniversalClipboard(e.target.value)}
                  className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl p-3 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSyncClipboard()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00FF88]/15 border border-[#00FF88]/40 text-[#00FF88] text-xs font-semibold cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Sync Phone &amp; Laptop Clipboard</span>
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}

        {subTab === 'permissions' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Live Runtime Permission Inspector + Actions */}
            <section className="cyber-panel rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#00FF88]" />
                  <span>Runtime Permissions &amp; Why Required</span>
                </h2>
                <button
                  type="button"
                  onClick={() => void inspectPermissions()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[#CBD5E1] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {permRows.map((row) => (
                  <div key={row.name} className="py-2.5 space-y-0.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-[#F8FAFC]">{row.label}</span>
                      <span
                        className={`font-mono uppercase text-[11px] ${
                          row.state === 'granted'
                            ? 'text-[#00FF88]'
                            : row.state === 'denied'
                              ? 'text-[#FF2A5F]'
                              : 'text-[#FFB800]'
                        }`}
                      >
                        {row.state}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#94A3B8]">{row.why}</p>
                  </div>
                ))}
              </div>

              {/* Interactive Permission & Hardware Action Triggers */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleTestMicrophone()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-medium cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Verify Mic</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCameraSnapshot()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-medium cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Snap Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRequestNotificationTest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00FF88]/12 border border-[#00FF88]/35 text-[#00FF88] text-xs font-medium cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Test Notification</span>
                </button>
                <button
                  type="button"
                  onClick={() => localDocPickerRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-[#CBD5E1] text-xs font-medium cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>Pick Documents</span>
                </button>
                <input
                  ref={localDocPickerRef}
                  type="file"
                  multiple
                  onChange={handlePickLocalDocuments}
                  className="hidden"
                />
              </div>

              {permActionMsg && (
                <p className="text-[11px] font-mono text-[#00FF88] bg-[#00FF88]/8 border border-[#00FF88]/30 rounded-lg px-3 py-2">
                  {permActionMsg}
                </p>
              )}

              <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-1.5 text-xs text-[#94A3B8]">
                <div className="font-semibold text-[#F8FAFC]">
                  Accessibility Service &amp; Android 16 Security Disclosure
                </div>
                <p className="leading-relaxed">
                  FURQUAN AI does not include background keylogging or hidden accessibility spying. Standard Capacitor &amp; Web APIs handle Share Sheet, Dial/SMS links, Camera, Microphone, Document Picker, and Notifications. Cross-app automation requires an explicit user-run Companion Bridge.
                </p>
              </div>
            </section>

            {/* Device Hardware Diagnostics + Android App Launchers + Share Sheet */}
            <div className="space-y-5">
              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#00F0FF]" />
                  <span>Device Hardware &amp; Android Deep-Link Helpers</span>
                </h2>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.06]">
                    <div className="text-[#94A3B8] text-[11px]">CPU Threads</div>
                    <div className="font-mono text-[#F8FAFC] font-semibold mt-0.5">
                      {typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 'N/A' : 'N/A'} threads
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.06]">
                    <div className="text-[#94A3B8] text-[11px]">Display Mode</div>
                    <div className="font-mono text-[#00F0FF] font-semibold mt-0.5">
                      {typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches
                        ? 'Installed App / PWA'
                        : 'Browser / WebView'}
                    </div>
                  </div>
                </div>

                <div className="pt-1 space-y-1.5">
                  <div className="text-[11px] font-medium text-[#94A3B8]">
                    OS-Safe Android / Web App Launchers (User Initiated)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href="tel:"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#05050A] border border-white/[0.1] hover:border-[#00F0FF]/45 text-xs text-[#CBD5E1]"
                    >
                      <Phone className="w-3 h-3 text-[#00FF88]" />
                      <span>Open Dialer</span>
                    </a>
                    <a
                      href="sms:"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#05050A] border border-white/[0.1] hover:border-[#00F0FF]/45 text-xs text-[#CBD5E1]"
                    >
                      <MessageSquare className="w-3 h-3 text-[#00F0FF]" />
                      <span>Open Messages</span>
                    </a>
                    <a
                      href="https://wa.me/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#05050A] border border-white/[0.1] hover:border-[#00F0FF]/45 text-xs text-[#CBD5E1]"
                    >
                      <ExternalLink className="w-3 h-3 text-[#00FF88]" />
                      <span>WhatsApp</span>
                    </a>
                    <a
                      href="mailto:"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#05050A] border border-white/[0.1] hover:border-[#00F0FF]/45 text-xs text-[#CBD5E1]"
                    >
                      <ExternalLink className="w-3 h-3 text-[#C084FC]" />
                      <span>Email App</span>
                    </a>
                  </div>
                </div>
              </section>

              <section className="cyber-panel rounded-2xl p-4 space-y-3">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-[#00F0FF]" />
                  <span>Native Android / Web Share Sheet</span>
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Hand off notes, links, or drafted replies to WhatsApp, Telegram, Gmail, or any installed Android app with explicit confirmation.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={shareText}
                    onChange={(e) => setShareText(e.target.value)}
                    className="flex-1 bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                </div>
                {shareStatus && <p className="text-[11px] font-mono text-[#00FF88]">{shareStatus}</p>}
              </section>
            </div>
          </div>
        )}

        {subTab === 'files' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Laptop Automation Terminal */}
            <section className="cyber-panel rounded-2xl p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#00F0FF]" />
                <span>Laptop Command &amp; Automation Runner</span>
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Dispatches allowlisted commands (uptime, git status, ls, pwd) or hotkeys over your local Laptop Companion Bridge.
              </p>

              <form onSubmit={handleLaptopCommand} className="flex items-center gap-2">
                <input
                  type="text"
                  value={laptopCmd}
                  onChange={(e) => setLaptopCmd(e.target.value)}
                  placeholder="Enter allowlisted command (e.g. git status)"
                  className="flex-1 bg-[#05050A] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                >
                  Run
                </button>
              </form>

              <div className="flex flex-wrap gap-2">
                {['uptime', 'pwd', 'git status', 'node -v'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLaptopCmd(preset)}
                    className="px-2.5 py-1 rounded-lg bg-[#05050A] border border-white/[0.08] text-xs font-mono text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {laptopOutput && (
                <pre className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08] text-xs font-mono text-[#CBD5E1] whitespace-pre-wrap">
                  {laptopOutput}
                </pre>
              )}
            </section>

            {/* Wireless Remote File Manager */}
            <section className="cyber-panel rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-[#00F0FF]" />
                  <span>Remote &amp; Picked File Explorer</span>
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => localDocPickerRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-medium cursor-pointer"
                  >
                    + Pick File
                  </button>
                  <div className="flex items-center gap-1 bg-[#05050A] p-1 rounded-lg border border-white/[0.08]">
                    {(['all', 'laptop', 'phone'] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setFileDeviceFilter(d)}
                        className={`px-2.5 py-1 rounded-md text-xs capitalize cursor-pointer ${
                          fileDeviceFilter === d
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <input
                type="text"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="Search phone & laptop files..."
                className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />

              <div className="divide-y divide-white/[0.06]">
                {filteredFiles.map((file) => (
                  <div key={file.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {file.type === 'code' ? (
                        <FileCode className="w-4 h-4 text-[#C084FC] shrink-0" />
                      ) : file.type === 'image' ? (
                        <ImageIcon className="w-4 h-4 text-[#00FF88] shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#00F0FF] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#F8FAFC] truncate">{file.name}</div>
                        <div className="text-[11px] text-[#94A3B8] font-mono truncate">
                          {file.device} · {file.size} · {file.path}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        deleteRemoteFile(file.id);
                        addLog('warn', 'FILES', `Removed "${file.name}" from remote index.`);
                      }}
                      title="Remove file entry"
                      className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {subTab === 'bridge' && (
          <div className="space-y-5 max-w-4xl">
            {/* Live WebSocket Bridge Connector */}
            <section className="cyber-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Plug className="w-4 h-4 text-[#00FF88]" />
                    <span>Live Companion Bridge Connector</span>
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    Connect FURQUAN AI directly to your local Laptop Node/Python bridge or Android Termux bridge over WebSockets.
                  </p>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="flex items-center gap-1.5 text-[#CBD5E1]">
                    <Laptop className="w-3.5 h-3.5" />
                    {laptopConnected ? 'Connected' : 'Standby'}
                  </span>
                  <span className="flex items-center gap-1.5 text-[#CBD5E1]">
                    <Smartphone className="w-3.5 h-3.5" />
                    {phoneConnected ? 'Connected' : 'Standby'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  placeholder="ws://127.0.0.1:8765"
                  className="flex-1 bg-[#05050A] border border-white/[0.1] rounded-xl px-3.5 py-2 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
                <button
                  type="button"
                  disabled={bridgeConnecting}
                  onClick={() => void handleConnectBridge()}
                  className="px-4 py-2 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {bridgeConnecting ? 'Connecting...' : 'Connect Bridge'}
                </button>
              </div>

              {bridgeStatusMsg && (
                <p className="text-xs font-mono text-[#CBD5E1] bg-[#05050A]/80 border border-white/[0.08] rounded-xl px-3.5 py-2.5">
                  {bridgeStatusMsg}
                </p>
              )}
            </section>

            {/* Ready-to-Run Companion Bridge Scripts */}
            <section className="cyber-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#05050A] border border-white/[0.08]">
                  {(['node', 'python', 'android'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSelectedScript(k)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        selectedScript === k
                          ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {scriptMap[k].label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copyScript()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-[#F8FAFC] cursor-pointer"
                  >
                    {copiedScript ? <Check className="w-3.5 h-3.5 text-[#00FF88]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedScript ? 'Copied' : 'Copy Code'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadScript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download {activeScriptObj.filename}</span>
                  </button>
                </div>
              </div>

              <pre className="p-4 rounded-xl bg-[#05050A] border border-white/[0.08] font-mono text-[11px] text-[#CBD5E1] overflow-x-auto max-h-[380px] leading-relaxed">
                {activeScriptObj.content}
              </pre>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
