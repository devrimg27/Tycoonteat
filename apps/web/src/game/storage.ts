/**
 * The local save of the pre-server client (IndexedDB). The server owns the game now; a device that
 * still has a local save imports it once (see boot() in GameContext) and then clears it.
 */

export interface StoredSave {
  /** saveGame() output. */
  json: string;
  /** Real wall-clock time (ms since epoch) when the save was written. */
  savedAtRealMs: number;
}

export interface SaveStorage {
  load(): Promise<StoredSave | null>;
  save(save: StoredSave): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'tycoon';
const STORE = 'saves';
const KEY = 'current';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

/** Opens (and on first use creates) the save database. */
export function openSaveDb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const open = factory.open(DB_NAME, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore(STORE);
  };
  return request(open);
}

/** Save storage backed by IndexedDB. */
export function indexedDbStorage(factory: IDBFactory = indexedDB): SaveStorage {
  const dbPromise = openSaveDb(factory);
  async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    const db = await dbPromise;
    return db.transaction(STORE, mode).objectStore(STORE);
  }
  return {
    async load() {
      const value = (await request((await store('readonly')).get(KEY))) as StoredSave | undefined;
      return value ?? null;
    },
    async save(save) {
      await request((await store('readwrite')).put(save, KEY));
    },
    async clear() {
      await request((await store('readwrite')).delete(KEY));
    },
  };
}
