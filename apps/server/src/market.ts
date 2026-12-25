/**
 * The one shared market, stored in PostgreSQL. Ticks (NPC noise, mean reversion, central bank)
 * run on a timer; trades lock the player's game and the asset's row in one transaction, so every
 * fill sees the price the previous fill left. The formulas are packages/economy's.
 */
import { createHash } from 'node:crypto';
import { asc, desc, eq, gte, sql } from 'drizzle-orm';
import {
  MARKET,
  MARKET_ASSETS,
  createRng,
  equilibriumPrices,
  kurusToUsdCents,
  marketDepth,
  quoteOrder,
  revertTicks,
  tickPrice,
  type MarketAsset,
  type MarketPrices,
} from '@tycoon/economy';
import { GameError, applyTrade, setMarket, type GameState } from '@tycoon/game-core';
import type { Db } from './db/client';
import {
  games,
  idempotencyKeys,
  marketAssets,
  marketNews,
  marketPrices,
  marketTrades,
} from './db/schema';
import {
  advanced,
  lockGame,
  previous,
  readShared,
  store,
  type GameSnapshot,
  type Tx,
} from './games';

type Conn = Db | Tx;

export interface NewsItem {
  id: number;
  atMs: number;
  kind: 'trade' | 'intervention';
  asset: MarketAsset;
  side: 'buy' | 'sell';
  /** Size of the trade in US dollar cents (0 for an intervention). */
  usdCents: bigint;
  moveBp: number;
}

export interface MarketView {
  atMs: number;
  prices: MarketPrices;
  depths: Record<MarketAsset, bigint>;
  activePlayers: number;
}

/** Market tick number of a real time. */
export function tickNumber(nowMs: number): number {
  return Math.floor(nowMs / MARKET.tickMs);
}

/** Creates the market rows at equilibrium if they do not exist yet. */
export async function ensureMarket(db: Db, nowMs: number): Promise<void> {
  const prices = equilibriumPrices();
  await db
    .insert(marketAssets)
    .values(
      MARKET_ASSETS.map((asset) => ({ asset, price: prices[asset], tick: tickNumber(nowMs) })),
    )
    .onConflictDoNothing();
}

/** Current prices of every asset (equilibrium for an asset with no row yet). */
export async function readPrices(db: Conn): Promise<MarketPrices> {
  const prices = equilibriumPrices();
  for (const row of await db.select().from(marketAssets)) {
    prices[row.asset as MarketAsset] = row.price;
  }
  return prices;
}

/** Players whose game changed within the activity window: each one deepens the market. */
export async function activePlayers(db: Conn, nowMs: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${games.accountId})::int` })
    .from(games)
    .where(gte(games.updatedAt, new Date(nowMs - MARKET.activeWindowMs)));
  return row?.n ?? 0;
}

function depthsFor(players: number): Record<MarketAsset, bigint> {
  const depths = {} as Record<MarketAsset, bigint>;
  for (const asset of MARKET_ASSETS) depths[asset] = marketDepth(asset, players);
  return depths;
}

export async function marketView(db: Db, nowMs: number): Promise<MarketView> {
  const players = await activePlayers(db, nowMs);
  return {
    atMs: nowMs,
    prices: await readPrices(db),
    depths: depthsFor(players),
    activePlayers: players,
  };
}

/** The NPC traders' random stream for one asset and tick: the same tick always rolls the same. */
function tickRng(asset: MarketAsset, tick: number) {
  const digest = createHash('sha256').update(`${asset}:${tick}`).digest();
  return createRng(digest.readUInt32BE(0));
}

function toNews(row: typeof marketNews.$inferSelect): NewsItem {
  return {
    id: row.id,
    atMs: row.atMs,
    kind: row.kind as NewsItem['kind'],
    asset: row.asset as MarketAsset,
    side: row.side as NewsItem['side'],
    usdCents: row.usdCents,
    moveBp: row.moveBp,
  };
}

/** The row an INSERT … RETURNING gave back. */
function returned<T>(row: T | undefined): T {
  if (row === undefined) throw new Error('insert returned no row');
  return row;
}

export interface TickOutcome {
  view: MarketView;
  news: NewsItem[];
}

/**
 * Applies the market tick for `nowMs`, once: a tick another server already applied is skipped
 * (returns null). Ticks missed while no server ran are caught up analytically (mean reversion).
 */
export async function runTick(db: Db, nowMs: number): Promise<TickOutcome | null> {
  const tick = tickNumber(nowMs);
  const players = await activePlayers(db, nowMs);
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(marketAssets)
      .orderBy(asc(marketAssets.asset))
      .for('update');
    if (rows.length === 0 || rows.every((row) => row.tick >= tick)) return null;
    const news: NewsItem[] = [];
    for (const row of rows) {
      if (row.tick >= tick) continue;
      const asset = row.asset as MarketAsset;
      const missed = tick - row.tick;
      const start = missed > 1 ? revertTicks(asset, row.price, missed - 1) : row.price;
      const result = tickPrice(asset, start, tickRng(asset, tick));
      await tx
        .update(marketAssets)
        .set({ price: result.price, tick, updatedAt: new Date(nowMs) })
        .where(eq(marketAssets.asset, asset));
      await tx.insert(marketPrices).values({ asset, atMs: nowMs, price: result.price });
      if (result.interventionBp !== null) {
        const item = {
          atMs: nowMs,
          kind: 'intervention' as const,
          asset,
          side: result.interventionBp < 0 ? ('sell' as const) : ('buy' as const),
          usdCents: 0n,
          moveBp: result.interventionBp,
        };
        const [inserted] = await tx.insert(marketNews).values(item).returning();
        news.push(toNews(returned(inserted)));
      }
    }
    return {
      view: {
        atMs: nowMs,
        prices: await readPrices(tx),
        depths: depthsFor(players),
        activePlayers: players,
      },
      news,
    };
  });
}

/** At most `maxPoints` of a series: the first point of each of maxPoints − 1 equal buckets, then the latest. */
export function thinPoints(points: [number, bigint][], maxPoints: number): [number, bigint][] {
  if (points.length <= maxPoints) return points;
  const step = points.length / maxPoints;
  const thinned = points
    .filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step))
    .slice(0, maxPoints - 1);
  thinned.push(points[points.length - 1] as [number, bigint]);
  return thinned;
}

/** Price points of the last `windowMs`, at most `maxPoints` per asset (evenly thinned). */
export async function priceHistory(
  db: Db,
  nowMs: number,
  windowMs: number,
  maxPoints: number,
): Promise<Record<MarketAsset, [number, bigint][]>> {
  const rows = await db
    .select()
    .from(marketPrices)
    .where(gte(marketPrices.atMs, nowMs - windowMs))
    .orderBy(asc(marketPrices.atMs), asc(marketPrices.id));
  const history = {} as Record<MarketAsset, [number, bigint][]>;
  for (const asset of MARKET_ASSETS) history[asset] = [];
  for (const row of rows) history[row.asset as MarketAsset]?.push([row.atMs, row.price]);
  for (const asset of MARKET_ASSETS) history[asset] = thinPoints(history[asset], maxPoints);
  return history;
}

export async function recentNews(db: Db, limit: number): Promise<NewsItem[]> {
  const rows = await db.select().from(marketNews).orderBy(desc(marketNews.id)).limit(limit);
  return rows.map(toNews);
}

export interface Fill {
  asset: MarketAsset;
  quantity: bigint;
  total: bigint;
  avgPrice: bigint;
  priceBefore: bigint;
  newPrice: bigint;
  impactBp: number;
}

export type TradeResult =
  | { kind: 'applied'; snapshot: GameSnapshot; fill: Fill; news: NewsItem | null }
  | { kind: 'replayed'; snapshot: GameSnapshot }
  | { kind: 'conflict'; snapshot: GameSnapshot }
  | { kind: 'refused'; code: string; snapshot: GameSnapshot; maxQuantity: bigint | null }
  | { kind: 'key_reused' };

/**
 * One player trade, exactly once per idempotency key: the fill comes from the market's price and
 * depth at this moment, the game pays or receives it (game-core checks cash, holdings and the
 * position limit), and the market moves. Anything refused changes neither the game nor the market.
 */
export async function executeTrade(
  db: Db,
  accountId: string,
  input: { key: string; bodyHash: string; version: number; asset: MarketAsset; quantity: bigint },
  nowMs: number,
): Promise<TradeResult> {
  const players = await activePlayers(db, nowMs);
  return db.transaction(async (tx) => {
    const row = await lockGame(tx, accountId);
    const seen = await previous(tx, accountId, input.key, input.bodyHash);
    if (seen === 'other') return { kind: 'key_reused' };
    const snapshot = (state: GameState, version: number): GameSnapshot => ({
      version,
      serverNowMs: nowMs,
      state,
    });
    // Lock order everywhere: the game row, then market rows.
    const [asset] = await tx
      .select()
      .from(marketAssets)
      .where(eq(marketAssets.asset, input.asset))
      .for('update');
    if (asset === undefined) throw new Error(`market asset ${input.asset} missing`);
    const state = advanced(row, nowMs, await readShared(tx));
    if (seen === 'same') return { kind: 'replayed', snapshot: snapshot(state, row.version) };
    if (input.version !== row.version) {
      return { kind: 'conflict', snapshot: snapshot(state, row.version) };
    }
    const depth = marketDepth(input.asset, players);
    const quote = quoteOrder(input.asset, asset.price, depth, input.quantity);
    if (!quote.ok) {
      return {
        kind: 'refused',
        code: quote.reason,
        snapshot: snapshot(state, row.version),
        maxQuantity: quote.maxQuantity,
      };
    }
    let next: GameState;
    try {
      next = applyTrade(state, {
        asset: input.asset,
        quantity: input.quantity,
        total: quote.total,
      });
    } catch (e) {
      if (e instanceof GameError) {
        return {
          kind: 'refused',
          code: e.code,
          snapshot: snapshot(state, row.version),
          maxQuantity: null,
        };
      }
      throw e;
    }
    next = setMarket(next, { ...next.market, [input.asset]: quote.newPrice });
    const version = row.version + 1;
    await store(tx, accountId, next, version, nowMs, { importClosed: true });
    await tx
      .insert(idempotencyKeys)
      .values({ accountId, key: input.key, requestHash: input.bodyHash, version });
    await tx
      .update(marketAssets)
      .set({ price: quote.newPrice, updatedAt: new Date(nowMs) })
      .where(eq(marketAssets.asset, input.asset));
    await tx
      .insert(marketPrices)
      .values({ asset: input.asset, atMs: nowMs, price: quote.newPrice });
    await tx.insert(marketTrades).values({
      accountId,
      asset: input.asset,
      quantity: input.quantity,
      total: quote.total,
      priceBefore: asset.price,
      priceAfter: quote.newPrice,
      depth,
      idempotencyKey: input.key,
      atMs: nowMs,
    });
    let news: NewsItem | null = null;
    if (Math.abs(quote.impactBp) >= MARKET.newsMinImpactBp) {
      const [inserted] = await tx
        .insert(marketNews)
        .values({
          atMs: nowMs,
          kind: 'trade',
          asset: input.asset,
          side: input.quantity > 0n ? 'buy' : 'sell',
          usdCents: kurusToUsdCents(
            quote.total * MARKET.assets.usd_try.lotSize,
            next.market.usd_try,
          ),
          moveBp: quote.impactBp,
        })
        .returning();
      news = toNews(returned(inserted));
    }
    return {
      kind: 'applied',
      snapshot: snapshot(next, version),
      fill: {
        asset: input.asset,
        quantity: input.quantity,
        total: quote.total,
        avgPrice: quote.avgPrice,
        priceBefore: asset.price,
        newPrice: quote.newPrice,
        impactBp: quote.impactBp,
      },
      news,
    };
  });
}
