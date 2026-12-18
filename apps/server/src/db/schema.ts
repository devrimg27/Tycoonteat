/** Database tables (Drizzle). Migrations in ../../migrations are generated from this file. */
import { sql } from 'drizzle-orm';
import {
  bigint,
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
