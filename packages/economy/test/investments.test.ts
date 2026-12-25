import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { INVESTMENTS, INVESTMENT_KINDS } from '../src/economy.config';
import {
  INVESTMENT_TIERS,
  annualYieldBp,
  investmentBuildDays,
  investmentCost,
  investmentMonthlyIncome,
  investmentPaybackDays,
  investmentTier,
  isInvestmentKind,
  tierKinds,
  tierLicenceFee,
  tierMinReputationBp,
  type InvestmentKind,
} from '../src/investments';

const kind = fc.constantFrom(...INVESTMENT_KINDS);

describe('investment catalogue', () => {
  it('knows its kinds', () => {
    expect(isInvestmentKind('hospital')).toBe(true);
    expect(isInvestmentKind('casino')).toBe(false);
    expect(isInvestmentKind(3)).toBe(false);
  });

  it('has five tiers, in catalogue order, with energy and heavy industry from tier 2', () => {
    expect(INVESTMENT_TIERS).toBe(5);
    expect(tierKinds(1)).toEqual(['park', 'nursery']);
    expect(tierKinds(2)).toEqual(['private_school', 'sports_center', 'quarry']);
    expect(tierKinds(3)).toEqual(['hospital', 'mall', 'cement_plant', 'solar_farm']);
    expect(tierKinds(4)).toEqual([
      'rnd_center',
      'technopark',
      'steel_mill',
      'wind_farm',
      'hydro_plant',
    ]);
    expect(tierKinds(5)).toEqual(['military_base', 'defence_plant', 'thermal_plant']);
    for (let tier = 1; tier <= INVESTMENT_TIERS; tier++) {
      for (const k of tierKinds(tier)) expect(investmentTier(k)).toBe(tier);
    }
    expect(() => tierKinds(0)).toThrow(RangeError);
    expect(() => tierKinds(6)).toThrow(RangeError);
  });

  it('every tier costs more, opens with a higher fee and asks more reputation', () => {
    for (let tier = 2; tier <= INVESTMENT_TIERS; tier++) {
      const cheapest = (t: number) =>
        Math.min(...tierKinds(t).map((k) => Number(INVESTMENTS.kinds[k].baseCost)));
      const dearest = (t: number) =>
        Math.max(...tierKinds(t).map((k) => Number(INVESTMENTS.kinds[k].baseCost)));
      expect(cheapest(tier)).toBeGreaterThan(3 * dearest(tier - 1));
      expect(tierLicenceFee(tier)).toBeGreaterThan(tierLicenceFee(tier - 1));
      expect(tierMinReputationBp(tier)).toBeGreaterThan(tierMinReputationBp(tier - 1));
    }
    expect(tierLicenceFee(1)).toBe(0n);
    expect(tierMinReputationBp(1)).toBe(0);
    expect(() => tierLicenceFee(6)).toThrow(RangeError);
    expect(() => tierMinReputationBp(0)).toThrow(RangeError);
  });

  it('higher tiers pay back faster and take longer to build', () => {
    const payback = (t: number) => INVESTMENTS.kinds[tierKinds(t)[0] as InvestmentKind].paybackDays;
    for (let tier = 2; tier <= INVESTMENT_TIERS; tier++) {
      expect(payback(tier)).toBeLessThan(payback(tier - 1));
      expect(investmentBuildDays(tierKinds(tier)[0] as InvestmentKind)).toBeGreaterThan(
        investmentBuildDays(tierKinds(tier - 1)[0] as InvestmentKind),
      );
    }
  });
});

describe('investment cost and income', () => {
  it('the first park costs its base at normal prices and earns its payback rate', () => {
    expect(investmentCost('park', 0, 10_000)).toBe(2_500_000_000n);
    // ₺25 Mn over 300 days: ₺2,5 Mn a month.
    expect(investmentMonthlyIncome('park', 0)).toBe(250_000_000n);
    expect(investmentPaybackDays(2_500_000_000n, 250_000_000n)).toBe(300);
    expect(annualYieldBp(2_500_000_000n, 250_000_000n)).toBe(12_000);
  });

  it('copies cost 35% more each and earn 15% more each', () => {
    expect(investmentCost('park', 1, 10_000)).toBe(3_375_000_000n);
    expect(investmentCost('park', 2, 10_000)).toBe(4_556_250_000n);
    expect(investmentMonthlyIncome('park', 1)).toBe(287_500_000n);
  });

  it('material prices move the cost, not the income', () => {
    expect(investmentCost('hospital', 0, 12_000)).toBe(60_000_000_000n);
    expect(investmentCost('hospital', 0, 8_000)).toBe(40_000_000_000n);
  });

  it('a further copy never costs less nor pays back faster', async () => {
    await fc.assert(
      fc.property(
        kind,
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 5_000, max: 20_000 }),
        (k, n, idx) => {
          const cost = investmentCost(k, n, idx);
          const next = investmentCost(k, n + 1, idx);
          expect(next).toBeGreaterThan(cost);
          expect(investmentMonthlyIncome(k, n + 1)).toBeGreaterThan(investmentMonthlyIncome(k, n));
          expect(
            investmentPaybackDays(next, investmentMonthlyIncome(k, n + 1)),
          ).toBeGreaterThanOrEqual(investmentPaybackDays(cost, investmentMonthlyIncome(k, n)));
        },
      ),
    );
  });

  it('rounds the payback up', () => {
    expect(investmentPaybackDays(100n, 7n)).toBe(429);
  });

  it('refuses bad input', () => {
    expect(() => investmentCost('park', -1, 10_000)).toThrow(RangeError);
    expect(() => investmentCost('park', 0, 0)).toThrow(RangeError);
    expect(() => investmentMonthlyIncome('park', 1.5)).toThrow(RangeError);
    expect(() => investmentPaybackDays(100n, 0n)).toThrow(RangeError);
    expect(() => annualYieldBp(0n, 1n)).toThrow(RangeError);
  });
});
