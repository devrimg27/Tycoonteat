import { describe, expect, it } from 'vitest';
import { REFERENCE_USD_TRY_KURUS, kurusToUsdCents } from '@tycoon/economy';
import {
  START_CASH,
  advance,
  buyPlot,
  netWorth,
  netWorthUsdCents,
  receivables,
  rentUnit,
  sellUnit,
  startProject,
  unitValue,
  newGame,
} from '../src/index';
import { bigPlot, richGame } from './helpers';

function withProject() {
  const base = richGame();
  const plot = bigPlot(base);
  const owned = buyPlot(base, plot.id);
  const s = startProject(owned, {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 2, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  return { s, plot, project: Object.values(s.projects)[0]! };
}

describe('netWorth', () => {
  it('is cash only in a new game', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expect(netWorth(s)).toEqual({
      cash: START_CASH,
      receivables: 0n,
      land: 0n,
      construction: 0n,
      units: 0n,
      holdings: 0n,
      shares: 0n,
      contracts: 0n,
      facilities: 0n,
      waste: 0n,
      luxuries: 0n,
      debt: 0n,
      total: START_CASH,
    });
  });
  it('counts land at asking price and work in progress at cost', () => {
    const { s, plot, project } = withProject();
    const w = netWorth(s);
    expect(w.land).toBe(plot.askingPrice);
    expect(w.construction).toBe(project.cost);
    expect(w.total).toBe(s.cash + plot.askingPrice + project.cost);
  });
  it('moves listed units from work in progress to receivables', () => {
    const { s, project } = withProject();
    const listed = sellUnit(s, project.unitIds[0]!);
    const w = netWorth(listed);
    expect(w.construction).toBe((project.cost * 3n) / 4n);
    expect(w.receivables).toBe(receivables(listed));
  });
  it('values finished unsold and rented units at market, and drops the plot', () => {
    const { s, project } = withProject();
    const done = rentUnit(advance(s, project.finishAtMs), project.unitIds[0]!);
    const w = netWorth(done);
    expect(w.land).toBe(0n);
    expect(w.construction).toBe(0n);
    const expected = project.unitIds.reduce(
      (sum, id) => sum + unitValue(done, done.units[id]!, false),
      0n,
    );
    expect(w.units).toBe(expected);
  });
  it('converts to USD at the reference rate', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expect(netWorthUsdCents(s)).toBe(kurusToUsdCents(START_CASH, REFERENCE_USD_TRY_KURUS));
  });
});
