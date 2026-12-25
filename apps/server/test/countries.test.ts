import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { COUNTRY_UNLOCK, tl } from '@tycoon/economy';
import { loadGame, saveGame, withEntries, type GameState } from '@tycoon/game-core';
import { games } from '../src/db/schema';
import { activePlayers } from '../src/market';
import type { PlayPurchase, PlayStore } from '../src/play';
import { resolveSession } from '../src/sessions';
import { auth, getGame, guest, snapshot, useHarness } from './harness';

/** A Play store that vouches for every token. */
const play: PlayStore = {
  purchase: async (): Promise<PlayPurchase> => ({
    orderId: 'GPA.1',
    purchaseState: 0,
    consumptionState: 0,
    acknowledgementState: 0,
  }),
  consume: async () => undefined,
  acknowledge: async () => undefined,
};
const h = useHarness({}, true, { play });

async function accountOf(token: string): Promise<string> {
  return (await resolveSession(h.database.db, h.redis, token, h.clock.now))!;
}

/** Changes a stored game directly (the test's stand-in for a long time of play). */
async function change(
  token: string,
  slot: string,
  fn: (state: GameState) => GameState,
): Promise<void> {
  const where = and(eq(games.accountId, await accountOf(token)), eq(games.slot, slot));
  const [row] = await h.database.db.select().from(games).where(where);
  await h.database.db
    .update(games)
    .set({ state: saveGame(fn(loadGame(row!.state))) })
    .where(where);
}

/** A company that can pay for a country. */
async function richGuest(cash = COUNTRY_UNLOCK.floor * 4n): Promise<string> {
  const token = await guest(h);
  await change(token, 'main', (s) => ({
    ...withEntries(s, [{ flow: 'unit_sales', amount: cash - s.cash }]),
    reputationBp: 9_000,
  }));
  return token;
}

function post(token: string, url: string, payload: object, key: string = randomUUID()) {
  return h.app.inject({
    method: 'POST',
    url,
    headers: { ...auth(token), 'idempotency-key': key },
    payload,
  });
}

const slotGame = async (token: string, slot: string) =>
  h.app.inject({ method: 'GET', url: `/api/game?slot=${slot}`, headers: auth(token) });

const open = (token: string, version: number, country: unknown, key?: string) =>
  post(token, '/api/countries/open', { version, country }, key);

describe('opening a country', () => {
  it('takes the price once and creates the branch in its capital', async () => {
    const token = await richGuest();
    const before = await getGame(h, token);
    const key = randomUUID();
    const res = await open(token, before.version, 'de', key);
    expect(res.statusCode).toBe(200);
    const after = snapshot(res.body);
    expect(after.version).toBe(before.version + 1);
    expect(after.state.abroad.de).toMatchObject({ worth: 0n });
    expect(before.state.cash - after.state.cash).toBeGreaterThanOrEqual(COUNTRY_UNLOCK.floor);
    const branch = snapshot((await slotGame(token, 'de')).body);
    expect(branch.version).toBe(0);
    expect(branch.state).toMatchObject({ country: 'de', cash: 0n });
    expect(branch.state.provinces.unlocked).toEqual(['de-berlin']);
    // A retry is answered, not paid again.
    const again = await open(token, before.version, 'de', key);
    expect(again.json()).toMatchObject({ replayed: true });
    expect(snapshot(again.body).state.cash).toBe(after.state.cash);
    expect((await open(token, before.version, 'fr', key)).json()).toEqual({
      error: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it('refuses what the game refuses, old versions and unknown countries', async () => {
    const poor = await guest(h);
    const refused = await open(poor, 0, 'us');
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({ error: 'TIER_REQUIREMENTS' });
    expect((await open(poor, 7, 'us')).json()).toMatchObject({ error: 'VERSION_CONFLICT' });
    expect((await open(poor, 0, 'tr')).statusCode).toBe(400);
    expect((await open(poor, -1, 'us')).statusCode).toBe(400);
    const closed = await slotGame(poor, 'us');
    expect(closed.statusCode).toBe(404);
    expect(closed.json()).toEqual({ error: 'NOT_OPENED' });
  });

  it('starts no company abroad', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/guest',
      payload: { companyName: 'Uzak', provinceId: 'de-berlin' },
    });
    expect(res.json()).toEqual({ error: 'UNKNOWN_PROVINCE' });
  });
});

describe('playing abroad', () => {
  it('keeps each country its own game and shows the whole company at home', async () => {
    const token = await richGuest();
    const players = await activePlayers(h.database.db, h.clock.now);
    const main = snapshot((await open(token, 0, 'us')).body);
    const sent = await post(token, '/api/countries/transfer', {
      version: main.version,
      from: 'tr',
      to: 'us',
      amount: tl(50_000_000).toString(),
    });
    expect(sent.statusCode).toBe(200);
    const quote = (sent.json() as { quote: Record<string, string> }).quote;
    expect(quote['sent']).toBe(tl(50_000_000).toString());
    const home = snapshot(sent.body);
    expect(home.state.cash).toBe(main.state.cash - tl(50_000_000));
    const branch = snapshot((await slotGame(token, 'us')).body);
    expect(branch.state.cash.toString()).toBe(quote['received']);
    // Home already counts what arrived, in lira: the amount less the bank's 3 %.
    expect(Number(home.state.abroad.us!.worth) / Number(tl(48_500_000))).toBeCloseTo(1, 6);

    // Something done abroad changes that game only.
    const plot = Object.values(branch.state.plots).find((p) => p.askingPrice < branch.state.cash)!;
    const bought = await h.app.inject({
      method: 'POST',
      url: '/api/game/actions?slot=us',
      headers: { ...auth(token), 'idempotency-key': randomUUID() },
      payload: { version: branch.version, intent: { type: 'buyPlot', plotId: plot.id } },
    });
    expect(bought.statusCode).toBe(200);
    expect(snapshot(bought.body).state.plots[plot.id]!.owner).toBe('player');
    expect((await getGame(h, token)).version).toBe(home.version);

    // The rich list and the world screen count the branch.
    const list = await h.app.inject({ method: 'GET', url: '/api/richlist', headers: auth(token) });
    const you = (list.json() as { entries: { you: boolean; netWorth: string }[] }).entries.find(
      (e) => e.you,
    );
    const view = await h.app.inject({ method: 'GET', url: '/api/countries', headers: auth(token) });
    const world = view.json() as {
      homeWorth: string;
      abroad: { us: { worth: string } };
      quote: { price: string };
      rates: { usd_try: string };
    };
    expect(BigInt(you!.netWorth)).toBeGreaterThan(BigInt(world.homeWorth));
    expect(BigInt(world.abroad.us.worth)).toBeGreaterThan(tl(40_000_000));
    expect(BigInt(world.quote.price)).toBeGreaterThanOrEqual(COUNTRY_UNLOCK.floor * 2n);
    expect(BigInt(world.rates.usd_try)).toBeGreaterThan(0n);
    // One player in two games still counts as one in the shared market.
    expect(await activePlayers(h.database.db, h.clock.now)).toBe(players);
  });

  it('brings money home and between two countries, once per key', async () => {
    const token = await richGuest(COUNTRY_UNLOCK.floor * 8n);
    const one = snapshot((await open(token, 0, 'us')).body);
    const two = snapshot((await open(token, one.version, 'de')).body);
    const body = { version: two.version, from: 'tr', to: 'us', amount: tl(10_000_000).toString() };
    const key = randomUUID();
    const first = await post(token, '/api/countries/transfer', body, key);
    expect(first.statusCode).toBe(200);
    const again = await post(token, '/api/countries/transfer', body, key);
    expect(again.json()).toMatchObject({ replayed: true });
    const other = { ...body, to: 'de' };
    expect((await post(token, '/api/countries/transfer', other, key)).statusCode).toBe(422);
    const stale = await post(token, '/api/countries/transfer', body);
    expect(stale.json()).toMatchObject({ error: 'VERSION_CONFLICT' });

    const us = snapshot((await slotGame(token, 'us')).body);
    const half = (us.state.cash / 2n).toString();
    const across = await post(token, '/api/countries/transfer', {
      version: us.version,
      from: 'us',
      to: 'de',
      amount: half,
    });
    expect(across.statusCode).toBe(200);
    expect(snapshot((await slotGame(token, 'de')).body).state.cash).toBeGreaterThan(tl(4_000_000));
    const left = snapshot(across.body);
    const cashAtHome = (await getGame(h, token)).state.cash;
    const back = await post(token, '/api/countries/transfer', {
      version: left.version,
      from: 'us',
      to: 'tr',
      amount: left.state.cash.toString(),
    });
    expect(back.statusCode).toBe(200);
    const home = await getGame(h, token);
    expect(home.state.cash).toBeGreaterThan(cashAtHome + tl(4_000_000));
    expect(home.state.inbox.at(-1)).toMatchObject({ kind: 'money_received', detail: 'us' });
    // Nothing is left in the USA, and home knows it.
    expect(home.state.abroad.us!.worth).toBe(0n);
  });

  it('refuses transfers that make no sense', async () => {
    const token = await richGuest();
    const main = snapshot((await open(token, 0, 'jp')).body);
    const send = (payload: object) => post(token, '/api/countries/transfer', payload);
    const base = { version: main.version, from: 'tr', to: 'jp', amount: '5000000000' };
    expect((await send({ ...base, to: 'tr' })).statusCode).toBe(400);
    expect((await send({ ...base, amount: '-5' })).statusCode).toBe(400);
    expect((await send({ ...base, amount: 5 })).statusCode).toBe(400);
    expect((await send({ ...base, to: 'it' })).json()).toEqual({ error: 'NOT_OPENED' });
    expect((await send({ ...base, from: 'it' })).json()).toEqual({ error: 'NOT_OPENED' });
    expect((await send({ ...base, amount: '5' })).json()).toMatchObject({ error: 'INVALID_INPUT' });
    const huge = await send({ ...base, amount: `${10n ** 25n}` });
    expect(huge.json()).toMatchObject({ error: 'INSUFFICIENT_CASH' });
  });
});

describe('buying abroad in the store', () => {
  const buy = (token: string, productId: string, purchaseToken: string, target?: string) =>
    h.app.inject({
      method: 'POST',
      url: '/api/store/purchase',
      headers: auth(token),
      payload: { platform: 'android', productId, purchaseToken, ...(target ? { target } : {}) },
    });

  it('opens a bought country, and a bought province in that country', async () => {
    const token = await guest(h);
    expect((await buy(token, 'country', 'c0', 'xx')).json()).toEqual({ error: 'BAD_TARGET' });
    const early = await buy(token, 'province_large', 'p0', 'gb-south-east');
    expect(early.statusCode).toBe(409);
    expect(early.json()).toEqual({ error: 'NOT_OPENED' });
    const res = await buy(token, 'country', 'c1', 'gb');
    expect(res.statusCode).toBe(200);
    expect(snapshot(res.body).state.abroad.gb).toBeDefined();
    const again = await buy(token, 'country', 'c1', 'gb');
    expect(again.json()).toMatchObject({ replayed: true });
    expect((await buy(token, 'country', 'c2', 'gb')).json()).toEqual({ error: 'ALREADY_OWNED' });
    const province = await buy(token, 'province_large', 'p1', 'gb-south-east');
    expect(province.statusCode).toBe(200);
    expect(snapshot(province.body).state).toMatchObject({
      country: 'gb',
      provinces: { unlocked: ['gb-greater-london', 'gb-south-east'] },
    });
    expect((await getGame(h, token)).state.provinces.unlocked).toEqual(['istanbul']);
  });

  it('imports no branch as a main game', async () => {
    const token = await guest(h);
    await buy(token, 'country', 'c3', 'fr');
    const branch = snapshot((await slotGame(token, 'fr')).body).state;
    const fresh = await guest(h);
    const res = await post(fresh, '/api/game/import', {
      save: saveGame(branch),
      savedAtRealMs: h.clock.now,
    });
    expect(res.statusCode).toBe(400);
  });
});
