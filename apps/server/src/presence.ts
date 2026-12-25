/**
 * Who is playing and who may: at most once a minute per account, a request notes the time the
 * player was seen and checks that the account is open. Closing an account clears its minute, so
 * the check runs again on the very next request.
 */
import { and, eq, isNull, lte, or } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Db } from './db/client';
import { accounts } from './db/schema';

export const SEEN_EVERY_MS = 60_000;
/** Stands for "for good" in bannedUntilMs. */
export const FOR_GOOD = Number.MAX_SAFE_INTEGER;

export interface Ban {
  /** Real ms, or null for good. */
  untilMs: number | null;
  reason: string;
}

const seenKey = (accountId: string) => `seen:${accountId}`;

/** The ban that applies at `nowMs`, if any. */
export function banAt(
  row: { bannedUntilMs: number | null; banReason: string | null },
  nowMs: number,
): Ban | null {
  if (row.bannedUntilMs === null || row.bannedUntilMs <= nowMs) return null;
  return {
    untilMs: row.bannedUntilMs === FOR_GOOD ? null : row.bannedUntilMs,
    reason: row.banReason ?? '',
  };
}

/** Notes that the player is here. Returns the ban if the account is closed. */
export async function checkIn(
  db: Db,
  redis: Redis,
  accountId: string,
  nowMs: number,
): Promise<Ban | null> {
  const first = await redis.set(seenKey(accountId), '1', 'PX', SEEN_EVERY_MS, 'NX');
  if (first === null) return null;
  const [open] = await db
    .update(accounts)
    .set({ lastSeenAtMs: nowMs })
    .where(
      and(
        eq(accounts.id, accountId),
        or(isNull(accounts.bannedUntilMs), lte(accounts.bannedUntilMs, nowMs)),
      ),
    )
    .returning({ id: accounts.id });
  if (open !== undefined) return null;
  // Closed: check again on the next request too.
  await forgetPresence(redis, accountId);
  const [row] = await db
    .select({ bannedUntilMs: accounts.bannedUntilMs, banReason: accounts.banReason })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  return row === undefined ? null : banAt(row, nowMs);
}

/** Makes the next request of the account check it again. */
export async function forgetPresence(redis: Redis, accountId: string): Promise<void> {
  await redis.del(seenKey(accountId));
}

/** The running copies of the game server, by the last time each was heard of. */
const SERVERS = 'servers';
export const SERVER_SILENT_MS = 60_000;

export async function reportServer(redis: Redis, id: string, nowMs: number): Promise<void> {
  await redis.zadd(SERVERS, nowMs, id);
  await redis.zremrangebyscore(SERVERS, '-inf', nowMs - SERVER_SILENT_MS);
}

export async function removeServer(redis: Redis, id: string): Promise<void> {
  await redis.zrem(SERVERS, id);
}

export async function serversRunning(redis: Redis, nowMs: number): Promise<number> {
  return redis.zcount(SERVERS, nowMs - SERVER_SILENT_MS, '+inf');
}

/**
 * The address new accounts are counted by: an IPv4 address, or the /64 network of an IPv6 one
 * (a home gets a whole /64 to itself).
 */
export function addressKey(ip: string): string {
  const v4 = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
  if (!v4.includes(':')) return v4;
  const [head = '', tail] = v4.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, '').toLowerCase())
    .join(':');
}
