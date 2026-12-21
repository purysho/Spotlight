import { defaultAppSettings } from '../domain/backup';
import type { AppSettings, BackupFile, ClassRoom, HistoryRecord, Session } from '../domain/types';

export const DB_NAME = 'spotlight';
export const DB_VERSION = 1;
const STORES = ['classes', 'kv', 'history'] as const;

type StoreName = (typeof STORES)[number];

export class SessionConflictError extends Error {
  readonly existingRevision: number | null;
  readonly existingSessionId: string | null;
  constructor(message: string, existingRevision: number | null = null, existingSessionId: string | null = null) {
    super(message);
    this.name = 'SessionConflictError';
    this.existingRevision = existingRevision;
    this.existingSessionId = existingSessionId;
  }
}

export interface LibrarySnapshot {
  classes: ClassRoom[];
  activeSession: Session | null;
  history: HistoryRecord[];
  settings: AppSettings;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB transaction aborted', 'AbortError'));
  });
}

async function abortQuietly(tx: IDBTransaction): Promise<void> {
  try {
    tx.abort();
  } catch {
    // The transaction may already have completed or aborted.
  }
  try {
    await transactionDone(tx);
  } catch {
    // Expected AbortError.
  }
}

export function openSpotlightDb(name = DB_NAME): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('classes')) db.createObjectStore('classes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('history')) db.createObjectStore('history', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open local storage'));
    request.onblocked = () => reject(new Error('Local storage is blocked by another open Spotlight tab'));
  });
}

function ensureSettings(value: unknown): AppSettings {
  if (value && typeof value === 'object') {
    const raw = value as Partial<AppSettings>;
    const base = defaultAppSettings();
    return {
      locale: raw.locale === 'zh-Hans' ? 'zh-Hans' : 'en-GB',
      theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
      historyOptIn: raw.historyOptIn === true,
      historyLimit: [10, 25, 50, 100, 250].includes(Number(raw.historyLimit)) ? Number(raw.historyLimit) : base.historyLimit,
      complexMode: raw.complexMode === true,
    };
  }
  return defaultAppSettings();
}

/**
 * IndexedDB repository. Active-session writes compare the revision inside the
 * same readwrite transaction, so two tabs can never double-count via the same
 * stale state. Data stays on this device; Spotlight does not claim that local
 * device storage is encrypted.
 */
export class SpotlightRepository {
  private readonly db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(name?: string): Promise<SpotlightRepository> {
    return new SpotlightRepository(await openSpotlightDb(name));
  }

  close(): void {
    this.db.close();
  }

  async loadLibrary(): Promise<LibrarySnapshot> {
    const tx = this.db.transaction(STORES, 'readonly');
    const classesReq = tx.objectStore('classes').getAll();
    const kvReq = tx.objectStore('kv').getAll();
    const historyReq = tx.objectStore('history').getAll();
    const [classesRaw, kvRaw, historyRaw] = await Promise.all([
      requestToPromise(classesReq),
      requestToPromise(kvReq),
      requestToPromise(historyReq),
    ]);
    await transactionDone(tx);
    const classes = (classesRaw as ClassRoom[]).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const kv = new Map((kvRaw as Array<{ key: string; value: unknown }>).map((entry) => [entry.key, entry.value]));
    const history = (historyRaw as HistoryRecord[]).slice().sort((a, b) => b.endedAt.localeCompare(a.endedAt));
    return {
      classes,
      activeSession: (kv.get('activeSession') as Session | undefined) ?? null,
      history,
      settings: ensureSettings(kv.get('settings')),
    };
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const tx = this.db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put({ key: 'settings', value: settings });
    await transactionDone(tx);
  }

  async saveClass(cls: ClassRoom): Promise<void> {
    const tx = this.db.transaction('classes', 'readwrite');
    tx.objectStore('classes').put(cls);
    await transactionDone(tx);
  }

  /** Cascades a class deletion to active session and all private history. */
  async deleteClassCascade(classId: string): Promise<void> {
    const tx = this.db.transaction(['classes', 'kv', 'history'], 'readwrite');
    try {
      const kv = tx.objectStore('kv');
      const active = (await requestToPromise(kv.get('activeSession'))) as { key: string; value: Session } | undefined;
      if (active?.value?.classId === classId) kv.delete('activeSession');
      tx.objectStore('classes').delete(classId);
      const historyStore = tx.objectStore('history');
      const allHistory = (await requestToPromise(historyStore.getAll())) as HistoryRecord[];
      for (const record of allHistory) {
        if (record.classId === classId) historyStore.delete(record.id);
      }
      await transactionDone(tx);
    } catch (error) {
      await abortQuietly(tx);
      throw error;
    }
  }

  /**
   * Persist the active session. For an update, baseRevision must equal the
   * revision currently stored, and the session ID must match. For a new
   * session baseRevision is 0 and no other active session may exist.
   */
  async saveSession(next: Session, baseRevision: number): Promise<void> {
    const tx = this.db.transaction('kv', 'readwrite');
    try {
      const kv = tx.objectStore('kv');
      const existing = (await requestToPromise(kv.get('activeSession'))) as { key: string; value: Session } | undefined;
      const stored = existing?.value ?? null;
      if (baseRevision === 0) {
        if (stored && stored.status === 'active') {
          throw new SessionConflictError('Another session is already active in local storage', stored.revision, stored.id);
        }
      } else if (!stored) {
        throw new SessionConflictError('The active session was removed in another tab', null, null);
      } else if (stored.id !== next.id) {
        throw new SessionConflictError('A different session is active in local storage', stored.revision, stored.id);
      } else if (stored.revision !== baseRevision) {
        throw new SessionConflictError('The session changed in another tab', stored.revision, stored.id);
      }
      kv.put({ key: 'activeSession', value: next });
      await transactionDone(tx);
    } catch (error) {
      await abortQuietly(tx);
      throw error;
    }
  }

  /** Replace the active session during an explicit backup import. */
  async putSessionDirect(session: Session | null): Promise<void> {
    const tx = this.db.transaction('kv', 'readwrite');
    const kv = tx.objectStore('kv');
    if (session) kv.put({ key: 'activeSession', value: session });
    else kv.delete('activeSession');
    await transactionDone(tx);
  }

  /** Atomically add an optional history record and clear the matching active session. */
  async finalizeSession(sessionId: string, record: HistoryRecord | null): Promise<void> {
    const tx = this.db.transaction(['kv', 'history'], 'readwrite');
    try {
      const kv = tx.objectStore('kv');
      const existing = (await requestToPromise(kv.get('activeSession'))) as { key: string; value: Session } | undefined;
      if (!existing || existing.value.id !== sessionId) {
        throw new SessionConflictError('The active session changed before it could be ended', existing?.value.revision ?? null, existing?.value.id ?? null);
      }
      if (record) tx.objectStore('history').put(record);
      kv.delete('activeSession');
      await transactionDone(tx);
    } catch (error) {
      await abortQuietly(tx);
      throw error;
    }
  }

  async pruneHistory(limit: number): Promise<HistoryRecord[]> {
    const tx = this.db.transaction('history', 'readwrite');
    const store = tx.objectStore('history');
    const all = (await requestToPromise(store.getAll())) as HistoryRecord[];
    all.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
    const removed = all.slice(Math.max(0, limit));
    for (const record of removed) store.delete(record.id);
    await transactionDone(tx);
    return all.slice(0, Math.max(0, limit));
  }

  async clearHistory(): Promise<void> {
    const tx = this.db.transaction('history', 'readwrite');
    tx.objectStore('history').clear();
    await transactionDone(tx);
  }

  async replaceAll(backup: BackupFile): Promise<void> {
    const tx = this.db.transaction(STORES, 'readwrite');
    try {
      tx.objectStore('classes').clear();
      tx.objectStore('history').clear();
      const kv = tx.objectStore('kv');
      kv.clear();
      for (const cls of backup.classes) tx.objectStore('classes').put(cls);
      for (const record of backup.history) tx.objectStore('history').put(record);
      kv.put({ key: 'settings', value: backup.settings });
      if (backup.activeSession) kv.put({ key: 'activeSession', value: backup.activeSession });
      await transactionDone(tx);
    } catch (error) {
      await abortQuietly(tx);
      throw error;
    }
  }

  async mergeClasses(classes: ClassRoom[], history: HistoryRecord[]): Promise<void> {
    const tx = this.db.transaction(['classes', 'history'], 'readwrite');
    for (const cls of classes) tx.objectStore('classes').put(cls);
    for (const record of history) tx.objectStore('history').put(record);
    await transactionDone(tx);
  }

  /** Explicit user-requested reset of every local Spotlight record. */
  async resetAll(): Promise<void> {
    const tx = this.db.transaction(STORES, 'readwrite');
    for (const name of STORES) tx.objectStore(name).clear();
    await transactionDone(tx);
  }
}

export function describeStorageError(error: unknown): string {
  if (error instanceof DOMException) return `${error.name}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}
