/**
 * The stock market of the listed NPC companies, stored in PostgreSQL. Each tick settles finished
 * quarters (profit, dividend, retained earnings), moves the price toward fair value with a little
 * noise, and lets the rival holdings trade by their personalities. Players trade against the same
 * prices; holding 51 % of a company gives control of its dividend payout. Formulas are
 * packages/economy's.
 */
import { createHash } from 'node:crypto';
import { and, asc, eq, gte, sql } from 'drizzle-orm';
import {
  BP_ONE,
  RIVALS,
  STOCK_MARKET,
  STOCK_SYMBOLS,
  createRng,
  dividendFor,
  earningsBetween,
  fairPrice,
  founderShares,
  hasControl,
  listingPrices,
  modelClamp,
  modelQuote,
  modelTick,
  quarterOf,
  rivalMaxShares,
  rivalStockOrder,
  splitProfit,
  stockConfig,
  stockDepth,
  stockModel,
  type StockPrices,
  type StockSymbol,
} from '@tycoon/economy';
import {
  GameError,
  applyShareTrade,
  receiveDividend,
  setStocks,
  type GameState,
} from '@tycoon/game-core';
import type { Db } from './db/client';
import {
  games,
  idempotencyKeys,
  rivals,
  stockCompanies,
  stockDividends,
  stockPositions,
  stockPrices,
  stockTrades,
} from './db/schema';
import {
  MAIN,
  advanced,
  lockGame,
  previous,
  readShared,
  store,
  type GameSnapshot,
  type Tx,
} from './games';
import { activePlayers, thinPoints, tickNumber } from './market';

type Conn = Db | Tx;
type CompanyRow = typeof stockCompanies.$inferSelect;

const BP = BigInt(BP_ONE);
export const PLAYER = 'player';
export const RIVAL = 'rival';

/** Creates the companies at listing, the rivals with their trading cash and the founder blocks. */
export async function ensureStocks(db: Db, nowMs: number): Promise<void> {
  const prices = listingPrices();
  await db
    .insert(stockCompanies)
    .values(
      STOCK_SYMBOLS.map((symbol) => ({
        symbol,
        book: stockConfig(symbol).initialBook,
        price: prices[symbol],
        tick: tickNumber(nowMs),
        earningsFromMs: nowMs,
        quarter: quarterOf(nowMs),
        payoutBp: STOCK_MARKET.defaultPayoutBp,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(rivals)
    .values(RIVALS.map((r) => ({ id: r.id, cash: r.tradingCash })))
    .onConflictDoNothing();
  await db
    .insert(stockPositions)
    .values(
      STOCK_SYMBOLS.map((symbol) => ({
        holderKind: RIVAL,
        holderId: stockConfig(symbol).founder.rivalId,
        symbol,
        shares: founderShares(symbol),
      })),
    )
    .onConflictDoNothing();
}

/** Current price of every stock (the listing price for a company with no row yet). */
export async function readStockPrices(db: Conn): Promise<StockPrices> {
  const prices = listingPrices();
  for (const row of await db.select().from(stockCompanies)) {
    prices[row.symbol as StockSymbol] = row.price;
  }
  return prices;
}

/** Book value now: the quarter's opening book plus what it has earned so far this quarter. */
export function bookNow(row: CompanyRow, nowMs: number): bigint {
  const symbol = row.symbol as StockSymbol;
  return (
    row.book +
    earningsBetween(symbol, row.book, row.earningsFromMs, Math.max(nowMs, row.earningsFromMs))
  );
}

export function fairNow(row: CompanyRow, nowMs: number): bigint {
  return fairPrice(row.symbol as StockSymbol, bookNow(row, nowMs));
}

function rngFor(...parts: (string | number)[]) {
  const digest = createHash('sha256')
    .update(`stock:${parts.join(':')}`)
    .digest();
  return createRng(digest.readUInt32BE(0));
}

function key(kind: string, id: string, symbol: string): string {
  return `${kind}|${id}|${symbol}`;
}

export interface StockTickOutcome {
  prices: StockPrices;
  /** Dividends owed to players that this tick recorded. */
  dividends: number;
  trades: number;
}

/**
 * Applies the stock tick for `nowMs`, once (a tick another server applied is skipped: null).
 * Quarters that ended since the last tick are settled in order, so a server that was down catches
 * up exactly; the price takes one tick toward fair value.
 */
export async function runStockTick(db: Db, nowMs: number): Promise<StockTickOutcome | null> {
  const tick = tickNumber(nowMs);
  const players = await activePlayers(db, nowMs);
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(stockCompanies)
      .orderBy(asc(stockCompanies.symbol))
      .for('update');
    if (rows.length === 0 || rows.every((row) => row.tick >= tick)) return null;
    const positions = new Map<
      string,
      { kind: string; id: string; symbol: string; shares: bigint }
    >();
    for (const p of await tx.select().from(stockPositions).for('update')) {
      positions.set(key(p.holderKind, p.holderId, p.symbol), {
        kind: p.holderKind,
        id: p.holderId,
        symbol: p.symbol,
        shares: p.shares,
      });
    }
    const cash = new Map<string, bigint>();
    for (const r of await tx.select().from(rivals).for('update')) cash.set(r.id, r.cash);
    const changed = new Set<string>();
    let dividends = 0;
    let trades = 0;
    for (const row of rows) {
      if (row.tick >= tick) continue;
      const symbol = row.symbol as StockSymbol;
      const holders = [...positions.values()].filter((p) => p.symbol === symbol && p.shares > 0n);
      // 1. Quarters that ended: profit, dividend to every holder, the rest kept as book value.
      let { book, earningsFromMs: from, quarter, lastProfit } = row;
      while ((quarter + 1) * STOCK_MARKET.quarterMs <= nowMs) {
        const end = (quarter + 1) * STOCK_MARKET.quarterMs;
        const profit = earningsBetween(symbol, book, Math.min(from, end), end);
        const split = splitProfit(profit, row.payoutBp);
        book += split.retained;
        if (book < 1n) book = 1n;
        for (const holder of holders) {
          const amount = dividendFor(symbol, split.dividend, holder.shares);
          if (amount <= 0n) continue;
          if (holder.kind === PLAYER) {
            await tx
              .insert(stockDividends)
              .values({ accountId: holder.id, symbol, quarter, amount })
              .onConflictDoNothing();
            dividends += 1;
          } else {
            cash.set(holder.id, (cash.get(holder.id) ?? 0n) + amount);
          }
        }
        lastProfit = profit;
        from = end;
        quarter += 1;
      }
      // 2. The price: noise and reversion toward fair value, inside the band around it.
      const fair = fairPrice(
        symbol,
        book + earningsBetween(symbol, book, from, Math.max(from, nowMs)),
      );
      const model = stockModel(fair);
      let price = modelClamp(
        model,
        modelTick(model, modelClamp(model, row.price), rngFor(symbol, tick)).price,
      );
      // 3. The rivals trade by personality against the free float.
      const depth = stockDepth(symbol, players);
      let float = stockConfig(symbol).shares - holders.reduce((sum, h) => sum + h.shares, 0n);
      for (const rival of RIVALS) {
        const k = key(RIVAL, rival.id, symbol);
        const position = positions.get(k) ?? { kind: RIVAL, id: rival.id, symbol, shares: 0n };
        const wallet = cash.get(rival.id) ?? 0n;
        let quantity = rivalStockOrder(rngFor(symbol, tick, rival.id), rival.personality, {
          price,
          fair,
          lastMoveBp: row.lastMoveBp,
          depth,
          held: position.shares,
          maxHold: rivalMaxShares(symbol),
          cash: wallet,
        });
        if (quantity > float) quantity = float;
        if (quantity === 0n) continue;
        const quote = modelQuote(model, price, depth, quantity);
        if (!quote.ok || (quantity > 0n && quote.total > wallet)) continue;
        cash.set(rival.id, quantity > 0n ? wallet - quote.total : wallet + quote.total);
        positions.set(k, { ...position, shares: position.shares + quantity });
        changed.add(k);
        float -= quantity;
        await tx.insert(stockTrades).values({
          holderKind: RIVAL,
          holderId: rival.id,
          symbol,
          quantity,
          total: quote.total,
          priceBefore: price,
          priceAfter: quote.newPrice,
          atMs: nowMs,
        });
        price = quote.newPrice;
        trades += 1;
      }
      await tx
        .update(stockCompanies)
        .set({
          book,
          price,
          lastMoveBp: Number(((price - row.price) * BP) / row.price),
          tick,
          earningsFromMs: from,
          quarter,
          lastProfit,
          updatedAt: new Date(nowMs),
        })
        .where(eq(stockCompanies.symbol, symbol));
      await tx.insert(stockPrices).values({ symbol, atMs: nowMs, price });
    }
    for (const k of changed) {
      const p = positions.get(k) as { kind: string; id: string; symbol: string; shares: bigint };
      await tx
        .insert(stockPositions)
        .values({ holderKind: p.kind, holderId: p.id, symbol: p.symbol, shares: p.shares })
        .onConflictDoUpdate({
          target: [stockPositions.holderKind, stockPositions.holderId, stockPositions.symbol],
          set: { shares: p.shares },
        });
    }
    for (const [id, value] of cash)
      await tx.update(rivals).set({ cash: value }).where(eq(rivals.id, id));
    return { prices: await readStockPrices(tx), dividends, trades };
  });
}

/**
 * Credits the dividends owed to players, each exactly once: the row is marked paid and the game
 * gets the cash and an inbox line in the same transaction. Returns how many were paid.
 */
export async function payDividends(db: Db, nowMs: number): Promise<number> {
  const due = await db.select().from(stockDividends).where(eq(stockDividends.paid, false));
  let paid = 0;
  for (const item of due) {
    const done = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(stockDividends)
        .set({ paid: true })
        .where(
          and(
            eq(stockDividends.accountId, item.accountId),
            eq(stockDividends.symbol, item.symbol),
            eq(stockDividends.quarter, item.quarter),
            eq(stockDividends.paid, false),
          ),
        )
        .returning();
      if (claimed === undefined) return false;
      const row = await lockGame(tx, item.accountId, MAIN);
      const state = receiveDividend(
        advanced(row, nowMs, await readShared(tx)),
        item.symbol as StockSymbol,
        item.amount,
      );
      // Not a player action: the version stays, so the player's next action is not refused.
      await store(tx, item.accountId, state, row.version, nowMs);
      return true;
    });
    if (done) paid += 1;
  }
  return paid;
}

export interface StockFill {
  symbol: StockSymbol;
  quantity: bigint;
  total: bigint;
  avgPrice: bigint;
  priceBefore: bigint;
  newPrice: bigint;
  impactBp: number;
  /** The buyer now controls the company (or the seller lost control). */
  control: boolean;
}

export type StockTradeResult =
  | { kind: 'applied'; snapshot: GameSnapshot; fill: StockFill }
  | { kind: 'replayed'; snapshot: GameSnapshot }
  | { kind: 'conflict'; snapshot: GameSnapshot }
  | { kind: 'refused'; code: string; snapshot: GameSnapshot; maxQuantity: bigint | null }
  | { kind: 'key_reused' };

async function heldBy(tx: Tx, symbol: StockSymbol): Promise<bigint> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${stockPositions.shares}), 0)::text` })
    .from(stockPositions)
    .where(eq(stockPositions.symbol, symbol));
  return BigInt(row?.total ?? '0');
}

/**
 * One player stock order, exactly once per idempotency key. A buy is limited by the free float
 * (shares nobody holds) and the price band; game-core checks cash and holdings. Reaching 51 %
 * makes the player the controlling shareholder; falling below it ends control.
 */
export async function executeStockTrade(
  db: Db,
  accountId: string,
  input: { key: string; bodyHash: string; version: number; symbol: StockSymbol; quantity: bigint },
  nowMs: number,
): Promise<StockTradeResult> {
  const players = await activePlayers(db, nowMs);
  return db.transaction(async (tx) => {
    const row = await lockGame(tx, accountId, MAIN);
    const seen = await previous(tx, accountId, input.key, input.bodyHash);
    if (seen === 'other') return { kind: 'key_reused' };
    const snapshot = (state: GameState, version: number): GameSnapshot => ({
      version,
      serverNowMs: nowMs,
      state,
    });
    // Lock order everywhere: the game row, then the company row, then positions.
    const [company] = await tx
      .select()
      .from(stockCompanies)
      .where(eq(stockCompanies.symbol, input.symbol))
      .for('update');
    if (company === undefined) throw new Error(`stock ${input.symbol} missing`);
    const state = advanced(row, nowMs, await readShared(tx));
    if (seen === 'same') return { kind: 'replayed', snapshot: snapshot(state, row.version) };
    if (input.version !== row.version) {
      return { kind: 'conflict', snapshot: snapshot(state, row.version) };
    }
    const model = stockModel(fairNow(company, nowMs));
    const price = modelClamp(model, company.price);
    if (input.quantity > 0n) {
      const float = stockConfig(input.symbol).shares - (await heldBy(tx, input.symbol));
      if (input.quantity > float) {
        return {
          kind: 'refused',
          code: 'FREE_FLOAT',
          snapshot: snapshot(state, row.version),
          maxQuantity: float,
        };
      }
    }
    const quote = modelQuote(model, price, stockDepth(input.symbol, players), input.quantity);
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
      next = applyShareTrade(state, {
        symbol: input.symbol,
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
    next = setStocks(next, { ...next.stocks, [input.symbol]: quote.newPrice });
    const held = next.shares[input.symbol].quantity;
    const controls = hasControl(input.symbol, held);
    const controllerId = controls
      ? accountId
      : company.controllerId === accountId
        ? null
        : company.controllerId;
    const version = row.version + 1;
    await store(tx, accountId, next, version, nowMs, { importClosed: true });
    await tx
      .insert(idempotencyKeys)
      .values({ accountId, key: input.key, requestHash: input.bodyHash, version });
    await tx
      .update(stockCompanies)
      .set({ price: quote.newPrice, controllerId, updatedAt: new Date(nowMs) })
      .where(eq(stockCompanies.symbol, input.symbol));
    if (held === 0n) {
      await tx
        .delete(stockPositions)
        .where(
          and(
            eq(stockPositions.holderKind, PLAYER),
            eq(stockPositions.holderId, accountId),
            eq(stockPositions.symbol, input.symbol),
          ),
        );
    } else {
      await tx
        .insert(stockPositions)
        .values({ holderKind: PLAYER, holderId: accountId, symbol: input.symbol, shares: held })
        .onConflictDoUpdate({
          target: [stockPositions.holderKind, stockPositions.holderId, stockPositions.symbol],
          set: { shares: held },
        });
    }
    await tx
      .insert(stockPrices)
      .values({ symbol: input.symbol, atMs: nowMs, price: quote.newPrice });
    await tx.insert(stockTrades).values({
      holderKind: PLAYER,
      holderId: accountId,
      symbol: input.symbol,
      quantity: input.quantity,
      total: quote.total,
      priceBefore: price,
      priceAfter: quote.newPrice,
      atMs: nowMs,
    });
    return {
      kind: 'applied',
      snapshot: snapshot(next, version),
      fill: {
        symbol: input.symbol,
        quantity: input.quantity,
        total: quote.total,
        avgPrice: quote.avgPrice,
        priceBefore: price,
        newPrice: quote.newPrice,
        impactBp: quote.impactBp,
        control: controllerId !== company.controllerId,
      },
    };
  });
}

/** The controlling shareholder sets the dividend payout (0–100 %). */
export async function setPayout(
  db: Db,
  accountId: string,
  symbol: StockSymbol,
  payoutBp: number,
): Promise<boolean> {
  const updated = await db
    .update(stockCompanies)
    .set({ payoutBp })
    .where(and(eq(stockCompanies.symbol, symbol), eq(stockCompanies.controllerId, accountId)))
    .returning({ symbol: stockCompanies.symbol });
  return updated.length === 1;
}

export interface Holder {
  kind: 'player' | 'rival';
  /** Rival id, or null for a player (account ids are not shown). */
  id: string | null;
  name: string;
  shares: bigint;
  you: boolean;
}

export interface StockView {
  symbol: StockSymbol;
  price: bigint;
  fair: bigint;
  book: bigint;
  lastMoveBp: number;
  payoutBp: number;
  lastProfit: bigint;
  quarterEndsAtMs: number;
  freeFloat: bigint;
  depth: bigint;
  controller: { name: string; you: boolean } | null;
  holders: Holder[];
  history: [number, bigint][];
}

/** Holders shown per company. */
export const TOP_HOLDERS = 6;

/** Everything the stock screen shows; `viewerId` marks the viewer's own holding and control. */
export async function stockViews(
  db: Db,
  nowMs: number,
  viewerId: string | null,
  historyWindowMs: number,
  historyPoints: number,
): Promise<StockView[]> {
  const players = await activePlayers(db, nowMs);
  const companies = await db.select().from(stockCompanies).orderBy(asc(stockCompanies.symbol));
  const positions = await db.select().from(stockPositions);
  const names = new Map<string, string>();
  const playerIds = [
    ...new Set(positions.filter((p) => p.holderKind === PLAYER).map((p) => p.holderId)),
  ];
  for (const id of [
    ...playerIds,
    ...companies.flatMap((c) => (c.controllerId === null ? [] : [c.controllerId])),
  ]) {
    if (names.has(id)) continue;
    const [g] = await db
      .select({ name: games.companyName })
      .from(games)
      .where(and(eq(games.accountId, id), eq(games.slot, MAIN)));
    names.set(id, g?.name ?? '');
  }
  const points = await db
    .select()
    .from(stockPrices)
    .where(gte(stockPrices.atMs, nowMs - historyWindowMs))
    .orderBy(asc(stockPrices.atMs), asc(stockPrices.id));
  return companies.map((c) => {
    const symbol = c.symbol as StockSymbol;
    const own = positions.filter((p) => p.symbol === symbol && p.shares > 0n);
    const holders: Holder[] = own
      .map((p) =>
        p.holderKind === RIVAL
          ? {
              kind: 'rival' as const,
              id: p.holderId,
              name: RIVALS.find((r) => r.id === p.holderId)?.name ?? p.holderId,
              shares: p.shares,
              you: false,
            }
          : {
              kind: 'player' as const,
              id: null,
              name: names.get(p.holderId) ?? '',
              shares: p.shares,
              you: p.holderId === viewerId,
            },
      )
      .sort((a, b) => (a.shares === b.shares ? 0 : a.shares > b.shares ? -1 : 1));
    const shown = holders.slice(0, TOP_HOLDERS);
    const mine = holders.find((h) => h.you);
    if (mine !== undefined && !shown.includes(mine)) shown.push(mine);
    return {
      symbol,
      price: c.price,
      fair: fairNow(c, nowMs),
      book: bookNow(c, nowMs),
      lastMoveBp: c.lastMoveBp,
      payoutBp: c.payoutBp,
      lastProfit: c.lastProfit,
      quarterEndsAtMs: (c.quarter + 1) * STOCK_MARKET.quarterMs,
      freeFloat: stockConfig(symbol).shares - own.reduce((sum, p) => sum + p.shares, 0n),
      depth: stockDepth(symbol, players),
      controller:
        c.controllerId === null
          ? null
          : { name: names.get(c.controllerId) ?? '', you: c.controllerId === viewerId },
      holders: shown,
      history: thinPoints(
        points.filter((p) => p.symbol === symbol).map((p): [number, bigint] => [p.atMs, p.price]),
        historyPoints,
      ),
    };
  });
}

/** What a rival is worth outside its base wealth: trading cash plus its shares at today's prices. */
export async function rivalHoldings(db: Db): Promise<Map<string, bigint>> {
  const prices = await readStockPrices(db);
  const worth = new Map<string, bigint>();
  for (const r of await db.select().from(rivals)) worth.set(r.id, r.cash);
  for (const p of await db
    .select()
    .from(stockPositions)
    .where(eq(stockPositions.holderKind, RIVAL))) {
    worth.set(
      p.holderId,
      (worth.get(p.holderId) ?? 0n) + p.shares * prices[p.symbol as StockSymbol],
    );
  }
  return worth;
}
