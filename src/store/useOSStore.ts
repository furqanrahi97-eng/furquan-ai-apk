import { create } from 'zustand';
import type {
  ActionProposal,
  ChatMessage,
  DeviceContact,
  DevFile,
  DevProject,
  MacroSequence,
  MemoryItem,
  NavTab,
  OrbState,
  PersonaId,
  PhoneNotification,
  ProviderProfile,
  RemoteFileItem,
  SafetyMode,
  ScheduledRoutine,
  StartupProfile,
  SubAgentRole,
  SubAgentState,
  TerminalLog,
  UsageRecord,
} from '../types/os';
import { vaultDb, listStoredSecretIds } from '../services/vaultDb';
import { bridgeClient } from '../services/bridgeClient';
import { DEFAULT_STARTUP_PHOTO } from '../services/imageUtils';
import { playKillSwitchTone } from '../services/soundFx';

const STARTUP_PROFILE_KEY = 'aetheros_startup_profile_v1';

const DEFAULT_STARTUP_PROFILE: StartupProfile = {
  photoUrl: DEFAULT_STARTUP_PHOTO,
  displayName: 'Furquan Rahi',
  greetingLine: 'Welcome back',
  splashEnabled: true,
};

function loadInitialStartupProfile(): StartupProfile {
  if (typeof window === 'undefined') return DEFAULT_STARTUP_PROFILE;
  try {
    const raw = window.localStorage.getItem(STARTUP_PROFILE_KEY);
    if (!raw) return DEFAULT_STARTUP_PROFILE;
    const parsed = JSON.parse(raw) as Partial<StartupProfile>;
    return {
      photoUrl: typeof parsed.photoUrl === 'string' ? parsed.photoUrl : DEFAULT_STARTUP_PHOTO,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Furquan Rahi',
      greetingLine: typeof parsed.greetingLine === 'string' ? parsed.greetingLine : 'Welcome back',
      splashEnabled: typeof parsed.splashEnabled === 'boolean' ? parsed.splashEnabled : true,
    };
  } catch {
    return DEFAULT_STARTUP_PROFILE;
  }
}

function saveStartupProfile(profile: StartupProfile) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STARTUP_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

const initialStartupProfile = loadInitialStartupProfile();

const DEFAULT_STARTER_FILES: DevFile[] = [
  {
    path: 'index.html',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PulseTask — Focus Sprint</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <main class="shell">
    <header class="top">
      <div>
        <p class="kicker">Focus Workspace</p>
        <h1>PulseTask</h1>
      </div>
      <div class="timer-box">
        <span id="timerDisplay">25:00</span>
        <button id="toggleTimer" class="btn-primary">Start</button>
      </div>
    </header>

    <form id="taskForm" class="add-bar">
      <input id="taskInput" type="text" placeholder="Add a priority task..." required />
      <button type="submit" class="btn-secondary">Add</button>
    </form>

    <ul id="taskList" class="task-list"></ul>
    <footer class="summary">
      <span id="statsText">0 completed</span>
      <button id="clearDone" class="link-btn">Clear completed</button>
    </footer>
  </main>
  <script src="./app.js"></script>
</body>
</html>`,
  },
  {
    path: 'styles.css',
    language: 'css',
    content: `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #070b14;
  color: #f8fafc;
  min-height: 100vh;
  display: flex;
  justify-content: center;
  padding: 24px 16px;
}
.shell {
  width: 100%;
  max-width: 520px;
  background: #0f172a;
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 16px;
  padding: 24px;
  height: fit-content;
}
.top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-bottom: 20px;
}
.kicker { font-size: 12px; color: #94a3b8; margin-bottom: 4px; }
h1 { font-size: 22px; font-weight: 700; }
.timer-box { display: flex; align-items: center; gap: 10px; }
#timerDisplay { font-family: monospace; font-size: 20px; color: #00f0ff; }
.add-bar { display: flex; gap: 8px; margin-bottom: 16px; }
input {
  flex: 1;
  background: #070b14;
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 10px;
  padding: 10px 14px;
  color: #f8fafc;
  font-size: 14px;
}
.btn-primary {
  background: #00f0ff;
  color: #05050a;
  border: none;
  border-radius: 10px;
  padding: 8px 14px;
  font-weight: 600;
  cursor: pointer;
}
.btn-secondary {
  background: #7b2cbf;
  color: #fff;
  border: none;
  border-radius: 10px;
  padding: 10px 16px;
  font-weight: 600;
  cursor: pointer;
}
.task-list { list-style: none; display: flex; flex-direction: column; gap: 8px; }
.task-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: rgba(255,255,255,0.03);
  border: 1px solid rgba(255,255,255,0.06);
  border-radius: 10px;
}
.task-item.done span { text-decoration: line-through; color: #64748b; }
.task-left { display: flex; align-items: center; gap: 10px; cursor: pointer; }
.del-btn { background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 16px; }
.del-btn:hover { color: #ff2a5f; }
.summary {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid rgba(255,255,255,0.08);
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: #94a3b8;
}
.link-btn { background: none; border: none; color: #00f0ff; cursor: pointer; font-size: 13px; }`,
  },
  {
    path: 'app.js',
    language: 'javascript',
    content: `const tasks = [
  { id: 1, text: "Review Android Bridge permissions", done: true },
  { id: 2, text: "Deploy AetherOS Dev Studio prototype", done: false },
];

let secondsLeft = 25 * 60;
let intervalId = null;

const timerEl = document.getElementById("timerDisplay");
const toggleBtn = document.getElementById("toggleTimer");
const listEl = document.getElementById("taskList");
const statsEl = document.getElementById("statsText");
const formEl = document.getElementById("taskForm");
const inputEl = document.getElementById("taskInput");

function renderTimer() {
  const m = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const s = String(secondsLeft % 60).padStart(2, "0");
  timerEl.textContent = m + ":" + s;
}

toggleBtn.addEventListener("click", () => {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    toggleBtn.textContent = "Start";
  } else {
    toggleBtn.textContent = "Pause";
    intervalId = setInterval(() => {
      if (secondsLeft > 0) {
        secondsLeft -= 1;
        renderTimer();
      }
    }, 1000);
  }
});

function renderTasks() {
  listEl.innerHTML = "";
  tasks.forEach((task) => {
    const li = document.createElement("li");
    li.className = "task-item" + (task.done ? " done" : "");
    const left = document.createElement("label");
    left.className = "task-left";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = task.done;
    cb.addEventListener("change", () => {
      task.done = !task.done;
      renderTasks();
    });
    const span = document.createElement("span");
    span.textContent = task.text;
    left.append(cb, span);

    const del = document.createElement("button");
    del.className = "del-btn";
    del.textContent = "×";
    del.addEventListener("click", () => {
      const idx = tasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) tasks.splice(idx, 1);
      renderTasks();
    });

    li.append(left, del);
    listEl.appendChild(li);
  });
  const doneCount = tasks.filter((t) => t.done).length;
  statsEl.textContent = doneCount + " of " + tasks.length + " completed";
}

formEl.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = inputEl.value.trim();
  if (!text) return;
  tasks.unshift({ id: Date.now(), text, done: false });
  inputEl.value = "";
  renderTasks();
});

document.getElementById("clearDone").addEventListener("click", () => {
  for (let i = tasks.length - 1; i >= 0; i--) {
    if (tasks[i].done) tasks.splice(i, 1);
  }
  renderTasks();
});

renderTimer();
renderTasks();`,
  },
];

const INITIAL_MEMORIES: MemoryItem[] = [
  {
    id: 'mem_1',
    category: 'preference',
    title: 'Voice & Language Preference',
    content: 'Prefers concise replies in English or Hinglish. Always confirm before making phone calls or sending WhatsApp messages in Safe Mode.',
    tags: ['voice', 'hinglish', 'safety'],
    createdAt: Date.now() - 86400000 * 2,
  },
  {
    id: 'mem_2',
    category: 'coding',
    title: 'Default Engineering Stack',
    content: 'TypeScript, React, Tailwind CSS, Node.js, and Python for automation scripts. Clean dark UI with high contrast.',
    tags: ['typescript', 'react', 'architecture'],
    createdAt: Date.now() - 86400000,
  },
];

const INITIAL_ROUTINES: ScheduledRoutine[] = [
  {
    id: 'rt_1',
    name: 'Morning Briefing',
    schedule: 'Daily · 07:00',
    command: 'Summarize today’s top tech headlines, weather outlook, and check my pending tasks.',
    enabled: true,
  },
  {
    id: 'rt_2',
    name: 'Night Focus Guard',
    schedule: 'Daily · 23:00',
    command: 'Enable Do Not Disturb mode, lower screen brightness to 20%, and silence notifications.',
    enabled: true,
  },
];

const INITIAL_MACROS: MacroSequence[] = [
  {
    id: 'mac_1',
    name: 'Gaming Mode',
    description: 'Mute notifications, enable DND, and boost media volume to 85%.',
    steps: ['Enable DND', 'Set Volume 85%', 'Optimize Laptop Focus'],
  },
  {
    id: 'mac_2',
    name: 'Deep Work Sprint',
    description: 'Silence phone alerts, sync workspace notes, and open Dev Studio.',
    steps: ['Enable DND', 'Open Dev Studio', 'Start 25m Focus Sprint'],
  },
  {
    id: 'mac_3',
    name: 'Commute Ready',
    description: 'Enable Bluetooth, set brightness to 75%, and prepare voice hands-free mode.',
    steps: ['Enable Bluetooth', 'Set Brightness 75%', 'Activate Hands-Free Voice'],
  },
];

const INITIAL_PROVIDERS: ProviderProfile[] = [
  {
    id: 'gemini-managed',
    name: 'Google Gemini (Built-in Engine)',
    category: 'managed',
    defaultModel: 'gemini-4-hydrogen',
    endpoint: '/api/ai/*',
    costPer1MTokens: 0.35,
    enabled: true,
    hasLocalCredential: true,
    notes: 'Automatically active via server-side proxy. Powers Smart Auto-Router, Vision, Dev Studio, and Google Search Research.',
  },
  {
    id: 'ollama',
    name: 'Local Ollama',
    category: 'local',
    defaultModel: 'llama3.2:latest',
    endpoint: 'http://localhost:11434',
    costPer1MTokens: 0,
    enabled: true,
    notes: '100% offline local inference on your laptop GPU/CPU with zero API cost.',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'cloud',
    defaultModel: 'gpt-4o',
    endpoint: 'https://api.openai.com/v1',
    costPer1MTokens: 2.5,
    enabled: false,
    notes: 'Optional local AES-GCM encrypted key for custom OpenAI-compatible bridge routing.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    category: 'cloud',
    defaultModel: 'claude-3-7-sonnet',
    endpoint: 'https://api.anthropic.com/v1',
    costPer1MTokens: 3.0,
    enabled: false,
    notes: 'Optional local encrypted key for heavy coding route via companion bridge.',
  },
  {
    id: 'groq',
    name: 'Groq LPU',
    category: 'cloud',
    defaultModel: 'llama-3.3-70b-versatile',
    endpoint: 'https://api.groq.com/openai/v1',
    costPer1MTokens: 0.59,
    enabled: false,
    notes: 'Ultra-low-latency fast command route.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    category: 'cloud',
    defaultModel: 'deepseek-reasoner',
    endpoint: 'https://api.deepseek.com/v1',
    costPer1MTokens: 0.55,
    enabled: false,
    notes: 'Cost-efficient reasoning and code synthesis route.',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    category: 'cloud',
    defaultModel: 'mistral-large-latest',
    endpoint: 'https://api.mistral.ai/v1',
    costPer1MTokens: 2.0,
    enabled: false,
    notes: 'European multilingual and coding models.',
  },
  {
    id: 'perplexity',
    name: 'Perplexity Sonar',
    category: 'cloud',
    defaultModel: 'sonar-pro',
    endpoint: 'https://api.perplexity.ai',
    costPer1MTokens: 3.0,
    enabled: false,
    notes: 'Web-grounded search synthesis provider.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'cloud',
    defaultModel: 'openrouter/auto',
    endpoint: 'https://openrouter.ai/api/v1',
    costPer1MTokens: 1.0,
    enabled: false,
    notes: 'Unified gateway for 200+ open and frontier models.',
  },
];

function nowStamp(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

interface OSStore {
  activeTab: NavTab;
  sidebarCollapsed: boolean;
  rightDrawerOpen: boolean;
  settingsOpen: boolean;
  commandPaletteOpen: boolean;
  queuedCommand: string | null;
  ultraOled: boolean;
  startupProfile: StartupProfile;
  showSplash: boolean;
  safetyMode: SafetyMode;
  selectedModel: string;
  persona: PersonaId;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'en-US';
  wakeWordEnabled: boolean;
  ttsEnabled: boolean;
  orbState: OrbState;
  killSwitchCount: number;
  activeAbortController: AbortController | null;

  // Live Bridge & Device state
  bridgeUrl: string;
  phoneConnected: boolean;
  laptopConnected: boolean;
  batteryLevel: number | null;
  batteryCharging: boolean;
  deviceControls: {
    wifi: boolean;
    bluetooth: boolean;
    flashlight: boolean;
    dnd: boolean;
    volume: number;
    brightness: number;
  };
  universalClipboard: string;
  contacts: DeviceContact[];
  notifications: PhoneNotification[];
  remoteFiles: RemoteFileItem[];

  // Command Hub Chat
  messages: ChatMessage[];

  // Terminal & Sub-agents
  logs: TerminalLog[];
  subAgents: SubAgentState[];

  // Dev Studio
  devProjectName: string;
  devFramework: string;
  devFiles: DevFile[];
  activeDevFile: string;
  devSavedProjects: DevProject[];
  devConsoleErrors: string[];
  devPromptDraft: string;

  // Persistent Vault Stores
  memories: MemoryItem[];
  routines: ScheduledRoutine[];
  macros: MacroSequence[];
  usageRecords: UsageRecord[];
  providers: ProviderProfile[];

  // Actions
  hydrateFromVault: () => Promise<void>;
  setActiveTab: (tab: NavTab) => void;
  toggleSidebar: () => void;
  toggleRightDrawer: () => void;
  setSettingsOpen: (open: boolean) => void;
  toggleUltraOled: () => void;
  toggleSafetyMode: () => void;
  setSelectedModel: (model: string) => void;
  setPersona: (persona: PersonaId) => void;
  setVoiceLanguage: (lang: 'en-IN' | 'hi-IN' | 'en-US') => void;
  toggleWakeWord: () => void;
  toggleTts: () => void;
  setOrbState: (state: OrbState) => void;
  setBridgeUrl: (url: string) => void;
  setBridgeConnection: (device: 'phone' | 'laptop', connected: boolean) => void;
  setBatteryInfo: (level: number | null, charging: boolean) => void;
  updateDeviceControl: <K extends keyof OSStore['deviceControls']>(
    key: K,
    value: OSStore['deviceControls'][K]
  ) => void;
  setUniversalClipboard: (text: string) => void;
  addContact: (contact: Omit<DeviceContact, 'id'>) => void;
  markNotificationReplied: (id: string, replyText: string) => void;
  deleteRemoteFile: (id: string) => void;
  addRemoteFile: (file: Omit<RemoteFileItem, 'id'>) => void;

  // Chat & Mission
  addMessage: (msg: ChatMessage) => void;
  updateActionStatus: (
    messageId: string,
    actionId: string,
    status: ActionProposal['status'],
    resultMessage?: string
  ) => void;
  startNewMission: () => Promise<void>;

  // Terminal & Sub-agents
  addLog: (level: TerminalLog['level'], source: string, message: string) => void;
  clearLogs: () => void;
  setSubAgent: (role: SubAgentRole, status: SubAgentState['status'], task: string) => void;

  // Abort / Emergency Kill Switch
  createAbortController: () => AbortController;
  triggerKillSwitch: () => void;

  // Dev Studio
  setDevProject: (name: string, framework: string, files: DevFile[]) => Promise<void>;
  updateDevFileContent: (path: string, content: string) => void;
  setActiveDevFile: (path: string) => void;
  addDevConsoleError: (err: string) => void;
  clearDevConsoleErrors: () => void;
  setDevPromptDraft: (prompt: string) => void;

  // Vault CRUD
  addMemory: (item: Omit<MemoryItem, 'id' | 'createdAt'>) => Promise<void>;
  deleteMemory: (id: string) => Promise<void>;
  addRoutine: (item: Omit<ScheduledRoutine, 'id'>) => Promise<void>;
  toggleRoutine: (id: string) => Promise<void>;
  deleteRoutine: (id: string) => Promise<void>;
  addMacro: (item: Omit<MacroSequence, 'id'>) => Promise<void>;
  deleteMacro: (id: string) => Promise<void>;
  markMacroTriggered: (id: string) => Promise<void>;
  recordUsage: (record: Omit<UsageRecord, 'id' | 'timestamp'>) => Promise<void>;
  updateProviderState: (providerId: string, patch: Partial<ProviderProfile>) => void;
  updateStartupProfile: (patch: Partial<StartupProfile>) => void;
  resetStartupPhoto: () => void;
  dismissSplash: () => void;
  replaySplash: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  queueCommand: (cmd: string) => void;
  clearQueuedCommand: () => void;
}

export const useOSStore = create<OSStore>((set, get) => ({
  activeTab: 'command',
  sidebarCollapsed: false,
  rightDrawerOpen: true,
  settingsOpen: false,
  commandPaletteOpen: false,
  queuedCommand: null,
  ultraOled: false,
  startupProfile: initialStartupProfile,
  showSplash: initialStartupProfile.splashEnabled,
  safetyMode: 'safe',
  selectedModel: 'auto',
  persona: 'jarvis',
  voiceLanguage: 'en-IN',
  wakeWordEnabled: false,
  ttsEnabled: true,
  orbState: 'idle',
  killSwitchCount: 0,
  activeAbortController: null,

  bridgeUrl: 'ws://127.0.0.1:8765',
  phoneConnected: false,
  laptopConnected: false,
  batteryLevel: null,
  batteryCharging: false,
  deviceControls: {
    wifi: true,
    bluetooth: true,
    flashlight: false,
    dnd: false,
    volume: 65,
    brightness: 80,
  },
  universalClipboard: 'https://aetheros.local/workspace',
  contacts: [
    { id: 'c1', name: 'Mom', phone: '+91 98765 43210', relation: 'Family', whatsapp: true },
    { id: 'c2', name: 'Aarav Sharma', phone: '+91 98111 22334', relation: 'Co-Founder', whatsapp: true },
    { id: 'c3', name: 'Priya Nair', phone: '+91 99002 55110', relation: 'Design Lead', whatsapp: true },
    { id: 'c4', name: 'Tech Support Desk', phone: '+1 800 555 0199', relation: 'Work', whatsapp: false },
  ],
  notifications: [
    {
      id: 'n1',
      app: 'WhatsApp',
      sender: 'Mom',
      preview: 'Beta dinner ke liye kitne baje aaoge?',
      time: '2m ago',
      read: false,
    },
    {
      id: 'n2',
      app: 'WhatsApp',
      sender: 'Aarav Sharma',
      preview: 'Can you share the updated landing page build before 6 PM?',
      time: '11m ago',
      read: false,
    },
    {
      id: 'n3',
      app: 'SMS',
      sender: 'Delivery Alert',
      preview: 'Your package is out for delivery today. OTP: 4829.',
      time: '24m ago',
      read: true,
    },
  ],
  remoteFiles: [
    { id: 'f1', name: 'Q4_Product_Roadmap.pdf', device: 'laptop', path: '~/Documents/Q4_Product_Roadmap.pdf', size: '2.4 MB', type: 'doc', modified: 'Today' },
    { id: 'f2', name: 'aether-bridge-config.json', device: 'laptop', path: '~/Projects/aether-bridge-config.json', size: '4.1 KB', type: 'code', modified: 'Today' },
    { id: 'f3', name: 'DCIM_Receipt_Scan.png', device: 'phone', path: '/sdcard/DCIM/DCIM_Receipt_Scan.png', size: '1.8 MB', type: 'image', modified: 'Yesterday' },
    { id: 'f4', name: 'Voice_Notes_Backup.zip', device: 'phone', path: '/sdcard/Download/Voice_Notes_Backup.zip', size: '18.2 MB', type: 'archive', modified: '2d ago' },
  ],

  messages: [
    {
      id: 'welcome_1',
      role: 'assistant',
      text: 'AetherOS is online. Speak to the Voice Orb or type any command below — I can draft Hindi/Hinglish WhatsApp replies, inspect your screen via Vision, build and preview full apps in Dev Studio, run multi-agent web research, or dispatch commands to your Companion Bridge.',
      timestamp: Date.now(),
      modelUsed: 'gemini-4-hydrogen',
      routeReason: 'System ready · Local IndexedDB Vault active',
    },
  ],

  logs: [
    {
      id: 'log_boot_1',
      timestamp: nowStamp(),
      level: 'info',
      source: 'KERNEL',
      message: 'AetherOS v2.0 workspace initialized (Local-first IndexedDB + AES-256-GCM vault).',
    },
    {
      id: 'log_boot_2',
      timestamp: nowStamp(),
      level: 'success',
      source: 'ROUTER',
      message: 'Built-in Gemini Server Engine connected. Smart Auto-Model Router standby.',
    },
  ],

  subAgents: [
    { role: 'planner', name: 'Planner', status: 'idle', task: 'Standing by for mission decomposition', updatedAt: Date.now() },
    { role: 'researcher', name: 'Web Researcher', status: 'idle', task: 'Google Search grounding ready', updatedAt: Date.now() },
    { role: 'coder', name: 'Coder', status: 'idle', task: 'Dev Studio & self-healing ready', updatedAt: Date.now() },
    { role: 'executor', name: 'Device Executor', status: 'idle', task: 'Bridge & guardrail protocol active', updatedAt: Date.now() },
  ],

  devProjectName: 'PulseTask Focus App',
  devFramework: 'HTML5 + CSS3 + Vanilla JS',
  devFiles: DEFAULT_STARTER_FILES,
  activeDevFile: 'index.html',
  devSavedProjects: [],
  devConsoleErrors: [],
  devPromptDraft: '',

  memories: INITIAL_MEMORIES,
  routines: INITIAL_ROUTINES,
  macros: INITIAL_MACROS,
  usageRecords: [],
  providers: INITIAL_PROVIDERS,

  hydrateFromVault: async () => {
    try {
      const [memories, routines, macros, projects, usage, secretIds] = await Promise.all([
        vaultDb.getMemories(),
        vaultDb.getRoutines(),
        vaultDb.getMacros(),
        vaultDb.getProjects(),
        vaultDb.getUsage(),
        listStoredSecretIds(),
      ]);

      // Seed initial records on first launch
      if (memories.length === 0) {
        for (const m of INITIAL_MEMORIES) await vaultDb.saveMemory(m);
      }
      if (routines.length === 0) {
        for (const r of INITIAL_ROUTINES) await vaultDb.saveRoutine(r);
      }
      if (macros.length === 0) {
        for (const mac of INITIAL_MACROS) await vaultDb.saveMacro(mac);
      }

      set((state) => ({
        memories: memories.length > 0 ? memories.sort((a, b) => b.createdAt - a.createdAt) : INITIAL_MEMORIES,
        routines: routines.length > 0 ? routines : INITIAL_ROUTINES,
        macros: macros.length > 0 ? macros : INITIAL_MACROS,
        devSavedProjects: projects.sort((a, b) => b.updatedAt - a.updatedAt),
        usageRecords: usage.sort((a, b) => b.timestamp - a.timestamp),
        providers: state.providers.map((p) =>
          p.id === 'gemini-managed'
            ? p
            : {
                ...p,
                hasLocalCredential: secretIds.includes(p.id),
                enabled: p.id === 'ollama' ? true : secretIds.includes(p.id),
              }
        ),
      }));
    } catch {
      // Fallback cleanly to in-memory initial values if IndexedDB is blocked
    }
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  toggleRightDrawer: () => set((s) => ({ rightDrawerOpen: !s.rightDrawerOpen })),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  toggleUltraOled: () =>
    set((s) => {
      const next = !s.ultraOled;
      document.documentElement.classList.toggle('ultra-oled', next);
      return { ultraOled: next };
    }),
  toggleSafetyMode: () =>
    set((s) => {
      const next: SafetyMode = s.safetyMode === 'safe' ? 'autonomous' : 'safe';
      get().addLog(
        next === 'autonomous' ? 'warn' : 'info',
        'GUARD',
        `Switched execution policy to ${next === 'autonomous' ? 'Autonomous Mode' : 'Safe Mode (Ask Before Action)'}.`
      );
      return { safetyMode: next };
    }),
  setSelectedModel: (model) => {
    set({ selectedModel: model });
    get().addLog('info', 'ROUTER', `Active model preference set to "${model}".`);
  },
  setPersona: (persona) => {
    set({ persona });
    get().addLog('info', 'PERSONA', `Switched AI persona to ${persona.toUpperCase()}.`);
  },
  setVoiceLanguage: (lang) => set({ voiceLanguage: lang }),
  toggleWakeWord: () =>
    set((s) => {
      const next = !s.wakeWordEnabled;
      get().addLog('info', 'VOICE', `Wake-word listener ("Hey Aether") ${next ? 'enabled' : 'disabled'}.`);
      return { wakeWordEnabled: next };
    }),
  toggleTts: () => set((s) => ({ ttsEnabled: !s.ttsEnabled })),
  setOrbState: (orbState) => set({ orbState }),
  setBridgeUrl: (bridgeUrl) => set({ bridgeUrl }),
  setBridgeConnection: (device, connected) =>
    set((s) => ({
      phoneConnected: device === 'phone' ? connected : s.phoneConnected,
      laptopConnected: device === 'laptop' ? connected : s.laptopConnected,
    })),
  setBatteryInfo: (batteryLevel, batteryCharging) => set({ batteryLevel, batteryCharging }),

  updateDeviceControl: (key, value) => {
    set((s) => ({
      deviceControls: { ...s.deviceControls, [key]: value },
    }));
    get().addLog('success', 'DEVICE', `Updated ${String(key)} → ${String(value)}.`);
  },

  setUniversalClipboard: (text) => {
    set({ universalClipboard: text });
    get().addLog('info', 'CLIPBOARD', `Universal Clipboard updated (${text.length} chars).`);
  },

  addContact: (contact) =>
    set((s) => ({
      contacts: [{ ...contact, id: `c_${Date.now()}` }, ...s.contacts],
    })),

  markNotificationReplied: (id, replyText) =>
    set((s) => ({
      notifications: s.notifications.map((n) =>
        n.id === id ? { ...n, read: true, replied: replyText } : n
      ),
    })),

  deleteRemoteFile: (id) =>
    set((s) => ({
      remoteFiles: s.remoteFiles.filter((f) => f.id !== id),
    })),

  addRemoteFile: (file) =>
    set((s) => ({
      remoteFiles: [{ ...file, id: `f_${Date.now()}` }, ...s.remoteFiles],
    })),

  addMessage: (msg) => set((s) => ({ messages: [...s.messages, msg] })),

  updateActionStatus: (messageId, actionId, status, resultMessage) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              actions: m.actions?.map((a) =>
                a.id === actionId ? { ...a, status, resultMessage } : a
              ),
            }
          : m
      ),
    })),

  startNewMission: async () => {
    const msgs = get().messages;
    if (msgs.length > 2) {
      const firstUser = msgs.find((m) => m.role === 'user')?.text ?? 'Archived Mission';
      await get().addMemory({
        category: 'mission',
        title: `Mission: ${firstUser.slice(0, 48)}`,
        content: `${msgs.length} turns archived at ${new Date().toLocaleString()}. Last topic: ${firstUser.slice(0, 180)}`,
        tags: ['mission', 'archive'],
      });
    }
    set({
      activeTab: 'command',
      orbState: 'idle',
      messages: [
        {
          id: `welcome_${Date.now()}`,
          role: 'assistant',
          text: 'New mission workspace initialized. Previous session summary archived to your local Memory Vault. What should we execute next?',
          timestamp: Date.now(),
        },
      ],
    });
    get().addLog('info', 'MISSION', 'Started fresh mission session.');
  },

  addLog: (level, source, message) =>
    set((s) => ({
      logs: [
        ...s.logs.slice(-149),
        {
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowStamp(),
          level,
          source,
          message,
        },
      ],
    })),

  clearLogs: () => set({ logs: [] }),

  setSubAgent: (role, status, task) =>
    set((s) => ({
      subAgents: s.subAgents.map((a) =>
        a.role === role ? { ...a, status, task, updatedAt: Date.now() } : a
      ),
    })),

  createAbortController: () => {
    const prev = get().activeAbortController;
    if (prev) prev.abort();
    const next = new AbortController();
    set({ activeAbortController: next });
    return next;
  },

  triggerKillSwitch: () => {
    playKillSwitchTone();
    const ctrl = get().activeAbortController;
    if (ctrl) ctrl.abort();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    bridgeClient.disconnect();
    set((s) => ({
      activeAbortController: null,
      orbState: 'error',
      killSwitchCount: s.killSwitchCount + 1,
      phoneConnected: false,
      laptopConnected: false,
      subAgents: s.subAgents.map((a) => ({
        ...a,
        status: 'halted',
        task: 'Emergency Kill Switch engaged',
        updatedAt: Date.now(),
      })),
    }));
    get().addLog(
      'error',
      'KILL-SWITCH',
      'EMERGENCY STOP triggered: aborted active requests, silenced TTS/Voice, halted all sub-agents, and severed active bridge sockets.'
    );
    window.setTimeout(() => {
      set((s) => ({
        orbState: s.orbState === 'error' ? 'idle' : s.orbState,
      }));
    }, 2400);
  },

  setDevProject: async (name, framework, files) => {
    const proj: DevProject = {
      id: `proj_${Date.now()}`,
      name,
      framework,
      summary: `${files.length} files generated`,
      files,
      updatedAt: Date.now(),
    };
    await vaultDb.saveProject(proj).catch(() => {});
    set((s) => ({
      devProjectName: name,
      devFramework: framework,
      devFiles: files,
      activeDevFile: files[0]?.path ?? 'index.html',
      devConsoleErrors: [],
      devSavedProjects: [proj, ...s.devSavedProjects].slice(0, 12),
    }));
  },

  updateDevFileContent: (path, content) =>
    set((s) => ({
      devFiles: s.devFiles.map((f) => (f.path === path ? { ...f, content } : f)),
    })),

  setActiveDevFile: (path) => set({ activeDevFile: path }),
  addDevConsoleError: (err) =>
    set((s) => ({
      devConsoleErrors: s.devConsoleErrors.includes(err)
        ? s.devConsoleErrors
        : [...s.devConsoleErrors.slice(-9), err],
    })),
  clearDevConsoleErrors: () => set({ devConsoleErrors: [] }),
  setDevPromptDraft: (prompt) => set({ devPromptDraft: prompt }),

  addMemory: async (item) => {
    const full: MemoryItem = {
      ...item,
      id: `mem_${Date.now()}`,
      createdAt: Date.now(),
    };
    await vaultDb.saveMemory(full).catch(() => {});
    set((s) => ({ memories: [full, ...s.memories] }));
    get().addLog('success', 'MEMORY', `Saved "${full.title}" to IndexedDB Vault.`);
  },

  deleteMemory: async (id) => {
    await vaultDb.deleteMemory(id).catch(() => {});
    set((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
  },

  addRoutine: async (item) => {
    const full: ScheduledRoutine = { ...item, id: `rt_${Date.now()}` };
    await vaultDb.saveRoutine(full).catch(() => {});
    set((s) => ({ routines: [full, ...s.routines] }));
    get().addLog('info', 'CRON', `Scheduled routine "${full.name}" (${full.schedule}).`);
  },

  toggleRoutine: async (id) => {
    const target = get().routines.find((r) => r.id === id);
    if (!target) return;
    const updated = { ...target, enabled: !target.enabled };
    await vaultDb.saveRoutine(updated).catch(() => {});
    set((s) => ({ routines: s.routines.map((r) => (r.id === id ? updated : r)) }));
  },

  deleteRoutine: async (id) => {
    await vaultDb.deleteRoutine(id).catch(() => {});
    set((s) => ({ routines: s.routines.filter((r) => r.id !== id) }));
  },

  addMacro: async (item) => {
    const full: MacroSequence = { ...item, id: `mac_${Date.now()}` };
    await vaultDb.saveMacro(full).catch(() => {});
    set((s) => ({ macros: [full, ...s.macros] }));
    get().addLog('success', 'MACRO', `Saved custom macro "${full.name}".`);
  },

  deleteMacro: async (id) => {
    await vaultDb.deleteMacro(id).catch(() => {});
    set((s) => ({ macros: s.macros.filter((m) => m.id !== id) }));
  },

  markMacroTriggered: async (id) => {
    const target = get().macros.find((m) => m.id === id);
    if (!target) return;
    const updated = { ...target, lastTriggered: nowStamp() };
    await vaultDb.saveMacro(updated).catch(() => {});
    set((s) => ({ macros: s.macros.map((m) => (m.id === id ? updated : m)) }));
  },

  recordUsage: async (record) => {
    const full: UsageRecord = {
      ...record,
      id: `usg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
    };
    await vaultDb.saveUsage(full).catch(() => {});
    set((s) => ({ usageRecords: [full, ...s.usageRecords].slice(0, 120) }));
  },

  updateProviderState: (providerId, patch) =>
    set((s) => ({
      providers: s.providers.map((p) => (p.id === providerId ? { ...p, ...patch } : p)),
    })),

  updateStartupProfile: (patch) =>
    set((s) => {
      const next = { ...s.startupProfile, ...patch };
      saveStartupProfile(next);
      return { startupProfile: next };
    }),

  resetStartupPhoto: () =>
    set((s) => {
      const next = { ...s.startupProfile, photoUrl: DEFAULT_STARTUP_PHOTO };
      saveStartupProfile(next);
      return { startupProfile: next };
    }),

  dismissSplash: () => set({ showSplash: false }),
  replaySplash: () => set({ settingsOpen: false, showSplash: true }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  queueCommand: (queuedCommand) => set({ queuedCommand }),
  clearQueuedCommand: () => set({ queuedCommand: null }),
}));
