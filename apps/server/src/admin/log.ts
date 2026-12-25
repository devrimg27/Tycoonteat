/** The record of everything done from the panel. Rows are only ever added. */
import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db } from '../db/client';
import { adminLog } from '../db/schema';
import type { Tx } from '../games';

export const ADMIN_ACTIONS = [
  'login',
  'support',
  'ban',
  'unban',
  'hide',
  'show',
  'rename',
  'announce',
  'announce_stop',
  'maintenance_on',
  'maintenance_off',
  'gift',
  'gift_stop',
] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

/** Who does it, when, and the id of the form it came from. */
export interface Act {
  admin: string;
  atMs: number;
  requestId: string | null;
}

export interface LogEntry {
  action: AdminAction;
  accountId?: string;
  companyName?: string;
  detail?: Record<string, string | number | null>;
  reason?: string;
}

/** The same form was sent twice: it was applied the first time. */
export class AlreadyDone extends Error {}

/** Writes an action down, in the transaction that carries it out. */
export async function record(tx: Tx | Db, act: Act, entry: LogEntry): Promise<void> {
  const [row] = await tx
    .insert(adminLog)
    .values({
      atMs: act.atMs,
      admin: act.admin,
      action: entry.action,
      accountId: entry.accountId ?? null,
      companyName: entry.companyName ?? null,
      detail: JSON.stringify(entry.detail ?? {}),
      reason: entry.reason ?? null,
      requestId: act.requestId,
    })
    .onConflictDoNothing()
    .returning({ id: adminLog.id });
  if (row === undefined) throw new AlreadyDone();
}

export const LOG_PAGE = 50;

/** The newest entries (of one player, or older than `beforeId`). */
export async function readLog(db: Db, of: { accountId?: string; beforeId?: number } = {}) {
  const rows = await db
    .select()
    .from(adminLog)
    .where(
      and(
        of.accountId === undefined ? undefined : eq(adminLog.accountId, of.accountId),
        of.beforeId === undefined ? undefined : lt(adminLog.id, of.beforeId),
      ),
    )
    .orderBy(desc(adminLog.id))
    .limit(LOG_PAGE);
  return rows.map((r) => ({
    id: r.id,
    atMs: r.atMs,
    admin: r.admin,
    action: r.action,
    accountId: r.accountId,
    companyName: r.companyName,
    detail: JSON.parse(r.detail) as Record<string, string | number | null>,
    reason: r.reason,
  }));
}
