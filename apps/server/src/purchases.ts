/**
 * Store purchases. A device sends the store's purchase token after a purchase; the server looks it
 * up at the store, grants the product to the account's main game (a province abroad to that country's
 * game) once per token, and then tells
 * the store the product was delivered. A product the game refuses (the starter pack again, a boost
 * already running for good) is left undelivered, so Google refunds it.
 */
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Product } from '@tycoon/economy';
import { GameError, grantProduct } from '@tycoon/game-core';
import type { Db } from './db/client';
import { purchases } from './db/schema';
import {
  MAIN,
  advanced,
  createBranches,
  lockGame,
  readShared,
  store,
  withBranches,
  type GameSnapshot,
} from './games';
import { PlayError, type PlayStore } from './play';

export type PurchaseResult =
  | { kind: 'granted'; snapshot: GameSnapshot }
  | { kind: 'replayed'; snapshot: GameSnapshot }
  /** The store does not know the token, or the purchase is not (yet) paid. */
  | { kind: 'invalid'; code: 'PURCHASE_INVALID' | 'PURCHASE_PENDING' | 'PURCHASE_USED' }
  /** The token was granted to another account. */
  | { kind: 'taken' }
  | { kind: 'refused'; code: GameError['code'] };

export function tokenHash(platform: string, token: string): string {
  return createHash('sha256').update(`${platform}:${token}`).digest('hex');
}

/** Bought once for good (acknowledged); everything else can be bought again (consumed). */
export function oneTime(product: Product): boolean {
  return product.type === 'starter' || (product.type === 'boost' && product.days === null);
}

/** Tells the store the purchase was delivered; marks it so a replay does not ask again. */
async function finish(db: Db, play: PlayStore, product: Product, token: string): Promise<void> {
  if (oneTime(product)) await play.acknowledge(product.id, token);
  else await play.consume(product.id, token);
  await db
    .update(purchases)
    .set({ finished: true })
    .where(eq(purchases.tokenHash, tokenHash('android', token)));
}

/**
 * Redeems a Google Play purchase for `accountId`. `onFinishError` hears about a store that could
 * not be told of the delivery; the grant stands and a replay of the same token tries again.
 */
export async function redeemPlayPurchase(
  db: Db,
  play: PlayStore,
  accountId: string,
  product: Product,
  token: string,
  nowMs: number,
  onFinishError: (error: unknown) => void,
  target?: string,
  slot: string = MAIN,
): Promise<PurchaseResult> {
  const hash = tokenHash('android', token);
  const [seen] = await db.select().from(purchases).where(eq(purchases.tokenHash, hash));
  if (seen !== undefined && seen.accountId !== accountId) return { kind: 'taken' };
  if (seen === undefined) {
    let bought;
    try {
      bought = await play.purchase(product.id, token);
    } catch (e) {
      // Google answers 400/404/410 for tokens it does not know for this product.
      if (e instanceof PlayError && e.status >= 400 && e.status < 500) {
        return { kind: 'invalid', code: 'PURCHASE_INVALID' };
      }
      throw e;
    }
    if (bought.purchaseState === 2) return { kind: 'invalid', code: 'PURCHASE_PENDING' };
    if (bought.purchaseState !== 0) return { kind: 'invalid', code: 'PURCHASE_INVALID' };
    // Consumed or acknowledged but not by us: it was delivered somewhere else.
    if (bought.consumptionState === 1 || bought.acknowledgementState === 1) {
      return { kind: 'invalid', code: 'PURCHASE_USED' };
    }
    const outcome = await db
      .transaction(async (tx) => {
        const [claimed] = await tx
          .insert(purchases)
          .values({
            tokenHash: hash,
            platform: 'android',
            accountId,
            productId: product.id,
            orderId: bought.orderId,
          })
          .onConflictDoNothing()
          .returning();
        // Another request with the same token got there first: answer as a replay.
        if (claimed === undefined) return null;
        const row = await lockGame(tx, accountId, slot);
        const state = await withBranches(tx, accountId, advanced(row, nowMs, await readShared(tx)));
        // A refusal throws, which rolls the claim back too: the purchase stays undelivered.
        const next = grantProduct(state, product.id, target);
        // Not a player action: the version stays, so the player's next action is not refused.
        await store(tx, accountId, next, row.version, nowMs, {}, slot);
        if (product.type === 'country') await createBranches(tx, accountId, next, nowMs);
        return { version: row.version, serverNowMs: nowMs, state: next };
      })
      .catch((e: unknown) => {
        if (e instanceof GameError) return e;
        throw e;
      });
    if (outcome instanceof GameError) return { kind: 'refused', code: outcome.code };
    if (outcome !== null) {
      await finish(db, play, product, token).catch(onFinishError);
      return { kind: 'granted', snapshot: outcome };
    }
  }
  // A replay: the token was granted before (or just now by a concurrent request).
  const [row] = await db.select().from(purchases).where(eq(purchases.tokenHash, hash));
  if (row === undefined || row.accountId !== accountId) return { kind: 'taken' };
  if (!row.finished) {
    await finish(db, play, product, token).catch(onFinishError);
  }
  const game = await db.transaction(async (tx) => {
    const locked = await lockGame(tx, accountId, slot);
    return {
      version: locked.version,
      serverNowMs: nowMs,
      state: await withBranches(tx, accountId, advanced(locked, nowMs, await readShared(tx))),
    };
  });
  return { kind: 'replayed', snapshot: game };
}
