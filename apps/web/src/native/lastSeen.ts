/**
 * The game as the player last saw it before the app went to the background, kept on the device so
 * the "sen yokken" summary also works when the system closed the app in the background.
 */
import { openSaveDb } from '../game/storage';

export interface LastSeen {
  accountId: string;
  /** saveGame() output. */
  json: string;
}

export interface LastSeenStore {
  load(): Promise<LastSeen | null>;
  save(seen: LastSeen): Promise<void>;
  clear(): Promise<void>;
}

const STORE = 'saves';
const KEY = 'lastSeen';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

/** Kept in the app's IndexedDB database, next to the pre-server save. */
export function indexedDbLastSeen(factory: IDBFactory = indexedDB): LastSeenStore {
  let db: Promise<IDBDatabase> | null = null;
  const store = async (mode: IDBTransactionMode) => {
    db ??= openSaveDb(factory);
    return (await db).transaction(STORE, mode).objectStore(STORE);
  };
  return {
    async load() {
      return ((await request((await store('readonly')).get(KEY))) as LastSeen | undefined) ?? null;
    },
    async save(seen) {
      await request((await store('readwrite')).put(seen, KEY));
    },
    async clear() {
      await request((await store('readwrite')).delete(KEY));
    },
  };
}
