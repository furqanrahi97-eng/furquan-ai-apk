export type NavTab =
  | 'home'
  | 'command'
  | 'swarm'
  | 'content'
  | 'files'
  | 'api'
  | 'device'
  | 'studio'
  | 'memory';

export type SafetyMode = 'autonomous' | 'safe';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'executing' | 'error';

export type AssistantMood =
  | 'idle'
  | 'talking'
  | 'listening'
  | 'thinking'
  | 'greeting'
  | 'completed'
  | 'error';

export interface AvatarConfig {
  enabled: boolean;
  style: 'cyber-suit' | 'holo-core' | 'pearl-tech';
  auraColor: 'cyan' | 'electric-blue' | 'violet' | 'emerald';
  hairTint: 'midnight' | 'silver' | 'sapphire';
}

export interface WorkspaceFileItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'image' | 'video' | 'pdf' | 'document' | 'audio' | 'other';
  folderPath: string;
  objectUrl?: string;
  textPreview?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  selected?: boolean;
  source: 'local' | 'directory' | 'generated';
  modifiedAt: number;
}

export type PersonaId = 'jarvis' | 'boss' | 'coder' | 'tutor';

export type SubAgentRole =
  | 'orchestrator'
  | 'task_planner'
  | 'research'
  | 'browser_research'
  | 'coding'
  | 'web_builder'
  | 'android_dev'
  | 'file_assistant'
  | 'content_creator'
  | 'qa_agent';

export interface SubAgentState {
  role: SubAgentRole;
  name: string;
  shortName: string;
  specialty: string;
  status: 'idle' | 'working' | 'done' | 'halted' | 'error';
  task: string;
  updatedAt: number;
}

export interface ActionProposal {
  id: string;
  type: string;
  label: string;
  detail: string;
  device: string;
  requiresPermission: boolean;
  status: 'pending' | 'approved' | 'executed' | 'rejected';
  payload: Record<string, unknown>;
  resultMessage?: string;
}

export interface ChatSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  spokenSummary?: string;
  timestamp: number;
  modelUsed?: string;
  routeReason?: string;
  latencyMs?: number;
  actions?: ActionProposal[];
  sources?: ChatSource[];
  attachmentName?: string;
  attachmentPreview?: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface TerminalLog {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'agent';
  source: string;
  message: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  actionType: string;
  target: string;
  decision: 'approved' | 'rejected' | 'blocked' | 'kill_switch';
  detail: string;
}

export interface DeviceContact {
  id: string;
  name: string;
  phone: string;
  relation: string;
  whatsapp?: boolean;
}

export interface PhoneNotification {
  id: string;
  app: 'WhatsApp' | 'SMS' | 'Missed Call' | 'Gmail' | 'System';
  sender: string;
  preview: string;
  time: string;
  read: boolean;
  replied?: string;
}

export interface RemoteFileItem {
  id: string;
  name: string;
  device: 'phone' | 'laptop';
  path: string;
  size: string;
  type: 'folder' | 'doc' | 'image' | 'code' | 'archive';
  modified: string;
}

export interface DevFile {
  path: string;
  language: string;
  content: string;
}

export interface DevProject {
  id: string;
  name: string;
  framework: string;
  summary: string;
  files: DevFile[];
  updatedAt: number;
}

export interface AndroidProject {
  id: string;
  projectName: string;
  packageName: string;
  minSdk: number;
  targetSdk: number;
  summary: string;
  buildNotes: string;
  files: DevFile[];
  updatedAt: number;
}

export interface ContentProject {
  id: string;
  title: string;
  format: 'shorts' | 'reels' | 'youtube' | 'post';
  language: 'hinglish' | 'hindi' | 'english';
  topic: string;
  hook: string;
  script: string;
  voiceoverText: string;
  videoPrompt: string;
  imagePrompt: string;
  caption: string;
  hashtags: string[];
  scheduledDate: string;
  approvalStatus: 'draft' | 'approved' | 'exported';
  createdAt: number;
  updatedAt: number;
}

export interface MemoryItem {
  id: string;
  category: 'preference' | 'contact' | 'coding' | 'project' | 'document' | 'mission';
  title: string;
  content: string;
  tags: string[];
  createdAt: number;
}

export interface ScheduledRoutine {
  id: string;
  name: string;
  schedule: string;
  command: string;
  enabled: boolean;
  lastRun?: string;
}

export interface MacroSequence {
  id: string;
  name: string;
  description: string;
  steps: string[];
  lastTriggered?: string;
}

export interface UsageRecord {
  id: string;
  timestamp: number;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  feature: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  category: 'managed' | 'cloud' | 'local';
  pricingTier: 'free' | 'quota' | 'paid' | 'local';
  defaultModel: string;
  endpoint: string;
  costPer1MTokens: number;
  enabled: boolean;
  hasLocalCredential?: boolean;
  maskedHint?: string;
  notes: string;
}

export type ThemeMode = 'dark' | 'oled' | 'light';

export interface SwarmStepOutput {
  role: SubAgentRole;
  title: string;
  status: 'pending' | 'running' | 'done' | 'error';
  output: string;
  sources?: ChatSource[];
  latencyMs?: number;
  errorMessage?: string;
}

export interface SwarmExecutionRecord {
  id: string;
  goal: string;
  preset: string;
  steps: SwarmStepOutput[];
  approvalStatus: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  completedAt?: number;
}

export interface StartupProfile {
  photoUrl: string;
  displayName: string;
  greetingLine: string;
  splashEnabled: boolean;
}
