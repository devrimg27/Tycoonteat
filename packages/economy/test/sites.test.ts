import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { INVESTMENT_KINDS, PROTESTS, SANCTIONS, SITES } from '../src/economy.config';
import {
  afterAppealMs,
  afterCompensationMs,
  appealFee,
  banDays,
  bannedKind,
  cheatCost,
  cheatFine,
  compensationCost,
  courtCompensation,
  detectionChanceBp,
  inspectionDay,
  isHeavyIndustry,
  isStateWork,
  legalFee,
  protestChanceBp,
  protestImpactBp,
  protestStartDay,
  ruralFactorBp,
  settlementCost,
  siteRefusal,
  siteRule,
  villagers,
  type SiteFacts,
} from '../src/sites';

const kind = fc.constantFrom(...INVESTMENT_KINDS);

/** A rural district of a large province, 100 people per km². */
const ankaraVillage: SiteFacts = {
  provinceId: 'ankara',
  provinceSize: 'large',
  population: 100_000,
  areaKm2: 1_000,
};

describe('site rules', () => {
  it('every kind has a rule, and the rule is the configured one', () => {
    for (const k of INVESTMENT_KINDS) expect(siteRule(k)).toBe(SITES[k]);
    expect(siteRule('park')).toEqual({});
  });

  it('a park may go anywhere', () => {
    const tiny: SiteFacts = {
      provinceId: 'bayburt',
      provinceSize: 'small',
      population: 0,
      areaKm2: 0,
    };
    expect(siteRefusal('park', tiny)).toBeNull();
  });

  it('a thermal plant needs a lignite province and a sparse district', () => {
    expect(siteRefusal('thermal_plant', ankaraVillage)).toBeNull();
    expect(siteRefusal('thermal_plant', { ...ankaraVillage, provinceId: 'istanbul' })).toBe(
      'province',
    );
    expect(siteRefusal('thermal_plant', { ...ankaraVillage, population: 500_000 })).toBe('density');
    expect(siteRefusal('thermal_plant', { ...ankaraVillage, population: 499_999 })).toBeNull();
  });

  it('R&D needs a medium or large province; a hospital needs enough residents', () => {
    const small: SiteFacts = { ...ankaraVillage, provinceId: 'bayburt', provinceSize: 'small' };
    expect(siteRefusal('rnd_center', small)).toBe('size');
    expect(siteRefusal('rnd_center', ankaraVillage)).toBeNull();
    expect(siteRefusal('hospital', { ...ankaraVillage, population: 99_999 })).toBe('population');
    expect(siteRefusal('hospital', ankaraVillage)).toBeNull();
    expect(siteRefusal('technopark', { ...small, population: 50_000 })).toBe('size');
  });

  it('reports the first broken rule in the order province, size, population, density', () => {
    const everythingWrong: SiteFacts = {
      provinceId: 'nowhere',
      provinceSize: 'small',
      population: 1,
      areaKm2: 0,
    };
    expect(siteRefusal('military_base', everythingWrong)).toBe('province');
    expect(siteRefusal('technopark', everythingWrong)).toBe('size');
    expect(siteRefusal('mall', everythingWrong)).toBe('population');
    expect(siteRefusal('quarry', { ...everythingWrong, population: 200 })).toBe('density');
  });
});

describe('protests', () => {
  it('only energy and heavy industry meet protests', () => {
    expect(protestImpactBp('thermal_plant')).toBe(8_500);
    expect(protestImpactBp('park')).toBe(0);
    expect(INVESTMENT_KINDS.filter(isHeavyIndustry)).toEqual([
      'quarry',
      'cement_plant',
      'steel_mill',
      'solar_farm',
      'wind_farm',
      'hydro_plant',
      'thermal_plant',
    ]);
    expect(INVESTMENT_KINDS.filter(isStateWork)).toEqual(['military_base', 'defence_plant']);
    expect(INVESTMENT_KINDS.filter(bannedKind)).toHaveLength(9);
    expect(bannedKind('hospital')).toBe(false);
  });

  it('sparse districts care most', () => {
    expect(ruralFactorBp(0)).toBe(10_000);
    expect(ruralFactorBp(49)).toBe(10_000);
    expect(ruralFactorBp(50)).toBe(8_000);
    expect(ruralFactorBp(199)).toBe(8_000);
    expect(ruralFactorBp(200)).toBe(5_000);
    expect(ruralFactorBp(999)).toBe(5_000);
    expect(ruralFactorBp(1_000)).toBe(PROTESTS.urbanFactorBp);
    expect(() => ruralFactorBp(-1)).toThrow(RangeError);
  });

  it('villagers live below the density line, neighbourhood residents above it', () => {
    expect(villagers(199)).toBe(true);
    expect(villagers(200)).toBe(false);
    expect(() => villagers(1.5)).toThrow(RangeError);
  });

  it('the chance is the impact times the rural factor', () => {
    expect(protestChanceBp('thermal_plant', 10)).toBe(8_500);
    expect(protestChanceBp('thermal_plant', 500)).toBe(4_250);
    expect(protestChanceBp('solar_farm', 1_000)).toBe(250);
    expect(protestChanceBp('park', 10)).toBe(0);
  });

  it('the chance never exceeds the impact and never goes negative', async () => {
    await fc.assert(
      fc.property(kind, fc.integer({ min: 0, max: 100_000 }), (k, d) => {
        const chance = protestChanceBp(k, d);
        return chance >= 0 && chance <= protestImpactBp(k);
      }),
    );
  });

  it('starts between 15 % and 50 % of the build time, never on day 0', async () => {
    expect(protestStartDay(100, 0)).toBe(15);
    expect(protestStartDay(100, 5_000)).toBe(32);
    expect(protestStartDay(100, 10_000)).toBe(50);
    expect(protestStartDay(1, 0)).toBe(1);
    expect(() => protestStartDay(0, 0)).toThrow(RangeError);
    expect(() => protestStartDay(10, 10_001)).toThrow(RangeError);
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 400 }), fc.integer({ min: 0, max: 10_000 }), (b, p) => {
        const day = protestStartDay(b, p);
        return day >= 1 && day <= Math.max(1, b / 2);
      }),
    );
  });
});

describe('answers to a protest', () => {
  it('settling costs 16 % in the countryside and 10 % in a city', () => {
    expect(settlementCost(1_000_000n, 10)).toBe(160_000n);
    expect(settlementCost(1_000_000n, 300)).toBe(120_000n);
    expect(settlementCost(1_000_000n, 1_000)).toBe(100_000n);
  });

  it('court: a 2 % fee, and 1.5 × the settlement when lost', () => {
    expect(legalFee(1_000_000n)).toBe(20_000n);
    expect(courtCompensation(160_000n)).toBe(240_000n);
  });

  it('cheating costs 3 % up front', () => {
    expect(cheatCost(1_000_000n)).toBe(30_000n);
  });

  it('cheating is the cheapest answer and settling the dearest sure one', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 1_000_000n, max: 10n ** 15n }),
        fc.integer({ min: 0, max: 100_000 }),
        (cost, d) => cheatCost(cost) < settlementCost(cost, d) && legalFee(cost) < cheatCost(cost),
      ),
    );
  });
});

describe('inspections and sanctions', () => {
  it('the inspection comes 20 to 60 days later', () => {
    expect(inspectionDay(0)).toBe(20);
    expect(inspectionDay(5_000)).toBe(40);
    expect(inspectionDay(10_000)).toBe(60);
    expect(() => inspectionDay(-1)).toThrow(RangeError);
  });

  it('repeat offenders are found more often, up to the cap', () => {
    expect(detectionChanceBp(0)).toBe(4_000);
    expect(detectionChanceBp(1)).toBe(5_500);
    expect(detectionChanceBp(2)).toBe(7_000);
    expect(detectionChanceBp(3)).toBe(PROTESTS.detectMaxBp);
    expect(detectionChanceBp(10)).toBe(PROTESTS.detectMaxBp);
    expect(() => detectionChanceBp(-1)).toThrow(RangeError);
  });

  it('the fine is 40 % of the cost, at least ₺10 Mn', () => {
    expect(cheatFine(100_000_000_000n)).toBe(40_000_000_000n);
    expect(cheatFine(1_000_000n)).toBe(PROTESTS.fineFloor);
  });

  it('bans run 30, 60, then 90 days', () => {
    expect([1, 2, 3, 4, 9].map(banDays)).toEqual([30, 60, 90, 90, 90]);
    expect(() => banDays(0)).toThrow(RangeError);
  });

  it('an appeal costs 1 % of the fine, at least ₺2 Mn, and halves what is left', () => {
    expect(appealFee(100_000_000_000n)).toBe(1_000_000_000n);
    expect(appealFee(1n)).toBe(SANCTIONS.appealFeeFloor);
    expect(afterAppealMs(9)).toBe(4);
    expect(() => afterAppealMs(-1)).toThrow(RangeError);
  });

  it('the compensation programme costs half the fine and cuts a third', () => {
    expect(compensationCost(1_000_000n)).toBe(500_000n);
    expect(afterCompensationMs(30_000)).toBe(20_000);
    expect(afterCompensationMs(10)).toBe(7);
    expect(afterCompensationMs(0)).toBe(0);
    expect(() => afterCompensationMs(-5)).toThrow(RangeError);
  });
});
