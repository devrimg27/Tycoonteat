import { describe, expect, it } from 'vitest';
import { buildableAreaM2, maxPatternUnits, patternMix } from '@tycoon/economy';
import {
  buyPlot,
  collectIncome,
  grantProduct,
  netWorth,
  openSalesOffice,
  passTime,
  startProject,
  type GameState,
} from '../src/index';
import { DAY, flatMarket, noRivals, richGame } from './helpers';

/**
 * A scripted, profitable company: every 25 days it buys two market plots, fills them with family
 * flats, sells on completion through a sales office and collects its income. Returns its net-worth
 * gain over 400 days with the given boosts bought for good at the start.
 */
function gain(products: string[]): bigint {
  let s: GameState = flatMarket(noRivals(richGame(5)));
  for (const id of products) s = grantProduct(s, id);
  const start = netWorth(s).total;
  for (let round = 0; round < 16; round++) {
    const plots = Object.values(s.plots)
      .filter((p) => p.owner === 'market' && p.spec.areaM2 > 800)
      .slice(0, 2);
    for (const plot of plots) {
      s = buyPlot(s, plot.id);
      s = startProject(s, {
        plotId: plot.id,
        mix: patternMix('family', maxPatternUnits('family', buildableAreaM2(plot.spec))),
        quality: 'standard',
        subcontractor: 'standard',
        amenities: [],
        targetBuyer: 'family',
        saleMode: 'completion',
      });
      const project = Object.values(s.projects).find((p) => p.plotId === plot.id)!;
      s = openSalesOffice(s, project.id);
    }
    s = collectIncome(passTime(s, 25 * DAY));
  }
  return netWorth(s).total - start;
}

/** Boosted gain over the unboosted gain, in thousandths. */
function pace(boosted: bigint, base: bigint): number {
  return Number((boosted * 1000n) / base);
}

describe('boost balance', () => {
  it('keeps boosts satisfying but not game-ending', () => {
    const base = gain([]);
    expect(base).toBeGreaterThan(0n);
    // Permanent Patron: what took 10 days takes about 8 (7.4 to 8.7).
    const patron = pace(gain(['boost_patron_perm']), base);
    expect(patron).toBeGreaterThanOrEqual(1_150);
    expect(patron).toBeLessThanOrEqual(1_350);
    // Builder and Sales are each weaker than Patron.
    const builder = pace(gain(['boost_builder_perm']), base);
    const sales = pace(gain(['boost_sales_perm']), base);
    expect(builder).toBeGreaterThanOrEqual(1_000);
    expect(builder).toBeLessThan(patron);
    expect(sales).toBeGreaterThan(1_000);
    expect(sales).toBeLessThan(patron);
    // All three together stay under one and a half times the unboosted pace.
    const all = pace(gain(['boost_patron_perm', 'boost_builder_perm', 'boost_sales_perm']), base);
    expect(all).toBeGreaterThan(patron);
    expect(all).toBeLessThanOrEqual(1_500);
  }, 600_000);
});
