import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { MEGA_TENDERS, RIVALS, TENDERS } from '@tycoon/economy';
import { loadGame, saveGame, type GameState } from '@tycoon/game-core';
import { consortia, games, tenderBids, tenders } from '../src/db/schema';
import {
  closeTender,
  megaTenderNumber,
  openMegaTender,
  openTender,
  splitByShares,
  tenderNumber,
} from '../src/tenders';
import { isInviteCode, newInviteCode } from '../src/consortia';
import { auth, getGame, guest, useHarness } from './harness';

const h = useHarness();

async function accountOf(token: string): Promise<string> {
  const res = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
  return (res.json() as { accountId: string }).accountId;
}

async function patchGame(token: string, change: (s: GameState) => GameState): Promise<void> {
  const accountId = await accountOf(token);
  const where = and(eq(games.accountId, accountId), eq(games.slot, 'main'));
  const [row] = await h.database.db.select().from(games).where(where);
  await h.database.db
    .update(games)
    .set({ state: saveGame(change(loadGame(row!.state))) })
    .where(where);
}

function post(token: string, url: string, payload: Record<string, unknown>) {
  return h.app.inject({ method: 'POST', url, headers: auth(token), payload });
}

async function placeIn(id: number, districtId: string): Promise<void> {
  await h.database.db.update(tenders).set({ districtId }).where(eq(tenders.id, id));
}

interface MegaView {
  id: number;
  consortium: {
    code: string;
    status: string;
    youLead: boolean;
    members: { shareBp: number; leader: boolean; you: boolean }[];
    bid: string | null;
  } | null;
  winner: { consortium: boolean; you: boolean } | null;
}

async function megaView(token: string | null, id: number): Promise<MegaView | undefined> {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/consortium',
    ...(token === null ? {} : { headers: auth(token) }),
  });
  return (res.json() as { tenders: MegaView[] }).tenders.find((t) => t.id === id);
}

/** Opens a consortium tender in Kadıköy, with the clock inside its bidding. */
async function megaTender(offset: number) {
  const at =
    (megaTenderNumber(h.clock.now) - MEGA_TENDERS.idBase + offset) * MEGA_TENDERS.intervalMs;
  const t = (await openMegaTender(h.database.db, at))!;
  await placeIn(t.id, 'istanbul-kadikoy');
  h.clock.now = t.opensAtMs + 1;
  return t;
}

describe('consortium tenders', () => {
  it('open once per interval, far bigger, only for consortia', async () => {
    const db = h.database.db;
    const t = await megaTender(1);
    expect(t.mega).toBe(true);
    expect(t.id).toBeGreaterThanOrEqual(MEGA_TENDERS.idBase);
    expect(t.closesAtMs - t.opensAtMs).toBe(MEGA_TENDERS.biddingMs);
    expect(t.m2).toBeGreaterThanOrEqual(MEGA_TENDERS.m2[0]);
    expect(await openMegaTender(db, t.opensAtMs + 1)).toBeNull();
    const bids = await db.select().from(tenderBids).where(eq(tenderBids.tenderId, t.id));
    expect(bids.length).toBeGreaterThanOrEqual(MEGA_TENDERS.rivalBidders[0]);
    expect(bids.length).toBeLessThanOrEqual(MEGA_TENDERS.rivalBidders[1]);
    // Not in the public list, and a lone player may not bid.
    const pub = await h.app.inject({ method: 'GET', url: '/api/tenders' });
    expect((pub.json() as { tenders: { id: number }[] }).tenders.some((x) => x.id === t.id)).toBe(
      false,
    );
    const player = await guest(h);
    const lone = await post(player, '/api/tenders/bids', {
      tenderId: t.id,
      amount: String(t.floor),
    });
    expect(lone.json()).toEqual({ error: 'CONSORTIUM_ONLY' });
    expect(await megaView(null, t.id)).toMatchObject({ consortium: null });
  });

  it('gather 2-4 members by invite code, bid once, and split the contract by shares', async () => {
    const db = h.database.db;
    const t = await megaTender(3);
    const [leader, a, b, c, d] = [
      await guest(h),
      await guest(h),
      await guest(h),
      await guest(h),
      await guest(h),
    ] as [string, string, string, string, string];
    for (const p of [leader, a, b, c]) await patchGame(p, (s) => ({ ...s, cash: 10n ** 14n }));
    const created = await post(leader, '/api/consortium/create', { tenderId: t.id });
    const { code } = created.json() as { code: string };
    expect(isInviteCode(code)).toBe(true);
    expect((await post(leader, '/api/consortium/create', { tenderId: t.id })).json()).toEqual({
      error: 'ALREADY_MEMBER',
    });
    const join = (p: string, shareBp: number, at = code) =>
      post(p, '/api/consortium/join', { code: at, shareBp });
    // Too little alone, too few members, the leader's own share kept.
    expect((await join(a, MEGA_TENDERS.minShareBp - 1)).json()).toEqual({ error: 'BAD_SHARE' });
    expect((await join(a, 9_500)).json()).toEqual({ error: 'BAD_SHARE' });
    expect((await join(a, 1.5)).statusCode).toBe(400);
    expect((await join(a, 3_000, 'nope')).statusCode).toBe(400);
    expect((await join(a, 3_000, newInviteCode())).json()).toEqual({ error: 'NO_CONSORTIUM' });
    const bid = (p: string, amount: bigint) =>
      post(p, '/api/consortium/bid', { code, amount: String(amount) });
    expect((await bid(leader, t.floor)).json()).toEqual({ error: 'TOO_FEW_MEMBERS' });
    expect((await join(a, 3_000)).json()).toEqual({ ok: true, code });
    expect((await join(a, 3_000)).json()).toEqual({ error: 'ALREADY_MEMBER' });
    expect((await join(b, 2_000)).statusCode).toBe(200);
    expect((await join(c, 1_000)).statusCode).toBe(200);
    expect((await join(d, 1_000)).json()).toEqual({ error: 'CONSORTIUM_FULL' });
    const view = (await megaView(a, t.id))!.consortium!;
    expect(view).toMatchObject({ code, status: 'forming', youLead: false, bid: null });
    expect(view.members.map((m) => m.shareBp)).toEqual([4_000, 3_000, 2_000, 1_000]);
    expect(view.members.find((m) => m.you)!.shareBp).toBe(3_000);
    // A member leaves and its share goes back to the leader.
    expect((await post(c, '/api/consortium/leave', { code })).statusCode).toBe(200);
    expect((await post(c, '/api/consortium/leave', { code })).json()).toEqual({
      error: 'NOT_MEMBER',
    });
    expect((await megaView(leader, t.id))!.consortium!.members[0]!.shareBp).toBe(5_000);
    expect((await join(c, 1_000)).statusCode).toBe(200);
    expect((await bid(a, t.floor)).json()).toEqual({ error: 'NOT_LEADER' });
    expect((await bid(leader, t.floor - 1n)).json()).toEqual({ error: 'BID_OUT_OF_RANGE' });
    expect((await post(leader, '/api/consortium/bid', { code, amount: '0' })).statusCode).toBe(400);
    // Beats every rival joint venture.
    await db
      .update(tenderBids)
      .set({ amount: t.ceiling })
      .where(and(eq(tenderBids.tenderId, t.id), eq(tenderBids.bidderKind, 'rival')));
    expect((await bid(leader, t.floor)).json()).toEqual({ ok: true, code });
    expect((await join(d, 1_000)).json()).toEqual({ error: 'CONSORTIUM_LOCKED' });
    expect((await post(a, '/api/consortium/leave', { code })).json()).toEqual({
      error: 'CONSORTIUM_LOCKED',
    });
    expect((await megaView(b, t.id))!.consortium).toMatchObject({
      status: 'bid',
      bid: String(t.floor),
    });
    const before = await Promise.all([leader, a, b, c].map((p) => getGame(h, p)));
    h.clock.now = t.closesAtMs;
    expect((await join(d, 1_000)).json()).toEqual({ error: 'TENDER_CLOSED' });
    const result = (await closeTender(db, t.id, t.closesAtMs))!;
    expect(result).toMatchObject({ status: 'awarded', winnerKind: 'consortium', winnerId: code });
    const after = await Promise.all([leader, a, b, c].map((p) => getGame(h, p)));
    const contracts = after.map((g) => Object.values(g.state.contracts)[0]!);
    expect(contracts.map((x) => x.shareBp).sort()).toEqual([1_000, 2_000, 3_000, 4_000]);
    expect(contracts.reduce((sum, x) => sum + x.bid, 0n)).toBe(t.floor);
    expect(contracts.reduce((sum, x) => sum + x.cost, 0n)).toBe(t.estimate);
    for (const [i, g] of after.entries()) {
      expect(g.state.cash).toBe(before[i]!.state.cash - contracts[i]!.cost);
      expect(g.version).toBe(before[i]!.version);
    }
    expect((await megaView(a, t.id))!.winner).toMatchObject({ consortium: true, you: true });
    expect((await megaView(d, t.id))!.winner).toMatchObject({ consortium: true, you: false });
  });

  it('check every member, pass the tender on when one cannot pay, and break up with the leader', async () => {
    const db = h.database.db;
    const t = await megaTender(6);
    const [leader, broke, shy] = [await guest(h), await guest(h), await guest(h)];
    await patchGame(leader, (s) => ({ ...s, cash: 10n ** 14n }));
    await patchGame(shy, (s) => ({ ...s, reputationBp: TENDERS.minReputationBp - 1 }));
    const { code } = (await post(leader, '/api/consortium/create', { tenderId: t.id })).json() as {
      code: string;
    };
    expect((await post(shy, '/api/consortium/join', { code, shareBp: 2_000 })).json()).toEqual({
      error: 'LOW_REPUTATION',
    });
    expect((await post(broke, '/api/consortium/join', { code, shareBp: 5_000 })).statusCode).toBe(
      200,
    );
    // Eligible when it joined; reputation lost before the bid stops the bid.
    await patchGame(broke, (s) => ({ ...s, reputationBp: 0 }));
    const refused = await post(leader, '/api/consortium/bid', { code, amount: String(t.floor) });
    expect(refused.json()).toEqual({ error: 'LOW_REPUTATION' });
    await patchGame(broke, (s) => ({ ...s, reputationBp: TENDERS.minReputationBp, cash: 0n }));
    expect(
      (await post(leader, '/api/consortium/bid', { code, amount: String(t.floor) })).statusCode,
    ).toBe(200);
    const result = (await closeTender(db, t.id, t.closesAtMs))!;
    expect(result.winnerKind).toBe('rival');
    expect(Object.keys((await getGame(h, leader)).state.contracts)).toHaveLength(0);
    // The leader leaving a forming consortium breaks it up.
    const next = await megaTender(9);
    const { code: other } = (
      await post(leader, '/api/consortium/create', { tenderId: next.id })
    ).json() as { code: string };
    expect((await post(leader, '/api/consortium/leave', { code: other })).statusCode).toBe(200);
    expect(await db.select().from(consortia).where(eq(consortia.code, other))).toHaveLength(0);
    // Public tenders take no consortium.
    const pub = (await openTender(db, (tenderNumber(h.clock.now) + 1) * TENDERS.intervalMs))!;
    expect((await post(leader, '/api/consortium/create', { tenderId: pub.id })).json()).toEqual({
      error: 'NOT_CONSORTIUM_TENDER',
    });
    expect(
      (await post(leader, '/api/consortium/create', { tenderId: 999_999_999 })).json(),
    ).toEqual({ error: 'NO_TENDER' });
    expect((await post(leader, '/api/consortium/create', { tenderId: -1 })).statusCode).toBe(400);
  });
});

describe('rival targeting', () => {
  it('a rival with a grudge answers a bid with a sharp one aimed at the player', async () => {
    const db = h.database.db;
    const t = (await openTender(db, (tenderNumber(h.clock.now) + 2) * TENDERS.intervalMs))!;
    h.clock.now = t.opensAtMs + 1;
    await placeIn(t.id, 'istanbul-kadikoy');
    const angry = RIVALS[0]!.id;
    const player = await guest(h);
    await patchGame(player, (s) => ({
      ...s,
      rivalry: {
        ...s.rivalry,
        arms: {
          ...s.rivalry.arms,
          [angry]: { ...s.rivalry.arms[angry]!, grudgeBp: 9_000, grudgeAtMs: s.nowMs },
        },
      },
    }));
    const calm = await guest(h);
    const id = await accountOf(player);
    const placed = await post(player, '/api/tenders/bids', {
      tenderId: t.id,
      amount: String(t.ceiling),
    });
    expect(placed.statusCode).toBe(200);
    const [aimed] = await db
      .select()
      .from(tenderBids)
      .where(and(eq(tenderBids.tenderId, t.id), eq(tenderBids.bidderId, angry)));
    expect(aimed!.targets).toBe(id);
    expect(aimed!.amount).toBeLessThan(t.estimate);
    expect(aimed!.amount).toBeGreaterThanOrEqual(t.floor);
    const view = async (token: string) =>
      (
        (
          await h.app.inject({ method: 'GET', url: '/api/tenders', headers: auth(token) })
        ).json() as {
          tenders: { id: number; targetedBy: string | null }[];
        }
      ).tenders.find((x) => x.id === t.id)!;
    expect((await view(player)).targetedBy).toBe(RIVALS[0]!.name);
    expect((await view(calm)).targetedBy).toBeNull();
    expect(
      (await post(calm, '/api/tenders/bids', { tenderId: t.id, amount: String(t.ceiling) }))
        .statusCode,
    ).toBe(200);
    expect((await view(calm)).targetedBy).toBeNull();
  });
});

describe('splitByShares', () => {
  it('adds up exactly, the last member taking what rounding leaves', () => {
    const parts = splitByShares(1_001n, [
      { shareBp: 3_333 },
      { shareBp: 3_333 },
      { shareBp: 3_334 },
    ]);
    expect(parts.map((p) => p.part)).toEqual([333n, 333n, 335n]);
    expect(splitByShares(5n, [{ shareBp: 10_000 }]).map((p) => p.part)).toEqual([5n]);
  });
});
