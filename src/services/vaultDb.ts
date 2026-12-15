import type {
  DevProject,
  MacroSequence,
  MemoryItem,
  ScheduledRoutine,
  StartupProfile,
  UsageRecord,
} from '../types/os';

const DB_NAME = 'aetheros_vault_v2';
const DB_VERSION = 1;

const STORES = {
  memories: 'memories',
  routines: 'routines',
  macros: 'macros',
  projects: 'projects',
  usage: 'usage',
  secrets: 'secrets',
  kv: 'kv',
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

export async function encryptLocalSecret(providerId: string, plaintext: string): Promise<void> {
  const key = await getOrCreateAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const cipherB64 = btoa(String.fromCharCode(...new Uint8Array(cipherBuffer)));
  const ivB64 = btoa(String.fromCharCode(...iv));
  await putInStore(STORES.secrets, {
    id: providerId,
    iv: ivB64,
    ciphertext: cipherB64,
    updatedAt: Date.now(),
  });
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
};
