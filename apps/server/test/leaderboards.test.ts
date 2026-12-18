import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { RIVALS, isTenderKind } from '@tycoon/economy';
import {
  CHALLENGE,
  encodeIntent,
  isoWeek,
  loadGame,
  netWorth,
  saveGame,
  type GameState,
  type Intent,
} from '@tycoon/game-core';
import { games } from '../src/db/schema';
import { backfillSummaries } from '../src/leaderboards';
import { auth, getGame, guest, snapshot, useHarness } from './harness';

const h = useHarness();

async function accountOf(token: string): Promise<string> {
  const res = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
  return (res.json() as { accountId: string }).accountId;
}

async function patchGame(token: string, change: (s: GameState) => GameState): Promise<void> {
  const accountId = await accountOf(token);
  const where = and(eq(games.accountId, accountId), eq(games.slot, 'main'));
  const [row] = await h.database.db.select().from(games).where(where);
  const state = change(loadGame(row!.state));
  await h.database.db
    .update(games)
    .set({ state: saveGame(state), netWorth: netWorth(state).total })
    .where(where);
}

interface Entry {
  rank: number;
  name: string;
  kind: string;
  you: boolean;
  netWorth: string;
  netWorthUsdCents: string;
}

async function rich(token?: string) {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/richlist',
    ...(token === undefined ? {} : { headers: auth(token) }),
  });
  expect(res.statusCode).toBe(200);
  return res.json() as { entries: Entry[]; you: Entry | null; kurusPerUsd: string };
}

async function challengeAct(token: string, version: number, intent: Intent) {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/game/actions?slot=challenge',
    headers: {
      ...auth(token),
      'idempotency-key': randomUUID(),
      'content-type': 'application/json',
    },
    payload: `{"version":${version},"intent":${encodeIntent(intent)}}`,
  });
  return { status: res.statusCode, body: snapshot(res.body) };
}

describe('the rich list', () => {
  it('ranks rivals and players by net worth in TL and USD, and shows where the viewer stands', async () => {
    const poor = await guest(h);
    const list = await rich(poor);
    expect(list.entries.length).toBeGreaterThanOrEqual(RIVALS.length);
    expect(list.entries[0]!.rank).toBe(1);
    // The richest rival leads the rivals (players of other tests may be richer).
    expect(list.entries.find((e) => e.kind === 'rival')!.name).toBe(RIVALS[0]!.name);
    for (let i = 1; i < list.entries.length; i++) {
      expect(BigInt(list.entries[i]!.netWorth)).toBeLessThanOrEqual(
        BigInt(list.entries[i - 1]!.netWorth),
      );
    }
    const rate = BigInt(list.kurusPerUsd);
    const top = list.entries.find((e) => e.kind === 'rival')!;
    // TL and USD agree at the shown rate (to the cent).
    expect(BigInt(top.netWorth) / rate).toBeGreaterThan(0n);
    expect(BigInt(top.netWorthUsdCents) / 100n - BigInt(top.netWorth) / rate).toBeLessThan(2n);
    const me = list.entries.find((e) => e.you) ?? list.you;
    expect(me).toMatchObject({ kind: 'player', name: 'Test İnşaat', you: true });
    // A richer player climbs to the top.
    const rich2 = await guest(h);
    await patchGame(rich2, (s) => ({ ...s, cash: 10n ** 18n }));
    const after = await rich(rich2);
    expect(after.entries[0]).toMatchObject({ rank: 1, kind: 'player', you: true });
    expect(after.you).toBeNull();
    // Anyone may read it; no names of real people, only companies.
    expect((await rich()).entries.some((e) => e.you)).toBe(false);
  });

  it('fills the columns of games stored before they existed', async () => {
    const token = await guest(h);
    const accountId = await accountOf(token);
    await h.database.db
      .update(games)
      .set({ companyName: '', netWorth: 0n })
      .where(eq(games.accountId, accountId));
    expect(await backfillSummaries(h.database.db)).toBeGreaterThanOrEqual(1);
    const [row] = await h.database.db.select().from(games).where(eq(games.accountId, accountId));
    expect(row!.companyName).toBe('Test İnşaat');
    expect(row!.netWorth).toBeGreaterThan(0n);
  });
});

describe('the weekly challenge', () => {
  it('gives every player the same world and cash, stops at the end and ranks by net worth', async () => {
    const a = await guest(h);
    const b = await guest(h);
    const week = isoWeek(h.clock.now);
    const before = await h.app.inject({ method: 'GET', url: '/api/challenge', headers: auth(a) });
    expect(before.json()).toMatchObject({ week, days: CHALLENGE.days, yourEndsAtRealMs: null });
    expect(
      (await h.app.inject({ method: 'GET', url: '/api/game?slot=challenge', headers: auth(a) }))
        .statusCode,
    ).toBe(404);
    const join = async (token: string) => {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/challenge/join',
        headers: auth(token),
      });
      expect(res.statusCode).toBe(200);
      return snapshot(res.body);
    };
    const ga = await join(a);
    const gb = await join(b);
    expect(ga.state.challenge).toEqual(gb.state.challenge);
    expect(ga.state.plots).toEqual(gb.state.plots);
    expect(ga.state.cash).toBe(CHALLENGE.cash);
    // Joining again is the same game.
    expect((await join(a)).state).toEqual(ga.state);
    // The main game is untouched.
    const main = await getGame(h, a);
    expect(main.state.challenge).toBeNull();
    // A cheap plot, bought in the challenge game only.
    const plot = Object.values(ga.state.plots).sort((x, y) =>
      x.askingPrice < y.askingPrice ? -1 : 1,
    )[0]!;
    const bought = await challengeAct(a, ga.version, { type: 'buyPlot', plotId: plot.id });
    expect(bought.status).toBe(200);
    expect(bought.body.state.plots[plot.id]!.owner).toBe('player');
    const mainAfter = await getGame(h, a);
    expect(mainAfter.version).toBe(main.version);
    expect(mainAfter.state.cash).toBe(main.state.cash);
    // The clock runs out: actions are refused, the scores are final.
    h.clock.now += CHALLENGE.days * 60_000 + 5_000;
    const other = Object.values(bought.body.state.plots).find((p) => p.owner === 'market')!;
    const late = await challengeAct(a, bought.body.version, { type: 'buyPlot', plotId: other.id });
    expect(late.status).toBe(422);
    expect(late.body.error).toBe('CHALLENGE_OVER');
    const board = await h.app.inject({ method: 'GET', url: '/api/challenge', headers: auth(a) });
    const body = board.json() as {
      entries: { name: string; you: boolean; score: string; finished: boolean; rank: number }[];
      yourEndsAtRealMs: number;
    };
    expect(body.entries.length).toBeGreaterThanOrEqual(2);
    expect(body.entries.every((e) => e.finished)).toBe(true);
    const mine = body.entries.find((e) => e.you)!;
    const final = await h.app.inject({
      method: 'GET',
      url: '/api/game?slot=challenge',
      headers: auth(a),
    });
    expect(BigInt(mine.score)).toBe(netWorth(snapshot(final.body).state).total);
    expect(body.yourEndsAtRealMs).toBeLessThanOrEqual(h.clock.now);
    expect(
      (await h.app.inject({ method: 'GET', url: '/api/game?slot=weird', headers: auth(a) }))
        .statusCode,
    ).toBe(400);
    expect(isTenderKind('school')).toBe(true);
  });
});
