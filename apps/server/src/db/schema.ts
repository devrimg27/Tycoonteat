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
  uuid,
} from 'drizzle-orm/pg-core';

/** A player account. A guest has neither an email nor a Google id yet. */
export const accounts = pgTable('accounts', {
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
});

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

/** One saved game per account: the authoritative state. */
export const games = pgTable('games', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  /** saveGame() output of the state at `savedAtRealMs`. */
  state: text('state').notNull(),
  /** Bumped by every player action; a request carrying an older version is refused. */
  version: integer('version').notNull(),
  /** Real time (ms since epoch) the stored state corresponds to. */
  savedAtRealMs: bigint('saved_at_real_ms', { mode: 'number' }).notNull(),
  /** The one-time import of a local save is used up (or no longer possible). */
  importClosed: boolean('import_closed').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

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
