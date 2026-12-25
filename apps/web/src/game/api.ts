/**
 * The game server's HTTP API, as the client sees it. The server owns the game: the client sends
 * intents and shows the state it gets back.
 */
import {
  HOME_COUNTRY,
  isCosmeticId,
  type AbroadCountry,
  type CosmeticId,
  type CountryId,
  type FxRates,
  type MarketAsset,
  type StockSymbol,
  type ContractKind,
  type TransferQuote,
} from '@tycoon/economy';
import {
  PROTOCOL,
  PROTOCOL_HEADER,
  applyPatch,
  decodeBigints,
  encodeIntent,
  findProvince,
  restoreGame,
  type Branch,
  type CountryQuote,
  type GameState,
  type Intent,
  type StatePatch,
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

/** Which game of the account: the main game, this week's challenge or a country abroad. */
export type Slot = 'main' | 'challenge' | AbroadCountry;

/** The game a country is played in. */
export function countrySlot(country: CountryId): Slot {
  return country === HOME_COUNTRY ? 'main' : country;
}

/** The game a store purchase changes: a province abroad opens in its country's game. */
export function purchaseSlot(productId: string, target: string | undefined): Slot {
  if (!productId.startsWith('province_') || target === undefined) return 'main';
  return countrySlot(findProvince(target)?.country ?? HOME_COUNTRY);
}

/** The company's countries, whichever one is on screen (amounts in lira). */
export interface CountriesView {
  /** What the next country costs in game. */
  quote: CountryQuote;
  /** Net worth of the game in Türkiye alone. */
  homeWorth: bigint;
  abroad: Partial<Record<AbroadCountry, Branch>>;
  rates: FxRates;
}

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
  /** A paid boost is running: the crown on the list. */
  boosted: boolean;
  /** The frame and title the company wears (looks only). */
  frame: CosmeticId | null;
  title: CosmeticId | null;
  /** Holding stars (0 for rivals and companies that never started over). */
  stars: number;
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
  kind: ContractKind;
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
  /** The rival that answered the viewer's bid with a sharp one aimed at it (a grudge). */
  targetedBy: string | null;
  /** A consortium is named by its leader's company. */
  winner: { name: string; you: boolean; rival: boolean; consortium: boolean } | null;
  winningBid: bigint | null;
}

export interface TenderBoard {
  atMs: number;
  minReputationBp: number;
  intervalMs: number;
  tenders: TenderView[];
}

/** The viewer's consortium for one consortium tender. */
export interface ConsortiumView {
  code: string;
  status: 'forming' | 'bid';
  youLead: boolean;
  members: { name: string; shareBp: number; leader: boolean; you: boolean }[];
  bid: bigint | null;
}

export interface MegaTenderView extends TenderView {
  consortium: ConsortiumView | null;
}

export interface ConsortiumBoard extends TenderBoard {
  /** Members of a consortium, [min, max]. */
  members: readonly [number, number];
  minShareBp: number;
  tenders: MegaTenderView[];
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
    /** For BANNED and MAINTENANCE: what the owner wrote, and until when. */
    readonly notice: { reason: string; untilMs: number | null } | null = null,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export interface GameServer {
  /** `store`: the server checks store purchases (Google Play is configured). */
  config(): Promise<{ googleClientId: string | null; store: boolean }>;
  /** A new guest account whose game starts in `provinceId` (the server's default if omitted). */
  guest(companyName: string, provinceId?: string): Promise<Session>;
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
  /** Consortium tenders and the viewer's consortium for each. */
  consortium(token: string | null): Promise<ConsortiumBoard>;
  /** Opens a consortium for a consortium tender; returns its invite code. */
  createConsortium(token: string, tenderId: number): Promise<string>;
  joinConsortium(token: string, code: string, shareBp: number): Promise<void>;
  /** Leaves a forming consortium (the leader leaving breaks it up). */
  leaveConsortium(token: string, code: string): Promise<void>;
  /** The leader's sealed bid for the whole consortium. */
  bidConsortium(token: string, code: string, amount: bigint): Promise<void>;
  challenge(token: string | null): Promise<ChallengeBoard>;
  /** Joins this week's challenge (or returns the game already joined). */
  joinChallenge(token: string): Promise<Snapshot>;
  countries(token: string): Promise<CountriesView>;
  /** Opens a country with the main game's money; `version` is the main game's. */
  openCountry(
    token: string,
    version: number,
    country: AbroadCountry,
    key: string,
  ): Promise<Snapshot>;
  /** Sends money (in the sender's books) to another country; the answer is the sender's game. */
  transfer(
    token: string,
    version: number,
    from: CountryId,
    to: CountryId,
    amount: bigint,
    key: string,
  ): Promise<Snapshot & { quote: TransferQuote | null }>;
  /**
   * Sends a store purchase (the store's purchase token) for the server to check and grant to the
   * main game. Sending the same token again is safe: it is granted once.
   */
  redeem(
    token: string,
    platform: 'android' | 'ios',
    productId: string,
    purchaseToken: string,
    target?: string,
  ): Promise<Snapshot>;
}

type Raw = Record<string, unknown>;

const big = (v: unknown): bigint => BigInt(v as string);

/** The countries of a server answer. */
export function parseCountries(raw: Raw): CountriesView {
  const quote = raw['quote'] as Raw;
  const rates = raw['rates'] as Raw;
  const abroad = Object.entries(raw['abroad'] as Record<string, Raw>).map(([country, b]) => [
    country,
    {
      openedAtMs: b['openedAtMs'] as number,
      worth: big(b['worth']),
      dailyProfit: big(b['dailyProfit']),
    },
  ]);
  return {
    quote: {
      price: big(quote['price']),
      minReputationBp: quote['minReputationBp'] as number,
      reputationOk: quote['reputationOk'] === true,
      cashOk: quote['cashOk'] === true,
    },
    homeWorth: big(raw['homeWorth']),
    abroad: Object.fromEntries(abroad) as CountriesView['abroad'],
    rates: { usd_try: big(rates['usd_try']), eur_try: big(rates['eur_try']) },
  };
}

/** What a transfer paid and brought, or null when the answer repeats an earlier one. */
function parseTransferQuote(raw: unknown): TransferQuote | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const q = raw as Raw;
  return { sent: big(q['sent']), fee: big(q['fee']), received: big(q['received']) };
}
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
    boosted: r['boosted'] === true,
    frame: isCosmeticId(r['frame']) ? r['frame'] : null,
    title: isCosmeticId(r['title']) ? r['title'] : null,
    stars:
      typeof r['stars'] === 'number' && Number.isSafeInteger(r['stars']) && r['stars'] > 0
        ? r['stars']
        : 0,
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

function parseTenderView(t: Raw): TenderView {
  return {
    id: t['id'] as number,
    kind: t['kind'] as ContractKind,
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
    targetedBy: (t['targetedBy'] as string | null | undefined) ?? null,
    winner: t['winner'] as TenderView['winner'],
    winningBid: bigOrNull(t['winningBid']),
  };
}

export function parseConsortiumBoard(raw: unknown): ConsortiumBoard {
  const r = raw as Raw;
  return {
    atMs: r['atMs'] as number,
    minReputationBp: r['minReputationBp'] as number,
    intervalMs: r['intervalMs'] as number,
    members: r['members'] as [number, number],
    minShareBp: r['minShareBp'] as number,
    tenders: (r['tenders'] as Raw[]).map((t) => {
      const c = t['consortium'] as Raw | null;
      return {
        ...parseTenderView(t),
        consortium:
          c === null
            ? null
            : {
                code: c['code'] as string,
                status: c['status'] as ConsortiumView['status'],
                youLead: c['youLead'] as boolean,
                members: c['members'] as ConsortiumView['members'],
                bid: bigOrNull(c['bid']),
              },
      };
    }),
  };
}

export function parseTenderBoard(raw: unknown): TenderBoard {
  const r = raw as Raw;
  return {
    atMs: r['atMs'] as number,
    minReputationBp: r['minReputationBp'] as number,
    intervalMs: r['intervalMs'] as number,
    tenders: (r['tenders'] as Raw[]).map(parseTenderView),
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

/** The header naming the state this device holds; the server then answers with changes only. */
export const SYNC_HEADER = 'x-sync-base';
/** States kept per session and slot, so answers to requests in flight together still apply. */
export const KEPT_BASES = 4;

/** What a refused request's answer may say. */
interface Refusal {
  error?: unknown;
  maxQuantity?: unknown;
  reason?: unknown;
  untilMs?: unknown;
}

/** A game answer as sent: the whole state, or changes since a state the device holds. */
interface SyncedBody extends Refusal {
  version: number;
  serverNowMs: number;
  fill?: unknown;
  quote?: unknown;
  sync?: { id: string; from?: string };
  state?: unknown;
  patch?: StatePatch;
}

/** The API over fetch, at `base` (the same origin by default: Vite proxies /api in dev). */
export function httpServer(
  base = '/api',
  fetchFn: typeof fetch = (...a) => fetch(...a),
): GameServer {
  /** Per session and slot: the states this device holds, by the server's base id, oldest first. */
  const held = new Map<string, Map<string, GameState>>();
  const heldKey = (token: string, slot: Slot) => `${token}\n${slot}`;

  function remember(token: string, slot: Slot, id: string, state: GameState): void {
    const key = heldKey(token, slot);
    const states = held.get(key) ?? new Map<string, GameState>();
    states.set(id, state);
    while (states.size > KEPT_BASES) states.delete(states.keys().next().value as string);
    held.set(key, states);
  }

  function latestBase(token: string, slot: Slot): string | null {
    const states = held.get(heldKey(token, slot));
    if (states === undefined || states.size === 0) return null;
    return [...states.keys()].at(-1) as string;
  }

  async function send(
    method: 'GET' | 'POST',
    path: string,
    options: { token?: string | null; body?: string; key?: string; syncBase?: string | null },
  ): Promise<Response> {
    const headers: Record<string, string> = { [PROTOCOL_HEADER]: String(PROTOCOL) };
    if (options.token) headers['authorization'] = `Bearer ${options.token}`;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.key !== undefined) headers['idempotency-key'] = options.key;
    if (options.syncBase) headers[SYNC_HEADER] = options.syncBase;
    return fetchFn(`${base}${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: options.body }),
    });
  }

  /** What an answer's body says went wrong. */
  function refusal(status: number, body: Refusal, snapshot: Snapshot | null) {
    const { error, maxQuantity, reason, untilMs } = body;
    return new ApiError(
      status,
      typeof error === 'string' ? error : 'generic',
      snapshot,
      typeof maxQuantity === 'string' ? BigInt(maxQuantity) : null,
      typeof reason === 'string'
        ? { reason, untilMs: typeof untilMs === 'number' ? untilMs : null }
        : null,
    );
  }

  function failure(status: number, text: string): ApiError {
    try {
      return refusal(status, JSON.parse(text) as Refusal, null);
    } catch {
      // Not our JSON (a proxy error page): the generic code.
      return new ApiError(status, 'generic');
    }
  }

  async function call(
    method: 'GET' | 'POST',
    path: string,
    options: { token?: string | null; body?: string; key?: string } = {},
  ): Promise<string> {
    const res = await send(method, path, options);
    const text = await res.text();
    if (res.ok) return text;
    throw failure(res.status, text);
  }

  /** The state of a game answer: whole, or the held state it names with the changes applied. */
  async function stateOf(token: string, slot: Slot, body: SyncedBody): Promise<GameState | null> {
    let state: GameState;
    if (body.state !== undefined) {
      state = restoreGame(body.state);
    } else if (body.patch !== undefined && body.sync?.from !== undefined) {
      const from = held.get(heldKey(token, slot))?.get(body.sync.from);
      // The changes are against a state no longer held: fetch the whole game once.
      if (from === undefined) return (await gameOf(token, slot, null)).state;
      state = applyPatch(from, body.patch);
    } else {
      return null;
    }
    if (body.sync !== undefined) remember(token, slot, body.sync.id, state);
    return state;
  }

  /**
   * A request answered with the game: sends the held base, rebuilds the state and throws an
   * ApiError (with the game when the answer carries it) for an error status.
   */
  async function synced(
    token: string,
    slot: Slot,
    method: 'GET' | 'POST',
    path: string,
    options: { body?: string; key?: string; syncBase?: string | null } = {},
  ): Promise<{ snapshot: Snapshot; body: SyncedBody }> {
    const syncBase = options.syncBase === undefined ? latestBase(token, slot) : options.syncBase;
    const res = await send(method, path, { ...options, token, syncBase });
    const text = await res.text();
    let body: SyncedBody;
    try {
      body = JSON.parse(text, decodeBigints) as SyncedBody;
    } catch {
      throw res.ok ? new ApiError(res.status, 'generic') : failure(res.status, text);
    }
    const state = await stateOf(token, slot, body);
    const snapshot =
      state === null ? null : { version: body.version, serverNowMs: body.serverNowMs, state };
    if (res.ok) {
      if (snapshot === null) throw new ApiError(res.status, 'generic');
      return { snapshot, body };
    }
    throw refusal(res.status, body, snapshot);
  }

  async function gameOf(token: string, slot: Slot, syncBase?: string | null): Promise<Snapshot> {
    const options = syncBase === undefined ? {} : { syncBase };
    return (await synced(token, slot, 'GET', `/game${slotQuery(slot)}`, options)).snapshot;
  }

  const json = async <T>(text: Promise<string>): Promise<T> => JSON.parse(await text) as T;

  return {
    config: () => json(call('GET', '/config')),
    guest: (companyName, provinceId) =>
      json(call('POST', '/auth/guest', { body: JSON.stringify({ companyName, provinceId }) })),
    me: (token) => json(call('GET', '/auth/me', { token })),
    linkEmail: (token, email, password) =>
      json(call('POST', '/auth/email/link', { token, body: JSON.stringify({ email, password }) })),
    loginEmail: (email, password) =>
      json(call('POST', '/auth/email/login', { body: JSON.stringify({ email, password }) })),
    google: (idToken, companyName, token) =>
      json(call('POST', '/auth/google', { token, body: JSON.stringify({ idToken, companyName }) })),
    logout: async (token) => {
      for (const key of [...held.keys()]) if (key.startsWith(`${token}\n`)) held.delete(key);
      await call('POST', '/auth/logout', { token });
    },
    getGame: (token, slot = 'main') => gameOf(token, slot),
    act: async (token, version, intent, key, slot = 'main') =>
      (
        await synced(token, slot, 'POST', `/game/actions${slotQuery(slot)}`, {
          key,
          body: `{"version":${version},"intent":${encodeIntent(intent)}}`,
        })
      ).snapshot,
    trade: async (token, version, asset, quantity, key) => {
      const { snapshot, body } = await synced(token, 'main', 'POST', '/market/orders', {
        key,
        body: JSON.stringify({ version, asset, quantity: quantity.toString() }),
      });
      return { ...snapshot, fill: parseFill(body.fill) };
    },
    importSave: async (token, save, savedAtRealMs, key) =>
      (
        await synced(token, 'main', 'POST', '/game/import', {
          key,
          body: JSON.stringify({ save, savedAtRealMs }),
        })
      ).snapshot,
    richList: async (token) => parseRichList(await json(call('GET', '/richlist', { token }))),
    stocks: async (token) => parseStockBoard(await json(call('GET', '/stocks', { token }))),
    stockTrade: async (token, version, symbol, quantity, key) => {
      const { snapshot, body } = await synced(token, 'main', 'POST', '/stocks/orders', {
        key,
        body: JSON.stringify({ version, symbol, quantity: quantity.toString() }),
      });
      return { ...snapshot, fill: parseStockFill(body.fill) };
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
    consortium: async (token) =>
      parseConsortiumBoard(await json(call('GET', '/consortium', { token }))),
    createConsortium: async (token, tenderId) => {
      const body = (await json(
        call('POST', '/consortium/create', { token, body: JSON.stringify({ tenderId }) }),
      )) as { code: string };
      return body.code;
    },
    joinConsortium: async (token, code, shareBp) => {
      await call('POST', '/consortium/join', { token, body: JSON.stringify({ code, shareBp }) });
    },
    leaveConsortium: async (token, code) => {
      await call('POST', '/consortium/leave', { token, body: JSON.stringify({ code }) });
    },
    bidConsortium: async (token, code, amount) => {
      await call('POST', '/consortium/bid', {
        token,
        body: JSON.stringify({ code, amount: amount.toString() }),
      });
    },
    challenge: async (token) =>
      parseChallengeBoard(await json(call('GET', '/challenge', { token }))),
    joinChallenge: async (token) =>
      (await synced(token, 'challenge', 'POST', '/challenge/join')).snapshot,
    countries: async (token) => parseCountries(await json(call('GET', '/countries', { token }))),
    openCountry: async (token, version, country, key) =>
      (
        await synced(token, 'main', 'POST', '/countries/open', {
          key,
          body: JSON.stringify({ version, country }),
        })
      ).snapshot,
    transfer: async (token, version, from, to, amount, key) => {
      const { snapshot, body } = await synced(
        token,
        countrySlot(from),
        'POST',
        '/countries/transfer',
        { key, body: JSON.stringify({ version, from, to, amount: amount.toString() }) },
      );
      return { ...snapshot, quote: parseTransferQuote(body.quote) };
    },
    redeem: async (token, platform, productId, purchaseToken, target) =>
      (
        await synced(token, purchaseSlot(productId, target), 'POST', '/store/purchase', {
          body: JSON.stringify({ platform, productId, purchaseToken, target }),
        })
      ).snapshot,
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
