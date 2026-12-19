import { describe, expect, it } from 'vitest';
import { SOIL_TYPES, TITLE_STATUSES, createRng, plotAskingPrice } from '@tycoon/economy';
import {
  DISTRICTS,
  START_CASH,
  STARTER_PLOTS,
  SCHEMA_VERSION,
  districtDemand,
  provinceDistricts,
  generatePlot,
  newGame,
  pickWeighted,
  randomInRange,
} from '../src/index';

describe('newGame', () => {
  it('starts with ₺10M, every İstanbul district, a welcome message and day 0', () => {
    const s = newGame({ seed: 1, companyName: '  Yılmaz Yapı  ' });
    const istanbul = provinceDistricts('istanbul');
    expect(s.cash).toBe(START_CASH);
    expect(s.company.name).toBe('Yılmaz Yapı');
    expect(s.provinces).toEqual({ start: 'istanbul', unlocked: ['istanbul'] });
    expect(Object.keys(s.districts)).toEqual(istanbul.map((d) => d.id));
    expect(Object.keys(s.districts)).toHaveLength(39);
    expect(s.districts['istanbul-kadikoy']!.provinceId).toBe('istanbul');
    const plotCount = istanbul.reduce((n, d) => n + d.plots, 0) + STARTER_PLOTS.count;
    expect(Object.keys(s.plots)).toHaveLength(plotCount);
    expect(s.inbox).toEqual([
      {
        id: `m${plotCount + 1}`,
        atMs: 0,
        kind: 'welcome',
        refId: null,
        amount: null,
        read: false,
      },
    ]);
    expect(s.nextId).toBe(plotCount + 2);
    expect(s.nowMs).toBe(0);
    expect(s.msPerGameDay).toBe(60_000);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
  });
  it('is deterministic per seed and differs between seeds', () => {
    expect(newGame({ seed: 5, companyName: 'A' })).toEqual(newGame({ seed: 5, companyName: 'A' }));
    expect(newGame({ seed: 5, companyName: 'A' }).plots).not.toEqual(
      newGame({ seed: 6, companyName: 'A' }).plots,
    );
  });
  it('generates plots inside each district’s ranges, priced by packages/economy', () => {
    const s = newGame({ seed: 9, companyName: 'A' });
    for (const plot of Object.values(s.plots)) {
      const d = DISTRICTS.find((x) => x.id === plot.districtId)!;
      expect(plot.spec.floorLimit).toBeGreaterThanOrEqual(d.floorLimit[0]);
      expect(plot.spec.floorLimit).toBeLessThanOrEqual(d.floorLimit[1]);
      expect(plot.askingPrice).toBe(
        plotAskingPrice(plot.spec, d.landBasePricePerM2, plot.titleStatus),
      );
      expect(TITLE_STATUSES).toContain(plot.titleStatus);
      expect(plot.owner).toBe('market');
      expect(plot.landShareBp).toBe(0);
      expect(plot.seller!.negotiator.currentAsk).toBe(plot.askingPrice);
      expect(plot.seller!.negotiator.reservePrice).toBeLessThan(plot.askingPrice);
    }
  });
  it('adds affordable starter plots', () => {
    const s = newGame({ seed: 3, companyName: 'A' });
    // Starter plots follow the district's own market plots.
    const esenyurt = Object.values(s.plots).filter(
      (p) => p.districtId === STARTER_PLOTS.istanbulDistrictId,
    );
    const seed = DISTRICTS.find((d) => d.id === STARTER_PLOTS.istanbulDistrictId)!;
    expect(esenyurt).toHaveLength(seed.plots + STARTER_PLOTS.count);
    for (const p of esenyurt.slice(seed.plots)) {
      expect(p.districtId).toBe(STARTER_PLOTS.istanbulDistrictId);
      expect(p.spec.areaM2).toBeGreaterThanOrEqual(STARTER_PLOTS.plotAreaM2[0]);
      expect(p.spec.areaM2).toBeLessThanOrEqual(STARTER_PLOTS.plotAreaM2[1]);
      expect(p.askingPrice).toBeLessThan(START_CASH / 2n);
    }
  });
  it('accepts a custom day length and rejects invalid options', () => {
    expect(newGame({ seed: 1, companyName: 'A', msPerGameDay: 1_000 }).msPerGameDay).toBe(1_000);
    expect(() => newGame({ seed: 1, companyName: 'A', msPerGameDay: 0 })).toThrow(/msPerGameDay/);
    expect(() => newGame({ seed: 1, companyName: 'A', msPerGameDay: 1.5 })).toThrow(/msPerGameDay/);
    expect(() => newGame({ seed: 1, companyName: '   ' })).toThrow(/companyName/);
  });
});

describe('world generation helpers', () => {
  it('randomInRange is inclusive on both ends', () => {
    const rng = createRng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(randomInRange(rng, [3, 5]));
    expect([...seen].sort()).toEqual([3, 4, 5]);
  });
  it('pickWeighted respects weights, including the last key and zero weights', () => {
    const rng = createRng(2);
    const counts = { rock: 0, firm: 0, soft: 0, fill: 0 };
    for (let i = 0; i < 10_000; i++)
      counts[pickWeighted(rng, { rock: 1, firm: 0, soft: 1, fill: 2 }, SOIL_TYPES)]++;
    expect(counts.firm).toBe(0);
    expect(counts.fill).toBeGreaterThan(counts.rock);
    expect(counts.rock + counts.soft + counts.fill).toBe(10_000);
    expect(pickWeighted(createRng(1), { rock: 0, firm: 0, soft: 0, fill: 1 }, SOIL_TYPES)).toBe(
      'fill',
    );
  });
  it('districtDemand scales the 2+1 price per unit type', () => {
    const d = districtDemand(DISTRICTS[0]!);
    expect(d['2+1'].pricePerM2).toBe(DISTRICTS[0]!.unitPricePerM2);
    expect(d['1+1'].pricePerM2).toBeGreaterThan(d['2+1'].pricePerM2);
    expect(d.luxury.monthlyDemand).toBe(DISTRICTS[0]!.monthlyDemand.luxury);
  });
  it('generatePlot is deterministic for an RNG state', () => {
    expect(generatePlot(createRng(4), DISTRICTS[1]!, 'p1')).toEqual(
      generatePlot(createRng(4), DISTRICTS[1]!, 'p1'),
    );
  });
});
