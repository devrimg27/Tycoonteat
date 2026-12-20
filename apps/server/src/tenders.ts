/**
 * Public tenders and consortium tenders. One opens every TENDERS.intervalMs with sealed bids from a few rivals; players
 * bid until it closes. At the close the lowest valid bid wins: a rival books its margin, a player's
 * game is awarded the contract (game-core awardContract pays the building cost). A player who
 * cannot pay, or was banned from state work after bidding, loses the tender to the next bidder.
 *
 * A rival holding a grudge against a player (game-core tenderRival) answers that player's bid with
 * a sharp bid of its own. Consortium tenders (MEGA_TENDERS) are far bigger and only consortia of
 * 2-4 players bid for them (see consortia.ts); a winning consortium's members each take their
 * share of the price and of the building cost, all of them or none.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, lte, sql } from 'drizzle-orm';
import {
  BP_ONE,
  MEGA_TENDERS,
  RIVALS,
  TENDERS,
  constructionCostIndexBp,
  createRng,
  generateMegaTender,
  generateTender,
  rankTenderBids,
  rivalTenderBids,
  targetTenderBid,
  validTenderBid,
  type ContractKind,
  type TenderSpec,
} from '@tycoon/economy';
import {
  GameError,
  POPULATION_WEIGHT,
  awardContract,
  districtAtPopulation,
  isBanned,
  tenderRival,
  type GameState,
} from '@tycoon/game-core';
import type { Db } from './db/client';
import { consortia, consortiumMembers, games, rivals, tenderBids, tenders } from './db/schema';
import { MAIN, advanced, findGame, lockGame, readShared, store, type Tx } from './games';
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

/** Bidder kind of a consortium's bid (its id is the consortium's code). */
export const CONSORTIUM = 'consortium';

/** Consortium tender number of a real time (ids start at MEGA_TENDERS.idBase). */
export function megaTenderNumber(nowMs: number): number {
  return MEGA_TENDERS.idBase + Math.floor(nowMs / MEGA_TENDERS.intervalMs);
}

/** Stores a tender (once) with its rivals' sealed bids. */
async function insertTender(
  db: Db,
  id: number,
  spec: TenderSpec<ContractKind>,
  rng: ReturnType<typeof createRng>,
  opensAtMs: number,
  mega: boolean,
): Promise<TenderRow | null> {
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
        closesAtMs: opensAtMs + (mega ? MEGA_TENDERS.biddingMs : TENDERS.biddingMs),
        status: 'open',
        mega,
      })
      .onConflictDoNothing()
      .returning();
    if (row === undefined) return null;
    const bidders = mega ? MEGA_TENDERS.rivalBidders : TENDERS.rivalBidders;
    for (const bid of rivalTenderBids(rng, spec, bidders)) {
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

/** Opens the tender of the current interval (once) with its rivals' sealed bids. */
export async function openTender(db: Db, nowMs: number): Promise<TenderRow | null> {
  const id = tenderNumber(nowMs);
  const costIndex = constructionCostIndexBp(await readPrices(db));
  const rng = tenderRng(id);
  // Tenders come from all of Turkey, more often where more people live.
  const spec = generateTender(rng, POPULATION_WEIGHT, costIndex);
  return insertTender(db, id, spec, rng, id * TENDERS.intervalMs, false);
}

/** Opens the consortium tender of the current interval (once), rival joint ventures bidding. */
export async function openMegaTender(db: Db, nowMs: number): Promise<TenderRow | null> {
  const id = megaTenderNumber(nowMs);
  const costIndex = constructionCostIndexBp(await readPrices(db));
  const rng = tenderRng(id);
  const spec = generateMegaTender(rng, POPULATION_WEIGHT, costIndex);
  const opensAtMs = (id - MEGA_TENDERS.idBase) * MEGA_TENDERS.intervalMs;
  return insertTender(db, id, spec, rng, opensAtMs, true);
}

export interface TenderResult {
  id: number;
  status: 'awarded' | 'void';
  winnerKind: 'player' | 'rival' | 'consortium' | null;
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
        const shares =
          kind === CONSORTIUM
            ? await memberShares(tx, bidder)
            : [{ accountId: bidder, shareBp: BP_ONE }];
        if (!(await awardShares(tx, tender, shares, bid.amount, nowMs, shared))) continue;
      }
      await tx
        .update(tenders)
        .set({ status: 'awarded', winnerKind: kind, winnerId: bidder, winningBid: bid.amount })
        .where(eq(tenders.id, id));
      return {
        id,
        status: 'awarded' as const,
        winnerKind: kind as 'player' | 'rival' | 'consortium',
        winnerId: bidder,
        bid: bid.amount,
      };
    }
    await tx.update(tenders).set({ status: 'void' }).where(eq(tenders.id, id));
    return { id, status: 'void' as const, winnerKind: null, winnerId: null, bid: null };
  });
}

/** A consortium's members and shares, in account order (the order their games are locked in). */
async function memberShares(
  tx: Tx,
  code: string,
): Promise<{ accountId: string; shareBp: number }[]> {
  const members = await tx
    .select({ accountId: consortiumMembers.accountId, shareBp: consortiumMembers.shareBp })
    .from(consortiumMembers)
    .where(eq(consortiumMembers.code, code))
    .orderBy(asc(consortiumMembers.accountId));
  return members;
}

/**
 * Splits `total` by the members' shares (whole kuruş; the last member takes what rounding leaves,
 * so the parts add up to `total` exactly).
 */
export function splitByShares<T extends { shareBp: number }>(
  total: bigint,
  members: readonly T[],
): { member: T; part: bigint }[] {
  let left = total;
  return members.map((member, i) => {
    const part =
      i === members.length - 1 ? left : (total * BigInt(member.shareBp)) / BigInt(BP_ONE);
    left -= part;
    return { member, part };
  });
}

/**
 * Awards the contract to the players of a winning bid by their shares: every game takes its part,
 * or none does (a member who cannot pay or was banned passes the tender to the next bidder).
 */
async function awardShares(
  tx: Tx,
  tender: TenderRow,
  shares: readonly { accountId: string; shareBp: number }[],
  amount: bigint,
  nowMs: number,
  shared: Awaited<ReturnType<typeof readShared>>,
): Promise<boolean> {
  const costs = splitByShares(tender.estimate, shares);
  const awarded: { accountId: string; state: GameState; version: number }[] = [];
  for (const [i, { member, part }] of splitByShares(amount, shares).entries()) {
    const cost = costs[i]?.part ?? tender.estimate;
    const row = await lockGame(tx, member.accountId, MAIN);
    try {
      const state = awardContract(advanced(row, nowMs, shared), {
        tenderId: String(tender.id),
        kind: tender.kind as ContractKind,
        districtId: tender.districtId,
        m2: tender.m2,
        durationDays: tender.durationDays,
        bid: part,
        cost,
        ...(shares.length > 1 ? { shareBp: member.shareBp } : {}),
      });
      awarded.push({ accountId: member.accountId, state, version: row.version });
    } catch (e) {
      if (e instanceof GameError) return false;
      throw e;
    }
  }
  // Not a player action: the version stays.
  for (const a of awarded) await store(tx, a.accountId, a.state, a.version, nowMs);
  return true;
}

/** Opens the current tenders and closes every tender whose bidding has ended. */
export async function runTenders(db: Db, nowMs: number): Promise<TenderResult[]> {
  await openTender(db, nowMs);
  await openMegaTender(db, nowMs);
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
        | 'CONTRACTING_BANNED'
        | 'CONSORTIUM_ONLY';
    };

export type EligibilityCode = 'LOW_REPUTATION' | 'CONTRACTING_BANNED' | 'PROVINCE_CLOSED';

/** Why a company may not bid for a tender in `districtId`, or null when it may. */
export function bidRefusal(state: GameState, districtId: string): EligibilityCode | null {
  if (state.reputationBp < TENDERS.minReputationBp) return 'LOW_REPUTATION';
  // A company caught cheating may not bid for state work while its ban runs.
  if (isBanned(state)) return 'CONTRACTING_BANNED';
  // A company can only build where it has opened the province.
  if (state.districts[districtId] === undefined) return 'PROVINCE_CLOSED';
  return null;
}

function targetRng(tenderId: number, accountId: string) {
  const digest = createHash('sha256').update(`target:${tenderId}:${accountId}`).digest();
  return createRng(digest.readUInt32BE(0));
}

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
    if (tender.mega) return { kind: 'refused', code: 'CONSORTIUM_ONLY' };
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
    const refusal = bidRefusal(state, tender.districtId);
    if (refusal !== null) return { kind: 'refused', code: refusal };
    await tx.insert(tenderBids).values({
      tenderId: id,
      bidderKind: PLAYER,
      bidderId: accountId,
      amount,
      atMs: nowMs,
    });
    await answerBid(tx, tender, state, accountId, nowMs);
    return { kind: 'placed' };
  });
}

/**
 * A rival with a grudge against the bidder answers with a sharp bid of its own (or lowers the one
 * it already has, now aimed at this bidder).
 */
async function answerBid(
  tx: Tx,
  tender: TenderRow,
  state: GameState,
  accountId: string,
  nowMs: number,
): Promise<void> {
  const rivalId = tenderRival(state);
  if (rivalId === null) return;
  const amount = targetTenderBid(targetRng(tender.id, accountId), tender.estimate, tender.floor);
  await tx
    .insert(tenderBids)
    .values({
      tenderId: tender.id,
      bidderKind: RIVAL,
      bidderId: rivalId,
      amount,
      atMs: nowMs,
      targets: accountId,
    })
    .onConflictDoUpdate({
      target: [tenderBids.tenderId, tenderBids.bidderKind, tenderBids.bidderId],
      set: {
        amount: sql`least(${tenderBids.amount}, ${amount})`,
        targets: accountId,
      },
    });
}

export interface TenderView {
  id: number;
  kind: ContractKind;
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
  /** The rival that answered the viewer's bid with one aimed at it (a grudge), if any. */
  targetedBy: string | null;
  /** Closed tenders only. A consortium is named by its leader's company. */
  winner: { name: string; you: boolean; rival: boolean; consortium: boolean } | null;
  winningBid: bigint | null;
}

/** Recent tenders shown besides the open ones. */
export const RECENT_TENDERS = 8;

async function companyName(db: Db, accountId: string): Promise<string> {
  const [g] = await db
    .select({ name: games.companyName })
    .from(games)
    .where(and(eq(games.accountId, accountId), eq(games.slot, MAIN)));
  return g?.name ?? '';
}

async function winnerOf(
  db: Db,
  t: TenderRow,
  viewerId: string | null,
): Promise<TenderView['winner']> {
  if (t.status !== 'awarded' || t.winnerId === null) return null;
  if (t.winnerKind === RIVAL) {
    const rival = RIVALS.find((r) => r.id === t.winnerId);
    return { name: rival?.name ?? t.winnerId, you: false, rival: true, consortium: false };
  }
  if (t.winnerKind === CONSORTIUM) {
    const [c] = await db.select().from(consortia).where(eq(consortia.code, t.winnerId));
    const members = await db
      .select({ accountId: consortiumMembers.accountId })
      .from(consortiumMembers)
      .where(eq(consortiumMembers.code, t.winnerId));
    return {
      name: c === undefined ? '' : await companyName(db, c.leaderId),
      you: members.some((m) => m.accountId === viewerId),
      rival: false,
      consortium: true,
    };
  }
  return {
    name: await companyName(db, t.winnerId),
    you: t.winnerId === viewerId,
    rival: false,
    consortium: false,
  };
}

/**
 * Open tenders and the most recent closed ones, public or consortium tenders; sealed bids of
 * others stay hidden.
 */
export async function tenderViews(
  db: Db,
  viewerId: string | null,
  mega = false,
): Promise<TenderView[]> {
  const rows = await db
    .select()
    .from(tenders)
    .where(eq(tenders.mega, mega))
    .orderBy(desc(tenders.id))
    .limit(RECENT_TENDERS + 2);
  const views: TenderView[] = [];
  for (const t of rows) {
    const bids = await db.select().from(tenderBids).where(eq(tenderBids.tenderId, t.id));
    const mine = bids.find((b) => b.bidderKind === PLAYER && b.bidderId === viewerId);
    const aimed = bids.find((b) => b.bidderKind === RIVAL && b.targets === viewerId);
    views.push({
      id: t.id,
      kind: t.kind as ContractKind,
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
      targetedBy:
        viewerId === null || aimed === undefined
          ? null
          : (RIVALS.find((r) => r.id === aimed.bidderId)?.name ?? aimed.bidderId),
      winner: await winnerOf(db, t, viewerId),
      winningBid: t.status === 'awarded' ? t.winningBid : null,
    });
  }
  return views;
}
