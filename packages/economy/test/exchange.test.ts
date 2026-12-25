import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { MARKET, MARKET_ASSETS } from '../src/economy.config';
import {
  clampToBand,
  constructionCostIndexBp,
  deviationBp,
  equilibriumPrices,
  holdingValue,
  isMarketAsset,
  marketDepth,
  maxOrderQuantity,
  positionLimit,
  priceBand,
  quoteOrder,
  revertTicks,
  tickPrice,
  type MarketAsset,
} from '../src/exchange';
import { createRng, randomInt, type Rng } from '../src/rng';

const USD = MARKET.assets.usd_try;
const assetArb = fc.constantFrom(...MARKET_ASSETS);

describe('market basics', () => {
  it('names assets, prices them at equilibrium and deepens with players', () => {
    expect(isMarketAsset('gold')).toBe(true);
    expect(isMarketAsset('bitcoin')).toBe(false);
    expect(isMarketAsset(3)).toBe(false);
    expect(equilibriumPrices()).toEqual({
      usd_try: 4_250_000n,
      eur_try: 4_950_000n,
      gold: 545_000n,
      rebar: 2_500_000n,
      cement: 300_000n,
    });
    expect(marketDepth('usd_try', 0)).toBe(USD.baseDepth);
    expect(marketDepth('usd_try', 10)).toBe(USD.baseDepth + 10n * USD.depthPerPlayer);
    expect(() => marketDepth('usd_try', -1)).toThrow(RangeError);
    expect(positionLimit('gold')).toBe(MARKET.assets.gold.positionLimit);
    expect(holdingValue(3n, 4_250_000n)).toBe(12_750_000n);
  });

  it('measures deviation and the band, and clamps into it', () => {
    expect(deviationBp('usd_try', 4_675_000n)).toBe(1_000);
    expect(deviationBp('usd_try', 3_825_000n)).toBe(-1_000);
    expect(priceBand('usd_try')).toEqual({ low: 3_612_500n, high: 4_887_500n });
    expect(clampToBand('usd_try', 9_000_000n)).toBe(4_887_500n);
    expect(clampToBand('usd_try', 1n)).toBe(3_612_500n);
    expect(clampToBand('usd_try', 4_300_000n)).toBe(4_300_000n);
  });

  it('computes P_new = P × (1 + kQ/D)', () => {
    const depth = 40_000_000n;
    // $1.2 Mr (1.2 Mn lots) into a $40 Mr market moves the dollar 3%.
    expect(quoteOrder('usd_try', 4_250_000n, depth, -1_200_000n)).toMatchObject({
      impactBp: -300,
      newPrice: 4_122_500n,
    });
    expect(() => quoteOrder('usd_try', 4_250_000n, 0n, 1n)).toThrow(RangeError);
    const quote = quoteOrder('usd_try', 4_250_000n, depth, 1_200_000n);
    expect(quote).toEqual({
      ok: true,
      impactBp: 300,
      newPrice: 4_377_500n,
      // Average fill at +1.5%: $1.2 Mr × ₺42,50 × 1.015 = ₺51,765 Mr
      total: 5_176_500_000_000n,
      avgPrice: 4_313_750n,
    });
  });

  it('charges the buyer the rounding and pays the seller less', () => {
    const buy = quoteOrder('usd_try', 4_250_000n, 10n ** 12n, 3n);
    const sell = quoteOrder('usd_try', 4_250_000n, 10n ** 12n, -3n);
    // Even a tiny order moves the price one kuruş and pays half of it per lot as slippage.
    expect(buy).toMatchObject({ ok: true, total: 12_750_002n, impactBp: 0, newPrice: 4_250_001n });
    expect(sell).toMatchObject({ ok: true, total: 12_749_998n, impactBp: 0, newPrice: 4_249_999n });
    // 3 g into a 2,000 g market: +15 bp, average fill +7.5 bp.
    const slipBuy = quoteOrder('gold', 545_001n, 2_000n, 3n);
    const slipSell = quoteOrder('gold', 545_001n, 2_000n, -3n);
    expect(slipBuy).toMatchObject({
      ok: true,
      impactBp: 15,
      total: 1_636_230n,
      avgPrice: 545_410n,
    });
    expect(slipSell).toMatchObject({ ok: true, impactBp: -15, total: 1_633_776n });
  });

  it('refuses orders past the band and says how much would fit', () => {
    const depth = 40_000_000n;
    const refused = quoteOrder('usd_try', 4_250_000n, depth, 10_000_000n);
    expect(refused).toEqual({
      ok: false,
      reason: 'MARKET_CAP',
      maxQuantity: maxOrderQuantity('usd_try', 4_250_000n, depth, 'buy'),
    });
    const max = maxOrderQuantity('usd_try', 4_250_000n, depth, 'buy');
    expect(quoteOrder('usd_try', 4_250_000n, depth, max).ok).toBe(true);
    expect(quoteOrder('usd_try', 4_250_000n, depth, max + 1n).ok).toBe(false);
    const maxSell = maxOrderQuantity('usd_try', 4_250_000n, depth, 'sell');
    expect(quoteOrder('usd_try', 4_250_000n, depth, -maxSell).ok).toBe(true);
    expect(quoteOrder('usd_try', 4_250_000n, depth, -maxSell - 1n)).toMatchObject({
      ok: false,
      maxQuantity: maxSell,
    });
    // At the band edge nothing more can be bought.
    expect(quoteOrder('usd_try', 4_887_500n, depth, 10_000n).ok).toBe(false);
    expect(maxOrderQuantity('usd_try', 5_000_000n, depth, 'buy')).toBe(0n);
    expect(() => quoteOrder('usd_try', 4_250_000n, depth, 0n)).toThrow(RangeError);
    expect(() => quoteOrder('usd_try', 0n, depth, 1n)).toThrow(RangeError);
    expect(() => maxOrderQuantity('usd_try', 4_250_000n, 0n, 'buy')).toThrow(RangeError);
  });
});

describe('order properties', () => {
  it('a filled order never leaves the band; buys pay at least P, sells get at most P', async () => {
    await fc.assert(
      fc.property(
        assetArb,
        fc.integer({ min: -2_000, max: 2_000 }),
        fc.bigInt({ min: 1n, max: 10n ** 12n }),
        fc.boolean(),
        fc.integer({ min: 0, max: 5_000 }),
        (asset, devBp, units, buy, players) => {
          const c = MARKET.assets[asset];
          const price = clampToBand(asset, (c.equilibrium * BigInt(10_000 + devBp)) / 10_000n);
          const depth = marketDepth(asset, players);
          const q = quoteOrder(asset, price, depth, buy ? units : -units);
          const band = priceBand(asset);
          if (!q.ok) {
            expect(q.maxQuantity).toBeLessThan(units);
            return;
          }
          expect(q.newPrice).toBeGreaterThanOrEqual(band.low);
          expect(q.newPrice).toBeLessThanOrEqual(band.high);
          if (buy) {
            expect(q.total).toBeGreaterThanOrEqual(units * price);
            expect(q.newPrice).toBeGreaterThanOrEqual(price);
          } else {
            expect(q.total).toBeLessThanOrEqual(units * price);
            expect(q.newPrice).toBeLessThanOrEqual(price);
          }
        },
      ),
    );
  });

  it('splitting an order never costs less than sending it whole', async () => {
    await fc.assert(
      fc.property(
        assetArb,
        fc.bigInt({ min: 2n, max: 10_000n }),
        fc.integer({ min: 2, max: 20 }),
        (asset, units, parts) => {
          const depth = marketDepth(asset, 0) / 1_000n;
          let price = MARKET.assets[asset].equilibrium;
          const whole = quoteOrder(asset, price, depth, units * BigInt(parts));
          if (!whole.ok) return;
          let paid = 0n;
          for (let i = 0; i < parts; i++) {
            const q = quoteOrder(asset, price, depth, units);
            if (!q.ok) return;
            paid += q.total;
            price = q.newPrice;
          }
          expect(paid).toBeGreaterThanOrEqual(whole.total);
          expect(price).toBeGreaterThanOrEqual(whole.newPrice);
        },
      ),
    );
  });

  it('a round trip never makes money', async () => {
    await fc.assert(
      fc.property(assetArb, fc.bigInt({ min: 1n, max: 10n ** 9n }), (asset, units) => {
        const depth = marketDepth(asset, 1);
        const price = MARKET.assets[asset].equilibrium;
        const buy = quoteOrder(asset, price, depth, units);
        if (!buy.ok) return;
        const sell = quoteOrder(asset, buy.newPrice, depth, -units);
        if (!sell.ok) return;
        expect(sell.total).toBeLessThanOrEqual(buy.total);
      }),
    );
  });
});

describe('ticks', () => {
  it('reverts toward equilibrium and adds bounded noise', async () => {
    await fc.assert(
      fc.property(
        assetArb,
        fc.integer(),
        fc.integer({ min: -2_000, max: 2_000 }),
        (asset, seed, dev) => {
          const c = MARKET.assets[asset];
          const price = clampToBand(asset, (c.equilibrium * BigInt(10_000 + dev)) / 10_000n);
          const next = tickPrice(asset, price, createRng(seed >>> 0)).price;
          const band = priceBand(asset);
          expect(next).toBeGreaterThanOrEqual(band.low);
          expect(next).toBeLessThanOrEqual(band.high);
          // Far from equilibrium the tick always moves toward it.
          if (Math.abs(deviationBp(asset, price)) > 500) {
            expect(Math.abs(deviationBp(asset, next))).toBeLessThan(
              Math.abs(deviationBp(asset, price)),
            );
          }
        },
      ),
    );
  });

  it('the central bank trades against moves beyond its threshold, FX only', () => {
    const up = tickPrice('usd_try', 4_887_500n, createRng(1));
    expect(up.interventionBp).not.toBeNull();
    expect(up.interventionBp!).toBeLessThan(0);
    const down = tickPrice('usd_try', 3_612_500n, createRng(1));
    expect(down.interventionBp!).toBeGreaterThan(0);
    expect(tickPrice('usd_try', 4_250_000n, createRng(1)).interventionBp).toBeNull();
    expect(
      tickPrice('gold', MARKET.assets.gold.equilibrium * 2n, createRng(1)).interventionBp,
    ).toBeNull();
    expect(() => tickPrice('usd_try', 0n, createRng(1))).toThrow(RangeError);
  });

  it('revertTicks matches tick-by-tick reversion without noise, in O(log n)', () => {
    let price = 4_887_500n;
    for (let i = 0; i < 40; i++) {
      price += ((4_250_000n - price) * BigInt(USD.reversionBp)) / 10_000n;
    }
    // Each integer step truncates; the analytic value is within a few kuruş per lot.
    const analytic = revertTicks('usd_try', 4_887_500n, 40);
    expect(Number(analytic - price)).toBeGreaterThanOrEqual(-40);
    expect(Number(analytic - price)).toBeLessThanOrEqual(40);
    expect(revertTicks('usd_try', 4_887_500n, 0)).toBe(4_887_500n);
    expect(revertTicks('usd_try', 3_700_000n, 1_000_000)).toBe(4_250_000n);
    expect(() => revertTicks('usd_try', 4_000_000n, -1)).toThrow(RangeError);
  });
});

describe('construction cost index', () => {
  it('moves each material share with its price', () => {
    expect(constructionCostIndexBp({ rebar: 2_500_000n, cement: 300_000n })).toBe(10_000);
    // Rebar +20% → +2.4% cost; cement −10% → −0.8% cost.
    expect(constructionCostIndexBp({ rebar: 3_000_000n, cement: 270_000n })).toBe(10_160);
    // A company making its own materials pays less for them.
    const own = { rebar: 1_500, cement: 2_500 };
    expect(constructionCostIndexBp({ rebar: 2_500_000n, cement: 300_000n }, own)).toBe(9_620);
    expect(() => constructionCostIndexBp({ rebar: 0n, cement: 1n })).toThrow(RangeError);
  });
});

/** Seeded random bot order: up to half a basis point of depth, either side. */
function botOrder(rng: Rng, depth: bigint): bigint {
  const size = (depth * BigInt(randomInt(rng, 50) + 1)) / 1_000_000n;
  const q = size === 0n ? 1n : size;
  return randomInt(rng, 2) === 0 ? q : -q;
}

/**
 * The plan's simulation: 1,000 bots trade small random orders every tick while one whale with
 * unlimited cash and no position limit buys as much as the market lets it for 60 ticks, then stops.
 */
function simulate(asset: MarketAsset, seed: number) {
  const rng = createRng(seed);
  const c = MARKET.assets[asset];
  const players = 1_001;
  const depth = marketDepth(asset, players);
  const band = priceBand(asset);
  let price = c.equilibrium;
  let worst = 0;
  let refusedWhale = 0;
  const whaleTicks = 60;
  for (let tick = 0; tick < whaleTicks + MARKET.recovery.ticks; tick++) {
    for (let bot = 0; bot < 1_000; bot++) {
      const q = quoteOrder(asset, price, depth, botOrder(rng, depth));
      if (q.ok) price = q.newPrice;
    }
    if (tick < whaleTicks) {
      // The whale tries ten times the market depth, is refused, then takes the most that fits.
      const greedy = quoteOrder(asset, price, depth, depth * 10n);
      if (!greedy.ok) {
        refusedWhale++;
        if (greedy.maxQuantity > 0n) {
          const fill = quoteOrder(asset, price, depth, greedy.maxQuantity);
          if (fill.ok) price = fill.newPrice;
        }
      }
    }
    expect(price).toBeLessThanOrEqual(band.high);
    expect(price).toBeGreaterThanOrEqual(band.low);
    worst = Math.max(worst, deviationBp(asset, price));
    price = tickPrice(asset, price, rng).price;
  }
  return { worst, refusedWhale, final: deviationBp(asset, price) };
}

describe('simulation: 1,000 bots and one whale', () => {
  it.each(MARKET_ASSETS.map((a) => [a]))(
    '%s stays inside the cap and returns near equilibrium',
    (asset) => {
      for (const seed of [1, 2026, 77_777]) {
        const { worst, refusedWhale, final } = simulate(asset, seed);
        const c = MARKET.assets[asset];
        // The whale drove the price to the cap and was refused every time it asked for more.
        expect(worst).toBeLessThanOrEqual(c.capBp);
        expect(worst).toBeGreaterThan(c.capBp - 100);
        expect(refusedWhale).toBe(60);
        // N ticks after the whale stopped, the price is within X of equilibrium.
        expect(Math.abs(final)).toBeLessThanOrEqual(MARKET.recovery.bandBp);
      }
    },
  );
});
