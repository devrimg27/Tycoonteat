/** What the owner can do. Each action and its log entry are one transaction. */
import { and, count, eq, gt } from 'drizzle-orm';
import { grantSupport, renameCompany } from '@tycoon/game-core';
import type { Redis } from 'ioredis';
import type { Db } from '../db/client';
import { accounts, announcements, games, gifts } from '../db/schema';
import { MAIN, advanced, lockGame, readShared, store, type Tx } from '../games';
import { publish } from '../live';
import { readNotices, writeMaintenance } from '../notices';
import { FOR_GOOD, forgetPresence } from '../presence';
import { record, type Act } from './log';

const DAY_MS = 86_400_000;

/** Gifts and announcements that may run at the same time. */
export const MAX_RUNNING_GIFTS = 3;
export const MAX_RUNNING_ANNOUNCEMENTS = 3;

/** No such player, gift or announcement (or it has ended). */
export class NotFound extends Error {}
/** As many of these run already as may at once. */
export class TooMany extends Error {}

async function companyOf(tx: Tx, accountId: string): Promise<string> {
  const [row] = await tx
    .select({ name: games.companyName })
    .from(games)
    .where(and(eq(games.accountId, accountId), eq(games.slot, MAIN)));
  if (row === undefined) throw new NotFound();
  return row.name;
}

/** Gives one player gold and cash (kuruş). */
export async function support(
  db: Db,
  act: Act,
  accountId: string,
  gold: number,
  cash: bigint,
  reason: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const companyName = await companyOf(tx, accountId);
    const detail = { gold, cash: cash.toString() };
    await record(tx, act, { action: 'support', accountId, companyName, detail, reason });
    const row = await lockGame(tx, accountId);
    const state = advanced(row, act.atMs, await readShared(tx));
    // Not a player action: the version stays, so the player's next action is not refused.
    await store(tx, accountId, grantSupport(state, gold, cash), row.version, act.atMs);
  });
}

/** Closes an account for `days`, or for good (null). It is refused from the next request on. */
export async function ban(
  db: Db,
  redis: Redis,
  act: Act,
  accountId: string,
  days: number | null,
  reason: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const companyName = await companyOf(tx, accountId);
    await record(tx, act, { action: 'ban', accountId, companyName, detail: { days }, reason });
    const bannedUntilMs = days === null ? FOR_GOOD : act.atMs + days * DAY_MS;
    await tx
      .update(accounts)
      .set({ bannedUntilMs, banReason: reason })
      .where(eq(accounts.id, accountId));
  });
  await forgetPresence(redis, accountId);
}

export async function unban(db: Db, act: Act, accountId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const companyName = await companyOf(tx, accountId);
    await record(tx, act, { action: 'unban', accountId, companyName, reason });
    await tx
      .update(accounts)
      .set({ bannedUntilMs: null, banReason: null })
      .where(eq(accounts.id, accountId));
  });
}

/** Leaves a player out of the boards, or puts them back. */
export async function setHidden(
  db: Db,
  act: Act,
  accountId: string,
  hidden: boolean,
  reason: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const companyName = await companyOf(tx, accountId);
    await record(tx, act, { action: hidden ? 'hide' : 'show', accountId, companyName, reason });
    await tx.update(accounts).set({ hidden }).where(eq(accounts.id, accountId));
  });
}

/** Renames the company in every game of the account; the main game gets a message. */
export async function rename(
  db: Db,
  act: Act,
  accountId: string,
  name: string,
  reason: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const companyName = await companyOf(tx, accountId);
    await record(tx, act, { action: 'rename', accountId, companyName, detail: { name }, reason });
    const main = await lockGame(tx, accountId);
    const others = await tx
      .select({ slot: games.slot })
      .from(games)
      .where(eq(games.accountId, accountId))
      .orderBy(games.slot);
    const prices = await readShared(tx);
    const next = renameCompany(advanced(main, act.atMs, prices), name, true);
    await store(tx, accountId, next, main.version, act.atMs);
    for (const { slot } of others) {
      if (slot === MAIN) continue;
      const row = await lockGame(tx, accountId, slot);
      const renamed = renameCompany(advanced(row, act.atMs, prices), name, false);
      await store(tx, accountId, renamed, row.version, act.atMs, {}, slot);
    }
  });
}

/** Tells every game server to read the notices again, and every open game the announcements. */
async function tell(db: Db, redis: Redis, nowMs: number): Promise<void> {
  const board = await readNotices(db, nowMs);
  await publish(redis, { type: 'notices', announcements: board.announcements });
}

export async function announce(
  db: Db,
  redis: Redis,
  act: Act,
  text: string,
  minutes: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await record(tx, act, { action: 'announce', detail: { text, minutes } });
    const [running] = await tx
      .select({ n: count() })
      .from(announcements)
      .where(gt(announcements.endsAtMs, act.atMs));
    if ((running?.n ?? 0) >= MAX_RUNNING_ANNOUNCEMENTS) throw new TooMany();
    await tx
      .insert(announcements)
      .values({ text, startsAtMs: act.atMs, endsAtMs: act.atMs + minutes * 60_000 });
  });
  await tell(db, redis, act.atMs);
}

export async function stopAnnouncement(db: Db, redis: Redis, act: Act, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const [stopped] = await tx
      .update(announcements)
      .set({ endsAtMs: act.atMs })
      .where(and(eq(announcements.id, id), gt(announcements.endsAtMs, act.atMs)))
      .returning();
    if (stopped === undefined) throw new NotFound();
    await record(tx, act, { action: 'announce_stop', detail: { text: stopped.text } });
  });
  await tell(db, redis, act.atMs);
}

/** Closes the game to everyone with a text (time goes on offline), or opens it again (null). */
export async function setMaintenance(
  db: Db,
  redis: Redis,
  act: Act,
  text: string | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (text === null) await record(tx, act, { action: 'maintenance_off' });
    else await record(tx, act, { action: 'maintenance_on', detail: { text } });
    await writeMaintenance(tx, text === null ? null : { text, sinceMs: act.atMs });
  });
  await tell(db, redis, act.atMs);
}

/** Starts a gift: every account that comes by within `days` gets it once. */
export async function startGift(
  db: Db,
  redis: Redis,
  act: Act,
  gift: { title: string; gold: number; cashRewards: number; days: number },
): Promise<void> {
  const { days, ...given } = gift;
  await db.transaction(async (tx) => {
    await record(tx, act, { action: 'gift', detail: gift });
    const [running] = await tx
      .select({ n: count() })
      .from(gifts)
      .where(gt(gifts.endsAtMs, act.atMs));
    if ((running?.n ?? 0) >= MAX_RUNNING_GIFTS) throw new TooMany();
    await tx
      .insert(gifts)
      .values({ ...given, startsAtMs: act.atMs, endsAtMs: act.atMs + days * DAY_MS });
  });
  await tell(db, redis, act.atMs);
}

/** Ends a gift early. Those who have it keep it. */
export async function stopGift(db: Db, redis: Redis, act: Act, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const [stopped] = await tx
      .update(gifts)
      .set({ endsAtMs: act.atMs })
      .where(and(eq(gifts.id, id), gt(gifts.endsAtMs, act.atMs)))
      .returning();
    if (stopped === undefined) throw new NotFound();
    await record(tx, act, { action: 'gift_stop', detail: { title: stopped.title } });
  });
  await tell(db, redis, act.atMs);
}
