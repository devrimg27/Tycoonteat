import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  buildableAreaM2,
  cornerFactorBp,
  effectiveEmsalBp,
  emsalFactorBp,
  metroFactorBp,
  plotPrice,
  type PlotSpec,
} from '../src/plot';
import { tl } from '../src/money';

const base: PlotSpec = {
  areaM2: 1_000,
  emsalBp: 15_000,
  floorLimit: 8,
  metroDistanceM: 2_000,
  isCorner: false,
};

const plotArb = fc.record({
  areaM2: fc.integer({ min: 0, max: 200_000 }),
  emsalBp: fc.integer({ min: 0, max: 60_000 }),
  floorLimit: fc.integer({ min: 0, max: 60 }),
  metroDistanceM: fc.integer({ min: 0, max: 20_000 }),
  isCorner: fc.boolean(),
});

describe('effective emsal and buildable area', () => {
  it('uses zoning emsal when the floor limit allows it', () => {
    expect(effectiveEmsalBp(base)).toBe(15_000);
    expect(buildableAreaM2(base)).toBe(1_500);
  });
  it('caps emsal by floor limit × max footprint', () => {
    const lowRise = { ...base, emsalBp: 30_000, floorLimit: 4 };
    expect(effectiveEmsalBp(lowRise)).toBe(16_000);
    expect(buildableAreaM2(lowRise)).toBe(1_600);
  });
  it('rounds buildable area down', () => {
    expect(buildableAreaM2({ ...base, areaM2: 333, emsalBp: 10_001 })).toBe(333);
  });
  it('rejects invalid plots', () => {
    expect(() => effectiveEmsalBp({ ...base, areaM2: -1 })).toThrow(RangeError);
    expect(() => effectiveEmsalBp({ ...base, emsalBp: 1.5 })).toThrow(RangeError);
    expect(() => effectiveEmsalBp({ ...base, floorLimit: -2 })).toThrow(RangeError);
    expect(() => effectiveEmsalBp({ ...base, metroDistanceM: -2 })).toThrow(RangeError);
  });
});

describe('price factors', () => {
  it('emsal factor is 1.0x at the reference emsal and keeps a bare land share at zero emsal', () => {
    expect(emsalFactorBp(base)).toBe(10_000);
    expect(emsalFactorBp({ ...base, emsalBp: 0 })).toBe(2_500);
    expect(emsalFactorBp({ ...base, emsalBp: 30_000 })).toBe(17_500);
  });
  it('metro factor falls linearly to 1.0x at the radius', () => {
    expect(metroFactorBp(0)).toBe(12_500);
    expect(metroFactorBp(1_000)).toBe(11_250);
    expect(metroFactorBp(2_000)).toBe(10_000);
    expect(metroFactorBp(9_000)).toBe(10_000);
    expect(() => metroFactorBp(-1)).toThrow(RangeError);
  });
  it('corner plots get a bonus', () => {
    expect(cornerFactorBp(true)).toBe(10_800);
    expect(cornerFactorBp(false)).toBe(10_000);
  });
});

describe('plotPrice', () => {
  it('prices a reference plot at area × base price', () => {
    expect(plotPrice(base, tl(40_000))).toBe(tl(40_000_000));
  });
  it('applies metro and corner bonuses', () => {
    const p = plotPrice({ ...base, metroDistanceM: 0, isCorner: true }, tl(40_000));
    expect(p).toBe(tl(54_000_000));
  });
  it('rejects a negative base price', () => {
    expect(() => plotPrice(base, -1n)).toThrow(RangeError);
  });
  it('is never negative', () => {
    fc.assert(
      fc.property(
        plotArb,
        fc.bigInt({ min: 0n, max: tl(500_000) }),
        (plot, price) => plotPrice(plot, price) >= 0n,
      ),
    );
  });
  it('never decreases when the plot gets closer to the metro', () => {
    fc.assert(
      fc.property(plotArb, fc.integer({ min: 0, max: 5_000 }), (plot, closer) => {
        const near = { ...plot, metroDistanceM: Math.max(0, plot.metroDistanceM - closer) };
        return plotPrice(near, tl(30_000)) >= plotPrice(plot, tl(30_000));
      }),
    );
  });
  it('never decreases with more emsal', () => {
    fc.assert(
      fc.property(
        plotArb,
        fc.integer({ min: 0, max: 20_000 }),
        (plot, extra) =>
          plotPrice({ ...plot, emsalBp: plot.emsalBp + extra }, tl(30_000)) >=
          plotPrice(plot, tl(30_000)),
      ),
    );
  });
});
