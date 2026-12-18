/**
 * An in-memory stand-in for the game server in jsdom tests. It follows the API contract of
 * apps/server (guest, versions, idempotency, import once) using the same game-core functions; the
 * real server is tested against PostgreSQL in apps/server/test.
 */
import { equilibriumPrices, marketDepth, quoteOrder, type MarketPrices } from '@tycoon/economy';
import {
  GameError,
  applyIntent,
  applyTrade,
  setMarket,
  loadGame,
  newGame,
  passTime,
  type GameState,
  type Intent,
} from '@tycoon/game-core';
import {
  ApiError,
  type Account,
  type GameServer,
  type Snapshot,
  type TokenStore,
} from '../src/game/api';
import type { SaveStorage, StoredSave } from '../src/game/storage';

interface Stored {
  state: GameState;
  version: number;
  savedAt: number;
  importOpen: boolean;
  email: string | null;
  password: string | null;
  keys: Map<string, number>;
}

export interface MemoryServer extends GameServer {
  clock: { now: number };
  /** The shared market of this test server. */
  prices: MarketPrices;
  games: Map<string, Stored>;
  tokens: Map<string, string>;
  calls: string[];
  /** Fails the next `n` calls with a network error. */
  failNext: (n: number) => void;
}

export function memoryServer(seed = 3, nowMs = 1_000): MemoryServer {
  const clock = { now: nowMs };
  const prices = equilibriumPrices();
  const games = new Map<string, Stored>();
  const tokens = new Map<string, string>();
  const calls: string[] = [];
  let failures = 0;
  let next = 0;

  const enter = (name: string) => {
    calls.push(name);
    if (failures > 0) {
      failures -= 1;
      throw new TypeError('Failed to fetch');
    }
  };
  const gameOf = (token: string): [string, Stored] => {
    const id = tokens.get(token);
    if (id === undefined) throw new ApiError(401, 'UNAUTHORIZED');
    return [id, games.get(id)!];
  };
  const snapshot = (g: Stored): Snapshot => ({
    version: g.version,
    serverNowMs: clock.now,
    state: setMarket(passTime(g.state, clock.now - g.savedAt), prices),
  });
  const account = (id: string): Account => {
    const g = games.get(id)!;
    return {
      accountId: id,
      email: g.email,
      google: false,
      guest: g.email === null,
      importAvailable: g.importOpen && g.version === 0,
      googleClientId: null,
    };
  };
  const session = (id: string) => {
    const token = `t${++next}`;
    tokens.set(token, id);
    return { token, account: account(id) };
  };

  return {
    clock,
    prices,
    games,
    tokens,
    calls,
    failNext: (n) => {
      failures = n;
    },
    config: async () => ({ googleClientId: null }),
    guest: async (companyName) => {
      enter('guest');
      const id = `a${++next}`;
      games.set(id, {
        state: newGame({ seed, companyName }),
        version: 0,
        savedAt: clock.now,
        importOpen: true,
        email: null,
        password: null,
        keys: new Map(),
      });
      return session(id);
    },
    me: async (token) => {
      enter('me');
      return account(gameOf(token)[0]);
    },
    linkEmail: async (token, email, password) => {
      enter('linkEmail');
      const [id, g] = gameOf(token);
      if ([...games.values()].some((o) => o.email === email))
        throw new ApiError(409, 'EMAIL_TAKEN');
      g.email = email;
      g.password = password;
      return account(id);
    },
    loginEmail: async (email, password) => {
      enter('loginEmail');
      const found = [...games.entries()].find(
        ([, g]) => g.email === email && g.password === password,
      );
      if (found === undefined) throw new ApiError(401, 'WRONG_LOGIN');
      return session(found[0]);
    },
    google: async () => {
      enter('google');
      throw new ApiError(404, 'GOOGLE_DISABLED');
    },
    logout: async (token) => {
      enter('logout');
      tokens.delete(token);
    },
    getGame: async (token) => {
      enter('getGame');
      return snapshot(gameOf(token)[1]);
    },
    act: async (token, version, intent: Intent, key) => {
      enter('act');
      const [, g] = gameOf(token);
      if (g.keys.has(key)) return snapshot(g);
      if (version !== g.version) throw new ApiError(409, 'VERSION_CONFLICT', snapshot(g));
      const now = passTime(g.state, clock.now - g.savedAt);
      try {
        g.state = applyIntent(now, intent);
      } catch (e) {
        if (e instanceof GameError) {
          throw new ApiError(422, e.code, {
            version: g.version,
            serverNowMs: clock.now,
            state: now,
          });
        }
        throw e;
      }
      g.savedAt = clock.now;
      g.version += 1;
      g.importOpen = false;
      g.keys.set(key, g.version);
      return snapshot(g);
    },
    trade: async (token, version, asset, quantity, key) => {
      enter('trade');
      const [, g] = gameOf(token);
      if (g.keys.has(key)) return { ...snapshot(g), fill: null };
      if (version !== g.version) throw new ApiError(409, 'VERSION_CONFLICT', snapshot(g));
      const now = snapshot(g);
      const quote = quoteOrder(asset, prices[asset], marketDepth(asset, games.size), quantity);
      if (!quote.ok) throw new ApiError(422, quote.reason, now, quote.maxQuantity);
      try {
        g.state = applyTrade(now.state, { asset, quantity, total: quote.total });
      } catch (e) {
        if (e instanceof GameError) throw new ApiError(422, e.code, now);
        throw e;
      }
      const priceBefore = prices[asset];
      prices[asset] = quote.newPrice;
      g.savedAt = clock.now;
      g.version += 1;
      g.keys.set(key, g.version);
      return {
        ...snapshot(g),
        fill: {
          asset,
          quantity,
          total: quote.total,
          avgPrice: quote.avgPrice,
          priceBefore,
          newPrice: quote.newPrice,
          impactBp: quote.impactBp,
        },
      };
    },
    importSave: async (token, save, savedAtRealMs, key) => {
      enter('importSave');
      const [, g] = gameOf(token);
      if (g.keys.has(key)) return snapshot(g);
      if (!g.importOpen || g.version !== 0) throw new ApiError(409, 'IMPORT_CLOSED');
      g.state = passTime(
        loadGame(save),
        Math.max(0, clock.now - Math.min(savedAtRealMs, clock.now)),
      );
      g.savedAt = clock.now;
      g.version = 1;
      g.importOpen = false;
      g.keys.set(key, 1);
      return snapshot(g);
    },
  };
}

/** Plain in-memory Storage for the import key. */
export function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => void values.set(k, v),
    removeItem: (k) => void values.delete(k),
  };
}

export function memoryTokens(initial: string | null = null): TokenStore & { value: string | null } {
  const store = {
    value: initial,
    get: () => store.value,
    set: (t: string) => {
      store.value = t;
    },
    clear: () => {
      store.value = null;
    },
  };
  return store;
}

export function memorySave(initial: StoredSave | null): SaveStorage & { value: StoredSave | null } {
  const store = {
    value: initial,
    load: async () => store.value,
    save: async (s: StoredSave) => {
      store.value = s;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}
