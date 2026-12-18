/**
 * The game server's HTTP API, as the client sees it. The server owns the game: the client sends
 * intents and shows the state it gets back.
 */
import {
  decodeBigints,
  encodeIntent,
  restoreGame,
  type GameState,
  type Intent,
} from '@tycoon/game-core';

/** The game at `serverNowMs` and its version (bumped by every player action). */
export interface Snapshot {
  version: number;
  serverNowMs: number;
  state: GameState;
}

export interface Account {
  accountId: string;
  email: string | null;
  google: boolean;
  guest: boolean;
  importAvailable: boolean;
  /** Set when Google sign-in is configured on the server. */
  googleClientId: string | null;
}

export interface Session {
  token: string;
  account: Account;
}

/** A refused request. 409 and 422 answers carry the current game, so the screen can catch up. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly snapshot: Snapshot | null = null,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export interface GameServer {
  config(): Promise<{ googleClientId: string | null }>;
  guest(companyName: string): Promise<Session>;
  me(token: string): Promise<Account>;
  linkEmail(token: string, email: string, password: string): Promise<Account>;
  loginEmail(email: string, password: string): Promise<Session>;
  google(idToken: string, companyName: string, token: string | null): Promise<Session>;
  logout(token: string): Promise<void>;
  getGame(token: string): Promise<Snapshot>;
  act(token: string, version: number, intent: Intent, key: string): Promise<Snapshot>;
  importSave(token: string, save: string, savedAtRealMs: number, key: string): Promise<Snapshot>;
}

/** Parses a game answer: the state is embedded as a save (bigints tagged). */
export function parseSnapshot(body: string): Snapshot & { error?: string } {
  const parsed = JSON.parse(body, decodeBigints) as Snapshot & { error?: string; state: unknown };
  return { ...parsed, state: restoreGame(parsed.state) };
}

/** The API over fetch, at `base` (the same origin by default: Vite proxies /api in dev). */
export function httpServer(
  base = '/api',
  fetchFn: typeof fetch = (...a) => fetch(...a),
): GameServer {
  async function call(
    method: 'GET' | 'POST',
    path: string,
    options: { token?: string | null; body?: string; key?: string } = {},
  ): Promise<string> {
    const headers: Record<string, string> = {};
    if (options.token) headers['authorization'] = `Bearer ${options.token}`;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.key !== undefined) headers['idempotency-key'] = options.key;
    const res = await fetchFn(`${base}${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: options.body }),
    });
    const text = await res.text();
    if (res.ok) return text;
    let code = 'generic';
    let snapshot: Snapshot | null = null;
    try {
      const parsed = JSON.parse(text, decodeBigints) as { error?: unknown; state?: unknown };
      if (typeof parsed.error === 'string') code = parsed.error;
      if (parsed.state !== undefined) snapshot = parseSnapshot(text);
    } catch {
      // Not our JSON (a proxy error page): keep the generic code.
    }
    throw new ApiError(res.status, code, snapshot);
  }

  const json = async <T>(text: Promise<string>): Promise<T> => JSON.parse(await text) as T;
  const snapshot = async (text: Promise<string>): Promise<Snapshot> => parseSnapshot(await text);

  return {
    config: () => json(call('GET', '/config')),
    guest: (companyName) =>
      json(call('POST', '/auth/guest', { body: JSON.stringify({ companyName }) })),
    me: (token) => json(call('GET', '/auth/me', { token })),
    linkEmail: (token, email, password) =>
      json(call('POST', '/auth/email/link', { token, body: JSON.stringify({ email, password }) })),
    loginEmail: (email, password) =>
      json(call('POST', '/auth/email/login', { body: JSON.stringify({ email, password }) })),
    google: (idToken, companyName, token) =>
      json(call('POST', '/auth/google', { token, body: JSON.stringify({ idToken, companyName }) })),
    logout: async (token) => {
      await call('POST', '/auth/logout', { token });
    },
    getGame: (token) => snapshot(call('GET', '/game', { token })),
    act: (token, version, intent, key) =>
      snapshot(
        call('POST', '/game/actions', {
          token,
          key,
          body: `{"version":${version},"intent":${encodeIntent(intent)}}`,
        }),
      ),
    importSave: (token, save, savedAtRealMs, key) =>
      snapshot(
        call('POST', '/game/import', { token, key, body: JSON.stringify({ save, savedAtRealMs }) }),
      ),
  };
}

/** Where the session token lives on this device. */
export interface TokenStore {
  get(): string | null;
  set(token: string): void;
  clear(): void;
}

export const TOKEN_KEY = 'tycoon.token';

export function localTokenStore(storage: Storage = localStorage): TokenStore {
  return {
    get: () => storage.getItem(TOKEN_KEY),
    set: (token) => storage.setItem(TOKEN_KEY, token),
    clear: () => storage.removeItem(TOKEN_KEY),
  };
}
