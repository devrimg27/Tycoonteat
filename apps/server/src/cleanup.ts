/**
 * Deletes expired sessions, old idempotency records, and market chart points and news older than
 * their retention. The trade log is kept for audit.
 */
import { lt } from 'drizzle-orm';
import type { Db } from './db/client';
import { idempotencyKeys, marketNews, marketPrices, sessions } from './db/schema';

/** Chart points are kept this long. */
export const PRICE_RETENTION_MS = 3 * 24 * 3_600_000;
/** News items are kept this long. */
export const NEWS_RETENTION_MS = 7 * 24 * 3_600_000;

export async function cleanup(db: Db, nowMs: number, idempotencyTtlHours: number): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date(nowMs)));
  await db
    .delete(idempotencyKeys)
    .where(lt(idempotencyKeys.createdAt, new Date(nowMs - idempotencyTtlHours * 3_600_000)));
  await db.delete(marketPrices).where(lt(marketPrices.atMs, nowMs - PRICE_RETENTION_MS));
  await db.delete(marketNews).where(lt(marketNews.atMs, nowMs - NEWS_RETENTION_MS));
}
