import { create } from 'zustand';
import type {
  ActionProposal,
  AdUnitConfig,
  AssistantMood,
  AuditLogEntry,
  AvatarConfig,
  ChatMessage,
  ContentProject,
  ConversationThread,
  CreditStatus,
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
  RemoteAdConfig,
  RemoteFileItem,
  SafetyMode,
  ScheduledRoutine,
  StartupProfile,
  SubAgentRole,
  SubAgentState,
  SwarmExecutionRecord,
  TerminalLog,
  ThemeMode,
  UsageRecord,
  VideoJobItem,
  WorkspaceFileItem,
} from '../types/os';
import { apiClient } from '../services/apiClient';
import { admobService } from '../services/admobService';
import { vaultDb, listStoredSecretsMeta } from '../services/vaultDb';
import { bridgeClient } from '../services/bridgeClient';
import { DEFAULT_STARTUP_PHOTO } from '../services/imageUtils';
import { playKillSwitchTone } from '../services/soundFx';
import {
  deleteContentProjectFromCloud,
  deleteConversationFromCloud,
  deleteMemoryFromCloud,
  deleteVideoJobFromCloud,
  ensureUserProfileDoc,
  pullCloudVault,
  signInWithGoogleAccount,
  signOutGoogleAccount,
  syncAuditLogToCloud,
  syncContentProjectToCloud,
  syncConversationHeaderToCloud,
  syncMemoryToCloud,
  syncMessageToCloud,
  syncRemoteConfigToFirestore,
  syncCreditsSnapshotToFirestore,
  pullRemoteConfigFromFirestore,
  syncVideoJobToCloud,
  updateContentStatusInCloud,
} from '../services/cloudSync';

const DEFAULT_MONETIZATION_CONFIG: RemoteAdConfig = {
  enabled: true,
  testMode: true,
  bannerHomeEnabled: true,
  bannerChatEnabled: true,
  interstitialImageEnabled: true,
  interstitialVideoEnabled: true,
  appOpenEnabled: true,
  rewardedEnabled: true,
  dailyFreeCredits: 15,
  rewardedAdCredits: 5,
  dailyRewardLimit: 6,
  interstitialCooldownSec: 120,
  maxInterstitialsPerDay: 8,
  maintenanceMode: false,
  maintenanceMessage: 'FURQUAN AI is undergoing scheduled maintenance. Please check back shortly.',
  childDirected: false,
  underAgeOfConsent: false,
  maxAdContentRating: 'Teen',
  updatedAt: Date.now(),
  updatedBy: 'system',
};

const DEFAULT_AD_UNITS: AdUnitConfig = {
  usingTestUnits: true,
  productionConfigured: false,
  appIdConfigured: false,
  banner: 'ca-app-pub-3940256099942544/6300978111',
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  appOpen: 'ca-app-pub-3940256099942544/9257395921',
};

const DEFAULT_CREDITS: CreditStatus = {
  dateKey: new Date().toISOString().slice(0, 10),
  dailyFreeRemaining: 15,
  dailyFreeLimit: 15,
  bonusCredits: 0,
  totalAvailable: 15,
  rewardsClaimedToday: 0,
  dailyRewardLimit: 6,
  remainingRewardsToday: 6,
  rewardedAdCredits: 5,
  interstitialsToday: 0,
  maxInterstitialsPerDay: 8,
  totalCreditsEarned: 15,
  totalCreditsSpent: 0,
};

export interface CloudUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  emailVerified: boolean;
}

const STARTUP_PROFILE_KEY = 'aetheros_startup_profile_v1';
const TTS_VOICE_KEY = 'furquan_ai_tts_voice_v1';
const TTS_GENDER_KEY = 'furquan_ai_tts_gender_v1';
const AVATAR_CONFIG_KEY = 'furquan_avatar_config_v1';
const THEME_MODE_KEY = 'furquan_theme_mode_v1';
const FREE_AI_MODE_KEY = 'furquan_free_ai_mode_v1';
const OLLAMA_MODEL_KEY = 'furquan_ollama_model_v1';
const CUSTOM_OPENAI_URL_KEY = 'furquan_custom_openai_url_v1';
const CUSTOM_OPENAI_MODEL_KEY = 'furquan_custom_openai_model_v1';

const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  enabled: true,
  style: 'cyber-suit',
  auraColor: 'cyan',
  hairTint: 'midnight',
};

function loadSavedAvatarConfig(): AvatarConfig {
  if (typeof window === 'undefined') return DEFAULT_AVATAR_CONFIG;
  try {
    const raw = window.localStorage.getItem(AVATAR_CONFIG_KEY);
    if (!raw) return DEFAULT_AVATAR_CONFIG;
    return { ...DEFAULT_AVATAR_CONFIG, ...(JSON.parse(raw) as Partial<AvatarConfig>) };
  } catch {
    return DEFAULT_AVATAR_CONFIG;
  }
}

const DEFAULT_STARTUP_PROFILE: StartupProfile = {
  photoUrl: DEFAULT_STARTUP_PHOTO,
  displayName: 'Furquan Rahi',
  greetingLine: 'Welcome back',
  splashEnabled: true,
};

function applyDocumentTheme(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.remove('dark', 'light', 'ultra-oled');
  if (mode === 'light') {
    root.classList.add('light');
  } else if (mode === 'oled') {
    root.classList.add('dark', 'ultra-oled');
  } else {
    root.classList.add('dark');
  }
}

function loadSavedThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const v = window.localStorage.getItem(THEME_MODE_KEY);
    if (v === 'light' || v === 'oled' || v === 'dark') {
      applyDocumentTheme(v);
      return v;
    }
  } catch {
    // Ignore storage errors
  }
  applyDocumentTheme('dark');
  return 'dark';
}

function loadSavedBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const v = window.localStorage.getItem(key);
    if (v === 'true') return true;
    if (v === 'false') return false;
  } catch {
    // Ignore
  }
  return fallback;
}

function loadSavedString(key: string, fallback = ''): string {
  if (typeof window === 'undefined') return fallback;
  try {
    return window.localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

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

function loadSavedVoiceName(): string {
  return loadSavedString(TTS_VOICE_KEY, '');
}

const initialStartupProfile = loadInitialStartupProfile();
const initialThemeMode = loadSavedThemeMode();

function makeWelcomeMessage(): ChatMessage {
  return {
    id: `welcome_${Date.now()}`,
    role: 'assistant',
    text: 'FURQUAN AI is online. Speak to the Voice Orb or type any command below — I support English, Hindi, and Hinglish, multi-chat history, Markdown code blocks, 10 specialized AI agents, live Web & Native Android Kotlin builders, Content Studio, Screen Vision, and explicit permission guardrails.',
    timestamp: Date.now(),
    modelUsed: 'gemini-4-hydrogen',
    routeReason: 'FURQUAN AI v2.5 · Local IndexedDB Vault active',
  };
}

const INITIAL_THREAD_ID = 'chat_default_main';

function makeDefaultConversation(): ConversationThread {
  const now = Date.now();
  return {
    id: INITIAL_THREAD_ID,
    title: 'Main Command Session',
    messages: [makeWelcomeMessage()],
    createdAt: now,
    updatedAt: now,
  };
}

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
        <p class="kicker">FURQUAN AI Focus Workspace</p>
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
  background: #0088ff;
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
  { id: 1, text: "Review Android 16 permissions in FURQUAN AI", done: true },
  { id: 2, text: "Ship FURQUAN AI Studio prototype", done: false },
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
  listEl.replaceChildren();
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
    content: 'Prefers concise replies in English, Hindi, or Hinglish. Always ask for confirmation before making phone calls, sending messages, or publishing content.',
    tags: ['voice', 'hinglish', 'safety'],
    createdAt: Date.now() - 86400000 * 2,
  },
  {
    id: 'mem_2',
    category: 'coding',
    title: 'Default Engineering Stack',
    content: 'TypeScript, React, Tailwind CSS, Node.js, Kotlin Jetpack Compose (Android 16), and Python automation scripts.',
    tags: ['typescript', 'react', 'android'],
    createdAt: Date.now() - 86400000,
  },
];

const INITIAL_ROUTINES: ScheduledRoutine[] = [
  {
    id: 'rt_1',
    name: 'Morning Briefing',
    schedule: 'Daily · 07:00',
    command: 'Summarize today’s top tech headlines, AI news, and check my pending tasks.',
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
    steps: ['Enable DND', 'Set Volume 85%', 'Optimize Focus'],
  },
  {
    id: 'mac_2',
    name: 'Deep Work Sprint',
    description: 'Silence phone alerts, sync workspace notes, and open Web & Android Builder.',
    steps: ['Enable DND', 'Open App Studio', 'Start 25m Focus Sprint'],
  },
  {
    id: 'mac_3',
    name: 'Creator Launch Prep',
    description: 'Open Content Studio, prep TTS narration, and review scheduled posts.',
    steps: ['Open Content Studio', 'Load Script Queue', 'Review Approval Gate'],
  },
];

const INITIAL_PROVIDERS: ProviderProfile[] = [
  {
    id: 'gemini-managed',
    name: 'Google Gemini (Built-in Server Engine)',
    category: 'managed',
    pricingTier: 'quota',
    defaultModel: 'gemini-4-hydrogen',
    endpoint: '/api/ai/*',
    costPer1MTokens: 0.35,
    enabled: true,
    hasLocalCredential: true,
    notes: 'Free-tier quota eligible via server-side GEMINI_API_KEY (not unlimited; subject to Google AI Studio rate/quota limits). Never exposed in browser bundle.',
  },
  {
    id: 'ollama',
    name: 'Local Ollama (Zero-Cost Offline)',
    category: 'local',
    pricingTier: 'local',
    defaultModel: 'llama3.2:latest',
    endpoint: 'http://localhost:11434',
    costPer1MTokens: 0,
    enabled: true,
    notes: '₹0 offline local inference on your laptop GPU/CPU. Requires Ollama running locally with CORS enabled.',
  },
  {
    id: 'groq',
    name: 'Groq LPU (Quota-Limited Free Tier / Paid)',
    category: 'cloud',
    pricingTier: 'quota',
    defaultModel: 'llama-3.3-70b-versatile',
    endpoint: 'https://api.groq.com/openai/v1',
    costPer1MTokens: 0.59,
    enabled: false,
    notes: 'Free developer tier has daily rate limits; paid tiers bill per token. Stored encrypted locally in AES-GCM vault.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (Free Models + Paid Gateway)',
    category: 'cloud',
    pricingTier: 'quota',
    defaultModel: 'openrouter/auto',
    endpoint: 'https://openrouter.ai/api/v1',
    costPer1MTokens: 1.0,
    enabled: false,
    notes: 'Supports select rate-limited free models and paid frontier models via unified OpenAI-compatible API.',
  },
  {
    id: 'openai',
    name: 'OpenAI (Paid API)',
    category: 'cloud',
    pricingTier: 'paid',
    defaultModel: 'gpt-4o',
    endpoint: 'https://api.openai.com/v1',
    costPer1MTokens: 2.5,
    enabled: false,
    notes: 'Paid billing required on OpenAI platform. Optional local AES-256-GCM key for custom bridge routing.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude (Paid API)',
    category: 'cloud',
    pricingTier: 'paid',
    defaultModel: 'claude-3-7-sonnet',
    endpoint: 'https://api.anthropic.com/v1',
    costPer1MTokens: 3.0,
    enabled: false,
    notes: 'Paid billing required on Anthropic Console. Optional local encrypted key.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek (Paid Low-Cost API)',
    category: 'cloud',
    pricingTier: 'paid',
    defaultModel: 'deepseek-reasoner',
    endpoint: 'https://api.deepseek.com/v1',
    costPer1MTokens: 0.55,
    enabled: false,
    notes: 'Low-cost paid reasoning & coding API.',
  },
  {
    id: 'mistral',
    name: 'Mistral AI (Quota / Paid API)',
    category: 'cloud',
    pricingTier: 'quota',
    defaultModel: 'mistral-large-latest',
    endpoint: 'https://api.mistral.ai/v1',
    costPer1MTokens: 2.0,
    enabled: false,
    notes: 'Rate-limited experiment tier or paid usage-based billing.',
  },
  {
    id: 'perplexity',
    name: 'Perplexity Sonar (Paid API)',
    category: 'cloud',
    pricingTier: 'paid',
    defaultModel: 'sonar-pro',
    endpoint: 'https://api.perplexity.ai',
    costPer1MTokens: 3.0,
    enabled: false,
    notes: 'Paid web-grounded search synthesis provider.',
  },
  {
    id: 'custom-openai',
    name: 'Custom OpenAI-Compatible Endpoint',
    category: 'cloud',
    pricingTier: 'quota',
    defaultModel: 'custom',
    endpoint: 'https://api.together.xyz/v1',
    costPer1MTokens: 0,
    enabled: false,
    notes: 'Connect any HTTPS OpenAI-compatible gateway (Together, Fireworks, Cerebras, GitHub Models, or remote tunnel) via SSRF-checked proxy.',
  },
];

export const INITIAL_SUB_AGENTS: SubAgentState[] = [
  { role: 'orchestrator', name: 'Main Orchestrator', shortName: 'Orchestrator', specialty: 'Goal alignment & routing', status: 'idle', task: 'Standing by to coordinate mission', updatedAt: Date.now() },
  { role: 'task_planner', name: 'Task Planning Agent', shortName: 'Planner', specialty: 'Step breakdown & milestones', status: 'idle', task: 'Ready for dependency mapping', updatedAt: Date.now() },
  { role: 'research', name: 'Research Agent', shortName: 'Research', specialty: 'Live Google Search grounding', status: 'idle', task: 'Live search grounding ready', updatedAt: Date.now() },
  { role: 'browser_research', name: 'Browser Research Assistant', shortName: 'Browser', specialty: 'Docs & comparison tables', status: 'idle', task: 'Ready to inspect official docs', updatedAt: Date.now() },
  { role: 'coding', name: 'Coding Agent', shortName: 'Coder', specialty: 'TypeScript, Node & Python', status: 'idle', task: 'Code synthesis ready', updatedAt: Date.now() },
  { role: 'web_builder', name: 'Website Builder Agent', shortName: 'Web UI', specialty: 'Responsive HTML/CSS/React', status: 'idle', task: 'Frontend architecture ready', updatedAt: Date.now() },
  { role: 'android_dev', name: 'Android Developer Agent', shortName: 'Android', specialty: 'Kotlin, Compose & Android 16', status: 'idle', task: 'Android SDK 36 specs ready', updatedAt: Date.now() },
  { role: 'file_assistant', name: 'File Assistant', shortName: 'Files', specialty: 'Safe local file organization', status: 'idle', task: 'Path-safe file workflows ready', updatedAt: Date.now() },
  { role: 'content_creator', name: 'Content Creation Agent', shortName: 'Content', specialty: 'Shorts, scripts & prompts', status: 'idle', task: 'Creator studio templates ready', updatedAt: Date.now() },
  { role: 'qa_agent', name: 'Quality Assurance Agent', shortName: 'QA & Sec', specialty: 'Security audit & approval report', status: 'idle', task: 'Review & approval gate ready', updatedAt: Date.now() },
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
  themeMode: ThemeMode;
  ultraOled: boolean;
  freeAiMode: boolean;
  selectedOllamaModel: string;
  customOpenAiBaseUrl: string;
  customOpenAiModel: string;
  startupProfile: StartupProfile;
  showSplash: boolean;
  safetyMode: SafetyMode;
  selectedModel: string;
  persona: PersonaId;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'en-US';
  wakeWordEnabled: boolean;
  ttsEnabled: boolean;
  ttsVoiceName: string;
  ttsVoiceGender: 'auto' | 'female' | 'male';
  isSpeaking: boolean;
  speechPulse: number;
  orbState: OrbState;
  assistantMood: AssistantMood;
  avatarConfig: AvatarConfig;
  workspaceFiles: WorkspaceFileItem[];
  videoStudioQueue: WorkspaceFileItem[];
  killSwitchCount: number;
  activeAbortController: AbortController | null;

  // Firebase Auth & Cloud Sync state
  authReady: boolean;
  cloudUser: CloudUser | null;
  cloudSyncing: boolean;
  cloudLastSynced: number | null;
  cloudError: string | null;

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

  // Command Hub Multi-Chat Conversations
  conversations: ConversationThread[];
  activeConversationId: string;
  messages: ChatMessage[];

  // Terminal, Audit & 10-Agent Swarm
  logs: TerminalLog[];
  auditLogs: AuditLogEntry[];
  subAgents: SubAgentState[];
  swarmHistory: SwarmExecutionRecord[];

  // Dev Studio (Web + Android)
  devProjectName: string;
  devFramework: string;
  devFiles: DevFile[];
  activeDevFile: string;
  devSavedProjects: DevProject[];
  devConsoleErrors: string[];
  devPromptDraft: string;

  // Content & AI Video Studio
  contentProjects: ContentProject[];
  videoJobs: VideoJobItem[];

  // Persistent Vault Stores
  memories: MemoryItem[];
  routines: ScheduledRoutine[];
  macros: MacroSequence[];
  usageRecords: UsageRecord[];
  providers: ProviderProfile[];

  // AdMob Monetization, Daily Free Credits & Admin
  monetizationConfig: RemoteAdConfig;
  adUnits: AdUnitConfig;
  creditStatus: CreditStatus;
  admobReportingConfigured: boolean;
  ssvStrictMode: boolean;
  isAdmin: boolean;
  creditsModalOpen: boolean;
  rewardLoading: boolean;
  monetizationError: string | null;

  // Actions
  hydrateFromVault: () => Promise<void>;
  setCloudAuthState: (user: CloudUser | null, ready: boolean) => void;
  signInWithGoogle: () => Promise<void>;
  signOutGoogle: () => Promise<void>;
  syncCloudNow: () => Promise<void>;
  setActiveTab: (tab: NavTab) => void;
  toggleSidebar: () => void;
  toggleRightDrawer: () => void;
  setSettingsOpen: (open: boolean) => void;
  setThemeMode: (mode: ThemeMode) => void;
  toggleUltraOled: () => void;
  setFreeAiMode: (enabled: boolean) => void;
  setSelectedOllamaModel: (model: string) => void;
  setCustomOpenAiConfig: (baseUrl: string, model: string) => void;
  toggleSafetyMode: () => void;
  setSelectedModel: (model: string) => void;
  setPersona: (persona: PersonaId) => void;
  setVoiceLanguage: (lang: 'en-IN' | 'hi-IN' | 'en-US') => void;
  toggleWakeWord: () => void;
  toggleTts: () => void;
  setTtsVoiceName: (name: string) => void;
  setTtsVoiceGender: (gender: 'auto' | 'female' | 'male') => void;
  setIsSpeaking: (speaking: boolean) => void;
  setSpeechPulse: (pulse: number) => void;
  setOrbState: (state: OrbState) => void;
  setAssistantMood: (mood: AssistantMood) => void;
  updateAvatarConfig: (patch: Partial<AvatarConfig>) => void;
  addWorkspaceFiles: (files: WorkspaceFileItem[]) => void;
  toggleWorkspaceFileSelected: (id: string) => void;
  renameWorkspaceFile: (id: string, newName: string) => void;
  removeWorkspaceFile: (id: string) => void;
  sendFilesToVideoStudio: (files: WorkspaceFileItem[]) => void;
  clearVideoStudioQueue: () => void;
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

  // Multi-Chat & Mission
  addMessage: (msg: ChatMessage) => void;
  updateMessage: (messageId: string, patch: Partial<ChatMessage>) => void;
  truncateMessagesBefore: (messageId: string, inclusive?: boolean) => void;
  updateActionStatus: (
    messageId: string,
    actionId: string,
    status: ActionProposal['status'],
    resultMessage?: string
  ) => void;
  createConversation: (title?: string) => Promise<void>;
  selectConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  startNewMission: () => Promise<void>;

  // Terminal, Audit & 10-Agent Swarm
  addLog: (level: TerminalLog['level'], source: string, message: string) => void;
  clearLogs: () => void;
  recordAuditLog: (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => Promise<void>;
  setSubAgent: (role: SubAgentRole, status: SubAgentState['status'], task: string) => void;
  addSwarmHistory: (record: SwarmExecutionRecord) => Promise<void>;
  updateSwarmHistoryApproval: (id: string, approvalStatus: SwarmExecutionRecord['approvalStatus']) => Promise<void>;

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

  // Content & AI Video Studio Actions
  saveVideoJob: (job: VideoJobItem) => Promise<void>;
  deleteVideoJob: (jobId: string) => Promise<void>;
  saveContentProject: (project: ContentProject) => Promise<void>;
  updateContentProjectStatus: (id: string, status: ContentProject['approvalStatus']) => Promise<void>;
  deleteContentProject: (id: string) => Promise<void>;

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
  clearLocalVault: () => Promise<void>;

  // Monetization & Admin Actions
  setCreditsModalOpen: (open: boolean) => void;
  refreshMonetization: () => Promise<void>;
  consumeFeatureCredit: (feature: string, amount?: number) => Promise<boolean>;
  watchRewardedAd: (placement?: string) => Promise<{
    grantedCredits: number;
    totalAvailable: number;
    remainingRewardsToday: number;
  }>;
  updateMonetizationConfig: (patch: Partial<RemoteAdConfig>) => Promise<void>;
}

const initialThread = makeDefaultConversation();

export const useOSStore = create<OSStore>((set, get) => ({
  activeTab: 'home',
  sidebarCollapsed: false,
  rightDrawerOpen: true,
  settingsOpen: false,
  commandPaletteOpen: false,
  queuedCommand: null,
  themeMode: initialThemeMode,
  ultraOled: initialThemeMode === 'oled',
  freeAiMode: loadSavedBoolean(FREE_AI_MODE_KEY, true),
  selectedOllamaModel: loadSavedString(OLLAMA_MODEL_KEY, 'llama3.2'),
  customOpenAiBaseUrl: loadSavedString(CUSTOM_OPENAI_URL_KEY, 'https://api.together.xyz/v1'),
  customOpenAiModel: loadSavedString(CUSTOM_OPENAI_MODEL_KEY, 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free'),
  startupProfile: initialStartupProfile,
  showSplash: initialStartupProfile.splashEnabled,
  safetyMode: 'safe',
  selectedModel: 'auto',
  persona: 'jarvis',
  voiceLanguage: 'en-IN',
  wakeWordEnabled: false,
  ttsEnabled: true,
  ttsVoiceName: loadSavedVoiceName(),
  ttsVoiceGender: (loadSavedString(TTS_GENDER_KEY, 'female') as 'auto' | 'female' | 'male') || 'female',
  isSpeaking: false,
  speechPulse: 0,
  orbState: 'idle',
  assistantMood: 'greeting',
  avatarConfig: loadSavedAvatarConfig(),
  workspaceFiles: [],
  videoStudioQueue: [],
  killSwitchCount: 0,
  activeAbortController: null,

  authReady: false,
  cloudUser: null,
  cloudSyncing: false,
  cloudLastSynced: null,
  cloudError: null,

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
  universalClipboard: 'https://furquan-ai.local/workspace',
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
      preview: 'Can you share the updated FURQUAN AI build before 6 PM?',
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
    { id: 'f2', name: 'furquan-bridge-config.json', device: 'laptop', path: '~/Projects/furquan-bridge-config.json', size: '4.1 KB', type: 'code', modified: 'Today' },
    { id: 'f3', name: 'DCIM_Receipt_Scan.png', device: 'phone', path: '/sdcard/DCIM/DCIM_Receipt_Scan.png', size: '1.8 MB', type: 'image', modified: 'Yesterday' },
    { id: 'f4', name: 'Voice_Notes_Backup.zip', device: 'phone', path: '/sdcard/Download/Voice_Notes_Backup.zip', size: '18.2 MB', type: 'archive', modified: '2d ago' },
  ],

  conversations: [initialThread],
  activeConversationId: initialThread.id,
  messages: initialThread.messages,

  logs: [
    {
      id: 'log_boot_1',
      timestamp: nowStamp(),
      level: 'info',
      source: 'KERNEL',
      message: 'FURQUAN AI v2.5 workspace initialized (Local-first IndexedDB + AES-256-GCM vault).',
    },
    {
      id: 'log_boot_2',
      timestamp: nowStamp(),
      level: 'success',
      source: 'SECURITY',
      message: 'Server-side permission policy active. Sensitive actions require explicit user approval.',
    },
  ],

  auditLogs: [],
  subAgents: INITIAL_SUB_AGENTS,
  swarmHistory: [],

  devProjectName: 'PulseTask Focus App',
  devFramework: 'HTML5 + CSS3 + Vanilla JS',
  devFiles: DEFAULT_STARTER_FILES,
  activeDevFile: 'index.html',
  devSavedProjects: [],
  devConsoleErrors: [],
  devPromptDraft: '',

  contentProjects: [],
  videoJobs: [],

  memories: INITIAL_MEMORIES,
  routines: INITIAL_ROUTINES,
  macros: INITIAL_MACROS,
  usageRecords: [],
  providers: INITIAL_PROVIDERS,

  monetizationConfig: DEFAULT_MONETIZATION_CONFIG,
  adUnits: DEFAULT_AD_UNITS,
  creditStatus: DEFAULT_CREDITS,
  admobReportingConfigured: false,
  ssvStrictMode: false,
  isAdmin: false,
  creditsModalOpen: false,
  rewardLoading: false,
  monetizationError: null,

  hydrateFromVault: async () => {
    try {
      const [
        memories,
        routines,
        macros,
        projects,
        usage,
        secretsMeta,
        conversations,
        contentProjects,
        auditLogs,
        swarmHistory,
        videoJobs,
      ] = await Promise.all([
        vaultDb.getMemories(),
        vaultDb.getRoutines(),
        vaultDb.getMacros(),
        vaultDb.getProjects(),
        vaultDb.getUsage(),
        listStoredSecretsMeta(),
        vaultDb.getConversations(),
        vaultDb.getContentProjects(),
        vaultDb.getAuditLogs(),
        vaultDb.getSwarmHistory(),
        vaultDb.getVideoJobs(),
      ]);

      const secretMap = new Map(secretsMeta.map((s) => [s.id, s.maskedHint]));

      if (memories.length === 0) {
        for (const m of INITIAL_MEMORIES) await vaultDb.saveMemory(m);
      }
      if (routines.length === 0) {
        for (const r of INITIAL_ROUTINES) await vaultDb.saveRoutine(r);
      }
      if (macros.length === 0) {
        for (const mac of INITIAL_MACROS) await vaultDb.saveMacro(mac);
      }

      const sortedConversations =
        conversations.length > 0
          ? [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)
          : [initialThread];

      if (conversations.length === 0) {
        await vaultDb.saveConversation(initialThread).catch(() => {});
      }

      const activeThread = sortedConversations[0];

      set((state) => ({
        memories: memories.length > 0 ? memories.sort((a, b) => b.createdAt - a.createdAt) : INITIAL_MEMORIES,
        routines: routines.length > 0 ? routines : INITIAL_ROUTINES,
        macros: macros.length > 0 ? macros : INITIAL_MACROS,
        devSavedProjects: projects.sort((a, b) => b.updatedAt - a.updatedAt),
        usageRecords: usage.sort((a, b) => b.timestamp - a.timestamp),
        conversations: sortedConversations,
        activeConversationId: activeThread.id,
        messages: activeThread.messages,
        contentProjects: contentProjects.sort((a, b) => b.updatedAt - a.updatedAt),
        videoJobs: videoJobs.sort((a, b) => b.created_at - a.created_at),
        auditLogs: auditLogs.sort((a, b) => b.timestamp - a.timestamp).slice(0, 150),
        swarmHistory: swarmHistory.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30),
        providers: state.providers.map((p) =>
          p.id === 'gemini-managed'
            ? p
            : {
                ...p,
                hasLocalCredential: secretMap.has(p.id),
                maskedHint: secretMap.get(p.id),
                enabled: p.id === 'ollama' ? true : secretMap.has(p.id),
              }
        ),
      }));
    } catch {
      // Fallback cleanly to in-memory initial values if IndexedDB is blocked
    }
  },

  setCloudAuthState: (user, ready) => {
    const prevUid = get().cloudUser?.uid;
    set({ cloudUser: user, authReady: ready, cloudError: null });
    if (user && user.emailVerified && user.uid !== prevUid) {
      get().addLog('success', 'FIREBASE', `Signed in as ${user.email || user.displayName}. Starting cloud sync...`);
      void get().syncCloudNow();
      void get().refreshMonetization();
    } else if (!user && ready) {
      set({ isAdmin: false });
      void get().refreshMonetization();
    }
  },

  signInWithGoogle: async () => {
    set({ cloudError: null });
    try {
      const fbUser = await signInWithGoogleAccount();
      const cloudUser: CloudUser = {
        uid: fbUser.uid,
        displayName: fbUser.displayName ?? get().startupProfile.displayName ?? 'Furquan Rahi',
        email: fbUser.email ?? '',
        photoURL: fbUser.photoURL ?? '',
        emailVerified: fbUser.emailVerified,
      };
      set({ cloudUser, authReady: true });
      if (cloudUser.emailVerified) {
        await get().syncCloudNow();
      } else {
        set({ cloudError: 'Please verify your Google account email to enable Firestore sync.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In cancelled or failed.';
      set({ cloudError: msg });
      get().addLog('warn', 'FIREBASE', msg);
    }
  },

  signOutGoogle: async () => {
    try {
      await signOutGoogleAccount();
      set({ cloudUser: null, cloudLastSynced: null, cloudError: null, isAdmin: false });
      get().addLog('info', 'FIREBASE', 'Signed out of Google Cloud Sync. Local IndexedDB vault remains active.');
      void get().refreshMonetization();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-out failed.';
      set({ cloudError: msg });
    }
  },

  syncCloudNow: async () => {
    const user = get().cloudUser;
    if (!user || !user.emailVerified || get().cloudSyncing) return;
    set({ cloudSyncing: true, cloudError: null });
    try {
      const st = get();
      // Master Gate: always ensure /users/{uid} exists before any subcollection read or write
      await ensureUserProfileDoc(user.uid, {
        displayName: st.startupProfile.displayName || user.displayName || 'Furquan Rahi',
        greetingLine: st.startupProfile.greetingLine || 'Welcome back',
        persona: st.persona,
        voiceLanguage: st.voiceLanguage,
      });

      const cloud = await pullCloudVault(user.uid);

      // Merge memories (dedupe by id)
      const memMap = new Map<string, MemoryItem>();
      st.memories.forEach((m) => memMap.set(m.id, m));
      for (const cm of cloud.memories) {
        memMap.set(cm.id, cm);
        void vaultDb.saveMemory(cm).catch(() => {});
      }
      const mergedMemories = Array.from(memMap.values()).sort((a, b) => b.createdAt - a.createdAt);

      // Merge conversations
      const convMap = new Map<string, ConversationThread>();
      st.conversations.forEach((c) => convMap.set(c.id, c));
      for (const cc of cloud.conversations) {
        const existing = convMap.get(cc.id);
        const mergedThread: ConversationThread =
          existing && existing.messages.length > cc.messages.length
            ? { ...cc, messages: existing.messages, updatedAt: Math.max(existing.updatedAt, cc.updatedAt) }
            : cc.messages.length > 0
              ? cc
              : existing ?? { ...cc, messages: [makeWelcomeMessage()] };
        convMap.set(cc.id, mergedThread);
        void vaultDb.saveConversation(mergedThread).catch(() => {});
      }
      const mergedConversations = Array.from(convMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);

      // Merge content projects
      const cntMap = new Map<string, ContentProject>();
      st.contentProjects.forEach((p) => cntMap.set(p.id, p));
      for (const cp of cloud.contentProjects) {
        cntMap.set(cp.id, cp);
        void vaultDb.saveContentProject(cp).catch(() => {});
      }
      const mergedContent = Array.from(cntMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);

      // Merge audit logs
      const audMap = new Map<string, AuditLogEntry>();
      st.auditLogs.forEach((a) => audMap.set(a.id, a));
      for (const ca of cloud.auditLogs) {
        audMap.set(ca.id, ca);
        void vaultDb.saveAuditLog(ca).catch(() => {});
      }
      const mergedAudit = Array.from(audMap.values()).sort((a, b) => b.timestamp - a.timestamp).slice(0, 150);

      // Merge AI video jobs metadata
      const vidMap = new Map<string, VideoJobItem>();
      st.videoJobs.forEach((v) => vidMap.set(v.job_id, v));
      for (const cv of cloud.videoJobs) {
        const local = vidMap.get(cv.job_id);
        const mergedJob: VideoJobItem = local
          ? {
              ...cv,
              ...local,
              status: local.updated_at >= cv.updated_at ? local.status : cv.status,
              has_video: local.has_video || cv.has_video,
              file_size_bytes: local.file_size_bytes || cv.file_size_bytes,
            }
          : cv;
        vidMap.set(cv.job_id, mergedJob);
        void vaultDb.saveVideoJob(mergedJob).catch(() => {});
      }
      const mergedVideoJobs = Array.from(vidMap.values()).sort((a, b) => b.created_at - a.created_at);

      // Seed cloud with up to 5 local memories if cloud is brand new
      if (cloud.memories.length === 0 && st.memories.length > 0) {
        await Promise.all(
          st.memories.slice(0, 5).map((m) => syncMemoryToCloud(user.uid, m).catch(() => {}))
        );
      }

      const activeThread =
        mergedConversations.find((c) => c.id === st.activeConversationId) ?? mergedConversations[0];

      set({
        memories: mergedMemories,
        conversations: mergedConversations,
        activeConversationId: activeThread?.id ?? st.activeConversationId,
        messages: activeThread?.messages ?? st.messages,
        contentProjects: mergedContent,
        videoJobs: mergedVideoJobs,
        auditLogs: mergedAudit,
        cloudSyncing: false,
        cloudLastSynced: Date.now(),
      });
      get().addLog(
        'success',
        'CLOUD',
        `Firebase Firestore synced (${mergedMemories.length} memories, ${mergedConversations.length} chats, ${mergedContent.length} content plans).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Firebase sync failed.';
      set({ cloudSyncing: false, cloudError: msg });
      get().addLog('warn', 'CLOUD', `Cloud sync warning: ${msg.slice(0, 160)}`);
    }
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  toggleRightDrawer: () => set((s) => ({ rightDrawerOpen: !s.rightDrawerOpen })),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setThemeMode: (mode) => {
    applyDocumentTheme(mode);
    try {
      window.localStorage.setItem(THEME_MODE_KEY, mode);
    } catch {
      // Ignore
    }
    set({ themeMode: mode, ultraOled: mode === 'oled' });
    get().addLog('info', 'THEME', `Switched appearance to ${mode.toUpperCase()} theme.`);
  },
  toggleUltraOled: () => {
    const cur = get().themeMode;
    const next: ThemeMode = cur === 'oled' ? 'dark' : 'oled';
    get().setThemeMode(next);
  },
  setFreeAiMode: (enabled) => {
    try {
      window.localStorage.setItem(FREE_AI_MODE_KEY, String(enabled));
    } catch {
      // Ignore
    }
    const curModel = get().selectedModel;
    const paidPrefixes = ['openai:', 'anthropic:', 'deepseek:', 'perplexity:'];
    const isCurrentPaid = paidPrefixes.some((p) => curModel.startsWith(p));
    set({
      freeAiMode: enabled,
      selectedModel: enabled && isCurrentPaid ? 'auto' : curModel,
    });
    get().addLog(
      enabled ? 'success' : 'warn',
      'FREE-AI',
      enabled
        ? 'Free AI Mode enabled — locked to free-tier & local models (no silent paid fallback).'
        : 'Free AI Mode disabled — commercial paid API keys unlocked if configured.'
    );
  },
  setSelectedOllamaModel: (model) => {
    try {
      window.localStorage.setItem(OLLAMA_MODEL_KEY, model);
    } catch {
      // Ignore
    }
    set({ selectedOllamaModel: model });
  },
  setCustomOpenAiConfig: (baseUrl, model) => {
    try {
      window.localStorage.setItem(CUSTOM_OPENAI_URL_KEY, baseUrl);
      window.localStorage.setItem(CUSTOM_OPENAI_MODEL_KEY, model);
    } catch {
      // Ignore
    }
    set({ customOpenAiBaseUrl: baseUrl, customOpenAiModel: model });
  },
  toggleSafetyMode: () =>
    set((s) => {
      const next: SafetyMode = s.safetyMode === 'safe' ? 'autonomous' : 'safe';
      get().addLog(
        next === 'autonomous' ? 'warn' : 'info',
        'GUARD',
        `Execution policy set to ${next === 'autonomous' ? 'Fast Mode (Consequential actions still require approval)' : 'Safe Mode (Ask Before Every Action)'}.`
      );
      return { safetyMode: next };
    }),
  setSelectedModel: (model) => {
    const freeOnly = get().freeAiMode;
    if (
      freeOnly &&
      (['openai:', 'anthropic:', 'deepseek:', 'perplexity:'].some((p) => model.startsWith(p)) ||
        (model.startsWith('openrouter:') && !model.endsWith(':free')))
    ) {
      get().addLog('warn', 'FREE-AI', `Blocked paid model "${model}" while Free AI Mode is ON.`);
      return;
    }
    set({ selectedModel: model });
    get().addLog('info', 'ROUTER', `Active model preference set to "${model}".`);
  },
  setPersona: (persona) => {
    set({ persona });
    get().addLog('info', 'PERSONA', `Switched FURQUAN AI persona to ${persona.toUpperCase()}.`);
  },
  setVoiceLanguage: (lang) => set({ voiceLanguage: lang }),
  toggleWakeWord: () =>
    set((s) => {
      const next = !s.wakeWordEnabled;
      get().addLog('info', 'VOICE', `Wake-word listener ("Hey Furquan" / "Jarvis") ${next ? 'enabled' : 'disabled'}.`);
      return { wakeWordEnabled: next };
    }),
  toggleTts: () => set((s) => ({ ttsEnabled: !s.ttsEnabled })),
  setTtsVoiceName: (name) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TTS_VOICE_KEY, name);
      } catch {
        // Ignore
      }
    }
    set({ ttsVoiceName: name });
  },
  setTtsVoiceGender: (gender) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TTS_GENDER_KEY, gender);
      } catch {
        // Ignore
      }
    }
    set({ ttsVoiceGender: gender });
  },
  setIsSpeaking: (isSpeaking) =>
    set((s) => ({
      isSpeaking,
      assistantMood: isSpeaking ? 'talking' : s.assistantMood === 'talking' ? 'idle' : s.assistantMood,
    })),
  setSpeechPulse: (speechPulse) => set({ speechPulse }),
  setOrbState: (orbState) =>
    set({
      orbState,
      assistantMood:
        orbState === 'listening'
          ? 'listening'
          : orbState === 'thinking'
            ? 'thinking'
            : orbState === 'executing'
              ? 'completed'
              : orbState === 'error'
                ? 'error'
                : 'idle',
    }),
  setAssistantMood: (assistantMood) => set({ assistantMood }),
  updateAvatarConfig: (patch) =>
    set((s) => {
      const next = { ...s.avatarConfig, ...patch };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(AVATAR_CONFIG_KEY, JSON.stringify(next));
        } catch {
          // Ignore
        }
      }
      return { avatarConfig: next };
    }),
  addWorkspaceFiles: (files) =>
    set((s) => {
      const existingNames = new Set(s.workspaceFiles.map((f) => `${f.folderPath}/${f.name}`));
      const unique = files.filter((f) => !existingNames.has(`${f.folderPath}/${f.name}`));
      return { workspaceFiles: [...unique, ...s.workspaceFiles] };
    }),
  toggleWorkspaceFileSelected: (id) =>
    set((s) => ({
      workspaceFiles: s.workspaceFiles.map((f) =>
        f.id === id ? { ...f, selected: !f.selected } : f
      ),
    })),
  renameWorkspaceFile: (id, newName) =>
    set((s) => ({
      workspaceFiles: s.workspaceFiles.map((f) =>
        f.id === id ? { ...f, name: newName.trim() || f.name, modifiedAt: Date.now() } : f
      ),
    })),
  removeWorkspaceFile: (id) =>
    set((s) => {
      const target = s.workspaceFiles.find((f) => f.id === id);
      if (target?.objectUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.objectUrl);
      }
      return { workspaceFiles: s.workspaceFiles.filter((f) => f.id !== id) };
    }),
  sendFilesToVideoStudio: (files) =>
    set({
      videoStudioQueue: files,
      activeTab: 'content',
    }),
  clearVideoStudioQueue: () => set({ videoStudioQueue: [] }),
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

  addMessage: (msg) => {
    set((s) => {
      const nextMessages = [...s.messages, msg];
      const now = Date.now();
      const nextConversations = s.conversations.map((c) => {
        if (c.id !== s.activeConversationId) return c;
        const autoTitle =
          c.title === 'Main Command Session' || c.title === 'New Chat'
            ? msg.role === 'user'
              ? msg.text.slice(0, 44)
              : c.title
            : c.title;
        return {
          ...c,
          title: autoTitle,
          messages: nextMessages,
          updatedAt: now,
        };
      });
      const updatedThread =
        nextConversations.find((c) => c.id === s.activeConversationId) ?? null;
      if (updatedThread) {
        void vaultDb.saveConversation(updatedThread).catch(() => {});
        const cu = s.cloudUser;
        if (cu?.emailVerified) {
          const threadCopy = updatedThread;
          void syncConversationHeaderToCloud(cu.uid, threadCopy)
            .then(() => syncMessageToCloud(cu.uid, threadCopy.id, msg))
            .catch(() => {});
        }
      }
      return {
        messages: nextMessages,
        conversations: nextConversations.sort((a, b) => b.updatedAt - a.updatedAt),
      };
    });
  },

  updateMessage: (messageId, patch) => {
    set((s) => {
      const nextMessages = s.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m));
      let updatedThread: ConversationThread | null = null;
      const nextConversations = s.conversations.map((c) => {
        if (c.id !== s.activeConversationId) return c;
        updatedThread = { ...c, messages: nextMessages, updatedAt: Date.now() };
        return updatedThread;
      });
      if (updatedThread) {
        void vaultDb.saveConversation(updatedThread).catch(() => {});
      }
      return { messages: nextMessages, conversations: nextConversations };
    });
  },

  truncateMessagesBefore: (messageId, inclusive = true) => {
    set((s) => {
      const idx = s.messages.findIndex((m) => m.id === messageId);
      if (idx < 0) return {};
      const nextMessages = s.messages.slice(0, inclusive ? idx : idx + 1);
      let updatedThread: ConversationThread | null = null;
      const nextConversations = s.conversations.map((c) => {
        if (c.id !== s.activeConversationId) return c;
        updatedThread = { ...c, messages: nextMessages, updatedAt: Date.now() };
        return updatedThread;
      });
      if (updatedThread) {
        void vaultDb.saveConversation(updatedThread).catch(() => {});
      }
      return { messages: nextMessages, conversations: nextConversations };
    });
  },

  updateActionStatus: (messageId, actionId, status, resultMessage) => {
    set((s) => {
      const nextMessages = s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              actions: m.actions?.map((a) =>
                a.id === actionId ? { ...a, status, resultMessage } : a
              ),
            }
          : m
      );
      let updatedThread: ConversationThread | null = null;
      const nextConversations = s.conversations.map((c) => {
        if (c.id !== s.activeConversationId) return c;
        updatedThread = { ...c, messages: nextMessages, updatedAt: Date.now() };
        return updatedThread;
      });
      if (updatedThread) {
        void vaultDb.saveConversation(updatedThread).catch(() => {});
      }
      return { messages: nextMessages, conversations: nextConversations };
    });
  },

  createConversation: async (title) => {
    const now = Date.now();
    const thread: ConversationThread = {
      id: `chat_${now}`,
      title: title?.trim() || 'New Chat',
      messages: [makeWelcomeMessage()],
      createdAt: now,
      updatedAt: now,
    };
    await vaultDb.saveConversation(thread).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void syncConversationHeaderToCloud(cu.uid, thread).catch(() => {});
    }
    set((s) => ({
      activeTab: 'command',
      orbState: 'idle',
      conversations: [thread, ...s.conversations],
      activeConversationId: thread.id,
      messages: thread.messages,
    }));
    get().addLog('info', 'CHAT', `Created conversation "${thread.title}".`);
  },

  selectConversation: (id) => {
    const target = get().conversations.find((c) => c.id === id);
    if (!target) return;
    set({
      activeConversationId: target.id,
      messages: target.messages,
      activeTab: 'command',
    });
  },

  renameConversation: async (id, title) => {
    const clean = title.trim();
    if (!clean) return;
    const target = get().conversations.find((c) => c.id === id);
    if (!target) return;
    const updated = { ...target, title: clean, updatedAt: Date.now() };
    await vaultDb.saveConversation(updated).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void syncConversationHeaderToCloud(cu.uid, updated).catch(() => {});
    }
    set((s) => ({
      conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
    }));
  },

  deleteConversation: async (id) => {
    await vaultDb.deleteConversation(id).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void deleteConversationFromCloud(cu.uid, id).catch(() => {});
    }
    const remaining = get().conversations.filter((c) => c.id !== id);
    if (remaining.length === 0) {
      const fresh = makeDefaultConversation();
      await vaultDb.saveConversation(fresh).catch(() => {});
      set({
        conversations: [fresh],
        activeConversationId: fresh.id,
        messages: fresh.messages,
      });
      return;
    }
    const nextActive =
      get().activeConversationId === id ? remaining[0] : remaining.find((c) => c.id === get().activeConversationId) ?? remaining[0];
    set({
      conversations: remaining,
      activeConversationId: nextActive.id,
      messages: nextActive.messages,
    });
  },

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
    await get().createConversation('New Chat');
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

  recordAuditLog: async (entry) => {
    const full: AuditLogEntry = {
      ...entry,
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
    };
    await vaultDb.saveAuditLog(full).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void syncAuditLogToCloud(cu.uid, full).catch(() => {});
    }
    set((s) => ({ auditLogs: [full, ...s.auditLogs].slice(0, 150) }));
  },

  setSubAgent: (role, status, task) =>
    set((s) => ({
      subAgents: s.subAgents.map((a) =>
        a.role === role ? { ...a, status, task, updatedAt: Date.now() } : a
      ),
    })),

  addSwarmHistory: async (record) => {
    await vaultDb.saveSwarmHistory(record).catch(() => {});
    set((s) => ({
      swarmHistory: [record, ...s.swarmHistory.filter((r) => r.id !== record.id)].slice(0, 30),
    }));
  },

  updateSwarmHistoryApproval: async (id, approvalStatus) => {
    const target = get().swarmHistory.find((r) => r.id === id);
    if (!target) return;
    const updated = { ...target, approvalStatus };
    await vaultDb.saveSwarmHistory(updated).catch(() => {});
    set((s) => ({
      swarmHistory: s.swarmHistory.map((r) => (r.id === id ? updated : r)),
    }));
  },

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
      isSpeaking: false,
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
    void get().recordAuditLog({
      actionType: 'kill_switch',
      target: 'FURQUAN AI Runtime',
      decision: 'kill_switch',
      detail: 'Aborted active requests, silenced TTS, halted all 10 agents, and severed Companion Bridge sockets.',
    });
    get().addLog(
      'error',
      'KILL-SWITCH',
      'EMERGENCY STOP triggered: aborted active requests, silenced TTS/Voice, halted all 10 agents, and severed bridge sockets.'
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

  saveContentProject: async (project) => {
    await vaultDb.saveContentProject(project).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void syncContentProjectToCloud(cu.uid, project).catch(() => {});
    }
    set((s) => ({
      contentProjects: [project, ...s.contentProjects.filter((p) => p.id !== project.id)],
    }));
  },

  updateContentProjectStatus: async (id, approvalStatus) => {
    const target = get().contentProjects.find((p) => p.id === id);
    if (!target) return;
    const updated = { ...target, approvalStatus, updatedAt: Date.now() };
    await vaultDb.saveContentProject(updated).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void updateContentStatusInCloud(cu.uid, id, approvalStatus).catch(() => {});
    }
    set((s) => ({
      contentProjects: s.contentProjects.map((p) => (p.id === id ? updated : p)),
    }));
    await get().recordAuditLog({
      actionType: 'publish_content',
      target: target.title,
      decision: approvalStatus === 'approved' || approvalStatus === 'exported' ? 'approved' : 'blocked',
      detail: `Content project marked as "${approvalStatus}".`,
    });
  },

  deleteContentProject: async (id) => {
    await vaultDb.deleteContentProject(id).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void deleteContentProjectFromCloud(cu.uid, id).catch(() => {});
    }
    set((s) => ({
      contentProjects: s.contentProjects.filter((p) => p.id !== id),
    }));
  },

  saveVideoJob: async (job) => {
    const normalized: VideoJobItem = { ...job, id: job.job_id || job.id };
    await vaultDb.saveVideoJob(normalized).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified && ['queued', 'completed', 'failed', 'cancelled'].includes(normalized.status)) {
      void syncVideoJobToCloud(cu.uid, normalized).catch(() => {});
    }
    set((s) => ({
      videoJobs: [normalized, ...s.videoJobs.filter((j) => j.job_id !== normalized.job_id)].slice(0, 40),
    }));
  },

  deleteVideoJob: async (jobId) => {
    await vaultDb.deleteVideoJob(jobId).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void deleteVideoJobFromCloud(cu.uid, jobId).catch(() => {});
    }
    set((s) => ({
      videoJobs: s.videoJobs.filter((j) => j.job_id !== jobId),
    }));
  },

  addMemory: async (item) => {
    const full: MemoryItem = {
      ...item,
      id: `mem_${Date.now()}`,
      createdAt: Date.now(),
    };
    await vaultDb.saveMemory(full).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void syncMemoryToCloud(cu.uid, full).catch(() => {});
    }
    set((s) => ({ memories: [full, ...s.memories] }));
    get().addLog(
      'success',
      'MEMORY',
      `Saved "${full.title}" to Local Vault${cu?.emailVerified ? ' + Firebase Cloud' : ''}.`
    );
  },

  deleteMemory: async (id) => {
    await vaultDb.deleteMemory(id).catch(() => {});
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      void deleteMemoryFromCloud(cu.uid, id).catch(() => {});
    }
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

  clearLocalVault: async () => {
    await vaultDb.clearAllUserData().catch(() => {});
    const fresh = makeDefaultConversation();
    await vaultDb.saveConversation(fresh).catch(() => {});
    set({
      conversations: [fresh],
      activeConversationId: fresh.id,
      messages: fresh.messages,
      memories: [],
      devSavedProjects: [],
      usageRecords: [],
      contentProjects: [],
      videoJobs: [],
      auditLogs: [],
      swarmHistory: [],
    });
    get().addLog('warn', 'VAULT', 'Cleared local conversations, memories, usage history, and content projects.');
  },

  setCreditsModalOpen: (creditsModalOpen) =>
    set({ creditsModalOpen, monetizationError: null }),

  refreshMonetization: async () => {
    try {
      const [cfgRes, creditsRes, adminRes, fsCfg] = await Promise.all([
        apiClient.getMonetizationConfig().catch(() => null),
        apiClient.getCreditStatus().catch(() => null),
        apiClient.checkAdminStatus().catch(() => ({
          authenticated: false,
          email: null,
          emailVerified: false,
          isAdmin: false,
        })),
        pullRemoteConfigFromFirestore().catch(() => null),
      ]);

      const mergedConfig: RemoteAdConfig = {
        ...get().monetizationConfig,
        ...(cfgRes?.config ?? {}),
        ...(fsCfg && (fsCfg.updatedAt ?? 0) > (cfgRes?.config.updatedAt ?? 0) ? fsCfg : {}),
      };

      const nextCredits = creditsRes ?? get().creditStatus;
      set({
        monetizationConfig: mergedConfig,
        adUnits: cfgRes?.adUnits ?? get().adUnits,
        creditStatus: nextCredits,
        admobReportingConfigured: Boolean(cfgRes?.admobReportingConfigured),
        ssvStrictMode: Boolean(cfgRes?.ssvStrictMode),
        isAdmin: Boolean(adminRes.isAdmin),
      });

      const cu = get().cloudUser;
      if (cu?.emailVerified && creditsRes) {
        void syncCreditsSnapshotToFirestore(cu.uid, creditsRes).catch(() => {});
      }
    } catch {
      // Keep safe defaults if server is unreachable
    }
  },

  consumeFeatureCredit: async (feature, amount = 1) => {
    try {
      const res = await apiClient.consumeCredits(amount, feature);
      set((s) => ({
        monetizationError: null,
        creditStatus: {
          ...s.creditStatus,
          dailyFreeRemaining: res.dailyFreeRemaining,
          bonusCredits: res.bonusCredits,
          totalAvailable: res.totalAvailable,
          totalCreditsSpent: s.creditStatus.totalCreditsSpent + res.consumed,
        },
      }));
      const cu = get().cloudUser;
      if (cu?.emailVerified) {
        void syncCreditsSnapshotToFirestore(cu.uid, get().creditStatus).catch(() => {});
      }
      return true;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Daily free credits exhausted. Watch a voluntary Rewarded Ad to earn more credits.';
      set({ monetizationError: msg, creditsModalOpen: true });
      get().addLog('warn', 'CREDITS', msg);
      return false;
    }
  },

  watchRewardedAd: async (placement = 'credits_hub') => {
    set({ rewardLoading: true, monetizationError: null });
    try {
      const { monetizationConfig, adUnits } = get();
      const result = await admobService.watchRewardedAdForCredits(
        placement,
        monetizationConfig,
        adUnits
      );
      const refreshed = await apiClient.getCreditStatus().catch(() => null);
      set((s) => ({
        rewardLoading: false,
        creditStatus: refreshed ?? {
          ...s.creditStatus,
          bonusCredits: s.creditStatus.bonusCredits + result.grantedCredits,
          totalAvailable: result.totalAvailable,
          rewardsClaimedToday: s.creditStatus.rewardsClaimedToday + 1,
          remainingRewardsToday: result.remainingRewardsToday,
          totalCreditsEarned: s.creditStatus.totalCreditsEarned + result.grantedCredits,
        },
      }));
      get().addLog(
        'success',
        'ADMOB-REWARD',
        `Verified Rewarded Ad completion (+${result.grantedCredits} bonus credits).`
      );
      const cu = get().cloudUser;
      if (cu?.emailVerified) {
        void syncCreditsSnapshotToFirestore(cu.uid, get().creditStatus).catch(() => {});
      }
      return {
        grantedCredits: result.grantedCredits,
        totalAvailable: result.totalAvailable,
        remainingRewardsToday: result.remainingRewardsToday,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Rewarded ad did not complete.';
      set({ rewardLoading: false, monetizationError: msg });
      get().addLog('warn', 'ADMOB-REWARD', msg);
      throw err;
    }
  },

  updateMonetizationConfig: async (patch) => {
    const res = await apiClient.updateAdminConfig(patch);
    set({
      monetizationConfig: res.config,
      adUnits: res.adUnits,
    });
    const cu = get().cloudUser;
    if (cu?.emailVerified) {
      await syncRemoteConfigToFirestore(res.config).catch(() => {});
    }
    get().addLog('success', 'ADMIN-CONFIG', 'Updated AdMob Remote Configuration.');
  },
}));
