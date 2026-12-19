/**
 * Public tenders. One opens every TENDERS.intervalMs with sealed bids from a few rivals; players
 * bid until it closes. At the close the lowest valid bid wins: a rival books its margin, a player's
 * game is awarded the contract (game-core awardContract pays the building cost). A player who
 * cannot pay, or was banned from state work after bidding, loses the tender to the next bidder.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, lte } from 'drizzle-orm';
import {
  RIVALS,
  TENDERS,
  constructionCostIndexBp,
  createRng,
  generateTender,
  rankTenderBids,
  rivalTenderBids,
  validTenderBid,
  type TenderKind,
} from '@tycoon/economy';
import {
  GameError,
  POPULATION_WEIGHT,
  awardContract,
  districtAtPopulation,
  isBanned,
} from '@tycoon/game-core';
import type { Db } from './db/client';
import { games, rivals, tenderBids, tenders } from './db/schema';
import { MAIN, advanced, findGame, lockGame, readShared, store } from './games';
import { readPrices } from './market';
import { PLAYER, RIVAL } from './stocks';

type TenderRow = typeof tenders.$inferSelect;

/** Tender number of a real time. */
export function tenderNumber(nowMs: number): number {
  return Math.floor(nowMs / TENDERS.intervalMs);
}

function tenderRng(id: number) {
  const digest = createHash('sha256').update(`tender:${id}`).digest();
  return createRng(digest.readUInt32BE(0));
}

/** Opens the tender of the current interval (once) with its rivals' sealed bids. */
export async function openTender(db: Db, nowMs: number): Promise<TenderRow | null> {
  const id = tenderNumber(nowMs);
  const costIndex = constructionCostIndexBp(await readPrices(db));
  const rng = tenderRng(id);
  // Tenders come from all of Turkey, more often where more people live.
  const spec = generateTender(rng, POPULATION_WEIGHT, costIndex);
  const opensAtMs = id * TENDERS.intervalMs;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(tenders)
      .values({
        id,
        kind: spec.kind,
        districtId: districtAtPopulation(spec.districtIndex).id,
        m2: spec.m2,
        durationDays: spec.durationDays,
        estimate: spec.estimate,
        ceiling: spec.ceiling,
        floor: spec.floor,
        opensAtMs,
        closesAtMs: opensAtMs + TENDERS.biddingMs,
        status: 'open',
      })
      .onConflictDoNothing()
      .returning();
    if (row === undefined) return null;
    for (const bid of rivalTenderBids(rng, spec)) {
      await tx.insert(tenderBids).values({
        tenderId: id,
        bidderKind: RIVAL,
        bidderId: bid.bidder,
        amount: bid.amount,
        atMs: opensAtMs,
      });
    }
    return row;
  });
}

export interface TenderResult {
  id: number;
  status: 'awarded' | 'void';
  winnerKind: 'player' | 'rival' | null;
  winnerId: string | null;
  bid: bigint | null;
}

/** Closes one tender (once): the lowest valid bid that can take the contract wins. */
export async function closeTender(db: Db, id: number, nowMs: number): Promise<TenderResult | null> {
  return db.transaction(async (tx) => {
    const [tender] = await tx.select().from(tenders).where(eq(tenders.id, id)).for('update');
    if (tender === undefined || tender.status !== 'open' || tender.closesAtMs > nowMs) return null;
    const bids = await tx.select().from(tenderBids).where(eq(tenderBids.tenderId, id));
    const ranked = rankTenderBids(
      bids.map((b) => ({ bidder: `${b.bidderKind}|${b.bidderId}`, amount: b.amount, seq: b.seq })),
    );
    const shared = await readShared(tx);
    for (const bid of ranked) {
      const [kind, bidder] = bid.bidder.split('|') as [string, string];
      if (kind === RIVAL) {
        const [rival] = await tx.select().from(rivals).where(eq(rivals.id, bidder)).for('update');
        if (rival === undefined) continue;
        await tx
          .update(rivals)
          .set({ cash: rival.cash + bid.amount - tender.estimate })
          .where(eq(rivals.id, bidder));
      } else {
        const row = await lockGame(tx, bidder, MAIN);
        let state;
        try {
          state = awardContract(advanced(row, nowMs, shared), {
            tenderId: String(id),
            kind: tender.kind as TenderKind,
            districtId: tender.districtId,
            m2: tender.m2,
            durationDays: tender.durationDays,
            bid: bid.amount,
            cost: tender.estimate,
          });
        } catch (e) {
          if (e instanceof GameError) continue;
          throw e;
        }
        // Not a player action: the version stays.
        await store(tx, bidder, state, row.version, nowMs);
      }
      await tx
        .update(tenders)
        .set({ status: 'awarded', winnerKind: kind, winnerId: bidder, winningBid: bid.amount })
        .where(eq(tenders.id, id));
      return {
        id,
        status: 'awarded' as const,
        winnerKind: kind as 'player' | 'rival',
        winnerId: bidder,
        bid: bid.amount,
      };
    }
    await tx.update(tenders).set({ status: 'void' }).where(eq(tenders.id, id));
    return { id, status: 'void' as const, winnerKind: null, winnerId: null, bid: null };
  });
}

/** Opens the current tender and closes every tender whose bidding has ended. */
export async function runTenders(db: Db, nowMs: number): Promise<TenderResult[]> {
  await openTender(db, nowMs);
  const due = await db
    .select({ id: tenders.id })
    .from(tenders)
    .where(and(eq(tenders.status, 'open'), lte(tenders.closesAtMs, nowMs)))
    .orderBy(asc(tenders.id));
  const results: TenderResult[] = [];
  for (const { id } of due) {
    const result = await closeTender(db, id, nowMs);
    if (result !== null) results.push(result);
  }
  return results;
}

export type BidResult =
  | { kind: 'placed' }
  | { kind: 'replayed' }
  | {
      kind: 'refused';
      code:
        | 'NO_TENDER'
        | 'TENDER_CLOSED'
        | 'BID_OUT_OF_RANGE'
        | 'LOW_REPUTATION'
        | 'ALREADY_BID'
        | 'PROVINCE_CLOSED'
        | 'CONTRACTING_BANNED';
    };

/** A player's sealed bid: one per tender, inside the accepted range, with enough reputation. */
export async function placeBid(
  db: Db,
  accountId: string,
  id: number,
  amount: bigint,
  nowMs: number,
): Promise<BidResult> {
  return db.transaction(async (tx) => {
    // Locking the tender keeps a bid from arriving while the tender closes.
    const [tender] = await tx.select().from(tenders).where(eq(tenders.id, id)).for('update');
    if (tender === undefined) return { kind: 'refused', code: 'NO_TENDER' };
    if (tender.status !== 'open' || tender.closesAtMs <= nowMs) {
      return { kind: 'refused', code: 'TENDER_CLOSED' };
    }
    const [existing] = await tx
      .select()
      .from(tenderBids)
      .where(
        and(
          eq(tenderBids.tenderId, id),
          eq(tenderBids.bidderKind, PLAYER),
          eq(tenderBids.bidderId, accountId),
        ),
      );
    if (existing !== undefined) {
      return existing.amount === amount
        ? { kind: 'replayed' }
        : { kind: 'refused', code: 'ALREADY_BID' };
    }
    if (!validTenderBid(tender, amount)) return { kind: 'refused', code: 'BID_OUT_OF_RANGE' };
    const row = await findGame(tx, accountId, MAIN);
    if (row === undefined) throw new Error(`account ${accountId} has no game`);
    const state = advanced(row, nowMs, await readShared(tx));
    if (state.reputationBp < TENDERS.minReputationBp) {
      return { kind: 'refused', code: 'LOW_REPUTATION' };
    }
    // A company caught cheating may not bid for state work while its ban runs.
    if (isBanned(state)) return { kind: 'refused', code: 'CONTRACTING_BANNED' };
    // A company can only build where it has opened the province.
    if (state.districts[tender.districtId] === undefined) {
      return { kind: 'refused', code: 'PROVINCE_CLOSED' };
    }
    await tx.insert(tenderBids).values({
      tenderId: id,
      bidderKind: PLAYER,
      bidderId: accountId,
      amount,
      atMs: nowMs,
    });
    return { kind: 'placed' };
  });
}

export interface TenderView {
  id: number;
  kind: TenderKind;
  districtId: string;
  m2: number;
  durationDays: number;
  estimate: bigint;
  ceiling: bigint;
  floor: bigint;
  opensAtMs: number;
  closesAtMs: number;
  status: 'open' | 'awarded' | 'void';
  bidders: number;
  yourBid: bigint | null;
  /** Closed tenders only. */
  winner: { name: string; you: boolean; rival: boolean } | null;
  winningBid: bigint | null;
}

/** Recent tenders shown besides the open ones. */
export const RECENT_TENDERS = 8;

/** Open tenders and the most recent closed ones; sealed bids of others stay hidden. */
export async function tenderViews(db: Db, viewerId: string | null): Promise<TenderView[]> {
  const rows = await db
    .select()
    .from(tenders)
    .orderBy(desc(tenders.id))
    .limit(RECENT_TENDERS + 2);
  const views: TenderView[] = [];
  for (const t of rows) {
    const bids = await db.select().from(tenderBids).where(eq(tenderBids.tenderId, t.id));
    const mine = bids.find((b) => b.bidderKind === PLAYER && b.bidderId === viewerId);
    let winner: TenderView['winner'] = null;
    if (t.status === 'awarded' && t.winnerId !== null) {
      if (t.winnerKind === RIVAL) {
        const rival = RIVALS.find((r) => r.id === t.winnerId);
        winner = { name: rival?.name ?? t.winnerId, you: false, rival: true };
      } else {
        const [g] = await db
          .select({ name: games.companyName })
          .from(games)
          .where(and(eq(games.accountId, t.winnerId), eq(games.slot, MAIN)));
        winner = { name: g?.name ?? '', you: t.winnerId === viewerId, rival: false };
      }
    }
    views.push({
      id: t.id,
      kind: t.kind as TenderKind,
      districtId: t.districtId,
      m2: t.m2,
      durationDays: t.durationDays,
      estimate: t.estimate,
      ceiling: t.ceiling,
      floor: t.floor,
      opensAtMs: t.opensAtMs,
      closesAtMs: t.closesAtMs,
      status: t.status as TenderView['status'],
      bidders: bids.length,
      yourBid: mine?.amount ?? null,
      winner,
      winningBid: t.status === 'awarded' ? t.winningBid : null,
    });
  }
  return views;
}
