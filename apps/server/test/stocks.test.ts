import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import {
  MARKET,
  RIVALS,
  STOCK_MARKET,
  STOCK_SYMBOLS,
  dividendFor,
  earningsBetween,
  fairPrice,
  founderShares,
  listingPrices,
  modelClamp,
  modelQuote,
  rivalMaxShares,
  splitProfit,
  stockConfig,
  stockDepth,
  stockModel,
  type StockSymbol,
} from '@tycoon/economy';
import { loadGame, saveGame, type GameState } from '@tycoon/game-core';
import {
  games,
  rivals,
  stockCompanies,
  stockDividends,
  stockPositions,
  stockTrades,
} from '../src/db/schema';
import { activePlayers } from '../src/market';
import { PLAYER, RIVAL, fairNow, payDividends, runStockTick } from '../src/stocks';
import { auth, getGame, guest, snapshot, useHarness } from './harness';

const h = useHarness();

async function accountOf(token: string): Promise<string> {
  const res = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
  return (res.json() as { accountId: string }).accountId;
}

/** Changes an account's stored game (a test shortcut, written straight to the database). */
async function patchGame(token: string, change: (s: GameState) => GameState): Promise<void> {
  const accountId = await accountOf(token);
  const [row] = await h.database.db
    .select()
    .from(games)
    .where(and(eq(games.accountId, accountId), eq(games.slot, 'main')));
  await h.database.db
    .update(games)
    .set({ state: saveGame(change(loadGame(row!.state))) })
    .where(and(eq(games.accountId, accountId), eq(games.slot, 'main')));
}

async function company(symbol: StockSymbol) {
  const [row] = await h.database.db
    .select()
    .from(stockCompanies)
    .where(eq(stockCompanies.symbol, symbol));
  return row!;
}

async function order(token: string, version: number, symbol: string, quantity: string, extra = '') {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/stocks/orders',
    headers: {
      ...auth(token),
      'idempotency-key': randomUUID(),
      'content-type': 'application/json',
    },
    payload: `{"version":${version},"symbol":"${symbol}","quantity":"${quantity}"${extra}}`,
  });
  return {
    status: res.statusCode,
    body: snapshot(res.body),
    raw: res.json() as Record<string, unknown>,
  };
}

async function payout(token: string, symbol: string, payoutBp: number) {
  return h.app.inject({
    method: 'POST',
    url: '/api/stocks/payout',
    headers: auth(token),
    payload: { symbol, payoutBp },
  });
}

async function stocksView(token?: string) {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/stocks',
    ...(token === undefined ? {} : { headers: auth(token) }),
  });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    companies: {
      symbol: string;
      price: string;
      fair: string;
      freeFloat: string;
      payoutBp: number;
      controller: { name: string; you: boolean } | null;
      holders: { kind: string; name: string; shares: string; you: boolean }[];
      history: [number, string][];
    }[];
  };
}

describe('the stock screen', () => {
  it('lists the six companies at listing with their founder blocks', async () => {
    const view = await stocksView();
    expect(view.companies.map((c) => c.symbol).sort()).toEqual([...STOCK_SYMBOLS].sort());
    const prices = listingPrices();
    for (const c of view.companies) {
      const symbol = c.symbol as StockSymbol;
      expect(BigInt(c.price)).toBe(prices[symbol]);
      expect(BigInt(c.fair)).toBeGreaterThanOrEqual(prices[symbol]);
      expect(c.payoutBp).toBe(STOCK_MARKET.defaultPayoutBp);
      expect(c.controller).toBeNull();
      expect(c.holders[0]).toMatchObject({
        kind: 'rival',
        name: RIVALS.find((r) => r.id === stockConfig(symbol).founder.rivalId)!.name,
        shares: founderShares(symbol).toString(),
      });
      expect(BigInt(c.freeFloat)).toBe(stockConfig(symbol).shares - founderShares(symbol));
    }
  });
});

describe('player orders', () => {
  it('a buy pays the quoted fill, moves the price, records the position; a sell gives cash back', async () => {
    const token = await guest(h);
    const before = await getGame(h, token);
    const row = await company('YSLTK');
    const depth = stockDepth('YSLTK', await activePlayers(h.database.db, h.clock.now));
    const model = stockModel(fairNow(row, h.clock.now));
    const quote = modelQuote(model, modelClamp(model, row.price), depth, 1_000n);
    if (!quote.ok) throw new Error('refused');
    const res = await order(token, before.version, 'YSLTK', '1000');
    expect(res.status).toBe(200);
    expect(res.body.state.cash).toBe(before.state.cash - quote.total);
    expect(res.body.state.shares.YSLTK).toEqual({ quantity: 1_000n, cost: quote.total });
    expect(res.body.state.stocks.YSLTK).toBe(quote.newPrice);
    expect((await company('YSLTK')).price).toBe(quote.newPrice);
    expect(res.raw['fill']).toMatchObject({ symbol: 'YSLTK', quantity: '1000', control: false });
    const accountId = await accountOf(token);
    const [position] = await h.database.db
      .select()
      .from(stockPositions)
      .where(and(eq(stockPositions.holderKind, PLAYER), eq(stockPositions.holderId, accountId)));
    expect(position).toMatchObject({ symbol: 'YSLTK', shares: 1_000n });
    const view = await stocksView(token);
    const mine = view.companies.find((c) => c.symbol === 'YSLTK')!.holders.find((x) => x.you);
    expect(mine).toMatchObject({ kind: 'player', name: 'Test İnşaat', shares: '1000' });
    // Selling everything closes the position.
    const sold = await order(token, res.body.version, 'YSLTK', '-1000');
    expect(sold.status).toBe(200);
    expect(sold.body.state.shares.YSLTK.quantity).toBe(0n);
    expect(sold.body.state.cash).toBeGreaterThan(res.body.state.cash);
    const left = await h.database.db
      .select()
      .from(stockPositions)
      .where(and(eq(stockPositions.holderKind, PLAYER), eq(stockPositions.holderId, accountId)));
    expect(left).toHaveLength(0);
    const log = await h.database.db
      .select()
      .from(stockTrades)
      .where(eq(stockTrades.holderId, accountId));
    expect(log.map((t) => t.quantity)).toEqual([1_000n, -1_000n]);
  });

  it('refuses the band, the free float, short sales, missing cash, stale versions and bad input', async () => {
    const token = await guest(h);
    const { version } = await getGame(h, token);
    const p0 = (await company('KYCAM')).price;
    const capped = await order(token, version, 'KYCAM', '9000000');
    expect(capped.status).toBe(422);
    expect(capped.raw['error']).toBe('MARKET_CAP');
    expect(BigInt(capped.raw['maxQuantity'] as string)).toBeGreaterThan(0n);
    const float = await order(token, version, 'KYCAM', '60000000');
    expect(float.raw['error']).toBe('FREE_FLOAT');
    expect(BigInt(float.raw['maxQuantity'] as string)).toBe(
      stockConfig('KYCAM').shares - founderShares('KYCAM'),
    );
    expect((await order(token, version, 'KYCAM', '-5')).raw['error']).toBe('NOT_ENOUGH_HOLDINGS');
    await patchGame(token, (s) => ({ ...s, cash: 10n }));
    expect((await order(token, version, 'KYCAM', '5')).raw['error']).toBe('INSUFFICIENT_CASH');
    expect((await order(token, version + 1, 'KYCAM', '5')).status).toBe(409);
    expect((await order(token, version, 'XXXXX', '5')).status).toBe(400);
    expect((await order(token, version, 'KYCAM', '0')).status).toBe(400);
    expect((await order(token, version, 'KYCAM', '5', ',"price":"1"')).status).toBe(400);
    expect((await company('KYCAM')).price).toBe(p0);
  });
});

describe('control', () => {
  it('51 % makes a player the controller, who alone sets the payout; selling below ends it', async () => {
    const token = await guest(h);
    const other = await guest(h);
    const accountId = await accountOf(token);
    const shares = stockConfig('KYCAM').shares;
    const block = (shares * 5_090n) / 10_000n;
    // A test shortcut: the player already holds 50.9 % (in the game and in the positions).
    await patchGame(token, (s) => ({
      ...s,
      cash: 10n ** 15n,
      shares: { ...s.shares, KYCAM: { quantity: block, cost: block * 1_800n } },
    }));
    await h.database.db
      .insert(stockPositions)
      .values({ holderKind: PLAYER, holderId: accountId, symbol: 'KYCAM', shares: block });
    const { version } = await getGame(h, token);
    const bought = await order(token, version, 'KYCAM', String(shares / 1_000n));
    expect(bought.status).toBe(200);
    expect(bought.raw['fill']).toMatchObject({ control: true });
    expect((await company('KYCAM')).controllerId).toBe(accountId);
    const view = await stocksView(token);
    expect(view.companies.find((c) => c.symbol === 'KYCAM')!.controller).toEqual({
      name: 'Test İnşaat',
      you: true,
    });
    expect((await payout(token, 'KYCAM', 2_500)).statusCode).toBe(200);
    expect((await company('KYCAM')).payoutBp).toBe(2_500);
    expect((await payout(other, 'KYCAM', 10_000)).statusCode).toBe(403);
    expect((await payout(token, 'KYCAM', 2_550)).statusCode).toBe(400);
    expect((await payout(token, 'KYCAM', 10_100)).statusCode).toBe(400);
    expect((await payout(token, 'MRCMT', 0)).statusCode).toBe(403);
    const sold = await order(token, bought.body.version, 'KYCAM', String(-(shares / 100n)));
    expect(sold.status).toBe(200);
    expect(sold.raw['fill']).toMatchObject({ control: true });
    expect((await company('KYCAM')).controllerId).toBeNull();
  });
});

describe('ticks', () => {
  it('apply once, settle quarters with dividends paid once, and let rivals trade within their caps', async () => {
    const db = h.database.db;
    const token = await guest(h);
    const accountId = await accountOf(token);
    const held = 1_000_000n;
    await patchGame(token, (s) => ({
      ...s,
      shares: { ...s.shares, ANDLJ: { quantity: held, cost: held * 6_400n } },
    }));
    await db
      .insert(stockPositions)
      .values({ holderKind: PLAYER, holderId: accountId, symbol: 'ANDLJ', shares: held });
    const start = await company('ANDLJ');
    const quarterEnd = (start.quarter + 1) * STOCK_MARKET.quarterMs;
    // First tick after the quarter ends.
    const at = Math.ceil((quarterEnd + 1) / MARKET.tickMs) * MARKET.tickMs;
    const outcome = await runStockTick(db, at);
    expect(outcome).not.toBeNull();
    expect(await runStockTick(db, at)).toBeNull();
    const after = await company('ANDLJ');
    const profit = earningsBetween('ANDLJ', start.book, start.earningsFromMs, quarterEnd);
    const split = splitProfit(profit, start.payoutBp);
    expect(after.quarter).toBe(start.quarter + 1);
    expect(after.lastProfit).toBe(profit);
    expect(after.book).toBe(start.book + split.retained);
    expect(after.earningsFromMs).toBe(quarterEnd);
    const [owed] = await db
      .select()
      .from(stockDividends)
      .where(and(eq(stockDividends.accountId, accountId), eq(stockDividends.symbol, 'ANDLJ')));
    expect(owed!.amount).toBe(dividendFor('ANDLJ', split.dividend, held));
    const before = (await getGame(h, token)).state.cash;
    h.clock.now = at;
    expect(await payDividends(db, at)).toBeGreaterThanOrEqual(1);
    expect(await payDividends(db, at)).toBe(0);
    const paid = await getGame(h, token);
    expect(paid.state.cash).toBeGreaterThanOrEqual(before + owed!.amount);
    expect(paid.state.inbox.at(-1)).toMatchObject({ kind: 'dividend', detail: 'ANDLJ' });
    // Many ticks: rivals trade, never above their cap, never short, never with negative cash.
    for (let i = 1; i <= 200; i++) await runStockTick(db, at + i * MARKET.tickMs);
    const [{ n }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(stockTrades)
      .where(eq(stockTrades.holderKind, RIVAL))) as [{ n: number }];
    expect(n).toBeGreaterThan(0);
    for (const symbol of STOCK_SYMBOLS) {
      const positions = await db
        .select()
        .from(stockPositions)
        .where(eq(stockPositions.symbol, symbol));
      const total = positions.reduce((sum, p) => sum + p.shares, 0n);
      expect(total).toBeLessThanOrEqual(stockConfig(symbol).shares);
      for (const p of positions) {
        expect(p.shares).toBeGreaterThanOrEqual(0n);
        if (p.holderKind === RIVAL && p.holderId !== stockConfig(symbol).founder.rivalId) {
          expect(p.shares).toBeLessThanOrEqual(rivalMaxShares(symbol));
        }
      }
      const c = await company(symbol);
      const fair = fairPrice(symbol, c.book);
      expect(c.price).toBeGreaterThan(0n);
      expect(c.price * 10n).toBeGreaterThan(fair * 7n);
      expect(c.price * 10n).toBeLessThan(fair * 13n);
    }
    for (const r of await db.select().from(rivals)) expect(r.cash).toBeGreaterThanOrEqual(0n);
    expect((await stocksView()).companies[0]!.history.length).toBeGreaterThan(1);
  });
});
