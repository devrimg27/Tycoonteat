/**
 * "Türkiye'nin En Zenginleri" — real players' main games and the fictional rival holdings by net
 * worth — and the weekly challenge: the same Kadıköy world and cash for everyone, scored by net
 * worth at the end, on its own leaderboard.
 */
import { and, count, desc, eq, gt, isNotNull, isNull, lte, lt, or } from 'drizzle-orm';
import { MARKET, RIVALS, isCosmeticId, kurusToUsdCents, type CosmeticId } from '@tycoon/economy';
import { CHALLENGE, isoWeek, loadGame, newChallengeGame, saveGame } from '@tycoon/game-core';
import type { Db } from './db/client';
import { accounts, games } from './db/schema';
import { MAIN, findGame, summary, syncGame, type GameSnapshot } from './games';
import { readPrices } from './market';
import { rivalHoldings } from './stocks';

export interface RichEntry {
  rank: number;
  name: string;
  kind: 'player' | 'rival';
  you: boolean;
  netWorth: bigint;
  netWorthUsdCents: bigint;
  /** A paid boost is running (the crown on the list). */
  boosted: boolean;
  /** The frame and title the company wears (looks only; null for rivals and plain players). */
  frame: CosmeticId | null;
  title: CosmeticId | null;
  /** Holding stars (0 for rivals and companies that never started over). */
  stars: number;
}

export interface RichList {
  entries: RichEntry[];
  /** The viewer's own entry when it is not in `entries`. */
  you: RichEntry | null;
  /** Kuruş per US dollar used for the conversion. */
  kurusPerUsd: bigint;
}

/** A stored look, if it is still one the game knows. */
function cosmetic(id: string | null): CosmeticId | null {
  return isCosmeticId(id) ? id : null;
}

/** Accounts the boards show: not hidden by the owner and not closed. */
function listed(nowMs: number) {
  return and(
    eq(accounts.hidden, false),
    or(isNull(accounts.bannedUntilMs), lte(accounts.bannedUntilMs, nowMs)),
  );
}

/** An account id nobody has, for a board without a viewer. */
const NOBODY = '00000000-0000-0000-0000-000000000000';

/** Entries shown on the rich list. */
export const RICH_LIST_SIZE = 50;

/**
 * The rich list now. Players are ranked by the net worth of their last stored state; a rival is
 * worth its base wealth plus its trading cash and shares at today's prices. Ties: rivals first.
 */
export async function richList(db: Db, viewerId: string | null, nowMs: number): Promise<RichList> {
  const usdTry = (await readPrices(db)).usd_try;
  const lot = MARKET.assets.usd_try.lotSize;
  const kurusPerUsd = usdTry / lot;
  const toUsd = (kurus: bigint) => kurusToUsdCents(kurus * lot, usdTry);
  const holdings = await rivalHoldings(db);
  const rivalRows = RIVALS.map((r) => {
    const extra = holdings.get(r.id) ?? 0n;
    const netWorthUsdCents = r.baseWealthUsdCents + toUsd(extra);
    return {
      name: r.name,
      kind: 'rival' as const,
      you: false,
      boosted: false,
      frame: null,
      title: null,
      stars: 0,
      netWorth: (r.baseWealthUsdCents * usdTry) / (lot * 100n) + extra,
      netWorthUsdCents,
    };
  });
  const players = await db
    .select({
      accountId: games.accountId,
      name: games.companyName,
      netWorth: games.netWorth,
      boostedUntil: games.boostedUntilRealMs,
      frame: games.frame,
      title: games.title,
      stars: games.stars,
    })
    .from(games)
    .innerJoin(accounts, eq(accounts.id, games.accountId))
    .where(and(eq(games.slot, MAIN), listed(nowMs)))
    .orderBy(desc(games.netWorth), games.accountId)
    .limit(RICH_LIST_SIZE);
  const playerRows = players.map((p) => ({
    name: p.name,
    kind: 'player' as const,
    you: p.accountId === viewerId,
    boosted: p.boostedUntil !== null && p.boostedUntil > nowMs,
    frame: cosmetic(p.frame),
    title: cosmetic(p.title),
    stars: p.stars,
    netWorth: p.netWorth,
    netWorthUsdCents: toUsd(p.netWorth),
  }));
  const merged = [...rivalRows, ...playerRows].sort((a, b) =>
    a.netWorth === b.netWorth
      ? Number(a.kind === 'player') - Number(b.kind === 'player')
      : a.netWorth > b.netWorth
        ? -1
        : 1,
  );
  const entries = merged.slice(0, RICH_LIST_SIZE).map((e, i) => ({ ...e, rank: i + 1 }));
  let you: RichEntry | null = null;
  if (viewerId !== null && !entries.some((e) => e.you)) {
    const mine = await findGame(db, viewerId, MAIN);
    if (mine !== undefined) {
      const [above] = await db
        .select({ n: count() })
        .from(games)
        .innerJoin(accounts, eq(accounts.id, games.accountId))
        .where(and(eq(games.slot, MAIN), listed(nowMs), gt(games.netWorth, mine.netWorth)));
      const [tied] = await db
        .select({ n: count() })
        .from(games)
        .innerJoin(accounts, eq(accounts.id, games.accountId))
        .where(
          and(
            eq(games.slot, MAIN),
            listed(nowMs),
            eq(games.netWorth, mine.netWorth),
            lt(games.accountId, viewerId),
          ),
        );
      const rivalsAbove = rivalRows.filter((r) => r.netWorth >= mine.netWorth).length;
      you = {
        rank: (above?.n ?? 0) + (tied?.n ?? 0) + rivalsAbove + 1,
        name: mine.companyName,
        kind: 'player',
        you: true,
        boosted: mine.boostedUntilRealMs !== null && mine.boostedUntilRealMs > nowMs,
        frame: cosmetic(mine.frame),
        title: cosmetic(mine.title),
        stars: mine.stars,
        netWorth: mine.netWorth,
        netWorthUsdCents: toUsd(mine.netWorth),
      };
    }
  }
  return { entries, you, kurusPerUsd };
}

/** The challenge week of a real time. */
export function challengeWeek(nowMs: number): string {
  return isoWeek(nowMs);
}

/**
 * Joins this week's challenge: a fresh game in the week's slot, under the main game's company
 * name. Joining again returns the same game (one attempt per week).
 */
export async function joinChallenge(
  db: Db,
  accountId: string,
  nowMs: number,
  checkpointMs: number,
): Promise<GameSnapshot> {
  const week = challengeWeek(nowMs);
  const main = await findGame(db, accountId, MAIN);
  if (main === undefined) throw new Error(`account ${accountId} has no game`);
  const state = newChallengeGame(week, main.companyName || loadGame(main.state).company.name);
  const endsAtRealMs = nowMs + CHALLENGE.days * state.msPerGameDay;
  await db
    .insert(games)
    .values({
      accountId,
      slot: week,
      state: saveGame(state),
      version: 0,
      savedAtRealMs: nowMs,
      importClosed: true,
      endsAtRealMs,
      ...summary(state, nowMs),
    })
    .onConflictDoNothing();
  return syncGame(db, accountId, nowMs, checkpointMs, week);
}

/**
 * Stores the final state of every challenge game of `week` that has ended since it was last
 * stored, so the leaderboard shows final scores for finished games.
 */
export async function settleChallenge(db: Db, week: string, nowMs: number): Promise<void> {
  const ended = await db
    .select({ accountId: games.accountId })
    .from(games)
    .where(
      and(
        eq(games.slot, week),
        isNotNull(games.endsAtRealMs),
        lte(games.endsAtRealMs, nowMs),
        lt(games.savedAtRealMs, games.endsAtRealMs),
      ),
    );
  // A sync with a zero checkpoint interval stores the advanced (final) state.
  for (const { accountId } of ended) await syncGame(db, accountId, nowMs, 0, week);
}

export interface ChallengeEntry {
  rank: number;
  name: string;
  you: boolean;
  score: bigint;
  finished: boolean;
}

export interface ChallengeBoard {
  week: string;
  cash: bigint;
  days: number;
  districtId: string;
  entries: ChallengeEntry[];
  you: ChallengeEntry | null;
  /** When the viewer's own challenge game ends (real ms), or null if not joined. */
  yourEndsAtRealMs: number | null;
}

/** The week's leaderboard: score = net worth, finished games first among equals. */
export async function challengeBoard(
  db: Db,
  viewerId: string | null,
  nowMs: number,
  week: string = challengeWeek(nowMs),
): Promise<ChallengeBoard> {
  await settleChallenge(db, week, nowMs);
  const rows = await db
    .select({
      accountId: games.accountId,
      name: games.companyName,
      score: games.netWorth,
      endsAtRealMs: games.endsAtRealMs,
    })
    .from(games)
    .innerJoin(accounts, eq(accounts.id, games.accountId))
    // A hidden player still sees their own score.
    .where(and(eq(games.slot, week), or(listed(nowMs), eq(games.accountId, viewerId ?? NOBODY))))
    .orderBy(desc(games.netWorth), games.accountId);
  const all = rows.map((r, i) => ({
    rank: i + 1,
    name: r.name,
    you: r.accountId === viewerId,
    score: r.score,
    finished: r.endsAtRealMs !== null && r.endsAtRealMs <= nowMs,
  }));
  const mine = rows.find((r) => r.accountId === viewerId);
  const entries = all.slice(0, RICH_LIST_SIZE);
  return {
    week,
    cash: CHALLENGE.cash,
    days: CHALLENGE.days,
    districtId: CHALLENGE.districtId,
    entries,
    you: entries.some((e) => e.you) ? null : (all.find((e) => e.you) ?? null),
    yourEndsAtRealMs: mine?.endsAtRealMs ?? null,
  };
}

/** Fills the rich-list columns of games stored before they existed. */
export async function backfillSummaries(db: Db): Promise<number> {
  const rows = await db
    .select({
      accountId: games.accountId,
      slot: games.slot,
      state: games.state,
      savedAtRealMs: games.savedAtRealMs,
    })
    .from(games)
    .where(eq(games.companyName, ''));
  for (const row of rows) {
    await db
      .update(games)
      .set(summary(loadGame(row.state), row.savedAtRealMs))
      .where(and(eq(games.accountId, row.accountId), eq(games.slot, row.slot)));
  }
  return rows.length;
}
