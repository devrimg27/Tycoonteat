/** Deletes expired sessions and old idempotency records. */
import { lt } from 'drizzle-orm';
import type { Db } from './db/client';
import { idempotencyKeys, sessions } from './db/schema';

export async function cleanup(db: Db, nowMs: number, idempotencyTtlHours: number): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date(nowMs)));
  await db
    .delete(idempotencyKeys)
    .where(lt(idempotencyKeys.createdAt, new Date(nowMs - idempotencyTtlHours * 3_600_000)));
}
