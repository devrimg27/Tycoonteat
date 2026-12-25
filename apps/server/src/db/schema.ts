/** Database tables (Drizzle). Migrations in ../../migrations are generated from this file. */
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** A player account. A guest has neither an email nor a Google id yet. */
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Lower-case email, once linked. */
    email: text('email').unique(),
    /** scrypt hash of the password, "scrypt$N$r$p$salt$hash". */
    passwordHash: text('password_hash'),
    /** Google account id (the ID token's `sub`), once linked. */
    googleSub: text('google_sub').unique(),
    /** The account started from a save imported from a device's local storage. */
    importedLocalSave: boolean('imported_local_save').notNull().default(false),
    /** Real time (ms) the player was last seen, to the minute. */
    lastSeenAtMs: bigint('last_seen_at_ms', { mode: 'number' }).notNull().default(0),
    /** Closed until this real time (Number.MAX_SAFE_INTEGER: for good); null: open. */
    bannedUntilMs: bigint('banned_until_ms', { mode: 'number' }),
    /** Why it is closed, as shown to the player. */
    banReason: text('ban_reason'),
    /** Left out of the rich list and the challenge board. */
    hidden: boolean('hidden').notNull().default(false),
  },
  (t) => [index('accounts_last_seen_idx').on(t.lastSeenAtMs)],
);

/** Login sessions. Only a hash of the bearer token is stored. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_account_idx').on(t.accountId)],
);

/**
 * Saved games: the authoritative state. Every account has its main game (slot 'main'), one
 * game per weekly challenge it joined (slot = the ISO week, e.g. '2026-W51') and one per country
 * abroad it opened (slot = the country, e.g. 'de').
 */
export const games = pgTable(
  'games',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    slot: text('slot').notNull().default('main'),
    /** saveGame() output of the state at `savedAtRealMs`. */
    state: text('state').notNull(),
    /** Bumped by every player action; a request carrying an older version is refused. */
    version: integer('version').notNull(),
    /** Real time (ms since epoch) the stored state corresponds to. */
    savedAtRealMs: bigint('saved_at_real_ms', { mode: 'number' }).notNull(),
    /** The one-time import of a local save is used up (or no longer possible). */
    importClosed: boolean('import_closed').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Company name and net worth of the stored state, for the rich list and leaderboards. */
    companyName: text('company_name').notNull().default(''),
    netWorth: bigint('net_worth', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    /**
     * Average daily operating profit of a branch abroad, in its own books (0 for other games): the
     * main game's worth and country price count every branch.
     */
    dailyProfit: bigint('daily_profit', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    /** A challenge game ends at this real time (null for a main game). */
    endsAtRealMs: bigint('ends_at_real_ms', { mode: 'number' }),
    netWorthUsdCents: bigint('net_worth_usd_cents', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    /**
     * Real time the stored state's last paid boost runs out (null: none running when stored;
     * Number.MAX_SAFE_INTEGER: one is for good), for the rich list's crown.
     */
    boostedUntilRealMs: bigint('boosted_until_real_ms', { mode: 'number' }),
    /** The frame and title the company wears (looks only), for the rich list. */
    frame: text('frame'),
    title: text('title'),
    /** Holding stars of the company, for the rich list. */
    stars: integer('stars').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.slot] }),
    index('games_slot_worth_idx').on(t.slot, t.netWorth),
  ],
);

/** Results of requests by idempotency key, so a retried request is answered, not re-applied. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    /** sha256 of the request body: the same key with another body is an error. */
    requestHash: text('request_hash').notNull(),
    /** Game version the request produced. */
    version: integer('version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.key] }),
    index('idempotency_created_idx').on(t.createdAt),
  ],
);

/** The one shared market: the current price of each asset (kuruş per lot). */
export const marketAssets = pgTable('market_assets', {
  asset: text('asset').primaryKey(),
  price: bigint('price', { mode: 'bigint' }).notNull(),
  /** Last market tick applied (real time / MARKET.tickMs). */
  tick: bigint('tick', { mode: 'number' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Price history for charts: one point per tick and per trade. */
export const marketPrices = pgTable(
  'market_prices',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    asset: text('asset').notNull(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
    price: bigint('price', { mode: 'bigint' }).notNull(),
  },
  (t) => [index('market_prices_asset_at_idx').on(t.asset, t.atMs)],
);

/** Audit log of every player trade: who, what, the fill and the market before and after. */
export const marketTrades = pgTable(
  'market_trades',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    asset: text('asset').notNull(),
    /** Signed lots: positive bought, negative sold. */
    quantity: bigint('quantity', { mode: 'bigint' }).notNull(),
    /** Kuruş paid or received. */
    total: bigint('total', { mode: 'bigint' }).notNull(),
    priceBefore: bigint('price_before', { mode: 'bigint' }).notNull(),
    priceAfter: bigint('price_after', { mode: 'bigint' }).notNull(),
    depth: bigint('depth', { mode: 'bigint' }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
  },
  (t) => [
    index('market_trades_at_idx').on(t.atMs),
    index('market_trades_account_idx').on(t.accountId),
  ],
);

/** Market news: large trades and central bank interventions, as structured facts. */
export const marketNews = pgTable(
  'market_news',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
    /** 'trade' or 'intervention'. */
    kind: text('kind').notNull(),
    asset: text('asset').notNull(),
    /** 'buy' or 'sell'. */
    side: text('side').notNull(),
    /** Size of the trade in US dollar cents (0 for an intervention). */
    usdCents: bigint('usd_cents', { mode: 'bigint' }).notNull(),
    /** Price move in bp. */
    moveBp: integer('move_bp').notNull(),
  },
  (t) => [index('market_news_at_idx').on(t.atMs)],
);

/** Listed NPC companies: book value, price, payout policy and the controlling player, if any. */
export const stockCompanies = pgTable('stock_companies', {
  symbol: text('symbol').primaryKey(),
  /** Equity at the start of the current quarter, kuruş. */
  book: bigint('book', { mode: 'bigint' }).notNull(),
  /** Kuruş per share. */
  price: bigint('price', { mode: 'bigint' }).notNull(),
  /** Price move of the last tick, bp. */
  lastMoveBp: integer('last_move_bp').notNull().default(0),
  /** Last stock tick applied (real time / MARKET.tickMs). */
  tick: bigint('tick', { mode: 'number' }).notNull(),
  /** Earnings accrue on `book` from this real time until the quarter ends. */
  earningsFromMs: bigint('earnings_from_ms', { mode: 'number' }).notNull(),
  /** The quarter now running (earnings and dividends of earlier quarters are settled). */
  quarter: integer('quarter').notNull(),
  /** Share of a quarter's profit paid as dividend, bp. */
  payoutBp: integer('payout_bp').notNull(),
  /** Account that holds 51 % or more, or null. */
  controllerId: uuid('controller_id').references(() => accounts.id, { onDelete: 'set null' }),
  /** Profit of the last settled quarter, kuruş (negative for a loss). */
  lastProfit: bigint('last_profit', { mode: 'bigint' })
    .notNull()
    .default(sql`0`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Shares held: by players (holder = account id) and by rivals (holder = rival id). */
export const stockPositions = pgTable(
  'stock_positions',
  {
    holderKind: text('holder_kind').notNull(),
    holderId: text('holder_id').notNull(),
    symbol: text('symbol').notNull(),
    shares: bigint('shares', { mode: 'bigint' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.holderKind, t.holderId, t.symbol] }),
    index('stock_positions_symbol_idx').on(t.symbol),
  ],
);

/** Price history of the stocks for charts. */
export const stockPrices = pgTable(
  'stock_prices',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    symbol: text('symbol').notNull(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
    price: bigint('price', { mode: 'bigint' }).notNull(),
  },
  (t) => [index('stock_prices_symbol_at_idx').on(t.symbol, t.atMs)],
);

/** Audit log of every stock trade, by players and rivals. */
export const stockTrades = pgTable(
  'stock_trades',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    holderKind: text('holder_kind').notNull(),
    holderId: text('holder_id').notNull(),
    symbol: text('symbol').notNull(),
    /** Signed shares: positive bought, negative sold. */
    quantity: bigint('quantity', { mode: 'bigint' }).notNull(),
    total: bigint('total', { mode: 'bigint' }).notNull(),
    priceBefore: bigint('price_before', { mode: 'bigint' }).notNull(),
    priceAfter: bigint('price_after', { mode: 'bigint' }).notNull(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
  },
  (t) => [index('stock_trades_at_idx').on(t.atMs)],
);

/** Dividends owed to players, credited to their games one by one (exactly once). */
export const stockDividends = pgTable(
  'stock_dividends',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    symbol: text('symbol').notNull(),
    quarter: integer('quarter').notNull(),
    amount: bigint('amount', { mode: 'bigint' }).notNull(),
    paid: boolean('paid').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.symbol, t.quarter] }),
    index('stock_dividends_unpaid_idx').on(t.paid),
  ],
);

/** NPC rival holdings: the cash each one trades and builds with. */
export const rivals = pgTable('rivals', {
  id: text('id').primaryKey(),
  cash: bigint('cash', { mode: 'bigint' }).notNull(),
});

/** Public tenders: one opens every TENDERS.intervalMs; the lowest valid bid wins at the close. */
export const tenders = pgTable(
  'tenders',
  {
    /** Tender number: opening real time / TENDERS.intervalMs. */
    id: integer('id').primaryKey(),
    kind: text('kind').notNull(),
    districtId: text('district_id').notNull(),
    m2: integer('m2').notNull(),
    durationDays: integer('duration_days').notNull(),
    estimate: bigint('estimate', { mode: 'bigint' }).notNull(),
    ceiling: bigint('ceiling', { mode: 'bigint' }).notNull(),
    floor: bigint('floor', { mode: 'bigint' }).notNull(),
    opensAtMs: bigint('opens_at_ms', { mode: 'number' }).notNull(),
    closesAtMs: bigint('closes_at_ms', { mode: 'number' }).notNull(),
    /** 'open', 'awarded' or 'void' (no bidder could take it). */
    status: text('status').notNull(),
    winnerKind: text('winner_kind'),
    winnerId: text('winner_id'),
    winningBid: bigint('winning_bid', { mode: 'bigint' }),
    /** A consortium tender: only consortia of 2-4 players bid (Part 21). */
    mega: boolean('mega').default(false).notNull(),
  },
  (t) => [index('tenders_status_idx').on(t.status, t.closesAtMs)],
);

/** Sealed bids: one per bidder and tender. */
export const tenderBids = pgTable(
  'tender_bids',
  {
    tenderId: integer('tender_id')
      .notNull()
      .references(() => tenders.id, { onDelete: 'cascade' }),
    bidderKind: text('bidder_kind').notNull(),
    bidderId: text('bidder_id').notNull(),
    amount: bigint('amount', { mode: 'bigint' }).notNull(),
    /** Arrival order (ties: earlier wins). */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
    /** A rival's bid placed to beat this player (the rival holds a grudge against them). */
    targets: text('targets'),
  },
  (t) => [primaryKey({ columns: [t.tenderId, t.bidderKind, t.bidderId] })],
);

/**
 * Consortia: 2-4 players who bid for one consortium tender together, sharing the cost and the
 * price by their shares. `code` is the invite code the leader hands out.
 */
export const consortia = pgTable(
  'consortia',
  {
    code: text('code').primaryKey(),
    tenderId: integer('tender_id')
      .notNull()
      .references(() => tenders.id, { onDelete: 'cascade' }),
    leaderId: uuid('leader_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** 'forming' (members join and leave), 'bid' (the leader bid, shares are fixed). */
    status: text('status').notNull(),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  },
  (t) => [index('consortia_tender_idx').on(t.tenderId)],
);

/** Members of a consortium and their shares (the leader is a member too). */
export const consortiumMembers = pgTable(
  'consortium_members',
  {
    code: text('code')
      .notNull()
      .references(() => consortia.code, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** One consortium per player per tender. */
    tenderId: integer('tender_id').notNull(),
    shareBp: integer('share_bp').notNull(),
    joinedAtMs: bigint('joined_at_ms', { mode: 'number' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.code, t.accountId] }),
    uniqueIndex('consortium_members_tender_idx').on(t.tenderId, t.accountId),
  ],
);

/**
 * Store purchases granted, one row per store receipt: a receipt sent again is never granted twice.
 * Only a hash of the purchase token is kept.
 */
export const purchases = pgTable(
  'purchases',
  {
    tokenHash: text('token_hash').primaryKey(),
    platform: text('platform').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    productId: text('product_id').notNull(),
    /** The store's order id. */
    orderId: text('order_id').notNull(),
    /** The store has been told the purchase was delivered (consumed or acknowledged). */
    finished: boolean('finished').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('purchases_account_idx').on(t.accountId)],
);

/** Rewarded ads paid out, one row per ad network transaction (callbacks are retried). */
export const adRewards = pgTable('ad_rewards', {
  transactionId: text('transaction_id').primaryKey(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  /** 'granted', or the game's refusal code (AD_LIMIT ...). */
  outcome: text('outcome').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Settings of the running game that the owner changes, by name (see notices.ts). */
export const serverSettings = pgTable('server_settings', {
  key: text('key').primaryKey(),
  /** JSON. */
  value: text('value').notNull(),
});

/** Messages to every player, shown in the news ticker until they end. */
export const announcements = pgTable('announcements', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  text: text('text').notNull(),
  startsAtMs: bigint('starts_at_ms', { mode: 'number' }).notNull(),
  endsAtMs: bigint('ends_at_ms', { mode: 'number' }).notNull(),
});

/** Gifts to every player who comes by before they end. */
export const gifts = pgTable('gifts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  title: text('title').notNull(),
  gold: integer('gold').notNull(),
  /** Cash, in rewarded ads' worth for the company that takes it. */
  cashRewards: integer('cash_rewards').notNull(),
  startsAtMs: bigint('starts_at_ms', { mode: 'number' }).notNull(),
  endsAtMs: bigint('ends_at_ms', { mode: 'number' }).notNull(),
});

/** Gifts taken: one row per gift and account, so nobody takes one twice. */
export const giftClaims = pgTable(
  'gift_claims',
  {
    giftId: bigint('gift_id', { mode: 'number' })
      .notNull()
      .references(() => gifts.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.giftId, t.accountId] })],
);

/**
 * Everything done from the admin panel. Rows are only ever added: a trigger (migration 0009)
 * refuses changes and deletions.
 */
export const adminLog = pgTable(
  'admin_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    atMs: bigint('at_ms', { mode: 'number' }).notNull(),
    /** The name given at the panel's sign-in. */
    admin: text('admin').notNull(),
    action: text('action').notNull(),
    /** The player it was done to (kept even if the account goes). */
    accountId: uuid('account_id'),
    companyName: text('company_name'),
    /** JSON: the action's values. */
    detail: text('detail').notNull(),
    reason: text('reason'),
    /** Made up by the panel per form, so a form sent twice is applied once. */
    requestId: text('request_id').unique(),
  },
  (t) => [index('admin_log_account_idx').on(t.accountId)],
);
