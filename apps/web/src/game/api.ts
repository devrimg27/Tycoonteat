/**
 * The game server's HTTP API, as the client sees it. The server owns the game: the client sends
 * intents and shows the state it gets back.
 */
import type { MarketAsset, StockSymbol, TenderKind } from '@tycoon/economy';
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

/** A filled market order, as the server reports it. */
export interface Fill {
  asset: MarketAsset;
  quantity: bigint;
  total: bigint;
  avgPrice: bigint;
  priceBefore: bigint;
  newPrice: bigint;
  impactBp: number;
}

/** Which game of the account: the main game or this week's challenge. */
export type Slot = 'main' | 'challenge';

/** A filled stock order. */
export interface StockFill {
  symbol: StockSymbol;
  quantity: bigint;
  total: bigint;
  avgPrice: bigint;
  priceBefore: bigint;
  newPrice: bigint;
  impactBp: number;
  /** The buyer now controls the company (or the seller lost control). */
  control: boolean;
}

export interface RichEntry {
  rank: number;
  name: string;
  kind: 'player' | 'rival';
  you: boolean;
  netWorth: bigint;
  netWorthUsdCents: bigint;
}

/** "Türkiye'nin En Zenginleri": players and rival holdings, ranked by the server. */
export interface RichList {
  entries: RichEntry[];
  /** The viewer's own entry when it is below the list. */
  you: RichEntry | null;
  kurusPerUsd: bigint;
}

export interface StockHolder {
  kind: 'player' | 'rival';
  id: string | null;
  name: string;
  shares: bigint;
  you: boolean;
}

export interface StockView {
  symbol: StockSymbol;
  price: bigint;
  fair: bigint;
  book: bigint;
  lastMoveBp: number;
  payoutBp: number;
  lastProfit: bigint;
  quarterEndsAtMs: number;
  freeFloat: bigint;
  depth: bigint;
  controller: { name: string; you: boolean } | null;
  holders: StockHolder[];
  history: [number, bigint][];
}

export interface StockBoard {
  atMs: number;
  companies: StockView[];
}

export interface TenderView {
  id: number;
  kind: TenderKind;
  districtId: string;
  m2: number;
  durationDays: number;
  estimate: bigint;
  ceiling: bigint;
  floor: bigint;
  opensAtMs: number;
  closesAtMs: number;
  status: 'open' | 'awarded' | 'void';
  bidders: number;
  yourBid: bigint | null;
  winner: { name: string; you: boolean; rival: boolean } | null;
  winningBid: bigint | null;
}

export interface TenderBoard {
  atMs: number;
  minReputationBp: number;
  intervalMs: number;
  tenders: TenderView[];
}

export interface ChallengeEntry {
  rank: number;
  name: string;
  you: boolean;
  score: bigint;
  finished: boolean;
}

/** This week's challenge: its rules and its leaderboard. */
export interface ChallengeBoard {
  /** Server time of the answer (real ms). */
  atMs: number;
  week: string;
  cash: bigint;
  days: number;
  districtId: string;
  entries: ChallengeEntry[];
  you: ChallengeEntry | null;
  /** When the viewer's own challenge game ends (real ms), or null if not joined. */
  yourEndsAtRealMs: number | null;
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
    /** For MARKET_CAP: the largest order (lots) the market would take now. */
    readonly maxQuantity: bigint | null = null,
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
  getGame(token: string, slot?: Slot): Promise<Snapshot>;
  act(token: string, version: number, intent: Intent, key: string, slot?: Slot): Promise<Snapshot>;
  importSave(token: string, save: string, savedAtRealMs: number, key: string): Promise<Snapshot>;
  /** A market order of `quantity` lots (negative sells) on the shared market. */
  trade(
    token: string,
    version: number,
    asset: MarketAsset,
    quantity: bigint,
    key: string,
  ): Promise<Snapshot & { fill: Fill | null }>;
  richList(token: string | null): Promise<RichList>;
  stocks(token: string | null): Promise<StockBoard>;
  /** A stock order of `quantity` shares (negative sells), against the main game. */
  stockTrade(
    token: string,
    version: number,
    symbol: StockSymbol,
    quantity: bigint,
    key: string,
  ): Promise<Snapshot & { fill: StockFill | null }>;
  /** The controlling shareholder sets the dividend payout (whole percent, in bp). */
  setPayout(token: string, symbol: StockSymbol, payoutBp: number): Promise<void>;
  tenders(token: string | null): Promise<TenderBoard>;
  /** A sealed bid on an open tender. */
  bid(token: string, tenderId: number, amount: bigint): Promise<void>;
  challenge(token: string | null): Promise<ChallengeBoard>;
  /** Joins this week's challenge (or returns the game already joined). */
  joinChallenge(token: string): Promise<Snapshot>;
}

type Raw = Record<string, unknown>;

const big = (v: unknown): bigint => BigInt(v as string);
const bigOrNull = (v: unknown): bigint | null => (v === null ? null : big(v));

function parseRichEntry(raw: unknown): RichEntry {
  const r = raw as Raw;
  return {
    rank: r['rank'] as number,
    name: r['name'] as string,
    kind: r['kind'] as RichEntry['kind'],
    you: r['you'] as boolean,
    netWorth: big(r['netWorth']),
    netWorthUsdCents: big(r['netWorthUsdCents']),
  };
}

export function parseRichList(raw: unknown): RichList {
  const r = raw as Raw;
  return {
    entries: (r['entries'] as unknown[]).map(parseRichEntry),
    you: r['you'] === null ? null : parseRichEntry(r['you']),
    kurusPerUsd: big(r['kurusPerUsd']),
  };
}

export function parseStockBoard(raw: unknown): StockBoard {
  const r = raw as Raw;
  return {
    atMs: r['atMs'] as number,
    companies: (r['companies'] as Raw[]).map((c) => ({
      symbol: c['symbol'] as StockSymbol,
      price: big(c['price']),
      fair: big(c['fair']),
      book: big(c['book']),
      lastMoveBp: c['lastMoveBp'] as number,
      payoutBp: c['payoutBp'] as number,
      lastProfit: big(c['lastProfit']),
      quarterEndsAtMs: c['quarterEndsAtMs'] as number,
      freeFloat: big(c['freeFloat']),
      depth: big(c['depth']),
      controller: c['controller'] as StockView['controller'],
      holders: (c['holders'] as Raw[]).map((h) => ({
        kind: h['kind'] as StockHolder['kind'],
        id: h['id'] as string | null,
        name: h['name'] as string,
        shares: big(h['shares']),
        you: h['you'] as boolean,
      })),
      history: (c['history'] as [number, string][]).map(([t, p]) => [t, BigInt(p)]),
    })),
  };
}

export function parseTenderBoard(raw: unknown): TenderBoard {
  const r = raw as Raw;
  return {
    atMs: r['atMs'] as number,
    minReputationBp: r['minReputationBp'] as number,
    intervalMs: r['intervalMs'] as number,
    tenders: (r['tenders'] as Raw[]).map((t) => ({
      id: t['id'] as number,
      kind: t['kind'] as TenderKind,
      districtId: t['districtId'] as string,
      m2: t['m2'] as number,
      durationDays: t['durationDays'] as number,
      estimate: big(t['estimate']),
      ceiling: big(t['ceiling']),
      floor: big(t['floor']),
      opensAtMs: t['opensAtMs'] as number,
      closesAtMs: t['closesAtMs'] as number,
      status: t['status'] as TenderView['status'],
      bidders: t['bidders'] as number,
      yourBid: bigOrNull(t['yourBid']),
      winner: t['winner'] as TenderView['winner'],
      winningBid: bigOrNull(t['winningBid']),
    })),
  };
}

function parseChallengeEntry(raw: unknown): ChallengeEntry {
  const e = raw as Raw;
  return {
    rank: e['rank'] as number,
    name: e['name'] as string,
    you: e['you'] as boolean,
    score: big(e['score']),
    finished: e['finished'] as boolean,
  };
}

export function parseChallengeBoard(raw: unknown): ChallengeBoard {
  const r = raw as Raw;
  return {
    atMs: r['atMs'] as number,
    week: r['week'] as string,
    cash: big(r['cash']),
    days: r['days'] as number,
    districtId: r['districtId'] as string,
    entries: (r['entries'] as unknown[]).map(parseChallengeEntry),
    you: r['you'] === null ? null : parseChallengeEntry(r['you']),
    yourEndsAtRealMs: r['yourEndsAtRealMs'] as number | null,
  };
}

/** Reads the fill of a stock order answer. */
export function parseStockFill(raw: unknown): StockFill | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const f = raw as Raw;
  return {
    symbol: f['symbol'] as StockSymbol,
    quantity: big(f['quantity']),
    total: big(f['total']),
    avgPrice: big(f['avgPrice']),
    priceBefore: big(f['priceBefore']),
    newPrice: big(f['newPrice']),
    impactBp: f['impactBp'] as number,
    control: f['control'] as boolean,
  };
}

/** Reads the fill of an order answer (bigints travel as decimal strings). */
export function parseFill(raw: unknown): Fill | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const f = raw as Record<string, string | number>;
  return {
    asset: f['asset'] as MarketAsset,
    quantity: BigInt(f['quantity'] as string),
    total: BigInt(f['total'] as string),
    avgPrice: BigInt(f['avgPrice'] as string),
    priceBefore: BigInt(f['priceBefore'] as string),
    newPrice: BigInt(f['newPrice'] as string),
    impactBp: f['impactBp'] as number,
  };
}

/** Parses a game answer: the state is embedded as a save (bigints tagged). */
export function parseSnapshot(body: string): Snapshot & { error?: string } {
  const parsed = JSON.parse(body, decodeBigints) as Snapshot & { error?: string; state: unknown };
  return { ...parsed, state: restoreGame(parsed.state) };
}

function slotQuery(slot: Slot): string {
  return slot === 'main' ? '' : `?slot=${slot}`;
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
    let maxQuantity: bigint | null = null;
    try {
      const parsed = JSON.parse(text, decodeBigints) as {
        error?: unknown;
        state?: unknown;
        maxQuantity?: unknown;
      };
      if (typeof parsed.error === 'string') code = parsed.error;
      if (parsed.state !== undefined) snapshot = parseSnapshot(text);
      if (typeof parsed.maxQuantity === 'string') maxQuantity = BigInt(parsed.maxQuantity);
    } catch {
      // Not our JSON (a proxy error page): keep the generic code.
    }
    throw new ApiError(res.status, code, snapshot, maxQuantity);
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
    getGame: (token, slot = 'main') => snapshot(call('GET', `/game${slotQuery(slot)}`, { token })),
    act: (token, version, intent, key, slot = 'main') =>
      snapshot(
        call('POST', `/game/actions${slotQuery(slot)}`, {
          token,
          key,
          body: `{"version":${version},"intent":${encodeIntent(intent)}}`,
        }),
      ),
    trade: async (token, version, asset, quantity, key) => {
      const body = await call('POST', '/market/orders', {
        token,
        key,
        body: JSON.stringify({ version, asset, quantity: quantity.toString() }),
      });
      const parsed = JSON.parse(body) as { fill?: unknown };
      return { ...parseSnapshot(body), fill: parseFill(parsed.fill) };
    },
    importSave: (token, save, savedAtRealMs, key) =>
      snapshot(
        call('POST', '/game/import', { token, key, body: JSON.stringify({ save, savedAtRealMs }) }),
      ),
    richList: async (token) => parseRichList(await json(call('GET', '/richlist', { token }))),
    stocks: async (token) => parseStockBoard(await json(call('GET', '/stocks', { token }))),
    stockTrade: async (token, version, symbol, quantity, key) => {
      const body = await call('POST', '/stocks/orders', {
        token,
        key,
        body: JSON.stringify({ version, symbol, quantity: quantity.toString() }),
      });
      const parsed = JSON.parse(body) as { fill?: unknown };
      return { ...parseSnapshot(body), fill: parseStockFill(parsed.fill) };
    },
    setPayout: async (token, symbol, payoutBp) => {
      await call('POST', '/stocks/payout', { token, body: JSON.stringify({ symbol, payoutBp }) });
    },
    tenders: async (token) => parseTenderBoard(await json(call('GET', '/tenders', { token }))),
    bid: async (token, tenderId, amount) => {
      await call('POST', '/tenders/bids', {
        token,
        body: JSON.stringify({ tenderId, amount: amount.toString() }),
      });
    },
    challenge: async (token) =>
      parseChallengeBoard(await json(call('GET', '/challenge', { token }))),
    joinChallenge: (token) => snapshot(call('POST', '/challenge/join', { token })),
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
