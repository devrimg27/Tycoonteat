import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  buyersConsidered,
  chiefDefectChanceBp,
  chiefDelayDays,
  compressedAtMs,
  levelForXp,
  managerSalary,
  maxPatternUnits,
  patternMix,
  raisedSalary,
  roundSalary,
  rollCandidate,
  severancePay,
  speedUpCost,
  supervisedSiteEvents,
} from '../src/managers';
import { MANAGERS, MANAGER_ROLES, MANAGER_TRAITS, TARGET_BUYERS } from '../src/economy.config';
import { createRng } from '../src/rng';
import { projectGrossM2 } from '../src/preview';
import { tl } from '../src/money';

describe('manager salaries', () => {
  it('scale with role, level and trait', async () => {
    expect(managerSalary('site_chief', 1, 'risk_taker')).toBe(tl(120_000));
    expect(managerSalary('general_manager', 1, 'risk_taker')).toBe(tl(250_000));
    expect(managerSalary('site_chief', 3, 'risk_taker')).toBe(tl(216_000));
    expect(managerSalary('site_chief', 1, 'saver')).toBe(tl(108_000));
    expect(managerSalary('site_chief', 1, 'salesperson')).toBe(tl(132_000));
    expect(() => managerSalary('site_chief', 0, 'saver')).toThrow(RangeError);
    expect(() => managerSalary('site_chief', 6, 'saver')).toThrow(RangeError);
  });

  it('rise with the level ratio on a level up', async () => {
    expect(raisedSalary(tl(100_000), 1, 2)).toBe(tl(135_000));
    expect(raisedSalary(tl(135_000), 2, 2)).toBe(tl(135_000));
    expect(() => raisedSalary(-1n, 1, 2)).toThrow(RangeError);
    expect(() => raisedSalary(1n, 1, 9)).toThrow(RangeError);
  });

  it('are quoted in whole hundreds of lira', async () => {
    expect(roundSalary(tl(177_451) + 56n)).toBe(tl(177_500));
    expect(roundSalary(tl(177_449))).toBe(tl(177_400));
    expect(roundSalary(tl(177_450))).toBe(tl(177_500));
    expect(roundSalary(0n)).toBe(0n);
    expect(raisedSalary(tl(100_001), 1, 2)).toBe(tl(135_000));
    expect(() => roundSalary(-1n)).toThrow(RangeError);
    const rng = createRng(7);
    for (let i = 0; i < 50; i += 1) {
      expect(rollCandidate(rng).monthlySalary % MANAGERS.salaryStep).toBe(0n);
    }
  });

  it('pay a month of severance', async () => {
    expect(severancePay(tl(120_000))).toBe(tl(120_000));
    expect(() => severancePay(-1n)).toThrow(RangeError);
  });
});

describe('levels', () => {
  it('follow the experience table and stop at the top', async () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(2)).toBe(1);
    expect(levelForXp(3)).toBe(2);
    expect(levelForXp(8)).toBe(3);
    expect(levelForXp(24)).toBe(4);
    expect(levelForXp(25)).toBe(5);
    expect(levelForXp(1_000)).toBe(5);
    expect(() => levelForXp(-1)).toThrow(RangeError);
  });

  it('let general managers compare more buyer groups', async () => {
    expect([1, 2, 3, 4, 5].map(buyersConsidered)).toEqual([1, 2, 3, 4, 4]);
    expect(() => buyersConsidered(0)).toThrow(RangeError);
  });
});

describe('candidates', () => {
  it('are deterministic and within the salary spread', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        const a = rollCandidate(createRng(seed));
        expect(rollCandidate(createRng(seed))).toEqual(a);
        expect(MANAGER_ROLES).toContain(a.role);
        expect(MANAGER_TRAITS).toContain(a.trait);
        expect(a.level).toBeGreaterThanOrEqual(1);
        expect(a.level).toBeLessThanOrEqual(MANAGERS.maxCandidateLevel);
        const list = managerSalary(a.role, a.level, a.trait);
        // Up to 10 % either way, then rounded to the salary step: half a step more at most.
        const rounding = (MANAGERS.salaryStep / 2n + 1n) * 10_000n;
        expect(a.monthlySalary * 10_000n).toBeGreaterThanOrEqual(list * 9_000n - rounding);
        expect(a.monthlySalary * 10_000n).toBeLessThanOrEqual(list * 11_000n + rounding);
      }),
    );
  });

  it('come at every candidate level', async () => {
    const levels = new Set<number>();
    const rng = createRng(7);
    for (let i = 0; i < 200; i++) levels.add(rollCandidate(rng).level);
    expect([...levels].sort()).toEqual([1, 2, 3]);
  });
});

describe('site chief supervision', () => {
  it('cuts delays and defect chances by level', async () => {
    expect(chiefDelayDays(10, null)).toBe(10);
    expect(chiefDelayDays(10, 1)).toBe(10);
    expect(chiefDelayDays(10, 5)).toBe(6);
    expect(chiefDefectChanceBp(2_000, null)).toBe(2_000);
    expect(chiefDefectChanceBp(2_000, 3)).toBe(1_400);
    expect(() => chiefDelayDays(-1, 1)).toThrow(RangeError);
    expect(() => chiefDefectChanceBp(1, 6)).toThrow(RangeError);
  });

  it('never makes things worse', async () => {
    await fc.assert(
      fc.property(fc.nat(10_000), fc.integer({ min: 1, max: 5 }), (n, level) => {
        expect(chiefDelayDays(n, level)).toBeLessThanOrEqual(n);
        expect(chiefDelayDays(n, level)).toBeGreaterThanOrEqual(0);
        expect(chiefDefectChanceBp(n, level)).toBeLessThanOrEqual(n);
      }),
    );
  });
});

describe('pattern mixes', () => {
  it('repeat the buyer group pattern', async () => {
    expect(patternMix('family', 0)).toEqual({ '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 });
    expect(patternMix('family', 4)).toEqual({ '1+1': 0, '2+1': 3, '3+1': 1, luxury: 0 });
    expect(patternMix('upscale', 3)).toEqual({ '1+1': 0, '2+1': 0, '3+1': 2, luxury: 1 });
    expect(() => patternMix('family', -1)).toThrow(RangeError);
  });

  it('fill the buildable area as far as it goes', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...TARGET_BUYERS), fc.nat(20_000), (buyer, area) => {
        const n = maxPatternUnits(buyer, area);
        expect(projectGrossM2(patternMix(buyer, n))).toBeLessThanOrEqual(area);
        expect(projectGrossM2(patternMix(buyer, n + 1))).toBeGreaterThan(area);
      }),
      { numRuns: 50 },
    );
    expect(maxPatternUnits('investor', 0)).toBe(0);
    expect(() => maxPatternUnits('investor', -1)).toThrow(RangeError);
  });
});

describe('speed-up', () => {
  it('costs a share of the remaining work', async () => {
    expect(speedUpCost(tl(10_000_000), 500, 1_000)).toBe(tl(750_000));
    expect(speedUpCost(tl(10_000_000), 0, 1_000)).toBe(0n);
    expect(() => speedUpCost(-1n, 0, 1)).toThrow(RangeError);
    expect(() => speedUpCost(1n, 2, 1)).toThrow(RangeError);
    expect(() => speedUpCost(1n, 0, 0)).toThrow(RangeError);
  });

  it('pulls future moments closer and leaves past ones', async () => {
    expect(compressedAtMs(1_000, 2_000)).toBe(1_750);
    expect(compressedAtMs(1_000, 1_001)).toBe(1_001);
    expect(compressedAtMs(1_000, 900)).toBe(900);
    expect(() => compressedAtMs(-1, 0)).toThrow(RangeError);
    expect(() => compressedAtMs(0, 0.5)).toThrow(RangeError);
    await fc.assert(
      fc.property(fc.nat(1e9), fc.nat(1e9), (now, at) => {
        const c = compressedAtMs(now, at);
        if (at > now) {
          expect(c).toBeGreaterThan(now);
          expect(c).toBeLessThanOrEqual(at);
        } else expect(c).toBe(at);
      }),
    );
  });
});

describe('supervised site events', () => {
  it('cut delays and pull later events forward', async () => {
    const rng = createRng(1);
    const events = [
      { kind: 'rock' as const, workDay: 5, wallDay: 5, extraCost: 1n, delayDays: 10 },
      { kind: 'rain' as const, workDay: 20, wallDay: 30, extraCost: 0n, delayDays: 5 },
    ];
    expect(supervisedSiteEvents(events, null)).toEqual(events);
    expect(supervisedSiteEvents(events, 5)).toEqual([
      { ...events[0], delayDays: 6 },
      { ...events[1], wallDay: 26, delayDays: 3 },
    ]);
    expect(rng.state()).toBe(1);
  });
});
