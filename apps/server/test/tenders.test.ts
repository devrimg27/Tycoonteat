import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { TENDERS, RIVALS } from '@tycoon/economy';
import {
  findDistrict,
  findProvince,
  grantProvince,
  loadGame,
  saveGame,
  type GameState,
} from '@tycoon/game-core';
import { games, rivals, tenderBids, tenders } from '../src/db/schema';
import { closeTender, openTender, runTenders, tenderNumber } from '../src/tenders';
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

async function bid(token: string, tenderId: number, amount: string | bigint) {
  return h.app.inject({
    method: 'POST',
    url: '/api/tenders/bids',
    headers: auth(token),
    payload: { tenderId, amount: String(amount) },
  });
}

/** Moves a tender to a district (tenders come from all of Turkey). */
async function placeIn(id: number, districtId: string): Promise<void> {
  await h.database.db.update(tenders).set({ districtId }).where(eq(tenders.id, id));
}

async function tender(id: number) {
  const [row] = await h.database.db.select().from(tenders).where(eq(tenders.id, id));
  return row!;
}

describe('tenders', () => {
  it('open once per interval with sealed rival bids inside the range', async () => {
    const at = (tenderNumber(h.clock.now) + 1) * TENDERS.intervalMs + 5;
    const opened = await openTender(h.database.db, at);
    expect(opened).not.toBeNull();
    expect(await openTender(h.database.db, at + 1_000)).toBeNull();
    const t = opened!;
    expect(t.closesAtMs - t.opensAtMs).toBe(TENDERS.biddingMs);
    expect(t.estimate).toBeGreaterThan(0n);
    expect(t.floor).toBeLessThan(t.estimate);
    expect(t.ceiling).toBeGreaterThan(t.estimate);
    const bids = await h.database.db.select().from(tenderBids).where(eq(tenderBids.tenderId, t.id));
    expect(bids.length).toBeGreaterThanOrEqual(TENDERS.rivalBidders[0]);
    expect(bids.length).toBeLessThanOrEqual(TENDERS.rivalBidders[1]);
    for (const b of bids) {
      expect(b.amount).toBeGreaterThanOrEqual(t.floor);
      expect(b.amount).toBeLessThanOrEqual(t.ceiling);
    }
    // The list shows it to anyone, without the rivals' amounts.
    const res = await h.app.inject({ method: 'GET', url: '/api/tenders' });
    const list = (res.json() as { tenders: { id: number; bidders: number; yourBid: null }[] })
      .tenders;
    expect(list.find((x) => x.id === t.id)).toMatchObject({ bidders: bids.length, yourBid: null });
  });

  it('take one bid per player in range, with reputation, until the close; the lowest bid wins', async () => {
    const db = h.database.db;
    const at = (tenderNumber(h.clock.now) + 3) * TENDERS.intervalMs + 5;
    h.clock.now = at;
    const t = (await openTender(db, at))!;
    await placeIn(t.id, 'istanbul-kadikoy');
    const winner = await guest(h);
    const loser = await guest(h);
    const shy = await guest(h);
    await patchGame(winner, (s) => ({ ...s, cash: 10n ** 13n }));
    await patchGame(shy, (s) => ({ ...s, reputationBp: TENDERS.minReputationBp - 1 }));
    expect((await bid(winner, t.id, t.floor - 1n)).json()).toEqual({ error: 'BID_OUT_OF_RANGE' });
    expect((await bid(winner, t.id, t.ceiling + 1n)).statusCode).toBe(422);
    expect((await bid(shy, t.id, t.floor)).json()).toEqual({ error: 'LOW_REPUTATION' });
    expect((await bid(winner, 999_999_999, t.floor)).json()).toEqual({ error: 'NO_TENDER' });
    expect((await bid(winner, t.id, '-5')).statusCode).toBe(400);
    const placed = await bid(winner, t.id, t.floor);
    expect(placed.json()).toEqual({ ok: true, replayed: false });
    expect((await bid(winner, t.id, t.floor)).json()).toEqual({ ok: true, replayed: true });
    expect((await bid(winner, t.id, t.floor + 1n)).json()).toEqual({ error: 'ALREADY_BID' });
    expect((await bid(loser, t.id, t.ceiling)).statusCode).toBe(200);
    const view = await h.app.inject({ method: 'GET', url: '/api/tenders', headers: auth(winner) });
    const mine = (
      view.json() as { tenders: { id: number; yourBid: string | null }[] }
    ).tenders.find((x) => x.id === t.id);
    expect(mine!.yourBid).toBe(t.floor.toString());
    // Not yet closed.
    expect(await closeTender(db, t.id, t.closesAtMs - 1)).toBeNull();
    h.clock.now = t.closesAtMs;
    expect((await bid(loser, t.id, t.floor)).json()).toEqual({ error: 'TENDER_CLOSED' });
    const before = await getGame(h, winner);
    const results = await runTenders(db, t.closesAtMs);
    const result = results.find((r) => r.id === t.id)!;
    expect(result).toMatchObject({ status: 'awarded', winnerKind: 'player', bid: t.floor });
    expect(await closeTender(db, t.id, t.closesAtMs)).toBeNull();
    const after = await getGame(h, winner);
    const contract = Object.values(after.state.contracts)[0]!;
    expect(contract).toMatchObject({ tenderId: String(t.id), bid: t.floor, cost: t.estimate });
    expect(after.state.cash).toBe(before.state.cash - t.estimate);
    expect(after.version).toBe(before.version);
    expect(after.state.inbox.at(-1)).toMatchObject({ kind: 'contract_won', amount: t.floor });
    const closed = await h.app.inject({
      method: 'GET',
      url: '/api/tenders',
      headers: auth(winner),
    });
    const shown = (
      closed.json() as { tenders: { id: number; winner: { you: boolean }; winningBid: string }[] }
    ).tenders.find((x) => x.id === t.id)!;
    expect(shown.winner).toMatchObject({ you: true });
    expect(shown.winningBid).toBe(t.floor.toString());
  });

  it('pass to the next bidder when the winner cannot pay, and void with no taker', async () => {
    const db = h.database.db;
    const at = (tenderNumber(h.clock.now) + 2) * TENDERS.intervalMs + 5;
    h.clock.now = at;
    const t = (await openTender(db, at))!;
    await placeIn(t.id, 'istanbul-kadikoy');
    const broke = await guest(h);
    await patchGame(broke, (s) => ({ ...s, cash: 0n }));
    expect((await bid(broke, t.id, t.floor)).statusCode).toBe(200);
    const rivalBids = await db.select().from(tenderBids).where(eq(tenderBids.tenderId, t.id));
    const best = rivalBids
      .filter((b) => b.bidderKind === 'rival')
      .sort((a, b) => (a.amount === b.amount ? a.seq - b.seq : a.amount < b.amount ? -1 : 1))[0]!;
    const [cashBefore] = await db.select().from(rivals).where(eq(rivals.id, best.bidderId));
    const result = await closeTender(db, t.id, t.closesAtMs);
    expect(result).toMatchObject({
      status: 'awarded',
      winnerKind: 'rival',
      winnerId: best.bidderId,
    });
    const [cashAfter] = await db.select().from(rivals).where(eq(rivals.id, best.bidderId));
    expect(cashAfter!.cash).toBe(cashBefore!.cash + best.amount - t.estimate);
    expect(RIVALS.some((r) => r.id === best.bidderId)).toBe(true);
    expect(Object.keys((await getGame(h, broke)).state.contracts)).toHaveLength(0);
    // A tender nobody can take is void.
    const lone = (await openTender(db, at + 3 * TENDERS.intervalMs))!;
    await db.delete(tenderBids).where(eq(tenderBids.tenderId, lone.id));
    expect((await closeTender(db, lone.id, lone.closesAtMs))!.status).toBe('void');
    expect((await tender(lone.id)).status).toBe('void');
  });

  it('come from districts all over Turkey and take bids only where the company is', async () => {
    const db = h.database.db;
    const base = tenderNumber(h.clock.now) + 10;
    const opened = [];
    for (let i = 0; i < 12; i++)
      opened.push((await openTender(db, (base + i) * TENDERS.intervalMs))!);
    for (const t of opened) expect(findDistrict(t.districtId)).not.toBeNull();
    expect(new Set(opened.map((t) => findDistrict(t.districtId)!.provinceId)).size).toBeGreaterThan(
      1,
    );
    const t = opened[0]!;
    h.clock.now = t.opensAtMs + 1;
    const bayburt = findProvince('bayburt')!;
    await placeIn(t.id, bayburt.districtIds[0]!);
    const player = await guest(h);
    expect((await bid(player, t.id, t.floor)).json()).toEqual({ error: 'PROVINCE_CLOSED' });
    await patchGame(player, (s) => grantProvince(s, 'small', 'bayburt'));
    expect((await bid(player, t.id, t.floor)).json()).toEqual({ ok: true, replayed: false });
  });

  it('refuse bids from a company banned from state work, and pass a banned winner over', async () => {
    const db = h.database.db;
    const t = (await openTender(db, (tenderNumber(h.clock.now) + 40) * TENDERS.intervalMs))!;
    h.clock.now = t.opensAtMs + 1;
    await placeIn(t.id, 'istanbul-kadikoy');
    const player = await guest(h);
    const ban = (s: GameState): GameState => ({
      ...s,
      sanctions: { ...s.sanctions, offences: 1, banUntilMs: s.nowMs + 30 * 60_000 },
    });
    await patchGame(player, ban);
    expect((await bid(player, t.id, t.floor)).json()).toEqual({ error: 'CONTRACTING_BANNED' });
    // A company banned after it bid loses the tender to the next bidder.
    const other = await guest(h);
    expect((await bid(other, t.id, t.floor)).json()).toEqual({ ok: true, replayed: false });
    await patchGame(other, ban);
    const result = (await closeTender(db, t.id, t.closesAtMs))!;
    expect(result.winnerKind).toBe('rival');
    expect(Object.keys((await getGame(h, other)).state.contracts)).toHaveLength(0);
  });
});
