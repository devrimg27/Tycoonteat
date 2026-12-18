/**
 * The shared market (FX, gold, building materials): price impact with slippage, mean reversion,
 * NPC noise, the central bank and the construction cost index. Prices are bigint kuruş per unit;
 * quantities are whole lots (bigint, see MarketAssetConfig.lotSize), positive to buy and negative
 * to sell.
 */
import { BP_ONE, MARKET, MARKET_ASSETS, type MarketAssetConfig } from './economy.config';
import { randomInt, type Rng } from './rng';
import { assertInt } from './validate';

export type MarketAsset = (typeof MARKET_ASSETS)[number];
export type MarketPrices = Record<MarketAsset, bigint>;

const BP = BigInt(BP_ONE);

function config(asset: MarketAsset): MarketAssetConfig {
  return MARKET.assets[asset];
}

function assertPrice(price: bigint): void {
  if (price <= 0n) throw new RangeError(`price must be positive, got ${price}`);
}

/** Whether `value` names a market asset. */
export function isMarketAsset(value: unknown): value is MarketAsset {
  return typeof value === 'string' && (MARKET_ASSETS as readonly string[]).includes(value);
}

/** Every asset at its equilibrium price. */
export function equilibriumPrices(): MarketPrices {
  const prices = {} as MarketPrices;
  for (const asset of MARKET_ASSETS) prices[asset] = config(asset).equilibrium;
  return prices;
}

/** Market depth D: grows with the number of active players. */
export function marketDepth(asset: MarketAsset, activePlayers: number): bigint {
  assertInt(activePlayers, 'activePlayers');
  const c = config(asset);
  return c.baseDepth + c.depthPerPlayer * BigInt(activePlayers);
}

/** Deviation of `price` from equilibrium in bp (truncated toward zero). */
export function deviationBp(asset: MarketAsset, price: bigint): number {
  const eq = config(asset).equilibrium;
  return Number(((price - eq) * BP) / eq);
}

/** Lowest and highest price the market allows (equilibrium ± cap). */
export function priceBand(asset: MarketAsset): { low: bigint; high: bigint } {
  const c = config(asset);
  const cap = BigInt(c.capBp);
  return {
    low: (c.equilibrium * (BP - cap) + BP - 1n) / BP,
    high: (c.equilibrium * (BP + cap)) / BP,
  };
}

function assertDepth(depth: bigint): void {
  if (depth <= 0n) throw new RangeError(`depth must be positive, got ${depth}`);
}

/** ceil(a / b) for a >= 0, b > 0. */
function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** The largest order (lots) on `side` that keeps the price inside the band (0 if none fits). */
export function maxOrderQuantity(
  asset: MarketAsset,
  price: bigint,
  depth: bigint,
  side: 'buy' | 'sell',
): bigint {
  assertPrice(price);
  assertDepth(depth);
  const band = priceBand(asset);
  const room = side === 'buy' ? band.high - price : price - band.low;
  if (room <= 0n) return 0n;
  // ceil(P × k × u / (BP × D)) <= room  <=>  P × k × u <= room × BP × D
  return (room * BP * depth) / (price * BigInt(config(asset).impactBp));
}

export type OrderQuote =
  | {
      ok: true;
      /** Signed price move in bp of the price before the order (truncated toward zero). */
      impactBp: number;
      /** Price after the order. */
      newPrice: bigint;
      /** Kuruş paid (buy) or received (sell): the average fill includes the slippage. */
      total: bigint;
      /** Average fill price per lot (total / |quantity|, rounded down). */
      avgPrice: bigint;
    }
  | { ok: false; reason: 'MARKET_CAP'; maxQuantity: bigint };

/**
 * Fills an order against the market: P_new = P × (1 + k × Q / D). The price moves linearly while
 * the order fills, so the average fill is the midpoint (P + P_new) / 2 = P × (1 + k × Q / 2D).
 * Every rounding goes against the trader (the move is rounded away from zero and a buyer pays the
 * half kuruş), so neither splitting an order nor a quick round trip makes money. Orders that would push the price past the band
 * are refused.
 */
export function quoteOrder(
  asset: MarketAsset,
  price: bigint,
  depth: bigint,
  quantity: bigint,
): OrderQuote {
  assertPrice(price);
  assertDepth(depth);
  if (quantity === 0n) throw new RangeError('quantity must not be zero');
  const buy = quantity > 0n;
  const units = buy ? quantity : -quantity;
  const k = BigInt(config(asset).impactBp);
  const den = BP * depth;
  const move = ceilDiv(price * k * units, den);
  const newPrice = buy ? price + move : price - move;
  const band = priceBand(asset);
  if (newPrice > band.high || newPrice < band.low) {
    return {
      ok: false,
      reason: 'MARKET_CAP',
      maxQuantity: maxOrderQuantity(asset, price, depth, buy ? 'buy' : 'sell'),
    };
  }
  // The fill runs along the price path from P to P_new: units × (P + P_new) / 2.
  const doubled = units * (price + newPrice);
  const total = buy ? ceilDiv(doubled, 2n) : doubled / 2n;
  return {
    ok: true,
    impactBp: Number(((newPrice - price) * BP) / price),
    newPrice,
    total,
    avgPrice: total / units,
  };
}

/** Clamps a price into the band. */
export function clampToBand(asset: MarketAsset, price: bigint): bigint {
  const band = priceBand(asset);
  return price < band.low ? band.low : price > band.high ? band.high : price;
}

export interface TickResult {
  price: bigint;
  /** The central bank's move in bp of the price before it traded, or null if it stayed out. */
  interventionBp: number | null;
}

/**
 * One market tick: NPC traders add noise, the price reverts toward equilibrium, and the central bank
 * (FX only) trades against a move beyond its threshold. The result stays inside the band.
 */
export function tickPrice(asset: MarketAsset, price: bigint, rng: Rng): TickResult {
  assertPrice(price);
  const c = config(asset);
  const noise = randomInt(rng, 2 * c.noiseBp + 1) - c.noiseBp;
  let next = (price * (BP + BigInt(noise))) / BP;
  next += ((c.equilibrium - next) * BigInt(c.reversionBp)) / BP;
  let interventionBp: number | null = null;
  if (c.interventionBp > 0) {
    const threshold = (c.equilibrium * BigInt(c.interventionBp)) / BP;
    const gap = next - c.equilibrium;
    const excess = gap > threshold ? gap - threshold : gap < -threshold ? gap + threshold : 0n;
    if (excess !== 0n) {
      const before = next;
      next -= (excess * BigInt(c.interventionPullBp)) / BP;
      interventionBp = Number(((next - before) * BP) / before);
    }
  }
  return { price: clampToBand(asset, next), interventionBp };
}

/** Fixed-point scale for `revertTicks`. */
const SCALE = 10n ** 30n;

/**
 * Price after `ticks` ticks of mean reversion alone (no noise, no trades), in O(log ticks): the gap
 * to equilibrium shrinks by (1 − r)^ticks. Used to catch up after the market was offline.
 */
export function revertTicks(asset: MarketAsset, price: bigint, ticks: number): bigint {
  assertPrice(price);
  assertInt(ticks, 'ticks');
  const c = config(asset);
  let factor = SCALE;
  let base = ((BP - BigInt(c.reversionBp)) * SCALE) / BP;
  for (let n = ticks; n > 0; n = Math.floor(n / 2)) {
    if (n % 2 === 1) factor = (factor * base) / SCALE;
    base = (base * base) / SCALE;
  }
  return clampToBand(asset, c.equilibrium + ((price - c.equilibrium) * factor) / SCALE);
}

/**
 * Construction cost index in bp (10,000 = normal): each material moves its share of the cost with
 * its price relative to equilibrium.
 */
export function constructionCostIndexBp(prices: Pick<MarketPrices, 'rebar' | 'cement'>): number {
  let index = BP_ONE;
  for (const material of ['rebar', 'cement'] as const) {
    const eq = config(material).equilibrium;
    assertPrice(prices[material]);
    index += Number((BigInt(MARKET.costShareBp[material]) * (prices[material] - eq)) / eq);
  }
  return index;
}

/** Market value of a holding at `price` (no slippage). */
export function holdingValue(quantity: bigint, price: bigint): bigint {
  return quantity * price;
}

/** Largest holding one player may have of `asset`. */
export function positionLimit(asset: MarketAsset): bigint {
  return config(asset).positionLimit;
}
