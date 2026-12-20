/**
 * Consortia: 2-4 players who bid for one consortium tender together. The leader opens one and
 * hands out its invite code; each member joins with the share it wants (at least
 * MEGA_TENDERS.minShareBp) and the leader keeps what is left. Members come and go until the leader
 * bids; then the shares are fixed. Every member must be able to bid for state work in the
 * tender's district, at the bid and again when the tender is awarded (tenders.ts closeTender).
 */
import { randomInt } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import { BP_ONE, MEGA_TENDERS, validTenderBid } from '@tycoon/economy';
import type { Db } from './db/client';
import { consortia, consortiumMembers, games, tenderBids, tenders } from './db/schema';
import { MAIN, advanced, findGame, readShared, type Tx } from './games';
import {
  CONSORTIUM,
  bidRefusal,
  tenderViews,
  type EligibilityCode,
  type TenderView,
} from './tenders';

type TenderRow = typeof tenders.$inferSelect;
type ConsortiumRow = typeof consortia.$inferSelect;

/** Invite codes: no 0/O or 1/I, so they read out loud without mistakes. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export function newInviteCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
  return code;
}

export function isInviteCode(code: unknown): code is string {
  return (
    typeof code === 'string' &&
    code.length === CODE_LENGTH &&
    [...code].every((c) => CODE_LETTERS.includes(c))
  );
}

export type ConsortiumRefusal =
  | EligibilityCode
  | 'NO_TENDER'
  | 'TENDER_CLOSED'
  | 'NOT_CONSORTIUM_TENDER'
  | 'NO_CONSORTIUM'
  | 'ALREADY_MEMBER'
  | 'CONSORTIUM_FULL'
  | 'CONSORTIUM_LOCKED'
  | 'BAD_SHARE'
  | 'NOT_LEADER'
  | 'NOT_MEMBER'
  | 'TOO_FEW_MEMBERS'
  | 'BID_OUT_OF_RANGE';

export type ConsortiumResult =
  { kind: 'ok'; code: string } | { kind: 'refused'; code: ConsortiumRefusal; accountId?: string };

function refused(code: ConsortiumRefusal, accountId?: string): ConsortiumResult {
  return accountId === undefined ? { kind: 'refused', code } : { kind: 'refused', code, accountId };
}

/** The open consortium tender, locked, or why it takes no change now. */
async function openMega(
  tx: Tx,
  tenderId: number,
  nowMs: number,
): Promise<TenderRow | ConsortiumRefusal> {
  const [tender] = await tx.select().from(tenders).where(eq(tenders.id, tenderId)).for('update');
  if (tender === undefined) return 'NO_TENDER';
  if (!tender.mega) return 'NOT_CONSORTIUM_TENDER';
  if (tender.status !== 'open' || tender.closesAtMs <= nowMs) return 'TENDER_CLOSED';
  return tender;
}

/** Why the player may not take part in this tender, or null. */
async function eligibility(
  tx: Tx,
  accountId: string,
  tender: TenderRow,
  nowMs: number,
): Promise<EligibilityCode | null> {
  const row = await findGame(tx, accountId, MAIN);
  if (row === undefined) throw new Error(`account ${accountId} has no game`);
  return bidRefusal(advanced(row, nowMs, await readShared(tx)), tender.districtId);
}

async function membersOf(tx: Tx | Db, code: string) {
  return tx
    .select()
    .from(consortiumMembers)
    .where(eq(consortiumMembers.code, code))
    .orderBy(asc(consortiumMembers.joinedAtMs), asc(consortiumMembers.accountId));
}

/** The leader keeps what the other members did not take. */
async function resetLeaderShare(tx: Tx, c: ConsortiumRow): Promise<void> {
  const members = await membersOf(tx, c.code);
  const others = members
    .filter((m) => m.accountId !== c.leaderId)
    .reduce((sum, m) => sum + m.shareBp, 0);
  await tx
    .update(consortiumMembers)
    .set({ shareBp: BP_ONE - others })
    .where(and(eq(consortiumMembers.code, c.code), eq(consortiumMembers.accountId, c.leaderId)));
}

async function isInTender(tx: Tx, accountId: string, tenderId: number): Promise<boolean> {
  const [row] = await tx
    .select()
    .from(consortiumMembers)
    .where(
      and(eq(consortiumMembers.tenderId, tenderId), eq(consortiumMembers.accountId, accountId)),
    );
  return row !== undefined;
}

/** Opens a consortium for a consortium tender, the player leading it with the whole share. */
export async function createConsortium(
  db: Db,
  accountId: string,
  tenderId: number,
  nowMs: number,
): Promise<ConsortiumResult> {
  return db.transaction(async (tx) => {
    const tender = await openMega(tx, tenderId, nowMs);
    if (typeof tender === 'string') return refused(tender);
    if (await isInTender(tx, accountId, tenderId)) return refused('ALREADY_MEMBER');
    const refusal = await eligibility(tx, accountId, tender, nowMs);
    if (refusal !== null) return refused(refusal);
    let code = newInviteCode();
    while ((await tx.select().from(consortia).where(eq(consortia.code, code))).length > 0) {
      code = newInviteCode();
    }
    await tx
      .insert(consortia)
      .values({ code, tenderId, leaderId: accountId, status: 'forming', createdAtMs: nowMs });
    await tx
      .insert(consortiumMembers)
      .values({ code, accountId, tenderId, shareBp: BP_ONE, joinedAtMs: nowMs });
    return { kind: 'ok', code };
  });
}

/** A forming consortium, locked, with its open tender; or why it takes no change now. */
async function forming(
  tx: Tx,
  code: string,
  nowMs: number,
): Promise<{ c: ConsortiumRow; tender: TenderRow } | ConsortiumRefusal> {
  const [c] = await tx.select().from(consortia).where(eq(consortia.code, code)).for('update');
  if (c === undefined) return 'NO_CONSORTIUM';
  const tender = await openMega(tx, c.tenderId, nowMs);
  if (typeof tender === 'string') return tender;
  if (c.status !== 'forming') return 'CONSORTIUM_LOCKED';
  return { c, tender };
}

/** Joins a consortium by its invite code, taking `shareBp` of the work. */
export async function joinConsortium(
  db: Db,
  accountId: string,
  code: string,
  shareBp: number,
  nowMs: number,
): Promise<ConsortiumResult> {
  return db.transaction(async (tx) => {
    const found = await forming(tx, code, nowMs);
    if (typeof found === 'string') return refused(found);
    const { c, tender } = found;
    if (await isInTender(tx, accountId, c.tenderId)) return refused('ALREADY_MEMBER');
    const members = await membersOf(tx, code);
    if (members.length >= MEGA_TENDERS.members[1]) return refused('CONSORTIUM_FULL');
    const leaderShare = members.find((m) => m.accountId === c.leaderId)?.shareBp ?? 0;
    // The leader must keep at least the smallest share too.
    if (
      !Number.isSafeInteger(shareBp) ||
      shareBp < MEGA_TENDERS.minShareBp ||
      leaderShare - shareBp < MEGA_TENDERS.minShareBp
    ) {
      return refused('BAD_SHARE');
    }
    const refusal = await eligibility(tx, accountId, tender, nowMs);
    if (refusal !== null) return refused(refusal);
    await tx
      .insert(consortiumMembers)
      .values({ code, accountId, tenderId: c.tenderId, shareBp, joinedAtMs: nowMs });
    await resetLeaderShare(tx, c);
    return { kind: 'ok', code };
  });
}

/** Leaves a forming consortium; the leader leaving breaks it up. */
export async function leaveConsortium(
  db: Db,
  accountId: string,
  code: string,
  nowMs: number,
): Promise<ConsortiumResult> {
  return db.transaction(async (tx) => {
    const found = await forming(tx, code, nowMs);
    if (typeof found === 'string') return refused(found);
    const { c } = found;
    if (c.leaderId === accountId) {
      await tx.delete(consortia).where(eq(consortia.code, code));
      return { kind: 'ok', code };
    }
    const gone = await tx
      .delete(consortiumMembers)
      .where(and(eq(consortiumMembers.code, code), eq(consortiumMembers.accountId, accountId)))
      .returning();
    if (gone.length === 0) return refused('NOT_MEMBER');
    await resetLeaderShare(tx, c);
    return { kind: 'ok', code };
  });
}

/**
 * The leader's sealed bid for the whole consortium: once, with 2-4 members who may all bid for
 * state work there. The shares are fixed from then on.
 */
export async function bidConsortium(
  db: Db,
  accountId: string,
  code: string,
  amount: bigint,
  nowMs: number,
): Promise<ConsortiumResult> {
  return db.transaction(async (tx) => {
    const found = await forming(tx, code, nowMs);
    if (typeof found === 'string') return refused(found);
    const { c, tender } = found;
    if (c.leaderId !== accountId) return refused('NOT_LEADER');
    const members = await membersOf(tx, code);
    if (members.length < MEGA_TENDERS.members[0]) return refused('TOO_FEW_MEMBERS');
    if (!validTenderBid(tender, amount)) return refused('BID_OUT_OF_RANGE');
    for (const m of members) {
      const refusal = await eligibility(tx, m.accountId, tender, nowMs);
      if (refusal !== null) return refused(refusal, m.accountId);
    }
    await tx.insert(tenderBids).values({
      tenderId: tender.id,
      bidderKind: CONSORTIUM,
      bidderId: code,
      amount,
      atMs: nowMs,
    });
    await tx.update(consortia).set({ status: 'bid' }).where(eq(consortia.code, code));
    return { kind: 'ok', code };
  });
}

export interface ConsortiumView {
  code: string;
  status: 'forming' | 'bid';
  youLead: boolean;
  members: { name: string; shareBp: number; leader: boolean; you: boolean }[];
  /** The consortium's own bid, shown to its members. */
  bid: bigint | null;
}

export interface MegaTenderView extends TenderView {
  /** The viewer's consortium for this tender, if any. */
  consortium: ConsortiumView | null;
}

/** Consortium tenders and the viewer's consortium for each. */
export async function megaTenderViews(db: Db, viewerId: string | null): Promise<MegaTenderView[]> {
  const views = await tenderViews(db, viewerId, true);
  const out: MegaTenderView[] = [];
  for (const view of views) {
    out.push({ ...view, consortium: await consortiumOf(db, viewerId, view.id) });
  }
  return out;
}

async function consortiumOf(
  db: Db,
  viewerId: string | null,
  tenderId: number,
): Promise<ConsortiumView | null> {
  if (viewerId === null) return null;
  const [mine] = await db
    .select()
    .from(consortiumMembers)
    .where(
      and(eq(consortiumMembers.tenderId, tenderId), eq(consortiumMembers.accountId, viewerId)),
    );
  if (mine === undefined) return null;
  const [c] = await db.select().from(consortia).where(eq(consortia.code, mine.code));
  if (c === undefined) return null;
  const members = await db
    .select({
      accountId: consortiumMembers.accountId,
      shareBp: consortiumMembers.shareBp,
      name: games.companyName,
    })
    .from(consortiumMembers)
    .innerJoin(games, and(eq(games.accountId, consortiumMembers.accountId), eq(games.slot, MAIN)))
    .where(eq(consortiumMembers.code, mine.code))
    .orderBy(
      desc(consortiumMembers.shareBp),
      asc(consortiumMembers.joinedAtMs),
      asc(consortiumMembers.accountId),
    );
  const [bid] = await db
    .select()
    .from(tenderBids)
    .where(
      and(
        eq(tenderBids.tenderId, tenderId),
        eq(tenderBids.bidderKind, CONSORTIUM),
        eq(tenderBids.bidderId, mine.code),
      ),
    );
  return {
    code: mine.code,
    status: c.status as ConsortiumView['status'],
    youLead: c.leaderId === viewerId,
    members: members.map((m) => ({
      name: m.name,
      shareBp: m.shareBp,
      leader: m.accountId === c.leaderId,
      you: m.accountId === viewerId,
    })),
    bid: bid?.amount ?? null,
  };
}
