/** Hands out the gifts that are running: each account's main game takes each gift once. */
import { grantGift } from '@tycoon/game-core';
import type { Db } from './db/client';
import { giftClaims } from './db/schema';
import { MAIN, advanced, lockGame, readShared, store } from './games';
import type { GiftRow } from './notices';

/** Gives `gift` to the account unless it already has it. */
export async function takeGift(
  db: Db,
  accountId: string,
  gift: GiftRow,
  nowMs: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .insert(giftClaims)
      .values({ giftId: gift.id, accountId, atMs: nowMs })
      .onConflictDoNothing()
      .returning();
    if (claimed === undefined) return false;
    const row = await lockGame(tx, accountId, MAIN);
    const next = grantGift(advanced(row, nowMs, await readShared(tx)), gift);
    // Not a player action: the version stays, so the player's next action is not refused.
    await store(tx, accountId, next, row.version, nowMs);
    return true;
  });
}

/** Remembers who has taken what, so a player who syncs every few seconds costs no lookup. */
export class GiftDesk {
  private readonly taken = new Map<number, Set<string>>();

  constructor(private readonly db: Db) {}

  async give(accountId: string, running: readonly GiftRow[], nowMs: number): Promise<void> {
    for (const id of this.taken.keys()) {
      if (!running.some((g) => g.id === id)) this.taken.delete(id);
    }
    for (const gift of running) {
      const known = this.taken.get(gift.id) ?? new Set<string>();
      if (known.has(accountId)) continue;
      await takeGift(this.db, accountId, gift, nowMs);
      known.add(accountId);
      this.taken.set(gift.id, known);
    }
  }
}
