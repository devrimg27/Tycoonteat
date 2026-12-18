/**
 * Listed NPC companies: earnings by quarter regime, dividends, fair value, price model and control.
 * Prices are kuruş per share, quantities whole shares.
 */
import { BP_ONE, STOCKS, STOCK_MARKET, STOCK_SYMBOLS, type StockConfig } from './economy.config';
import type { PriceModel } from './exchange';
import { createRng, randomInt } from './rng';
import { assertInt, assertIntInRange } from './validate';

export type StockSymbol = (typeof STOCK_SYMBOLS)[number];
export type StockPrices = Record<StockSymbol, bigint>;

const BP = BigInt(BP_ONE);

/** Whether `value` is a listed symbol. */
export function isStockSymbol(value: unknown): value is StockSymbol {
  return typeof value === 'string' && (STOCK_SYMBOLS as readonly string[]).includes(value);
}

export function stockConfig(symbol: StockSymbol): StockConfig {
  return STOCKS[symbol];
}

/** Fair price per share: book value per share × the price-to-book multiple (at least 1 kuruş). */
export function fairPrice(symbol: StockSymbol, book: bigint): bigint {
  const c = stockConfig(symbol);
  const fair = (book * BigInt(c.priceToBookBp)) / (BP * c.shares);
  return fair > 0n ? fair : 1n;
}

/** Every company at its fair price on its listing book value. */
export function listingPrices(): StockPrices {
  const prices = {} as StockPrices;
  for (const s of STOCK_SYMBOLS) prices[s] = fairPrice(s, stockConfig(s).initialBook);
  return prices;
}

/** The price model of a stock around its fair value. */
export function stockModel(fair: bigint): PriceModel {
  return { ...STOCK_MARKET.model, equilibrium: fair };
}

/** Market depth in shares: a share of the company plus a little per active player. */
export function stockDepth(symbol: StockSymbol, activePlayers: number): bigint {
  assertInt(activePlayers, 'activePlayers');
  const shares = stockConfig(symbol).shares;
  return (
    (shares * BigInt(STOCK_MARKET.depthShareBp)) / BP +
    (shares * BigInt(STOCK_MARKET.depthPerPlayerShareBp) * BigInt(activePlayers)) / BP
  );
}

/** Index of the quarter that contains real time `atMs`. */
export function quarterOf(atMs: number): number {
  return Math.floor(atMs / STOCK_MARKET.quarterMs);
}

/** Stable 32-bit hash of a symbol (seeds its regimes). */
function symbolSeed(symbol: StockSymbol): number {
  let h = 2166136261;
  for (const ch of symbol) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/**
 * Annual return on equity of a company in a quarter (bp, negative in a loss quarter). Drawn from
 * the regimes with a seed of symbol and quarter, so every server agrees.
 */
export function quarterRoeBp(symbol: StockSymbol, quarter: number): number {
  assertInt(quarter, 'quarter');
  const rng = createRng((symbolSeed(symbol) ^ Math.imul(quarter, 2654435761)) >>> 0);
  const total = STOCK_MARKET.regimes.reduce((sum, r) => sum + r.weight, 0);
  let pick = randomInt(rng, total);
  let factor = 0;
  for (const r of STOCK_MARKET.regimes) {
    pick -= r.weight;
    factor = r.roeFactorBp;
    if (pick < 0) break;
  }
  return Math.trunc((stockConfig(symbol).baseRoeBp * factor) / BP_ONE);
}

/**
 * Profit (or loss) a company makes on `book` between two real times, quarter by quarter: O(number
 * of quarter boundaries crossed), each at its own regime.
 */
export function earningsBetween(
  symbol: StockSymbol,
  book: bigint,
  fromMs: number,
  toMs: number,
): bigint {
  if (toMs < fromMs) throw new RangeError('toMs must not be before fromMs');
  let total = 0n;
  let t = fromMs;
  while (t < toMs) {
    const q = quarterOf(t);
    const end = Math.min(toMs, (q + 1) * STOCK_MARKET.quarterMs);
    total +=
      (book * BigInt(quarterRoeBp(symbol, q)) * BigInt(end - t)) /
      (BP * BigInt(STOCK_MARKET.yearMs));
    t = end;
  }
  return total;
}

/**
 * Splits a quarter's profit: the payout share is paid as dividend and the rest stays in the company
 * (raising book value). A loss pays nothing and lowers book value.
 */
export function splitProfit(
  profit: bigint,
  payoutBp: number,
): { dividend: bigint; retained: bigint } {
  assertIntInRange(payoutBp, 'payoutBp', 0, BP_ONE);
  if (profit <= 0n) return { dividend: 0n, retained: profit };
  const dividend = (profit * BigInt(payoutBp)) / BP;
  return { dividend, retained: profit - dividend };
}

/** A holder's part of a dividend (rounded down; the rounding stays in the company). */
export function dividendFor(symbol: StockSymbol, dividend: bigint, held: bigint): bigint {
  return (dividend * held) / stockConfig(symbol).shares;
}

/** Share of the company `held` shares are, in bp (truncated). */
export function ownershipBp(symbol: StockSymbol, held: bigint): number {
  return Number((held * BP) / stockConfig(symbol).shares);
}

/** Whether `held` shares give control (≥ 51 %). */
export function hasControl(symbol: StockSymbol, held: bigint): boolean {
  return held * BP >= stockConfig(symbol).shares * BigInt(STOCK_MARKET.controlBp);
}

/** Most shares one rival may hold. */
export function rivalMaxShares(symbol: StockSymbol): bigint {
  return (stockConfig(symbol).shares * BigInt(STOCK_MARKET.rivalMaxBp)) / BP;
}

/** The founder block a rival holds at listing. */
export function founderShares(symbol: StockSymbol): bigint {
  const c = stockConfig(symbol);
  return (c.shares * BigInt(c.founder.sharesBp)) / BP;
}
