import type {
  AuditLogEntry,
  ContentProject,
  ConversationThread,
  DevProject,
  MacroSequence,
  MemoryItem,
  ScheduledRoutine,
  SwarmExecutionRecord,
  UsageRecord,
  VideoJobItem,
} from '../types/os';

const DB_NAME = 'aetheros_vault_v2';
const DB_VERSION = 3;

const STORES = {
  memories: 'memories',
  routines: 'routines',
  macros: 'macros',
  projects: 'projects',
  usage: 'usage',
  secrets: 'secrets',
  kv: 'kv',
  conversations: 'conversations',
  contentProjects: 'contentProjects',
  auditLogs: 'auditLogs',
  swarmHistory: 'swarmHistory',
  videoJobs: 'videoJobs',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      (Object.values(STORES) as StoreName[]).forEach((name) => {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function putInStore<T extends { id: string }>(storeName: StoreName, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: StoreName, id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearStore(storeName: StoreName): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Real Web Crypto AES-256-GCM Local Vault Encryption ---

const DEVICE_KEY_STORAGE = 'aetheros_device_salt_v1';

async function getOrCreateAesKey(): Promise<CryptoKey> {
  let rawKeyB64 = localStorage.getItem(DEVICE_KEY_STORAGE);
  let keyBytes: Uint8Array;
  if (!rawKeyB64) {
    keyBytes = crypto.getRandomValues(new Uint8Array(32));
    rawKeyB64 = btoa(String.fromCharCode(...keyBytes));
    localStorage.setItem(DEVICE_KEY_STORAGE, rawKeyB64);
  } else {
    keyBytes = Uint8Array.from(atob(rawKeyB64), (c) => c.charCodeAt(0));
  }

  return crypto.subtle.importKey('raw', keyBytes.buffer as ArrayBuffer, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

function buildMaskedHint(secret: string): string {
  const s = secret.trim();
  if (s.length <= 6) return '••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export async function encryptLocalSecret(providerId: string, plaintext: string): Promise<string> {
  const key = await getOrCreateAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const cipherB64 = btoa(String.fromCharCode(...new Uint8Array(cipherBuffer)));
  const ivB64 = btoa(String.fromCharCode(...iv));
  const maskedHint = buildMaskedHint(plaintext);
  await putInStore(STORES.secrets, {
    id: providerId,
    iv: ivB64,
    ciphertext: cipherB64,
    maskedHint,
    updatedAt: Date.now(),
  });
  return maskedHint;
}

export async function decryptLocalSecret(providerId: string): Promise<string | null> {
  const rows = await getAllFromStore<{ id: string; iv: string; ciphertext: string }>(STORES.secrets);
  const entry = rows.find((r) => r.id === providerId);
  if (!entry) return null;
  try {
    const key = await getOrCreateAesKey();
    const iv = Uint8Array.from(atob(entry.iv), (c) => c.charCodeAt(0));
    const cipherBytes = Uint8Array.from(atob(entry.ciphertext), (c) => c.charCodeAt(0));
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherBytes.buffer as ArrayBuffer
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

export async function removeLocalSecret(providerId: string): Promise<void> {
  await deleteFromStore(STORES.secrets, providerId);
}

export async function listStoredSecretIds(): Promise<string[]> {
  const rows = await getAllFromStore<{ id: string }>(STORES.secrets);
  return rows.map((r) => r.id);
}

export async function listStoredSecretsMeta(): Promise<Array<{ id: string; maskedHint?: string }>> {
  const rows = await getAllFromStore<{ id: string; maskedHint?: string }>(STORES.secrets);
  return rows.map((r) => ({ id: r.id, maskedHint: r.maskedHint }));
}

// --- Typed Domain Persistence Helpers ---

export const vaultDb = {
  getMemories: () => getAllFromStore<MemoryItem>(STORES.memories),
  saveMemory: (item: MemoryItem) => putInStore(STORES.memories, item),
  deleteMemory: (id: string) => deleteFromStore(STORES.memories, id),

  getRoutines: () => getAllFromStore<ScheduledRoutine>(STORES.routines),
  saveRoutine: (item: ScheduledRoutine) => putInStore(STORES.routines, item),
  deleteRoutine: (id: string) => deleteFromStore(STORES.routines, id),

  getMacros: () => getAllFromStore<MacroSequence>(STORES.macros),
  saveMacro: (item: MacroSequence) => putInStore(STORES.macros, item),
  deleteMacro: (id: string) => deleteFromStore(STORES.macros, id),

  getProjects: () => getAllFromStore<DevProject>(STORES.projects),
  saveProject: (item: DevProject) => putInStore(STORES.projects, item),
  deleteProject: (id: string) => deleteFromStore(STORES.projects, id),

  getUsage: () => getAllFromStore<UsageRecord>(STORES.usage),
  saveUsage: (item: UsageRecord) => putInStore(STORES.usage, item),

  getConversations: () => getAllFromStore<ConversationThread>(STORES.conversations),
  saveConversation: (item: ConversationThread) => putInStore(STORES.conversations, item),
  deleteConversation: (id: string) => deleteFromStore(STORES.conversations, id),

  getContentProjects: () => getAllFromStore<ContentProject>(STORES.contentProjects),
  saveContentProject: (item: ContentProject) => putInStore(STORES.contentProjects, item),
  deleteContentProject: (id: string) => deleteFromStore(STORES.contentProjects, id),

  getAuditLogs: () => getAllFromStore<AuditLogEntry>(STORES.auditLogs),
  saveAuditLog: (item: AuditLogEntry) => putInStore(STORES.auditLogs, item),

  getSwarmHistory: () => getAllFromStore<SwarmExecutionRecord>(STORES.swarmHistory),
  saveSwarmHistory: (item: SwarmExecutionRecord) => putInStore(STORES.swarmHistory, item),

  getVideoJobs: () => getAllFromStore<VideoJobItem>(STORES.videoJobs),
  saveVideoJob: (item: VideoJobItem) => putInStore(STORES.videoJobs, item),
  deleteVideoJob: (id: string) => deleteFromStore(STORES.videoJobs, id),

  exportAllData: async () => {
    const [memories, routines, macros, projects, usage, conversations, contentProjects, auditLogs, swarmHistory, videoJobs] =
      await Promise.all([
        getAllFromStore<MemoryItem>(STORES.memories),
        getAllFromStore<ScheduledRoutine>(STORES.routines),
        getAllFromStore<MacroSequence>(STORES.macros),
        getAllFromStore<DevProject>(STORES.projects),
        getAllFromStore<UsageRecord>(STORES.usage),
        getAllFromStore<ConversationThread>(STORES.conversations),
        getAllFromStore<ContentProject>(STORES.contentProjects),
        getAllFromStore<AuditLogEntry>(STORES.auditLogs),
        getAllFromStore<SwarmExecutionRecord>(STORES.swarmHistory),
        getAllFromStore<VideoJobItem>(STORES.videoJobs),
      ]);
    return {
      exportedAt: new Date().toISOString(),
      app: 'FURQUAN AI',
      version: '2.5.0',
      note: 'Encrypted provider keys are intentionally omitted from plain JSON exports for security.',
      memories,
      routines,
      macros,
      projects,
      usage,
      conversations,
      contentProjects,
      auditLogs,
      swarmHistory,
      videoJobs,
    };
  },

  clearAllUserData: async () => {
    await Promise.all([
      clearStore(STORES.memories),
      clearStore(STORES.projects),
      clearStore(STORES.usage),
      clearStore(STORES.conversations),
      clearStore(STORES.contentProjects),
      clearStore(STORES.auditLogs),
      clearStore(STORES.swarmHistory),
      clearStore(STORES.videoJobs),
    ]);
  },
};
