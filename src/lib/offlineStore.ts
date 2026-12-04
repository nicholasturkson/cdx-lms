export interface OutboxItem {
  id: string;
  schoolId: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  idempotencyKey: string;
  payload: unknown;
  label: string;
  createdAt: string;
  status: 'pending' | 'conflict';
  conflictDetails?: unknown;
}

const DB_NAME = 'codex_lms_offline_v1';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cache')) {
        db.createObjectStore('cache', {keyPath: 'key'});
      }
      if (!db.objectStoreNames.contains('drafts')) {
        db.createObjectStore('drafts', {keyPath: 'key'});
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', {keyPath: 'id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheSet<T>(schoolId: string, key: string, data: T): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('cache', 'readwrite');
    tx.objectStore('cache').put({key: `${schoolId}:${key}`, data, savedAt: new Date().toISOString()});
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // Ignore IDB quota errors cleanly
  }
}

export async function cacheGet<T>(schoolId: string, key: string): Promise<{data: T; savedAt: string} | null> {
  try {
    const db = await openDb();
    const tx = db.transaction('cache', 'readonly');
    const req = tx.objectStore('cache').get(`${schoolId}:${key}`);
    return await new Promise((resolve) => {
      req.onsuccess = () => resolve((req.result as {data: T; savedAt: string} | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function draftSave<T>(schoolId: string, draftKey: string, data: T): Promise<string> {
  const savedAt = new Date().toISOString();
  try {
    const db = await openDb();
    const tx = db.transaction('drafts', 'readwrite');
    tx.objectStore('drafts').put({key: `${schoolId}:${draftKey}`, data, savedAt});
    await new Promise<void>((res) => {
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // Best-effort draft save
  }
  return savedAt;
}

export async function draftGet<T>(schoolId: string, draftKey: string): Promise<{data: T; savedAt: string} | null> {
  try {
    const db = await openDb();
    const tx = db.transaction('drafts', 'readonly');
    const req = tx.objectStore('drafts').get(`${schoolId}:${draftKey}`);
    return await new Promise((resolve) => {
      req.onsuccess = () => resolve((req.result as {data: T; savedAt: string} | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function draftClear(schoolId: string, draftKey: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('drafts', 'readwrite');
    tx.objectStore('drafts').delete(`${schoolId}:${draftKey}`);
  } catch {
    // ignore
  }
}

export async function enqueueOutbox(item: Omit<OutboxItem, 'id' | 'createdAt' | 'status'>): Promise<OutboxItem> {
  const full: OutboxItem = {
    ...item,
    id: `obx_${crypto.randomUUID().slice(0, 12)}`,
    createdAt: new Date().toISOString(),
    status: 'pending',
  };
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  tx.objectStore('outbox').put(full);
  await new Promise<void>((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  return full;
}

export async function listOutbox(schoolId: string): Promise<OutboxItem[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('outbox', 'readonly');
    const req = tx.objectStore('outbox').getAll();
    const all = await new Promise<OutboxItem[]>((resolve) => {
      req.onsuccess = () => resolve((req.result as OutboxItem[]) ?? []);
      req.onerror = () => resolve([]);
    });
    return all.filter((i) => i.schoolId === schoolId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function removeOutboxItem(id: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').delete(id);
    await new Promise<void>((res) => {
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // ignore
  }
}

export async function updateOutboxItem(item: OutboxItem): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').put(item);
    await new Promise<void>((res) => {
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    // ignore
  }
}
