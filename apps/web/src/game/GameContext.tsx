/**
 * Holds the game for the UI. The server owns the game: this provider signs in (a guest account on
 * first visit), imports a pre-server local save once, keeps the state in sync with the server and
 * sends every player action as an intent. It never changes the game state itself.
 */
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AbroadCountry,
  CountryId,
  MarketAsset,
  StockSymbol,
  TransferQuote,
} from '@tycoon/economy';
import type { GameErrorCode, GameState, Intent } from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { ClosedScreen } from '../components/ClosedScreen';
import { StartScreen } from '../components/StartScreen';
import {
  ApiError,
  purchaseSlot,
  type Account,
  type Fill,
  type GameServer,
  type Slot,
  type Snapshot,
  type StockFill,
  type TokenStore,
} from './api';
import { setMoneyCountry } from './money';
import type { SaveStorage } from './storage';
import type { StorePurchase } from '../native/bridge';

/** How often the screen fetches the game from the server while visible (real ms). */
export const SYNC_MS = 5_000;
/** Attempts for one action when the network fails; the idempotency key makes retries safe. */
export const ACTION_ATTEMPTS = 3;
/** localStorage key of the import's idempotency key, so a retried import is not applied twice. */
export const IMPORT_KEY = 'tycoon.importKey';

/** Errors the client shows besides the game's own refusals. */
export type ClientErrorCode =
  | 'VERSION_CONFLICT'
  | 'NETWORK'
  | 'WRONG_LOGIN'
  | 'TOO_MANY_ATTEMPTS'
  | 'TOO_MANY_ACCOUNTS'
  | 'BANNED'
  | 'MAINTENANCE'
  | 'EMAIL_TAKEN'
  | 'BAD_EMAIL'
  | 'WEAK_PASSWORD'
  | 'GOOGLE_TAKEN'
  | 'MARKET_CAP'
  | 'FREE_FLOAT'
  | 'NOT_CONTROLLER'
  | 'NO_TENDER'
  | 'TENDER_CLOSED'
  | 'BID_OUT_OF_RANGE'
  | 'LOW_REPUTATION'
  | 'ALREADY_BID'
  | 'NOT_JOINED'
  | 'MAIN_GAME_ONLY'
  | 'NOT_OPENED'
  | 'PURCHASE_INVALID'
  | 'PURCHASE_PENDING'
  | 'PURCHASE_USED'
  | 'PURCHASE_TAKEN'
  | 'STORE_DISABLED'
  | 'PLATFORM_UNSUPPORTED'
  | 'UNKNOWN_PRODUCT'
  | 'STORE_FAILED'
  | 'AD_FAILED';

export type ErrorCode = GameErrorCode | ClientErrorCode | 'generic';

export interface GameApi {
  state: GameState;
  version: number;
  account: Account;
  /** The game on screen: the main game, this week's challenge or a country abroad. */
  slot: Slot;
  /** The server and this device's token, for the shared boards (rich list, stocks, tenders). */
  server: GameServer;
  token: string;
  /** Plays another game of the account (joining this week's challenge on first use). */
  switchSlot: (slot: Slot) => Promise<ErrorCode | null>;
  /**
   * Sends a player action to the server. Resolves to the new state, or to null when the action
   * was refused (the reason is in `error` and the screen shows the server's current game).
   */
  act: (intent: Intent) => Promise<GameState | null>;
  /** Sends a market order (lots; negative sells). The fill comes from the shared market. */
  trade: (asset: MarketAsset, quantity: bigint) => Promise<TradeOutcome>;
  /** Sends a stock order (shares; negative sells). Main game only. */
  stockTrade: (symbol: StockSymbol, quantity: bigint) => Promise<StockTradeOutcome>;
  /** Opens a country with in-game money, from the main game. */
  openCountry: (country: AbroadCountry) => Promise<ErrorCode | null>;
  /** Sends money (in this country's books) from the country on screen to another one. */
  transfer: (to: CountryId, amount: bigint) => Promise<TransferOutcome>;
  /**
   * Sends a store purchase to the server, which checks it with the store and grants it to the
   * main game (a province abroad to its country's game). Resolves to an error code or null (granted, or granted before).
   */
  redeem: (purchase: StorePurchase) => Promise<ErrorCode | null>;
  /**
   * Fetches the game from the server now (e.g. when the app comes back to the foreground) and
   * resolves to the game on screen afterwards.
   */
  refresh: () => Promise<GameState>;
  /** Last error, if any (cleared on the next successful action). */
  error: ErrorCode | null;
  dismissError: () => void;
  /** Links an email and password to this account. Resolves to an error code or null. */
  linkEmail: (email: string, password: string) => Promise<ErrorCode | null>;
  /** Signs in to another account (this device then plays that account's game). */
  loginEmail: (email: string, password: string) => Promise<ErrorCode | null>;
  /** Google sign-in with an ID token: links to this account, or signs in to the linked one. */
  signInWithGoogle: (idToken: string) => Promise<ErrorCode | null>;
  /** Signs out; the device starts over with a new guest account. */
  signOut: () => Promise<void>;
}

export type TradeOutcome =
  | { ok: true; fill: Fill | null }
  | { ok: false; /** For MARKET_CAP: the most the market takes now. */ maxQuantity: bigint | null };

export type TransferOutcome = { ok: true; quote: TransferQuote | null } | { ok: false };

export type StockTradeOutcome =
  { ok: true; fill: StockFill | null } | { ok: false; maxQuantity: bigint | null };

const GameContext = createContext<GameApi | null>(null);

export interface GameProviderProps {
  server: GameServer;
  tokens: TokenStore;
  /** The pre-server local save, imported once. */
  localSave: SaveStorage;
  children: ReactNode;
  /** Storage for the import key; injectable for tests. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  newKey?: () => string;
  syncMs?: number;
  /** Waits between action retries; injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Ask a brand-new player for a company name and start province before the first game. */
  askStart?: boolean;
}

interface Loaded {
  token: string;
  account: Account;
  snapshot: Snapshot;
  slot: Slot;
}

const CLOSED = ['BANNED', 'MAINTENANCE', 'UPDATE_REQUIRED', 'SERVER_OLD'] as const;

/**
 * Why nobody (maintenance), this account (banned) or this version of the app (older than the
 * server, or newer than it) may play now.
 */
export interface Closed {
  kind: (typeof CLOSED)[number];
  reason: string;
  /** Real ms; null: for good, or not known. */
  untilMs: number | null;
}

function closedBy(e: unknown): Closed | null {
  if (!(e instanceof ApiError)) return null;
  const kind = CLOSED.find((k) => k === e.code);
  if (kind === undefined) return null;
  return { kind, reason: e.notice?.reason ?? '', untilMs: e.notice?.untilMs ?? null };
}

function codeOf(e: unknown): ErrorCode {
  if (e instanceof ApiError) return e.code as ErrorCode;
  return 'NETWORK';
}

/** Module-level so the default is the same function on every render (it is an effect dependency). */
const randomKey = () => crypto.randomUUID();

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What a new player picks before their first game: the company's name and start province. */
export interface StartChoice {
  companyName: string;
  provinceId: string;
}

/**
 * Signs in (reusing this device's token, or as a new guest), then imports the local save if the
 * account still allows it. A brand-new player (no token, no local save) is asked where to start
 * when `chooseStart` is given.
 */
export async function boot(
  server: GameServer,
  tokens: TokenStore,
  localSave: SaveStorage,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  newKey: () => string,
  chooseStart?: () => Promise<StartChoice>,
): Promise<Loaded> {
  let token = tokens.get();
  let snapshot: Snapshot | null = null;
  if (token !== null) {
    try {
      snapshot = await server.getGame(token);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e;
      tokens.clear();
      token = null;
    }
  }
  const local = await localSave.load();
  if (token === null) {
    const choice = local === null && chooseStart !== undefined ? await chooseStart() : null;
    token =
      choice === null
        ? (await server.guest(tr.defaultCompanyName)).token
        : (await server.guest(choice.companyName, choice.provinceId)).token;
    tokens.set(token);
  }
  let account = await server.me(token);
  if (local !== null && account.importAvailable) {
    const key = storage.getItem(IMPORT_KEY) ?? newKey();
    storage.setItem(IMPORT_KEY, key);
    snapshot = await server.importSave(token, local.json, local.savedAtRealMs, key);
    await localSave.clear();
    storage.removeItem(IMPORT_KEY);
    account = await server.me(token);
  }
  snapshot ??= await server.getGame(token);
  return { token, account, snapshot, slot: 'main' };
}

export function GameProvider({
  server,
  tokens,
  localSave,
  children,
  storage = localStorage,
  newKey = randomKey,
  syncMs = SYNC_MS,
  sleep = defaultSleep,
  askStart = false,
}: GameProviderProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  /** Set while the start screen waits for the new player's choice. */
  const [picking, setPicking] = useState<((choice: StartChoice) => void) | null>(null);
  const [failed, setFailed] = useState<ErrorCode | null>(null);
  /** The game is closed: a screen says why until the server lets the player in again. */
  const [closed, setClosed] = useState<Closed | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const loadedRef = useRef<Loaded | null>(null);
  /** Actions run one after another, each on the version the previous one produced. */
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const busyRef = useRef(0);

  const show = useCallback((next: Loaded) => {
    setMoneyCountry(next.snapshot.state.country);
    loadedRef.current = next;
    setLoaded(next);
  }, []);

  /**
   * One boot at a time: StrictMode runs effects twice in development, and two boots would create
   * two guest accounts and could import the local save into the wrong one.
   */
  const bootRef = useRef<Promise<Loaded> | null>(null);
  /** The new player's choice, kept so a retry after a network error does not ask again. */
  const choiceRef = useRef<StartChoice | null>(null);
  const start = useCallback((): Promise<Loaded> => {
    const chooseStart = askStart
      ? () =>
          choiceRef.current !== null
            ? Promise.resolve(choiceRef.current)
            : new Promise<StartChoice>((resolve) => {
                setPicking(() => (choice: StartChoice) => {
                  choiceRef.current = choice;
                  setPicking(null);
                  resolve(choice);
                });
              })
      : undefined;
    bootRef.current ??= boot(server, tokens, localSave, storage, newKey, chooseStart).finally(
      () => {
        bootRef.current = null;
      },
    );
    return bootRef.current;
  }, [server, tokens, localSave, storage, newKey, askStart]);

  useEffect(() => {
    let cancelled = false;
    start().then(
      (next) => {
        if (!cancelled) show(next);
      },
      (e: unknown) => {
        if (cancelled) return;
        const by = closedBy(e);
        if (by !== null) setClosed(by);
        else setFailed(codeOf(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [start, show]);

  const restart = useCallback(async () => {
    setFailed(null);
    try {
      show(await start());
      setClosed(null);
    } catch (e) {
      const by = closedBy(e);
      setClosed(by);
      if (by === null) setFailed(codeOf(e));
    }
  }, [start, show]);

  // Closed before the game loaded (once it has, the sync finds out): try again now and then.
  const waiting = closed !== null && loaded === null;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void restart(), 2 * syncMs);
    return () => window.clearInterval(timer);
  }, [waiting, restart, syncMs]);

  const ready = loaded !== null;
  /** The running sync, for refresh(); set while the provider is ready. */
  const syncRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    if (!ready) return;
    const sync = async () => {
      const current = loadedRef.current;
      if (current === null || busyRef.current > 0 || document.visibilityState === 'hidden') return;
      try {
        const snapshot = await server.getGame(current.token, current.slot);
        setClosed(null);
        const latest = loadedRef.current;
        // An action that finished meanwhile carries a newer or equal game: keep it.
        if (
          latest === null ||
          busyRef.current > 0 ||
          latest.slot !== current.slot ||
          snapshot.version < latest.snapshot.version
        ) {
          return;
        }
        if (snapshot.serverNowMs < latest.snapshot.serverNowMs) return;
        const next = { ...latest, snapshot };
        loadedRef.current = next;
        // A transition lets React render the new state in slices, so animations keep their frames.
        startTransition(() => setLoaded(next));
      } catch (e) {
        const by = closedBy(e);
        if (by !== null) setClosed(by);
        // A new week began while the challenge was on screen, or the company started over
        // elsewhere without this branch: back to the main game.
        if (
          e instanceof ApiError &&
          (e.code === 'NOT_JOINED' || e.code === 'NOT_OPENED') &&
          current.slot !== 'main'
        ) {
          try {
            const main = await server.getGame(current.token);
            show({ ...current, slot: 'main', snapshot: main });
          } catch {
            // The next sync tries again.
          }
        }
        // Otherwise offline for a moment: the next sync tries again.
      }
    };
    syncRef.current = sync;
    const timer = window.setInterval(() => void sync(), syncMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void sync();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      syncRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ready, server, syncMs, show]);

  const refresh = useCallback(async (): Promise<GameState> => {
    await syncRef.current?.();
    const current = loadedRef.current;
    if (current === null) throw new Error('refresh before the game loaded');
    return current.snapshot.state;
  }, []);

  /**
   * Runs one server call after the previous one finished, on the version that one produced.
   * Network failures are retried with the same idempotency key; a refusal shows the server's game.
   */
  const send = useCallback(
    <T extends Snapshot>(
      call: (current: Loaded, key: string) => Promise<T>,
      /** The game the answer holds; without it, the one on screen. */
      answers?: Slot,
    ): Promise<{ ok: true; result: T } | { ok: false; error: unknown }> => {
      busyRef.current += 1;
      const run = async (): Promise<{ ok: true; result: T } | { ok: false; error: unknown }> => {
        const key = newKey();
        for (let attempt = 1; ; attempt++) {
          const current = loadedRef.current;
          if (current === null) return { ok: false, error: null };
          try {
            const result = await call(current, key);
            // The answer may be another game's, or the slot changed meanwhile: keep the screen.
            const slot = loadedRef.current?.slot;
            if (slot !== current.slot || (answers !== undefined && answers !== slot)) {
              setError(null);
              return { ok: true, result };
            }
            show({ ...current, snapshot: result });
            setError(null);
            return { ok: true, result };
          } catch (e) {
            if (e instanceof ApiError) {
              if (e.snapshot !== null) show({ ...current, snapshot: e.snapshot });
              const by = closedBy(e);
              if (by !== null) setClosed(by);
              else setError(codeOf(e));
              return { ok: false, error: e };
            }
            if (attempt >= ACTION_ATTEMPTS) {
              setError('NETWORK');
              return { ok: false, error: e };
            }
            await sleep(300 * 2 ** (attempt - 1));
          }
        }
      };
      const result = queueRef.current.then(run, run);
      queueRef.current = result;
      return result.finally(() => {
        busyRef.current -= 1;
      });
    },
    [newKey, sleep, show],
  );

  const act = useCallback(
    async (intent: Intent): Promise<GameState | null> => {
      const outcome = await send((current, key) =>
        server.act(current.token, current.snapshot.version, intent, key, current.slot),
      );
      return outcome.ok ? outcome.result.state : null;
    },
    [server, send],
  );

  const trade = useCallback(
    async (asset: MarketAsset, quantity: bigint): Promise<TradeOutcome> => {
      if (loadedRef.current?.slot !== 'main') {
        setError('MAIN_GAME_ONLY');
        return { ok: false, maxQuantity: null };
      }
      const outcome = await send((current, key) =>
        server.trade(current.token, current.snapshot.version, asset, quantity, key),
      );
      if (outcome.ok) return { ok: true, fill: outcome.result.fill };
      const maxQuantity = outcome.error instanceof ApiError ? outcome.error.maxQuantity : null;
      return { ok: false, maxQuantity };
    },
    [server, send],
  );

  const stockTrade = useCallback(
    async (symbol: StockSymbol, quantity: bigint): Promise<StockTradeOutcome> => {
      if (loadedRef.current?.slot !== 'main') {
        setError('MAIN_GAME_ONLY');
        return { ok: false, maxQuantity: null };
      }
      const outcome = await send((current, key) =>
        server.stockTrade(current.token, current.snapshot.version, symbol, quantity, key),
      );
      if (outcome.ok) return { ok: true, fill: outcome.result.fill };
      const maxQuantity = outcome.error instanceof ApiError ? outcome.error.maxQuantity : null;
      return { ok: false, maxQuantity };
    },
    [server, send],
  );

  const openCountry = useCallback(
    async (country: AbroadCountry): Promise<ErrorCode | null> => {
      if (loadedRef.current?.slot !== 'main') {
        setError('MAIN_GAME_ONLY');
        return 'MAIN_GAME_ONLY';
      }
      const outcome = await send((current, key) =>
        server.openCountry(current.token, current.snapshot.version, country, key),
      );
      return outcome.ok ? null : codeOf(outcome.error);
    },
    [server, send],
  );

  const transfer = useCallback(
    async (to: CountryId, amount: bigint): Promise<TransferOutcome> => {
      const { slot } = loadedRef.current ?? {};
      if (slot === undefined || slot === 'challenge') {
        setError('MAIN_GAME_ONLY');
        return { ok: false };
      }
      const outcome = await send((current, key) =>
        server.transfer(
          current.token,
          current.snapshot.version,
          current.snapshot.state.country,
          to,
          amount,
          key,
        ),
      );
      return outcome.ok ? { ok: true, quote: outcome.result.quote } : { ok: false };
    },
    [server, send],
  );

  const redeem = useCallback(
    async (purchase: StorePurchase): Promise<ErrorCode | null> => {
      if (loadedRef.current?.slot === 'challenge') {
        setError('MAIN_GAME_ONLY');
        return 'MAIN_GAME_ONLY';
      }
      const outcome = await send(
        (current) =>
          server.redeem(
            current.token,
            purchase.platform,
            purchase.productId,
            purchase.token,
            purchase.target,
          ),
        purchaseSlot(purchase.productId, purchase.target),
      );
      return outcome.ok ? null : codeOf(outcome.error);
    },
    [server, send],
  );

  const switchSlot = useCallback(
    async (slot: Slot): Promise<ErrorCode | null> => {
      const current = loadedRef.current;
      if (current === null) return 'generic';
      if (current.slot === slot) return null;
      busyRef.current += 1;
      try {
        const snapshot =
          slot === 'challenge'
            ? await server.joinChallenge(current.token)
            : await server.getGame(current.token, slot);
        show({ ...current, slot, snapshot });
        setError(null);
        return null;
      } catch (e) {
        const code = codeOf(e);
        setError(code);
        return code;
      } finally {
        busyRef.current -= 1;
      }
    },
    [server, show],
  );

  const refreshAccount = useCallback(
    (account: Account) => {
      const current = loadedRef.current;
      if (current !== null) show({ ...current, account });
    },
    [show],
  );

  const switchTo = useCallback(
    async (token: string) => {
      tokens.set(token);
      const snapshot = await server.getGame(token);
      const account = await server.me(token);
      show({ token, account, snapshot, slot: 'main' });
      setError(null);
    },
    [server, tokens, show],
  );

  const linkEmail = useCallback(
    async (email: string, password: string): Promise<ErrorCode | null> => {
      const current = loadedRef.current;
      if (current === null) return 'generic';
      try {
        refreshAccount(await server.linkEmail(current.token, email, password));
        return null;
      } catch (e) {
        return codeOf(e);
      }
    },
    [server, refreshAccount],
  );

  const loginEmail = useCallback(
    async (email: string, password: string): Promise<ErrorCode | null> => {
      try {
        await switchTo((await server.loginEmail(email, password)).token);
        return null;
      } catch (e) {
        return codeOf(e);
      }
    },
    [server, switchTo],
  );

  const signInWithGoogle = useCallback(
    async (idToken: string): Promise<ErrorCode | null> => {
      const current = loadedRef.current;
      try {
        // A guest links Google to the game on this device; a linked account signs in instead.
        const linkTo = current !== null && current.account.guest ? current.token : null;
        const session = await server.google(idToken, tr.defaultCompanyName, linkTo);
        await switchTo(session.token);
        return null;
      } catch (e) {
        return codeOf(e);
      }
    },
    [server, switchTo],
  );

  const signOut = useCallback(async () => {
    const current = loadedRef.current;
    if (current !== null) {
      try {
        await server.logout(current.token);
      } catch {
        // The token is dropped on this device either way.
      }
    }
    tokens.clear();
    loadedRef.current = null;
    setLoaded(null);
    await restart();
  }, [server, tokens, restart]);

  const dismissError = useCallback(() => setError(null), []);

  if (loaded === null) {
    if (closed !== null) return <ClosedScreen closed={closed} />;
    if (picking !== null && failed === null) return <StartScreen onStart={picking} />;
    return failed !== null ? (
      <div className="loading">
        <div className="card offline-card" role="alert">
          <p>{failed === 'TOO_MANY_ACCOUNTS' ? tr.errors.TOO_MANY_ACCOUNTS : tr.offline}</p>
          <button type="button" className="primary" onClick={() => void restart()}>
            {tr.retry}
          </button>
        </div>
      </div>
    ) : (
      <div className="loading">{tr.loading}</div>
    );
  }
  return (
    <GameContext.Provider
      value={{
        state: loaded.snapshot.state,
        refresh,
        version: loaded.snapshot.version,
        account: loaded.account,
        slot: loaded.slot,
        server,
        token: loaded.token,
        switchSlot,
        act,
        trade,
        stockTrade,
        openCountry,
        transfer,
        redeem,
        error,
        dismissError,
        linkEmail,
        loginEmail,
        signInWithGoogle,
        signOut,
      }}
    >
      {children}
      {closed !== null && <ClosedScreen closed={closed} />}
    </GameContext.Provider>
  );
}

/** The game API of the surrounding GameProvider. */
export function useGame(): GameApi {
  const api = useContext(GameContext);
  if (api === null) {
    throw new Error('useGame must be used inside GameProvider');
  }
  return api;
}
