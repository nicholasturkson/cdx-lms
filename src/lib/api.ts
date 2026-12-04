import {
  type OutboxItem,
  cacheGet,
  cacheSet,
  enqueueOutbox,
  listOutbox,
  removeOutboxItem,
  updateOutboxItem,
} from './offlineStore';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    schoolId?: string;
    cacheKey?: string;
    idempotencyKey?: string;
    offlineLabel?: string;
  } = {},
): Promise<{data: T; fromCache?: boolean; queuedOffline?: boolean}> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  try {
    const res = await fetch(path, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((json as {error?: string}).error || `Request failed (${res.status})`) as Error & {
        status?: number;
        payload?: unknown;
      };
      err.status = res.status;
      err.payload = json;
      throw err;
    }

    if (method === 'GET' && options.schoolId && options.cacheKey) {
      await cacheSet(options.schoolId, options.cacheKey, json);
    }

    return {data: json as T};
  } catch (err) {
    const isNetworkError =
      !navigator.onLine || (err instanceof TypeError && err.message.toLowerCase().includes('fetch'));

    if (isNetworkError && method === 'GET' && options.schoolId && options.cacheKey) {
      const cached = await cacheGet<T>(options.schoolId, options.cacheKey);
      if (cached) {
        return {data: cached.data, fromCache: true};
      }
    }

    if (isNetworkError && method !== 'GET' && options.schoolId && options.offlineLabel) {
      const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();
      await enqueueOutbox({
        schoolId: options.schoolId,
        endpoint: path,
        method,
        idempotencyKey,
        payload: options.body,
        label: options.offlineLabel,
      });
      return {data: {queuedOffline: true} as unknown as T, queuedOffline: true};
    }

    throw err;
  }
}

export async function flushOutboxQueue(schoolId: string): Promise<{synced: number; conflicts: OutboxItem[]}> {
  const items = await listOutbox(schoolId);
  let synced = 0;
  const conflicts: OutboxItem[] = [];

  for (const item of items) {
    if (item.status === 'conflict') {
      conflicts.push(item);
      continue;
    }
    try {
      const res = await fetch(item.endpoint, {
        method: item.method,
        headers: {
          'Content-Type': 'application/json',
          ...(inMemoryToken ? {Authorization: `Bearer ${inMemoryToken}`} : {}),
          'Idempotency-Key': item.idempotencyKey,
        },
        body: JSON.stringify(item.payload),
      });

      if (res.status === 409) {
        const conflictBody = await res.json().catch(() => ({}));
        const updated: OutboxItem = {...item, status: 'conflict', conflictDetails: conflictBody};
        await updateOutboxItem(updated);
        conflicts.push(updated);
      } else if (res.ok) {
        await removeOutboxItem(item.id);
        synced++;
      }
    } catch {
      // Still offline; stop flushing
      break;
    }
  }

  return {synced, conflicts};
}

export function subscribeSchoolEvents(
  onEvent: (eventName: string, data: Record<string, unknown>) => void,
): () => void {
  const token = inMemoryToken;
  if (!token || typeof window === 'undefined') {
    return () => {};
  }

  const controller = new AbortController();
  let stopped = false;

  const connect = async () => {
    try {
      const res = await fetch('/api/realtime/stream', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) return;

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const {value, done} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          if (!chunk.trim() || chunk.startsWith(':')) continue;
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice('event:'.length).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice('data:'.length).trim());
            }
          }
          if (dataLines.length > 0) {
            try {
              const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
              onEvent(eventName, parsed);
            } catch {
              // Ignore malformed SSE payload
            }
          }
        }
      }
    } catch {
      // Aborted or offline; silent exit
    }
  };

  void connect();

  return () => {
    stopped = true;
    controller.abort();
  };
}

