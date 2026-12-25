/**
 * What the owner has switched on for everyone: maintenance, announcements and gifts. The admin
 * panel writes them to the database and says so on the live channel; every running server keeps a
 * copy and reads it again then (and every few seconds, in case a message was missed).
 */
import { asc, eq, gt } from 'drizzle-orm';
import type { Db } from './db/client';
import { announcements, gifts, serverSettings } from './db/schema';

export interface Maintenance {
  /** What the players are told. */
  text: string;
  sinceMs: number;
}

export interface Announcement {
  id: number;
  text: string;
  endsAtMs: number;
}

export type GiftRow = typeof gifts.$inferSelect;

export interface NoticeBoard {
  maintenance: Maintenance | null;
  announcements: Announcement[];
  gifts: GiftRow[];
}

const MAINTENANCE = 'maintenance';

/** The notices that run at `nowMs`. */
export async function readNotices(db: Db, nowMs: number): Promise<NoticeBoard> {
  const [setting] = await db
    .select({ value: serverSettings.value })
    .from(serverSettings)
    .where(eq(serverSettings.key, MAINTENANCE));
  return {
    maintenance: setting === undefined ? null : (JSON.parse(setting.value) as Maintenance),
    announcements: await db
      .select({
        id: announcements.id,
        text: announcements.text,
        endsAtMs: announcements.endsAtMs,
      })
      .from(announcements)
      .where(gt(announcements.endsAtMs, nowMs))
      .orderBy(asc(announcements.id)),
    gifts: await db.select().from(gifts).where(gt(gifts.endsAtMs, nowMs)).orderBy(asc(gifts.id)),
  };
}

/** Switches maintenance on (with what the players are told) or off (null). */
export async function writeMaintenance(
  db: Pick<Db, 'insert' | 'delete'>,
  maintenance: Maintenance | null,
): Promise<void> {
  if (maintenance === null) {
    await db.delete(serverSettings).where(eq(serverSettings.key, MAINTENANCE));
    return;
  }
  const value = JSON.stringify(maintenance);
  await db
    .insert(serverSettings)
    .values({ key: MAINTENANCE, value })
    .onConflictDoUpdate({ target: serverSettings.key, set: { value } });
}

/** This server's copy of the notices. */
export class Notices {
  private board: NoticeBoard = { maintenance: null, announcements: [], gifts: [] };

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
  ) {}

  async reload(): Promise<void> {
    this.board = await readNotices(this.db, this.now());
  }

  get maintenance(): Maintenance | null {
    return this.board.maintenance;
  }

  get announcements(): Announcement[] {
    return this.board.announcements.filter((a) => a.endsAtMs > this.now());
  }

  get gifts(): GiftRow[] {
    return this.board.gifts.filter((g) => g.endsAtMs > this.now());
  }
}
