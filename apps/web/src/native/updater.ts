/**
 * Over-the-air updates of the phone app. The owner's server offers a signed description of the
 * newest web part (scripts/update.ts makes it); the app downloads it in the background and starts
 * with it the next time it is opened, or at once when the server no longer understands this one.
 *
 * What keeps a bad update out: the description must carry the owner's signature, the bundle must
 * match the description's checksum (the native plugin refuses it otherwise), it must be newer than
 * what runs, and one that does not start is undone by the plugin and not taken again.
 */

/** The native part, from @capgo/capacitor-updater (capacitor.ts) or a test. */
export interface UpdatePlugin {
  /** What runs now: a downloaded bundle's version, or null for the one inside the store app. */
  current(): Promise<string | null>;
  /** The ids of the bundles on the device. */
  ids(): Promise<string[]>;
  /** Downloads and unpacks a bundle, refusing it when the checksum differs; returns its id. */
  download(url: string, version: string, sha256: string): Promise<string>;
  /** Restarts the web part with this bundle. */
  start(id: string): Promise<void>;
  /** The running bundle works: it need not be undone. */
  confirm(): Promise<void>;
  /** Download progress in percent. */
  onProgress(listener: (percent: number) => void): void;
  /** The store build (versionCode) of the installed app. */
  build(): Promise<number>;
}

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'downloading'; percent: number }
  /** Downloaded: starts with the next opening, or with apply(). */
  | { kind: 'ready' }
  /** Only the store has it: the native part changed. */
  | { kind: 'store' }
  /** Could not be downloaded or did not start. */
  | { kind: 'failed' };

export interface Updater {
  /** Before the first screen: starts a downloaded update. Returns when this version should run. */
  launch(): Promise<void>;
  /** The screen is up: keep this version. */
  confirm(): void;
  /** Looks for an update and downloads it. */
  check(): Promise<UpdateState>;
  /** Starts the downloaded update now. */
  apply(): Promise<void>;
  /** Takes an update again that did not work before (the player asked). */
  retry(): Promise<UpdateState>;
  state(): UpdateState;
  subscribe(listener: () => void): () => void;
}

interface Manifest {
  version: number;
  file: string;
  sha256: string;
  size: number;
  minBuild: number;
}

function bytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Where the bundles are for an API address: https://host/api → https://host/app/. */
export function updateBase(api: string): string {
  return new URL('/app/', api).href;
}

/** Reads a signed description; null when the signature or a field is not right. */
export async function readManifest(raw: unknown, publicKey: string): Promise<Manifest | null> {
  const { payload, signature } = (raw ?? {}) as { payload?: unknown; signature?: unknown };
  if (typeof payload !== 'string' || typeof signature !== 'string') return null;
  try {
    const algorithm = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('spki', bytes(publicKey), algorithm, false, [
      'verify',
    ]);
    const text = new TextEncoder().encode(payload);
    if (!(await crypto.subtle.verify(algorithm, key, bytes(signature), text))) return null;
    const m = JSON.parse(payload) as Manifest;
    const whole = [m.version, m.size, m.minBuild].every((n) => Number.isSafeInteger(n) && n >= 0);
    return whole && /^[\w.-]+\.zip$/.test(m.file) && /^[0-9a-f]{64}$/.test(m.sha256) ? m : null;
  } catch {
    return null;
  }
}

const READY = 'update.ready';
const TRYING = 'update.trying';
const FAILED = 'update.failed';

/** An update that did not start this many times is left alone. */
export const MAX_TRIES = 2;
/** If the restart into an update does not happen, the old version goes on after this long. */
export const RESTART_MS = 6_000;

export interface UpdaterDeps {
  plugin: UpdatePlugin;
  /** Where update.json and the bundles are, with a trailing slash. */
  baseUrl: string;
  publicKey: string;
  /** The version of the web part inside the store app. */
  builtIn: number;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export function createUpdater({
  plugin,
  baseUrl,
  publicKey,
  builtIn,
  storage,
  fetchFn = (...a) => fetch(...a),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: UpdaterDeps): Updater {
  let state: UpdateState = { kind: 'idle' };
  const listeners = new Set<() => void>();
  let checking: Promise<UpdateState> | null = null;

  function become(next: UpdateState): UpdateState {
    state = next;
    for (const listener of listeners) listener();
    return next;
  }

  function read<T>(key: string): T | null {
    try {
      return JSON.parse(storage.getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }
  const write = (key: string, value: unknown) => storage.setItem(key, JSON.stringify(value));

  const running = async () => Number((await plugin.current()) ?? builtIn);
  const readReady = () => read<{ id: string; version: number }>(READY);
  const tries = (version: number) => {
    const failed = read<{ version: number; count: number }>(FAILED);
    return failed?.version === version ? failed.count : 0;
  };

  /** The downloaded update, if it is still there, newer than what runs and not known to fail. */
  async function usable(): Promise<{ id: string; version: number } | null> {
    const ready = readReady();
    if (ready === null) return null;
    if (
      ready.version > (await running()) &&
      tries(ready.version) < MAX_TRIES &&
      (await plugin.ids()).includes(ready.id)
    ) {
      return ready;
    }
    storage.removeItem(READY);
    return null;
  }

  function noteFailure(version: number): void {
    write(FAILED, { version, count: tries(version) + 1 });
    storage.removeItem(TRYING);
  }

  /** The page is replaced while this waits; it only returns when that did not happen. */
  async function restart(ready: { id: string; version: number }): Promise<void> {
    write(TRYING, ready.version);
    try {
      await Promise.all([plugin.start(ready.id), sleep(RESTART_MS)]);
    } catch {
      // Refused by the plugin: no use in waiting.
    }
    noteFailure(ready.version);
  }

  async function look(): Promise<UpdateState> {
    const res = await fetchFn(`${baseUrl}update.json`, { cache: 'no-store' });
    // No update has been made yet.
    if (res.status === 404) return become({ kind: 'idle' });
    if (!res.ok) throw new Error(`update.json: ${res.status}`);
    const manifest = await readManifest(await res.json(), publicKey);
    if (manifest === null) throw new Error('update.json: not signed by the owner');
    if (manifest.version <= (await running())) return become({ kind: 'idle' });
    if (manifest.minBuild > (await plugin.build())) return become({ kind: 'store' });
    if (tries(manifest.version) >= MAX_TRIES) return become({ kind: 'failed' });
    if ((await usable())?.version === manifest.version) return become({ kind: 'ready' });
    become({ kind: 'downloading', percent: 0 });
    const id = await plugin.download(
      `${baseUrl}${manifest.file}`,
      String(manifest.version),
      manifest.sha256,
    );
    write(READY, { id, version: manifest.version });
    return become({ kind: 'ready' });
  }

  plugin.onProgress((percent) => {
    if (state.kind === 'downloading') become({ kind: 'downloading', percent });
  });

  const updater: Updater = {
    async launch() {
      try {
        const trying = read<number>(TRYING);
        if (trying !== null && trying !== (await running())) {
          // The last start of this update did not hold: the plugin went back to this version.
          noteFailure(trying);
        }
        const ready = await usable();
        if (ready !== null) await restart(ready);
      } catch {
        // Updating never keeps the player from the version that is there.
      }
    },
    confirm() {
      storage.removeItem(TRYING);
      void plugin.confirm().catch(() => undefined);
    },
    check() {
      checking ??= look()
        .catch(() => become({ kind: 'failed' }))
        .finally(() => {
          checking = null;
        });
      return checking;
    },
    async apply() {
      const ready = await usable().catch(() => null);
      if (ready !== null) await restart(ready);
      become({ kind: 'failed' });
    },
    retry() {
      storage.removeItem(FAILED);
      return updater.check();
    },
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return updater;
}
