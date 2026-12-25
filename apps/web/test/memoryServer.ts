/**
 * An in-memory stand-in for the game server in jsdom tests. It follows the API contract of
 * apps/server (guest, versions, idempotency, import once) using the same game-core functions; the
 * real server is tested against PostgreSQL in apps/server/test.
 */
import {
  MARKET,
  RIVALS,
  STOCKS,
  STOCK_SYMBOLS,
  TENDERS,
  createRng,
  equilibriumPrices,
  fairPrice,
  founderShares,
  generateMegaTender,
  generateTender,
  MEGA_TENDERS,
  hasControl,
  kurusToUsdCents,
  listingPrices,
  marketDepth,
  modelQuote,
  quoteOrder,
  rivalById,
  stockDepth,
  stockModel,
  validTenderBid,
  type MarketPrices,
  type StockPrices,
  type StockSymbol,
  type ContractKind,
  type TenderSpec,
  type AbroadCountry,
} from '@tycoon/economy';
import {
  CHALLENGE,
  POPULATION_WEIGHT,
  districtAtPopulation,
  GameError,
  activeBoosts,
  applyIntent,
  grantProduct,
  applyShareTrade,
  applyTrade,
  isoWeek,
  netWorth,
  newChallengeGame,
  setMarket,
  setStocks,
  loadGame,
  newGame,
  passTime,
  branchBooks,
  countryQuote,
  newBranch,
  openCountry,
  recordBranch,
  sendMoney,
  type GameState,
  type Intent,
} from '@tycoon/game-core';
import {
  ApiError,
  countrySlot,
  purchaseSlot,
  type Account,
  type ChallengeBoard,
  type GameServer,
  type RichEntry,
  type Slot,
  type Snapshot,
  type StockBoard,
  type ConsortiumBoard,
  type TenderBoard,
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
  /** This account's game in this week's challenge, once joined. */
  challenge?: Stored;
  /** The games of its countries abroad. */
  abroad?: Partial<Record<AbroadCountry, Stored>>;
}

/** A consortium of the memory server: members by account id with their shares. */
export interface MemoryConsortium {
  code: string;
  leader: string;
  members: Map<string, number>;
  bid: bigint | null;
}

/** The open tender of the memory server. */
export interface MemoryTender {
  id: number;
  spec: TenderSpec<ContractKind>;
  districtId: string;
  opensAtMs: number;
  closesAtMs: number;
  bids: Map<string, bigint>;
}

export interface MemoryServer extends GameServer {
  clock: { now: number };
  /** The shared market of this test server. */
  prices: MarketPrices;
  stockPrices: StockPrices;
  /** Shares held by players, per account and company. */
  positions: Map<string, Map<StockSymbol, bigint>>;
  payouts: Map<StockSymbol, number>;
  tender: MemoryTender;
  /** The open consortium tender and its consortia. */
  mega: MemoryTender & { consortia: Map<string, MemoryConsortium> };
  games: Map<string, Stored>;
  tokens: Map<string, string>;
  calls: string[];
  /** Fails the next `n` calls with a network error. */
  failNext: (n: number) => void;
  /** While set, every call is refused with it (maintenance, a closed account). */
  refuse: ApiError | null;
}

/**
 * `prepare` changes every new guest's game before it is stored (e.g. more cash for a test). The
 * first guest's account id is 'a1'.
 */
export function memoryServer(
  seed = 3,
  nowMs = 1_000,
  prepare: (state: GameState) => GameState = (s) => s,
  /**
   * Purchase tokens a test store vouches for, by token: the product it was bought for. Without
   * it the store is off, as on a server without Google Play (and in the preview build).
   */
  store?: Map<string, string>,
): MemoryServer {
  const clock = { now: nowMs };
  const prices = equilibriumPrices();
  const stockPrices = listingPrices();
  const positions = new Map<string, Map<StockSymbol, bigint>>();
  const payouts = new Map<StockSymbol, number>();
  const spec = generateTender(createRng(seed), POPULATION_WEIGHT, 10_000);
  const tender: MemoryTender = {
    id: 1,
    spec,
    districtId: districtAtPopulation(spec.districtIndex).id,
    opensAtMs: nowMs,
    closesAtMs: nowMs + TENDERS.biddingMs,
    bids: new Map(),
  };
  const megaSpec = generateMegaTender(createRng(seed + 1), POPULATION_WEIGHT, 10_000);
  const mega = {
    id: MEGA_TENDERS.idBase + 1,
    spec: megaSpec,
    districtId: districtAtPopulation(megaSpec.districtIndex).id,
    opensAtMs: nowMs,
    closesAtMs: nowMs + MEGA_TENDERS.biddingMs,
    bids: new Map<string, bigint>(),
    consortia: new Map<string, MemoryConsortium>(),
  };
  let codes = 0;
  const games = new Map<string, Stored>();
  const tokens = new Map<string, string>();
  const calls: string[] = [];
  const redeemed = new Map<string, string>();
  let failures = 0;
  let next = 0;

  const enter = (name: string) => {
    calls.push(name);
    if (failures > 0) {
      failures -= 1;
      throw new TypeError('Failed to fetch');
    }
    if (server.refuse !== null) throw server.refuse;
  };
  const gameOf = (token: string): [string, Stored] => {
    const id = tokens.get(token);
    if (id === undefined) throw new ApiError(401, 'UNAUTHORIZED');
    return [id, games.get(id)!];
  };
  const stored = (state: GameState): Stored => ({
    state,
    version: 0,
    savedAt: clock.now,
    importOpen: false,
    email: null,
    password: null,
    keys: new Map(),
  });
  /** The game now; a main game knows its branches as they stand. */
  const current = (g: Stored): GameState => {
    let state = passTime(g.state, clock.now - g.savedAt);
    for (const [country, branch] of Object.entries(g.abroad ?? {}) as [AbroadCountry, Stored][]) {
      state = recordBranch(state, country, branchBooks(current(branch)));
    }
    return state;
  };
  /** Makes the game of every country the main game has opened. */
  const openBranches = (g: Stored): void => {
    for (const country of Object.keys(g.state.abroad) as AbroadCountry[]) {
      g.abroad ??= {};
      g.abroad[country] ??= stored(
        newBranch(country, { seed: seed + 1, companyName: g.state.company.name }),
      );
    }
  };
  const snapshot = (g: Stored): Snapshot => {
    const state = current(g);
    return {
      version: g.version,
      serverNowMs: clock.now,
      state: state.challenge === null ? setStocks(setMarket(state, prices), stockPrices) : state,
    };
  };
  const slotGame = (g: Stored, slot: Slot): Stored => {
    if (slot === 'main') return g;
    if (slot === 'challenge') {
      if (g.challenge === undefined) throw new ApiError(404, 'NOT_JOINED');
      return g.challenge;
    }
    const branch = g.abroad?.[slot];
    if (branch === undefined) throw new ApiError(404, 'NOT_OPENED');
    return branch;
  };
  const viewerOf = (token: string | null): string | null =>
    token === null ? null : (tokens.get(token) ?? null);
  const held = (accountId: string, symbol: StockSymbol): bigint =>
    positions.get(accountId)?.get(symbol) ?? 0n;
  const playersHeld = (symbol: StockSymbol): bigint =>
    [...positions.values()].reduce((sum, p) => sum + (p.get(symbol) ?? 0n), 0n);
  const controllerOf = (symbol: StockSymbol): string | null =>
    [...positions.keys()].find((id) => hasControl(symbol, held(id, symbol))) ?? null;
  const nameOf = (accountId: string): string => games.get(accountId)!.state.company.name;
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

  const server: MemoryServer = {
    clock,
    prices,
    stockPrices,
    positions,
    payouts,
    tender,
    mega,
    games,
    tokens,
    calls,
    failNext: (n) => {
      failures = n;
    },
    refuse: null,
    config: async () => ({ googleClientId: null, store: store !== undefined }),
    redeem: async (token, _platform, productId, purchaseToken, target) => {
      enter('redeem');
      const [id, main] = gameOf(token);
      if (store === undefined) throw new ApiError(503, 'STORE_DISABLED');
      if (store.get(purchaseToken) !== productId) throw new ApiError(402, 'PURCHASE_INVALID');
      const owner = redeemed.get(purchaseToken);
      if (owner !== undefined && owner !== id) throw new ApiError(409, 'PURCHASE_TAKEN');
      const g = slotGame(main, purchaseSlot(productId, target));
      if (owner === id) return snapshot(g);
      const now = current(g);
      try {
        g.state = grantProduct(now, productId, target);
      } catch (e) {
        if (e instanceof GameError) throw new ApiError(409, e.code);
        throw e;
      }
      g.savedAt = clock.now;
      redeemed.set(purchaseToken, id);
      openBranches(main);
      return snapshot(g);
    },
    guest: async (companyName, provinceId) => {
      enter('guest');
      const id = `a${++next}`;
      games.set(id, {
        state: prepare(
          newGame({ seed, companyName, ...(provinceId === undefined ? {} : { provinceId }) }),
        ),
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
    getGame: async (token, slot = 'main') => {
      enter('getGame');
      return snapshot(slotGame(gameOf(token)[1], slot));
    },
    act: async (token, version, intent: Intent, key, slot = 'main') => {
      enter('act');
      const g = slotGame(gameOf(token)[1], slot);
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
    richList: async (token) => {
      enter('richList');
      const viewer = viewerOf(token);
      const usdTry = prices.usd_try;
      const lot = MARKET.assets.usd_try.lotSize;
      const rows: Omit<RichEntry, 'rank'>[] = [
        ...RIVALS.map((r) => ({
          name: r.name,
          kind: 'rival' as const,
          you: false,
          boosted: false,
          frame: null,
          title: null,
          stars: 0,
          netWorth: (r.baseWealthUsdCents * usdTry) / (lot * 100n),
          netWorthUsdCents: r.baseWealthUsdCents,
        })),
        ...[...games.entries()].map(([id, g]) => {
          const worth = netWorth(snapshot(g).state).total;
          return {
            name: g.state.company.name,
            kind: 'player' as const,
            you: id === viewer,
            boosted: activeBoosts(snapshot(g).state).length > 0,
            frame: g.state.cosmetics.frame,
            title: g.state.cosmetics.title,
            stars: g.state.holding.stars,
            netWorth: worth,
            netWorthUsdCents: kurusToUsdCents(worth * lot, usdTry),
          };
        }),
      ].sort((a, b) => (a.netWorth === b.netWorth ? 0 : a.netWorth > b.netWorth ? -1 : 1));
      return {
        entries: rows.map((r, i) => ({ ...r, rank: i + 1 })),
        you: null,
        kurusPerUsd: usdTry / lot,
      };
    },
    stocks: async (token): Promise<StockBoard> => {
      enter('stocks');
      const viewer = viewerOf(token);
      return {
        atMs: clock.now,
        companies: STOCK_SYMBOLS.map((symbol) => {
          const config = STOCKS[symbol];
          const founder = rivalById(config.founder.rivalId);
          const controller = controllerOf(symbol);
          const holders = [
            {
              kind: 'rival' as const,
              id: founder.id,
              name: founder.name,
              shares: founderShares(symbol),
              you: false,
            },
            ...[...positions.entries()]
              .filter(([, p]) => (p.get(symbol) ?? 0n) > 0n)
              .map(([id, p]) => ({
                kind: 'player' as const,
                id: null,
                name: nameOf(id),
                shares: p.get(symbol) ?? 0n,
                you: id === viewer,
              })),
          ].sort((a, b) => (a.shares > b.shares ? -1 : a.shares < b.shares ? 1 : 0));
          return {
            symbol,
            price: stockPrices[symbol],
            fair: fairPrice(symbol, config.initialBook),
            book: config.initialBook,
            lastMoveBp: 0,
            payoutBp: payouts.get(symbol) ?? 7_000,
            lastProfit: 0n,
            quarterEndsAtMs: clock.now + 60_000,
            freeFloat: config.shares - founderShares(symbol) - playersHeld(symbol),
            depth: stockDepth(symbol, games.size),
            controller:
              controller === null ? null : { name: nameOf(controller), you: controller === viewer },
            holders,
            history: [[clock.now - 60_000, stockPrices[symbol]]],
          };
        }),
      };
    },
    stockTrade: async (token, version, symbol, quantity, key) => {
      enter('stockTrade');
      const [id, g] = gameOf(token);
      if (g.keys.has(key)) return { ...snapshot(g), fill: null };
      if (version !== g.version) throw new ApiError(409, 'VERSION_CONFLICT', snapshot(g));
      const now = snapshot(g);
      const free = STOCKS[symbol].shares - founderShares(symbol) - playersHeld(symbol);
      if (quantity > free) throw new ApiError(422, 'FREE_FLOAT', now, free);
      const fair = fairPrice(symbol, STOCKS[symbol].initialBook);
      const quote = modelQuote(
        stockModel(fair),
        stockPrices[symbol],
        stockDepth(symbol, games.size),
        quantity,
      );
      if (!quote.ok) throw new ApiError(422, quote.reason, now, quote.maxQuantity);
      try {
        g.state = applyShareTrade(now.state, { symbol, quantity, total: quote.total });
      } catch (e) {
        if (e instanceof GameError) throw new ApiError(422, e.code, now);
        throw e;
      }
      const before = controllerOf(symbol);
      const mine = positions.get(id) ?? new Map<StockSymbol, bigint>();
      mine.set(symbol, held(id, symbol) + quantity);
      positions.set(id, mine);
      const priceBefore = stockPrices[symbol];
      stockPrices[symbol] = quote.newPrice;
      g.savedAt = clock.now;
      g.version += 1;
      g.keys.set(key, g.version);
      return {
        ...snapshot(g),
        fill: {
          symbol,
          quantity,
          total: quote.total,
          avgPrice: quote.avgPrice,
          priceBefore,
          newPrice: quote.newPrice,
          impactBp: quote.impactBp,
          control: (before === id) !== (controllerOf(symbol) === id),
        },
      };
    },
    setPayout: async (token, symbol, payoutBp) => {
      enter('setPayout');
      const [id] = gameOf(token);
      if (controllerOf(symbol) !== id) throw new ApiError(403, 'NOT_CONTROLLER');
      payouts.set(symbol, payoutBp);
    },
    tenders: async (token): Promise<TenderBoard> => {
      enter('tenders');
      const viewer = viewerOf(token);
      return {
        atMs: clock.now,
        minReputationBp: TENDERS.minReputationBp,
        intervalMs: TENDERS.intervalMs,
        tenders: [
          {
            id: tender.id,
            kind: tender.spec.kind,
            districtId: tender.districtId,
            m2: tender.spec.m2,
            durationDays: tender.spec.durationDays,
            estimate: tender.spec.estimate,
            ceiling: tender.spec.ceiling,
            floor: tender.spec.floor,
            opensAtMs: tender.opensAtMs,
            closesAtMs: tender.closesAtMs,
            status: clock.now < tender.closesAtMs ? 'open' : 'void',
            bidders: tender.bids.size + 2,
            yourBid: viewer === null ? null : (tender.bids.get(viewer) ?? null),
            targetedBy: null,
            winner: null,
            winningBid: null,
          },
        ],
      };
    },
    bid: async (token, tenderId, amount) => {
      enter('bid');
      const [id, g] = gameOf(token);
      if (tenderId !== tender.id) throw new ApiError(422, 'NO_TENDER');
      if (clock.now >= tender.closesAtMs) throw new ApiError(422, 'TENDER_CLOSED');
      if (!validTenderBid(tender.spec, amount)) throw new ApiError(422, 'BID_OUT_OF_RANGE');
      if (g.state.reputationBp < TENDERS.minReputationBp) {
        throw new ApiError(422, 'LOW_REPUTATION');
      }
      if (tender.bids.has(id)) throw new ApiError(422, 'ALREADY_BID');
      tender.bids.set(id, amount);
    },
    consortium: async (token): Promise<ConsortiumBoard> => {
      enter('consortium');
      const viewer = viewerOf(token);
      const mine = [...mega.consortia.values()].find(
        (c) => viewer !== null && c.members.has(viewer),
      );
      return {
        atMs: clock.now,
        minReputationBp: TENDERS.minReputationBp,
        intervalMs: MEGA_TENDERS.intervalMs,
        members: MEGA_TENDERS.members,
        minShareBp: MEGA_TENDERS.minShareBp,
        tenders: [
          {
            id: mega.id,
            kind: mega.spec.kind,
            districtId: mega.districtId,
            m2: mega.spec.m2,
            durationDays: mega.spec.durationDays,
            estimate: mega.spec.estimate,
            ceiling: mega.spec.ceiling,
            floor: mega.spec.floor,
            opensAtMs: mega.opensAtMs,
            closesAtMs: mega.closesAtMs,
            status: clock.now < mega.closesAtMs ? 'open' : 'void',
            bidders: 2 + [...mega.consortia.values()].filter((c) => c.bid !== null).length,
            yourBid: null,
            targetedBy: null,
            winner: null,
            winningBid: null,
            consortium:
              mine === undefined
                ? null
                : {
                    code: mine.code,
                    status: mine.bid === null ? 'forming' : 'bid',
                    youLead: mine.leader === viewer,
                    members: [...mine.members].map(([id, shareBp]) => ({
                      name: games.get(id)?.state.company.name ?? '',
                      shareBp,
                      leader: id === mine.leader,
                      you: id === viewer,
                    })),
                    bid: mine.bid,
                  },
          },
        ],
      };
    },
    createConsortium: async (token, tenderId) => {
      enter('createConsortium');
      const [id] = gameOf(token);
      if (tenderId !== mega.id) throw new ApiError(422, 'NO_TENDER');
      if ([...mega.consortia.values()].some((c) => c.members.has(id))) {
        throw new ApiError(422, 'ALREADY_MEMBER');
      }
      const code = `KNS${String(++codes).padStart(3, '2')}`;
      mega.consortia.set(code, { code, leader: id, members: new Map([[id, 10_000]]), bid: null });
      return code;
    },
    joinConsortium: async (token, code, shareBp) => {
      enter('joinConsortium');
      const [id] = gameOf(token);
      const c = mega.consortia.get(code);
      if (c === undefined) throw new ApiError(422, 'NO_CONSORTIUM');
      if (c.bid !== null) throw new ApiError(422, 'CONSORTIUM_LOCKED');
      if ([...mega.consortia.values()].some((x) => x.members.has(id))) {
        throw new ApiError(422, 'ALREADY_MEMBER');
      }
      if (c.members.size >= MEGA_TENDERS.members[1]) throw new ApiError(422, 'CONSORTIUM_FULL');
      const leaderShare = c.members.get(c.leader) ?? 0;
      if (shareBp < MEGA_TENDERS.minShareBp || leaderShare - shareBp < MEGA_TENDERS.minShareBp) {
        throw new ApiError(422, 'BAD_SHARE');
      }
      c.members.set(id, shareBp);
      c.members.set(c.leader, leaderShare - shareBp);
    },
    leaveConsortium: async (token, code) => {
      enter('leaveConsortium');
      const [id] = gameOf(token);
      const c = mega.consortia.get(code);
      if (c === undefined) throw new ApiError(422, 'NO_CONSORTIUM');
      if (c.bid !== null) throw new ApiError(422, 'CONSORTIUM_LOCKED');
      if (c.leader === id) {
        mega.consortia.delete(code);
        return;
      }
      const share = c.members.get(id);
      if (share === undefined) throw new ApiError(422, 'NOT_MEMBER');
      c.members.delete(id);
      c.members.set(c.leader, (c.members.get(c.leader) ?? 0) + share);
    },
    bidConsortium: async (token, code, amount) => {
      enter('bidConsortium');
      const [id] = gameOf(token);
      const c = mega.consortia.get(code);
      if (c === undefined) throw new ApiError(422, 'NO_CONSORTIUM');
      if (c.leader !== id) throw new ApiError(422, 'NOT_LEADER');
      if (c.members.size < MEGA_TENDERS.members[0]) throw new ApiError(422, 'TOO_FEW_MEMBERS');
      if (!validTenderBid(mega.spec, amount)) throw new ApiError(422, 'BID_OUT_OF_RANGE');
      c.bid = amount;
    },
    challenge: async (token): Promise<ChallengeBoard> => {
      enter('challenge');
      const viewer = viewerOf(token);
      const rows = [...games.entries()]
        .filter(([, g]) => g.challenge !== undefined)
        .map(([id, g]) => {
          const c = g.challenge!;
          const state = snapshot(c).state;
          return {
            id,
            name: g.state.company.name,
            score: netWorth(state).total,
            finished: state.challenge !== null && state.nowMs >= state.challenge.endsAtMs,
            endsAt: c.savedAt - c.state.nowMs + (c.state.challenge?.endsAtMs ?? 0),
          };
        })
        .sort((a, b) => (a.score === b.score ? 0 : a.score > b.score ? -1 : 1));
      const mine = rows.find((r) => r.id === viewer);
      return {
        atMs: clock.now,
        week: isoWeek(clock.now),
        cash: CHALLENGE.cash,
        days: CHALLENGE.days,
        districtId: CHALLENGE.districtId,
        entries: rows.map((r, i) => ({
          rank: i + 1,
          name: r.name,
          you: r.id === viewer,
          score: r.score,
          finished: r.finished,
        })),
        you: null,
        yourEndsAtRealMs: mine?.endsAt ?? null,
      };
    },
    joinChallenge: async (token) => {
      enter('joinChallenge');
      const [, g] = gameOf(token);
      g.challenge ??= stored(newChallengeGame(isoWeek(clock.now), g.state.company.name));
      return snapshot(g.challenge);
    },
    countries: async (token) => {
      enter('countries');
      const state = snapshot(gameOf(token)[1]).state;
      return {
        quote: countryQuote(state),
        homeWorth: netWorth(state).total,
        abroad: state.abroad,
        rates: { usd_try: state.market.usd_try, eur_try: state.market.eur_try },
      };
    },
    openCountry: async (token, version, country, key) => {
      enter('openCountry');
      const [, g] = gameOf(token);
      if (g.keys.has(key)) return snapshot(g);
      if (version !== g.version) throw new ApiError(409, 'VERSION_CONFLICT', snapshot(g));
      try {
        g.state = openCountry(current(g), country);
      } catch (e) {
        if (e instanceof GameError) throw new ApiError(422, e.code, snapshot(g));
        throw e;
      }
      g.savedAt = clock.now;
      g.version += 1;
      g.importOpen = false;
      g.keys.set(key, g.version);
      openBranches(g);
      return snapshot(g);
    },
    transfer: async (token, version, from, to, amount, key) => {
      enter('transfer');
      const [, main] = gameOf(token);
      const sender = slotGame(main, countrySlot(from));
      const receiver = slotGame(main, countrySlot(to));
      if (sender.keys.has(key)) return { ...snapshot(sender), quote: null };
      if (version !== sender.version) throw new ApiError(409, 'VERSION_CONFLICT', snapshot(sender));
      try {
        const sent = sendMoney(current(sender), current(receiver), amount, prices);
        sender.state = sent.from;
        receiver.state = sent.to;
        sender.savedAt = receiver.savedAt = clock.now;
        sender.version += 1;
        sender.keys.set(key, sender.version);
        return { ...snapshot(sender), quote: sent.quote };
      } catch (e) {
        if (e instanceof GameError) throw new ApiError(422, e.code, snapshot(sender));
        throw e;
      }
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
  return server;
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
