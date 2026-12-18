import { describe, expect, it } from 'vitest';
import { REFERENCE_USD_TRY_KURUS, kurusToUsdCents } from '@tycoon/economy';
import {
  RICH_LIST_NPCS,
  START_CASH,
  advance,
  buyPlot,
  netWorth,
  netWorthUsdCents,
  playerRank,
  receivables,
  rentUnit,
  richList,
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

describe('rich list', () => {
  it('a new company starts at the bottom', () => {
    const s = newGame({ seed: 1, companyName: 'Benim A.Ş.' });
    const list = richList(s);
    expect(list).toHaveLength(RICH_LIST_NPCS.length + 1);
    expect(list.at(-1)).toMatchObject({
      isPlayer: true,
      name: 'Benim A.Ş.',
      rank: RICH_LIST_NPCS.length + 1,
    });
    expect(playerRank(s)).toBe(RICH_LIST_NPCS.length + 1);
    expect(list.map((e) => e.rank)).toEqual(list.map((_, i) => i + 1));
  });
  it('places a rich player by net worth and ranks ties after the NPC', () => {
    const s = { ...newGame({ seed: 1, companyName: 'A' }), cash: 10n ** 16n };
    expect(playerRank(s)).toBe(1);
    const tie = {
      ...s,
      cash: (RICH_LIST_NPCS[1]!.netWorthUsdCents * REFERENCE_USD_TRY_KURUS) / 100n,
    };
    expect(playerRank(tie)).toBe(3);
  });
  it('NPC names are fictional companies and sorted richest first', () => {
    for (let i = 1; i < RICH_LIST_NPCS.length; i++) {
      expect(RICH_LIST_NPCS[i]!.netWorthUsdCents).toBeLessThan(
        RICH_LIST_NPCS[i - 1]!.netWorthUsdCents,
      );
    }
    expect(RICH_LIST_NPCS[0]!.netWorthUsdCents).toBeLessThan(10_000_000_000n * 100n);
  });
});
