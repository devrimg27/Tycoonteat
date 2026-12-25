/**
 * The authoritative saved games. Every change goes through here: time passes with game-core's
 * passTime(), player actions arrive as intents and are applied with applyIntent().
 */
import { createHash, randomInt } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  GameError,
  isSideGame,
  anchorRealClock,
  applyIntent,
  emptyPremium,
  noAchievements,
  noCollections,
  noHolding,
  noTasks,
  zeroStats,
  noResearchState,
  loadGame,
  earningPower,
  newBranch,
  openedCountries,
  recordBranch,
  toUsdCents,
  totalWorth,
  newGame,
  newHazards,
  noInsurance,
  newDesk,
  newStateWork,
  noWaste,
  passTime,
  saveGame,
  setMarket,
  setStocks,
  type GameState,
  type Intent,
} from '@tycoon/game-core';
import {
  BOOST_KINDS,
  HOME_COUNTRY,
  MILESTONE_KINDS,
  isAbroadCountry,
  type MarketPrices,
  type StockPrices,
} from '@tycoon/economy';
import type { Db } from './db/client';
import { accounts, games, idempotencyKeys } from './db/schema';
import { readPrices } from './market';
import { readStockPrices } from './stocks';

/**
 * The slot of an account's main game; a weekly challenge game's slot is its ISO week, a branch
 * abroad's is its country.
 */
export const MAIN = 'main';

/** The shared prices a game is valued at (a challenge game keeps the market it started with). */
export interface SharedPrices {
  market: MarketPrices;
  stocks: StockPrices;
}

export async function readShared(db: Db | Tx): Promise<SharedPrices> {
  return { market: await readPrices(db), stocks: await readStockPrices(db) };
}

/** A game priced at the shared market, unless it is a challenge game. */
export function priced(state: GameState, prices: SharedPrices): GameState {
  if (state.challenge !== null) return state;
  return setStocks(setMarket(state, prices.market), prices.stocks);
}

/** Stands for "until further notice" in boostedUntilRealMs: a boost bought for good. */
export const FOREVER_MS = Number.MAX_SAFE_INTEGER;

/**
 * Real time the last paid boost of `state` runs out when the state is stored at `realNowMs`
 * (game time runs with real time), or null if none is running.
 */
export function boostedUntil(state: GameState, realNowMs: number): number | null {
  let until: number | null = null;
  for (const kind of BOOST_KINDS) {
    const boost = state.premium.boosts[kind];
    if (boost === null) continue;
    if (boost.untilMs === null) return FOREVER_MS;
    if (boost.untilMs > state.nowMs) {
      until = Math.max(until ?? 0, realNowMs + boost.untilMs - state.nowMs);
    }
  }
  return until;
}

/** Columns that mirror a stored state (stored at real time `realNowMs`) for the rich list. */
export function summary(state: GameState, realNowMs: number) {
  const worth = totalWorth(state);
  return {
    companyName: state.company.name,
    netWorth: worth,
    netWorthUsdCents: toUsdCents(state, worth),
    dailyProfit: state.country === HOME_COUNTRY ? 0n : earningPower(state),
    boostedUntilRealMs: boostedUntil(state, realNowMs),
    frame: state.cosmetics.frame,
    title: state.cosmetics.title,
    stars: state.holding.stars,
  };
}

/** A game as the API returns it: the state at `serverNowMs` and its version. */
export interface GameSnapshot {
  version: number;
  serverNowMs: number;
  state: GameState;
}

export type ActionResult =
  | { kind: 'applied'; snapshot: GameSnapshot }
  | { kind: 'replayed'; snapshot: GameSnapshot }
  | { kind: 'conflict'; snapshot: GameSnapshot }
  | { kind: 'refused'; code: GameError['code']; snapshot: GameSnapshot }
  | { kind: 'key_reused' };

export type ImportResult =
  | { kind: 'imported'; snapshot: GameSnapshot }
  | { kind: 'replayed'; snapshot: GameSnapshot }
  | { kind: 'closed' }
  | { kind: 'key_reused' };

export type GameRow = typeof games.$inferSelect;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * A state stored at the real time `savedAtRealMs`, advanced to `nowMs`. Its game clock is tied to
 * the real clock first, so the Turkey calendar (tasks, seasons, weekend events) reads true.
 */
export function passFrom(state: GameState, savedAtRealMs: number, nowMs: number): GameState {
  return passTime(anchorRealClock(state, savedAtRealMs), Math.max(0, nowMs - savedAtRealMs));
}

/** The state of a stored game advanced to `nowMs`, priced at the shared `prices`. */
export function advanced(
  row: Pick<GameRow, 'state' | 'savedAtRealMs'>,
  nowMs: number,
  prices: SharedPrices,
): GameState {
  return priced(passFrom(loadGame(row.state), row.savedAtRealMs, nowMs), prices);
}

/**
 * The main game with every branch as it was last stored, at the main game's rates. Branches are
 * read without a lock: what the main game knows of them is a record, never money.
 */
export async function withBranches(
  db: Db | Tx,
  accountId: string,
  main: GameState,
): Promise<GameState> {
  const countries = openedCountries(main);
  if (countries.length === 0) return main;
  const rows = await db
    .select({ slot: games.slot, worth: games.netWorth, dailyProfit: games.dailyProfit })
    .from(games)
    .where(and(eq(games.accountId, accountId), inArray(games.slot, countries)));
  let next = main;
  for (const { slot, ...books } of rows) {
    if (isAbroadCountry(slot)) next = recordBranch(next, slot, books);
  }
  return next;
}

/** Creates the game of every country the main game has opened that has none yet. */
export async function createBranches(
  tx: Tx,
  accountId: string,
  main: GameState,
  nowMs: number,
): Promise<void> {
  const prices = await readShared(tx);
  for (const country of openedCountries(main)) {
    if ((await findGame(tx, accountId, country)) !== undefined) continue;
    const branch = newBranch(country, {
      seed: randomInt(0, 2 ** 32),
      companyName: main.company.name,
      msPerGameDay: main.msPerGameDay,
    });
    const state = priced(anchorRealClock(branch, nowMs), prices);
    await tx.insert(games).values({
      accountId,
      slot: country,
      state: saveGame(state),
      version: 0,
      savedAtRealMs: nowMs,
      importClosed: true,
      ...summary(state, nowMs),
    });
  }
}

export function requestHash(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

/** Creates the first game of an account. */
export async function createGame(
  db: Db | Tx,
  accountId: string,
  companyName: string,
  nowMs: number,
  provinceId?: string,
): Promise<void> {
  const state = priced(
    anchorRealClock(
      newGame({
        seed: randomInt(0, 2 ** 32),
        companyName,
        ...(provinceId === undefined ? {} : { provinceId }),
      }),
      nowMs,
    ),
    await readShared(db),
  );
  await db.insert(games).values({
    accountId,
    slot: MAIN,
    state: saveGame(state),
    version: 0,
    savedAtRealMs: nowMs,
    ...summary(state, nowMs),
  });
}

function gameOf(accountId: string, slot: string) {
  return and(eq(games.accountId, accountId), eq(games.slot, slot));
}

export async function lockGame(tx: Tx, accountId: string, slot: string = MAIN): Promise<GameRow> {
  const [row] = await tx.select().from(games).where(gameOf(accountId, slot)).for('update');
  if (row === undefined) throw new Error(`account ${accountId} has no game in ${slot}`);
  return row;
}

/** The stored game of a slot, or undefined. */
export async function findGame(
  db: Db | Tx,
  accountId: string,
  slot: string,
): Promise<GameRow | undefined> {
  const [row] = await db.select().from(games).where(gameOf(accountId, slot));
  return row;
}

/**
 * The game advanced to now. When the stored state is older than `checkpointMs`, or a milestone was
 * just reached, the advanced state is written back (a checkpoint), so later requests start from a
 * recent state. A checkpoint is not
 * a player action: it keeps the version, and it is skipped if an action got there first.
 */
export async function syncGame(
  db: Db,
  accountId: string,
  nowMs: number,
  checkpointMs: number,
  slot: string = MAIN,
): Promise<GameSnapshot> {
  const row = await findGame(db, accountId, slot);
  if (row === undefined) throw new Error(`account ${accountId} has no game in ${slot}`);
  const before = loadGame(row.state);
  const passed = priced(passFrom(before, row.savedAtRealMs, nowMs), await readShared(db));
  const state = await withBranches(db, accountId, passed);
  // A milestone the player is about to see is stored at once: its time depends on when it was
  // noticed, so a later recomputation from an older checkpoint could move it.
  const newMilestone = MILESTONE_KINDS.some(
    (kind) => before.milestones[kind] === null && state.milestones[kind] !== null,
  );
  if (newMilestone || nowMs - row.savedAtRealMs >= checkpointMs) {
    await db
      .update(games)
      .set({
        state: saveGame(state),
        savedAtRealMs: nowMs,
        updatedAt: new Date(nowMs),
        ...summary(state, nowMs),
      })
      .where(
        and(
          gameOf(accountId, slot),
          eq(games.version, row.version),
          eq(games.savedAtRealMs, row.savedAtRealMs),
        ),
      );
  }
  return { version: row.version, serverNowMs: nowMs, state };
}

/** A stored request with this key: the same body is a replay, another body is an error. */
export async function previous(
  tx: Tx,
  accountId: string,
  key: string,
  hash: string,
): Promise<'none' | 'same' | 'other'> {
  const [found] = await tx
    .select({ requestHash: idempotencyKeys.requestHash })
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.accountId, accountId), eq(idempotencyKeys.key, key)));
  if (found === undefined) return 'none';
  return found.requestHash === hash ? 'same' : 'other';
}

export async function store(
  tx: Tx,
  accountId: string,
  state: GameState,
  version: number,
  nowMs: number,
  extra: Partial<Pick<GameRow, 'importClosed'>> = {},
  slot: string = MAIN,
): Promise<void> {
  await tx
    .update(games)
    .set({
      state: saveGame(state),
      version,
      savedAtRealMs: nowMs,
      updatedAt: new Date(nowMs),
      ...summary(state, nowMs),
      ...extra,
    })
    .where(gameOf(accountId, slot));
}

/**
 * Applies one player intent, exactly once per idempotency key. The client names the version it
 * acted on; if the game changed since (another device), the action is refused with the current
 * state so the player can decide again.
 */
export async function applyAction(
  db: Db,
  accountId: string,
  input: { key: string; bodyHash: string; version: number; intent: Intent },
  nowMs: number,
  slot: string = MAIN,
): Promise<ActionResult> {
  return db.transaction(async (tx) => {
    const row = await lockGame(tx, accountId, slot);
    const seen = await previous(tx, accountId, input.key, input.bodyHash);
    if (seen === 'other') return { kind: 'key_reused' };
    const state = await withBranches(tx, accountId, advanced(row, nowMs, await readShared(tx)));
    const snapshot = (s: GameState, version: number): GameSnapshot => ({
      version,
      serverNowMs: nowMs,
      state: s,
    });
    if (seen === 'same') return { kind: 'replayed', snapshot: snapshot(state, row.version) };
    if (input.version !== row.version) {
      return { kind: 'conflict', snapshot: snapshot(state, row.version) };
    }
    let next: GameState;
    try {
      next = applyIntent(state, input.intent);
    } catch (e) {
      if (e instanceof GameError) {
        return { kind: 'refused', code: e.code, snapshot: snapshot(state, row.version) };
      }
      throw e;
    }
    const version = row.version + 1;
    await store(
      tx,
      accountId,
      next,
      version,
      nowMs,
      slot === MAIN ? { importClosed: true } : {},
      slot,
    );
    await tx
      .insert(idempotencyKeys)
      .values({ accountId, key: input.key, requestHash: input.bodyHash, version });
    return { kind: 'applied', snapshot: snapshot(next, version) };
  });
}

/**
 * Replaces a fresh account's game with the save a device kept locally before the server existed.
 * Allowed once, and only before the first action; the local save is advanced by the real time
 * since it was written (never from a time in the future).
 */
export async function importLocalSave(
  db: Db,
  accountId: string,
  input: { key: string; bodyHash: string; save: string; savedAtRealMs: number },
  nowMs: number,
): Promise<ImportResult> {
  // Saves from before the server had no store: paid gold and boosts never come in through one
  // (only verified store purchases grant them). Ar-Ge and holding stars are earned on the server
  // only, so a local save brings none. Crises are rolled afresh from the seed (a local save cannot
  // put them off) and insurance starts empty (policies are bought on the server). The state's
  // trust is earned with public work, which only the server awards, so its record starts empty; the
  // contract desk opens afresh, so no order comes in at a made-up price. The
  // record behind tasks, collections and achievements starts empty, as they give gold.
  const loaded = loadGame(input.save);
  if (isSideGame(loaded)) throw new GameError('INVALID_INPUT', 'only a main game is imported');
  const local = {
    ...loaded,
    premium: emptyPremium(),
    research: noResearchState(),
    holding: noHolding(),
    hazards: newHazards(loaded.seed, loaded.nowMs, loaded.msPerGameDay),
    insurance: noInsurance(),
    stateWork: newStateWork(loaded.seed, loaded.nowMs, loaded.msPerGameDay),
    desk: newDesk(loaded.seed, loaded.nowMs, loaded.msPerGameDay),
    stats: zeroStats(),
    tasks: noTasks(),
    collections: noCollections(),
    achievements: noAchievements(),
    // Countries and the waste business are opened on the server only.
    abroad: {},
    waste: noWaste(),
  };
  return db.transaction(async (tx) => {
    const row = await lockGame(tx, accountId);
    const seen = await previous(tx, accountId, input.key, input.bodyHash);
    if (seen === 'other') return { kind: 'key_reused' };
    if (seen === 'same') {
      return {
        kind: 'replayed',
        snapshot: {
          version: row.version,
          serverNowMs: nowMs,
          state: advanced(row, nowMs, await readShared(tx)),
        },
      };
    }
    if (row.importClosed || row.version !== 0) return { kind: 'closed' };
    const savedAt = Math.min(Math.max(0, input.savedAtRealMs), nowMs);
    const state = priced(passFrom(local, savedAt, nowMs), await readShared(tx));
    const version = row.version + 1;
    await store(tx, accountId, state, version, nowMs, { importClosed: true });
    await tx.update(accounts).set({ importedLocalSave: true }).where(eq(accounts.id, accountId));
    await tx
      .insert(idempotencyKeys)
      .values({ accountId, key: input.key, requestHash: input.bodyHash, version });
    return { kind: 'imported', snapshot: { version, serverNowMs: nowMs, state } };
  });
}

/** Whether the account can still import a local save. */
export async function importOpen(db: Db, accountId: string): Promise<boolean> {
  const [row] = await db
    .select({ importClosed: games.importClosed, version: games.version })
    .from(games)
    .where(gameOf(accountId, MAIN));
  return row !== undefined && !row.importClosed && row.version === 0;
}
