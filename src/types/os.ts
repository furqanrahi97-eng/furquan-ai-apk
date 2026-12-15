export type NavTab =
  | 'command'
  | 'device'
  | 'studio'
  | 'swarm'
  | 'memory'
  | 'api';

export type SafetyMode = 'autonomous' | 'safe';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'executing' | 'error';

export type PersonaId = 'jarvis' | 'boss' | 'coder' | 'tutor';

export type SubAgentRole = 'planner' | 'researcher' | 'coder' | 'executor';

export interface SubAgentState {
  role: SubAgentRole;
  name: string;
  status: 'idle' | 'working' | 'done' | 'halted';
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

export interface TerminalLog {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'agent';
  source: string;
  message: string;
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
  defaultModel: string;
  endpoint: string;
  costPer1MTokens: number;
  enabled: boolean;
  hasLocalCredential?: boolean;
  notes: string;
}

export interface SwarmStepOutput {
  role: SubAgentRole;
  title: string;
  status: 'pending' | 'running' | 'done' | 'error';
  output: string;
  sources?: ChatSource[];
  latencyMs?: number;
}

export interface StartupProfile {
  photoUrl: string;
  displayName: string;
  greetingLine: string;
  splashEnabled: boolean;
}

