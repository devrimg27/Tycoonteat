import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import {
  MARKET,
  equilibriumPrices,
  marketDepth,
  positionLimit,
  quoteOrder,
  revertTicks,
  type MarketAsset,
} from '@tycoon/economy';
import { loadGame, saveGame, type GameState } from '@tycoon/game-core';
import { games, marketAssets, marketNews, marketPrices, marketTrades } from '../src/db/schema';
import { activePlayers, ensureMarket, priceHistory, runTick, tickNumber } from '../src/market';
import { marketTick } from '../src/server';
import { act, auth, getGame, guest, snapshot, useHarness } from './harness';

const h = useHarness();

beforeAll(async () => {
  const db = h.database.db;
  await db.delete(marketTrades);
  await db.delete(marketNews);
  await db.delete(marketPrices);
  await db.delete(marketAssets);
  await ensureMarket(db, h.clock.now);
});

async function order(
  token: string,
  version: number,
  asset: string,
  quantity: string,
  key: string = randomUUID(),
  extra = '',
) {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/market/orders',
    headers: { ...auth(token), 'idempotency-key': key, 'content-type': 'application/json' },
    payload: `{"version":${version},"asset":"${asset}","quantity":"${quantity}"${extra}}`,
  });
  return {
    status: res.statusCode,
    body: snapshot(res.body),
    raw: res.json() as Record<string, unknown>,
  };
}

async function accountOf(token: string): Promise<string> {
  const res = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
  return (res.json() as { accountId: string }).accountId;
}

/** Gives an account's game this much cash (a test shortcut, written straight to the database). */
async function fund(token: string, cash: bigint): Promise<void> {
  const accountId = await accountOf(token);
  const [row] = await h.database.db.select().from(games).where(eq(games.accountId, accountId));
  const state: GameState = { ...loadGame(row!.state), cash };
  await h.database.db
    .update(games)
    .set({ state: saveGame(state) })
    .where(eq(games.accountId, accountId));
}

async function price(asset: MarketAsset): Promise<bigint> {
  const [row] = await h.database.db
    .select()
    .from(marketAssets)
    .where(eq(marketAssets.asset, asset));
  return row!.price;
}

async function setPrice(asset: MarketAsset, value: bigint): Promise<void> {
  await h.database.db
    .update(marketAssets)
    .set({ price: value })
    .where(eq(marketAssets.asset, asset));
}

async function depth(asset: MarketAsset): Promise<bigint> {
  return marketDepth(asset, await activePlayers(h.database.db, h.clock.now));
}

describe('market snapshot', () => {
  it('serves prices, depth, limits, history and news to anyone', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/market' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Record<string, Record<string, string> | number | unknown[]>;
    expect(body['prices']).toMatchObject({ usd_try: '4250000', gold: '545000' });
    expect(body['tickMs']).toBe(MARKET.tickMs);
    expect((body['lotSizes'] as Record<string, string>)['usd_try']).toBe('1000');
    expect((body['positionLimits'] as Record<string, string>)['cement']).toBe(
      positionLimit('cement').toString(),
    );
    expect(Object.keys(body['history'] as object)).toHaveLength(5);
    expect(Array.isArray(body['news'])).toBe(true);
  });
});

describe('trading', () => {
  it('a buy pays exactly the quoted fill, moves the price and is logged', async () => {
    const token = await guest(h);
    const before = await getGame(h, token);
    const p0 = await price('usd_try');
    const d = await depth('usd_try');
    const expected = quoteOrder('usd_try', p0, d, 50n);
    if (!expected.ok) throw new Error('quote refused');
    const res = await order(token, before.version, 'usd_try', '50');
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(before.version + 1);
    expect(res.body.state.cash).toBe(before.state.cash - expected.total);
    expect(res.body.state.holdings.usd_try).toEqual({ quantity: 50n, cost: expected.total });
    expect(res.raw['fill']).toMatchObject({
      asset: 'usd_try',
      quantity: '50',
      total: expected.total.toString(),
      newPrice: expected.newPrice.toString(),
    });
    expect(await price('usd_try')).toBe(expected.newPrice);
    expect(res.body.state.market.usd_try).toBe(expected.newPrice);
    const [log] = await h.database.db
      .select()
      .from(marketTrades)
      .where(eq(marketTrades.accountId, await accountOf(token)));
    expect(log).toMatchObject({
      asset: 'usd_try',
      quantity: 50n,
      total: expected.total,
      priceBefore: p0,
      priceAfter: expected.newPrice,
      depth: d,
    });
    // And a sell of half the position.
    const sold = await order(token, res.body.version, 'usd_try', '-25');
    expect(sold.status).toBe(200);
    expect(sold.body.state.holdings.usd_try.quantity).toBe(25n);
    expect(sold.body.state.cash).toBeGreaterThan(res.body.state.cash);
  });

  it('a retried order is answered, not traded twice', async () => {
    const token = await guest(h);
    const { version, state } = await getGame(h, token);
    const key = randomUUID();
    const first = await order(token, version, 'gold', '10', key);
    const p1 = await price('gold');
    const again = await order(token, version, 'gold', '10', key);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.state.holdings.gold.quantity).toBe(10n);
    expect(again.body.state.cash).toBe(first.body.state.cash);
    expect(await price('gold')).toBe(p1);
    expect(state.holdings.gold.quantity).toBe(0n);
    const reused = await order(token, version, 'gold', '11', key);
    expect(reused.status).toBe(422);
    expect(reused.raw['error']).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses a stale version, missing cash, short sales and the position limit without moving the market', async () => {
    const token = await guest(h);
    const { version } = await getGame(h, token);
    const p0 = await price('cement');
    const stale = await order(token, version + 3, 'cement', '1');
    expect(stale.status).toBe(409);
    expect(stale.raw['error']).toBe('VERSION_CONFLICT');
    const poor = await order(token, version, 'cement', '1000000');
    expect(poor.status).toBe(422);
    expect(poor.raw['error']).toBe('INSUFFICIENT_CASH');
    const short = await order(token, version, 'cement', '-1');
    expect(short.raw['error']).toBe('NOT_ENOUGH_HOLDINGS');
    await fund(token, 10n ** 18n);
    const limit = await order(token, version, 'cement', String(positionLimit('cement') + 1n));
    expect(limit.raw['error']).toBe('POSITION_LIMIT');
    expect(limit.body.state.holdings.cement.quantity).toBe(0n);
    expect(await price('cement')).toBe(p0);
    const logged = await h.database.db
      .select()
      .from(marketTrades)
      .where(eq(marketTrades.accountId, await accountOf(token)));
    expect(logged).toHaveLength(0);
  });

  it('refuses an order past the price band and says the most that fits', async () => {
    const token = await guest(h);
    await fund(token, 10n ** 17n);
    const { version } = await getGame(h, token);
    const p0 = await price('rebar');
    const res = await order(token, version, 'rebar', '9999999');
    expect(res.status).toBe(422);
    expect(res.raw['error']).toBe('MARKET_CAP');
    expect(BigInt(res.raw['maxQuantity'] as string)).toBeGreaterThan(0n);
    expect(await price('rebar')).toBe(p0);
  });

  it('tampered orders are refused before they reach the market', async () => {
    const token = await guest(h);
    const { version, state } = await getGame(h, token);
    for (const [asset, quantity, extra] of [
      ['bitcoin', '1', ''],
      ['gold', '1.5', ''],
      ['gold', '0', ''],
      ['gold', '-0', ''],
      ['gold', '01', ''],
      ['gold', '1e3', ''],
      ['gold', '1000000000000', ''],
      ['gold', '1', ',"total":"1"'],
      ['gold', '1', ',"price":"1"'],
    ] as const) {
      const res = await order(token, version, asset, quantity, randomUUID(), extra);
      expect(res.status, `${asset} ${quantity} ${extra}`).toBe(400);
    }
    const unsigned = await h.app.inject({
      method: 'POST',
      url: '/api/market/orders',
      headers: { ...auth(token), 'content-type': 'application/json' },
      payload: `{"version":${version},"asset":"gold","quantity":"1"}`,
    });
    expect(unsigned.statusCode).toBe(400);
    const anonymous = await h.app.inject({
      method: 'POST',
      url: '/api/market/orders',
      headers: { 'idempotency-key': randomUUID(), 'content-type': 'application/json' },
      payload: `{"version":${version},"asset":"gold","quantity":"1"}`,
    });
    expect(anonymous.statusCode).toBe(401);
    expect((await getGame(h, token)).state.cash).toBe(state.cash);
  });

  it('a big trade is news; the audit log chains every fill of concurrent players', async () => {
    const tokens = await Promise.all([guest(h), guest(h), guest(h), guest(h)]);
    for (const t of tokens) await fund(t, 10n ** 16n);
    const versions = await Promise.all(tokens.map(async (t) => (await getGame(h, t)).version));
    const results = await Promise.all(
      tokens.map((t, i) => order(t, versions[i]!, 'eur_try', '300000')),
    );
    for (const r of results) expect(r.status).toBe(200);
    const logs = await h.database.db
      .select()
      .from(marketTrades)
      .where(eq(marketTrades.asset, 'eur_try'))
      .orderBy(asc(marketTrades.atMs));
    // Each fill starts at the price the previous one left: no two trades saw the same price.
    const befores = new Set(logs.map((l) => l.priceBefore));
    expect(befores.size).toBe(logs.length);
    const afters = new Set(logs.map((l) => l.priceAfter));
    for (const l of logs.slice(1)) expect(afters.has(l.priceBefore)).toBe(true);
    const news = await h.database.db.select().from(marketNews).where(eq(marketNews.kind, 'trade'));
    expect(news.length).toBeGreaterThanOrEqual(4);
    expect(news[0]).toMatchObject({ asset: 'eur_try', side: 'buy' });
    expect(news[0]!.moveBp).toBeGreaterThanOrEqual(MARKET.newsMinImpactBp);
    expect(news[0]!.usdCents).toBeGreaterThan(30_000_000_000n);
  });

  it('material prices reach every player: a dearer rebar raises a new project cost', async () => {
    const token = await guest(h);
    await setPrice('rebar', 3_000_000n);
    const { state } = await getGame(h, token);
    expect(state.market.rebar).toBe(3_000_000n);
    await setPrice('rebar', equilibriumPrices().rebar);
    expect((await getGame(h, token)).state.market.rebar).toBe(equilibriumPrices().rebar);
    // The intent path prices with the market too (covered by game-core's startProject tests).
    const res = await act(h, token, 0, { type: 'markAllRead' });
    expect(res.body.state.market.rebar).toBe(equilibriumPrices().rebar);
  });
});

describe('ticks', () => {
  it('apply once per tick, revert toward equilibrium and catch up after a gap', async () => {
    const db = h.database.db;
    await setPrice('gold', 600_000n);
    const now = (tickNumber(h.clock.now) + 1) * MARKET.tickMs;
    const outcome = await runTick(db, now);
    expect(outcome).not.toBeNull();
    const after = await price('gold');
    expect(after).toBeLessThan(600_000n);
    expect(after).toBeGreaterThan(545_000n);
    expect(await runTick(db, now + 1)).toBeNull();
    // Ten minutes without a server: 59 ticks of reversion, then one live tick.
    const later = now + 60 * MARKET.tickMs;
    await runTick(db, later);
    const caughtUp = await price('gold');
    const reverted = revertTicks('gold', after, 59);
    const diff = caughtUp > reverted ? caughtUp - reverted : reverted - caughtUp;
    expect((diff * 10_000n) / reverted).toBeLessThanOrEqual(BigInt(MARKET.assets.gold.noiseBp + 1));
    const history = await priceHistory(db, later, 3_600_000, 120);
    expect(history.gold.at(-1)?.[1]).toBe(caughtUp);
  });

  it('the central bank steps in on an extreme dollar and it makes the news', async () => {
    const db = h.database.db;
    await setPrice('usd_try', 4_887_500n);
    const [row] = await db.select().from(marketAssets).where(eq(marketAssets.asset, 'usd_try'));
    const now = (row!.tick + 1) * MARKET.tickMs;
    const outcome = await runTick(db, now);
    expect(outcome!.news).toHaveLength(1);
    expect(outcome!.news[0]).toMatchObject({
      kind: 'intervention',
      asset: 'usd_try',
      side: 'sell',
    });
    expect(outcome!.news[0]!.moveBp).toBeLessThan(0);
    expect(await price('usd_try')).toBeLessThan(4_750_000n);
    await setPrice('usd_try', equilibriumPrices().usd_try);
  });

  it('thins long histories to the requested number of points', async () => {
    const db = h.database.db;
    const base = h.clock.now + 10 * 3_600_000;
    await db.insert(marketPrices).values(
      Array.from({ length: 300 }, (_, i) => ({
        asset: 'cement',
        atMs: base + i,
        price: 300_000n + BigInt(i),
      })),
    );
    const thinned = await priceHistory(db, base + 299, 1_000, 50);
    expect(thinned.cement).toHaveLength(50);
    expect(thinned.cement[0]![1]).toBe(300_000n);
    expect(thinned.cement.at(-1)![1]).toBe(300_299n);
  });
});

describe('live feed', () => {
  it('sends a snapshot on connect, then ticks, trades and news from every server', async () => {
    await h.app.ready();
    const ws = await h.app.injectWS('/api/market/live');
    const messages: Record<string, unknown>[] = [];
    ws.on('message', (data: Buffer) =>
      messages.push(JSON.parse(data.toString()) as Record<string, unknown>),
    );
    const waitFor = async (type: string) => {
      for (let i = 0; i < 100 && !messages.some((m) => m['type'] === type); i++) {
        await new Promise((r) => setTimeout(r, 20));
      }
      return messages.find((m) => m['type'] === type);
    };
    expect(await waitFor('snapshot')).toBeDefined();
    const token = await guest(h);
    await fund(token, 10n ** 16n);
    const { version } = await getGame(h, token);
    await order(token, version, 'usd_try', '400000');
    expect(await waitFor('trade')).toMatchObject({ asset: 'usd_try' });
    expect(await waitFor('news')).toMatchObject({
      item: { kind: 'trade', asset: 'usd_try', side: 'buy' },
    });
    const [row] = await h.database.db
      .select()
      .from(marketAssets)
      .where(eq(marketAssets.asset, 'usd_try'));
    await marketTick(h.database.db, h.redis, (row!.tick + 1) * MARKET.tickMs);
    expect(await waitFor('tick')).toMatchObject({
      view: { prices: { usd_try: expect.any(String) } },
    });
    // A tick already applied publishes nothing.
    const count = messages.length;
    await marketTick(h.database.db, h.redis, (row!.tick + 1) * MARKET.tickMs);
    await new Promise((r) => setTimeout(r, 100));
    expect(messages.length).toBe(count);
    ws.terminate();
  });
});
