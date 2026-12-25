/**
 * Countries abroad: opening one with in-game money, and moving money between two countries of the
 * same account. Each country is a game of its own in the slot named after it.
 */
import {
  HOME_COUNTRY,
  type AbroadCountry,
  type CountryId,
  type FxRates,
  type TransferQuote,
} from '@tycoon/economy';
import {
  GameError,
  countryQuote,
  netWorth,
  openCountry,
  sendMoney,
  type Branch,
  type CountryQuote,
  type GameState,
  type Transfer,
} from '@tycoon/game-core';
import type { Db } from './db/client';
import { idempotencyKeys } from './db/schema';
import {
  MAIN,
  advanced,
  createBranches,
  findGame,
  lockGame,
  previous,
  readShared,
  store,
  syncGame,
  withBranches,
  type ActionResult,
  type GameSnapshot,
  type Tx,
} from './games';

/** The game slot of a country. */
export function countrySlot(country: CountryId): string {
  return country === HOME_COUNTRY ? MAIN : country;
}

export interface CountriesView {
  /** What the next country costs in game. */
  quote: CountryQuote;
  /** Net worth of the main game alone. */
  homeWorth: bigint;
  /** The branches abroad, in lira. */
  abroad: Partial<Record<AbroadCountry, Branch>>;
  rates: FxRates;
}

/** What the world screen shows, whichever country the player is in. */
export async function countriesView(
  db: Db,
  accountId: string,
  nowMs: number,
  checkpointMs: number,
): Promise<CountriesView> {
  const { state } = await syncGame(db, accountId, nowMs, checkpointMs);
  return {
    quote: countryQuote(state),
    homeWorth: netWorth(state).total,
    abroad: state.abroad,
    rates: { usd_try: state.market.usd_try, eur_try: state.market.eur_try },
  };
}

interface Request {
  key: string;
  bodyHash: string;
  version: number;
}

function snapshotAt(nowMs: number, state: GameState, version: number): GameSnapshot {
  return { version, serverNowMs: nowMs, state };
}

async function done(tx: Tx, accountId: string, input: Request, version: number): Promise<void> {
  await tx
    .insert(idempotencyKeys)
    .values({ accountId, key: input.key, requestHash: input.bodyHash, version });
}

/** Opens a country with the main game's money and creates its game, once per idempotency key. */
export async function openCountryFor(
  db: Db,
  accountId: string,
  input: Request & { country: unknown },
  nowMs: number,
): Promise<ActionResult> {
  return db.transaction(async (tx) => {
    const row = await lockGame(tx, accountId);
    const seen = await previous(tx, accountId, input.key, input.bodyHash);
    if (seen === 'other') return { kind: 'key_reused' };
    const passed = advanced(row, nowMs, await readShared(tx));
    const state = await withBranches(tx, accountId, passed);
    const now = snapshotAt(nowMs, state, row.version);
    if (seen === 'same') return { kind: 'replayed', snapshot: now };
    if (input.version !== row.version) return { kind: 'conflict', snapshot: now };
    let next: GameState;
    try {
      next = openCountry(state, input.country);
    } catch (e) {
      if (e instanceof GameError) return { kind: 'refused', code: e.code, snapshot: now };
      throw e;
    }
    const version = row.version + 1;
    await store(tx, accountId, next, version, nowMs, { importClosed: true });
    await createBranches(tx, accountId, next, nowMs);
    await done(tx, accountId, input, version);
    return { kind: 'applied', snapshot: snapshotAt(nowMs, next, version) };
  });
}

export type TransferResult =
  | Exclude<ActionResult, { kind: 'applied' }>
  | { kind: 'applied'; snapshot: GameSnapshot; quote: TransferQuote }
  /** The account has no game in the receiving country. */
  | { kind: 'not_opened' };

/**
 * Sends money from one country's game to another's at the live rate, once per idempotency key. The
 * answer holds the sender's game. The receiver's version stays: receiving is not a player action
 * there.
 */
export async function transferMoney(
  db: Db,
  accountId: string,
  input: Request & { from: CountryId; to: CountryId; amount: bigint },
  nowMs: number,
): Promise<TransferResult> {
  const [fromSlot, toSlot] = [countrySlot(input.from), countrySlot(input.to)];
  if ((await findGame(db, accountId, toSlot)) === undefined) return { kind: 'not_opened' };
  return db.transaction(async (tx) => {
    // Both rows are locked in one fixed order, so two transfers never wait for each other.
    const [first, second] = [fromSlot, toSlot].sort() as [string, string];
    const firstRow = await lockGame(tx, accountId, first);
    const secondRow = await lockGame(tx, accountId, second);
    const [fromRow, toRow] = first === fromSlot ? [firstRow, secondRow] : [secondRow, firstRow];
    const seen = await previous(tx, accountId, input.key, input.bodyHash);
    if (seen === 'other') return { kind: 'key_reused' };
    const prices = await readShared(tx);
    const sender = await withBranches(tx, accountId, advanced(fromRow, nowMs, prices));
    const now = snapshotAt(nowMs, sender, fromRow.version);
    if (seen === 'same') return { kind: 'replayed', snapshot: now };
    if (input.version !== fromRow.version) return { kind: 'conflict', snapshot: now };
    let moved: Transfer;
    try {
      moved = sendMoney(sender, advanced(toRow, nowMs, prices), input.amount, prices.market);
    } catch (e) {
      if (e instanceof GameError) return { kind: 'refused', code: e.code, snapshot: now };
      throw e;
    }
    const version = fromRow.version + 1;
    let answer = moved.from;
    // The branch is stored first, so the main game's record of it already has the new worth.
    const sides = [
      { slot: fromSlot, state: moved.from, version, sender: true },
      { slot: toSlot, state: moved.to, version: toRow.version, sender: false },
    ].sort((a, b) => Number(a.slot === MAIN) - Number(b.slot === MAIN));
    for (const side of sides) {
      const state = await withBranches(tx, accountId, side.state);
      if (side.sender) answer = state;
      const extra = side.slot === MAIN ? { importClosed: true } : {};
      await store(tx, accountId, state, side.version, nowMs, extra, side.slot);
    }
    await done(tx, accountId, input, version);
    return {
      kind: 'applied',
      snapshot: snapshotAt(nowMs, answer, version),
      quote: moved.quote,
    };
  });
}
