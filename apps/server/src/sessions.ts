/**
 * Bearer-token sessions. The database keeps a sha256 of each token; Redis caches token → account
 * so most requests need no database round trip to authenticate.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Db } from './db/client';
import { sessions } from './db/schema';

const DAY_MS = 86_400_000;

export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function cacheKey(hash: string): string {
  return `sess:${hash}`;
}

export async function createSession(
  db: Db,
  redis: Redis,
  accountId: string,
  ttlDays: number,
  nowMs: number,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const hash = tokenHash(token);
  const expiresAt = new Date(nowMs + ttlDays * DAY_MS);
  await db.insert(sessions).values({ tokenHash: hash, accountId, expiresAt });
  await redis.set(cacheKey(hash), accountId, 'PX', ttlDays * DAY_MS);
  return token;
}

/** The account a token belongs to, or null for an unknown or expired token. */
export async function resolveSession(
  db: Db,
  redis: Redis,
  token: string,
  nowMs: number,
): Promise<string | null> {
  const hash = tokenHash(token);
  const cached = await redis.get(cacheKey(hash));
  if (cached !== null) return cached;
  const [row] = await db
    .select({ accountId: sessions.accountId, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hash), gt(sessions.expiresAt, new Date(nowMs))));
  if (row === undefined) return null;
  await redis.set(cacheKey(hash), row.accountId, 'PX', row.expiresAt.getTime() - nowMs);
  return row.accountId;
}

export async function deleteSession(db: Db, redis: Redis, token: string): Promise<void> {
  const hash = tokenHash(token);
  await db.delete(sessions).where(eq(sessions.tokenHash, hash));
  await redis.del(cacheKey(hash));
}

/**
 * Counts one attempt in a fixed window and says whether the caller is still under `limit`.
 * Used to slow down password guessing.
 */
export async function underRateLimit(
  redis: Redis,
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const count = await redis.incr(`rl:${key}`);
  if (count === 1) await redis.pexpire(`rl:${key}`, windowMs);
  return count <= limit;
}
