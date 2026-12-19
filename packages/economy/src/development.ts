/**
 * District development and rents. Points from finished buildings, open facilities and
 * neighbourhood projects set a district's level (0 to 5); the level lifts unit prices and luxury
 * demand at once, while each point moves the population over a game year, which moves the
 * monthly demand. A company sets its rents against the market: a dear rent fills fewer months
 * and takes longer to let, a cheap one lets fast.
 */
import {
  BP_ONE,
  DEVELOPMENT,
  IMPROVEMENT_KINDS,
  RENTS,
  type ImprovementSpec,
} from './economy.config';
import type { Quality } from './construction';
import type { DistrictDemand, UnitType } from './demand';
import { UNIT_TYPES } from './demand';
import type { InvestmentKind } from './investments';
import { applyBp, type Kurus } from './money';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

export type ImprovementKind = (typeof IMPROVEMENT_KINDS)[number];

export const MAX_DEVELOPMENT_LEVEL = DEVELOPMENT.levelFromPoints.length;

export function isImprovementKind(value: unknown): value is ImprovementKind {
  return typeof value === 'string' && (IMPROVEMENT_KINDS as readonly string[]).includes(value);
}

/** Development level (0 to 5) of a district with this many points. */
export function developmentLevel(points: number): number {
  assertInt(points, 'points', Number.MIN_SAFE_INTEGER);
  let level = 0;
  for (const from of DEVELOPMENT.levelFromPoints) {
    if (points >= from) level += 1;
  }
  return level;
}

/** Points needed for the next level, or null at the top. */
export function nextLevelPoints(level: number): number | null {
  assertIntInRange(level, 'level', 0, MAX_DEVELOPMENT_LEVEL);
  return DEVELOPMENT.levelFromPoints[level] ?? null;
}

/** Development points of a finished building of this quality. */
export function buildingPoints(quality: Quality): number {
  return DEVELOPMENT.buildingPoints[quality];
}

/** Development points of an open facility of this kind (negative for polluting ones). */
export function facilityPoints(kind: InvestmentKind): number {
  return DEVELOPMENT.facilityPoints[kind];
}

export function improvementSpec(kind: ImprovementKind): ImprovementSpec {
  return DEVELOPMENT.improvements[kind];
}

/** Cost of a neighbourhood project at the district's 2+1 price per m², rounded up to ₺1.000. */
export function improvementCost(kind: ImprovementKind, unitPricePerM2: Kurus): Kurus {
  assertNonNegativeMoney(unitPricePerM2, 'unitPricePerM2');
  const cost = unitPricePerM2 * BigInt(improvementSpec(kind).costM2);
  return ((cost + 99_999n) / 100_000n) * 100_000n;
}

/**
 * People a development source has added (or, for negative points, taken away) `days` after it
 * started: its full effect builds up linearly over the ramp.
 */
export function sourcePopulation(basePopulation: number, points: number, days: number): number {
  assertInt(basePopulation, 'basePopulation');
  assertInt(points, 'points', Number.MIN_SAFE_INTEGER);
  assertInt(days, 'days');
  const full = Math.floor(
    (basePopulation * Math.abs(points) * DEVELOPMENT.populationBpPerPoint) / BP_ONE,
  );
  const ramp = DEVELOPMENT.populationRampDays;
  const grown = Math.floor((full * Math.min(days, ramp)) / ramp);
  return points < 0 ? -grown : grown;
}

/** A started development source: its points and the whole game days since it started. */
export interface ActiveSource {
  points: number;
  days: number;
}

/** Population of a district: its base plus what every started source added, never under the floor. */
export function districtPopulation(
  basePopulation: number,
  sources: readonly ActiveSource[],
): number {
  assertInt(basePopulation, 'basePopulation');
  let population = basePopulation;
  for (const source of sources) {
    population += sourcePopulation(basePopulation, source.points, source.days);
  }
  const floor = Math.floor((basePopulation * DEVELOPMENT.minPopulationBp) / BP_ONE);
  return Math.max(floor, population);
}

/** Price factor (bp) of a unit type at a development level. */
export function developmentPriceBp(type: UnitType, level: number): number {
  assertIntInRange(level, 'level', 0, MAX_DEVELOPMENT_LEVEL);
  const extra = type === 'luxury' ? DEVELOPMENT.luxuryExtraBpPerLevel : 0;
  return BP_ONE + level * (DEVELOPMENT.priceBpPerLevel + extra);
}

/** Extra luxury buyers a month at a level, from the district's base monthly demand. */
export function luxuryDemandBonus(baseMonthlyTotal: number, level: number): number {
  assertInt(baseMonthlyTotal, 'baseMonthlyTotal');
  assertIntInRange(level, 'level', 0, MAX_DEVELOPMENT_LEVEL);
  if (level === 0) return 0;
  const perLevel = Math.max(
    1,
    Math.round((baseMonthlyTotal * DEVELOPMENT.luxuryDemandBpPerLevel) / BP_ONE),
  );
  return level * perLevel;
}

/**
 * A district's demand after development: monthly demand follows the population, prices and luxury
 * buyers follow the level.
 */
export function developedDemand(
  base: DistrictDemand,
  basePopulation: number,
  population: number,
  level: number,
): DistrictDemand {
  assertInt(basePopulation, 'basePopulation', 1);
  assertInt(population, 'population');
  const total = UNIT_TYPES.reduce((sum, type) => sum + base[type].monthlyDemand, 0);
  const luxury = luxuryDemandBonus(total, level);
  const out = {} as DistrictDemand;
  for (const type of UNIT_TYPES) {
    const scaled = Math.round((base[type].monthlyDemand * population) / basePopulation);
    out[type] = {
      pricePerM2: applyBp(base[type].pricePerM2, developmentPriceBp(type, level)),
      monthlyDemand: scaled + (type === 'luxury' ? luxury : 0),
    };
  }
  return out;
}

/** Land price per m² of a district at a development level (it rises like the 2+1 price). */
export function developedLandPrice(basePerM2: Kurus, level: number): Kurus {
  assertNonNegativeMoney(basePerM2, 'basePerM2');
  return applyBp(basePerM2, developmentPriceBp('2+1', level));
}

// ---------------------------------------------------------------------------
// Rents
// ---------------------------------------------------------------------------

/** Whether a rent premium (bp against the market rent) is allowed. */
export function validRentPremium(premiumBp: number): boolean {
  return (
    Number.isSafeInteger(premiumBp) &&
    premiumBp >= RENTS.minPremiumBp &&
    premiumBp <= RENTS.maxPremiumBp
  );
}

function assertPremium(premiumBp: number): void {
  assertIntInRange(premiumBp, 'premiumBp', RENTS.minPremiumBp, RENTS.maxPremiumBp);
}

/** Asking rent at a premium over (or under) the market rent. */
export function askedRent(marketRent: Kurus, premiumBp: number): Kurus {
  assertNonNegativeMoney(marketRent, 'marketRent');
  assertPremium(premiumBp);
  return applyBp(marketRent, BP_ONE + premiumBp);
}

/** Share of the time (bp) a unit let at this premium is occupied, in a district of this level. */
export function occupancyBp(premiumBp: number, level: number): number {
  assertPremium(premiumBp);
  assertIntInRange(level, 'level', 0, MAX_DEVELOPMENT_LEVEL);
  if (premiumBp <= 0) return BP_ONE;
  const loss = Math.max(
    RENTS.minOccupancyLossBp,
    RENTS.occupancyLossBp - level * RENTS.occupancyLossCutBpPerLevel,
  );
  return Math.max(RENTS.minOccupancyBp, BP_ONE - Math.floor((premiumBp * loss) / BP_ONE));
}

/** Expected monthly income of an asked rent at an occupancy: what the lease accrues. */
export function leaseIncome(asked: Kurus, occupancy: number): Kurus {
  assertNonNegativeMoney(asked, 'asked');
  assertIntInRange(occupancy, 'occupancy', 0, BP_ONE);
  return applyBp(asked, occupancy);
}

/** Game days to find a tenant for a unit type at this premium, in a district of this level. */
export function vacancyDays(type: UnitType, premiumBp: number, level: number): number {
  assertPremium(premiumBp);
  assertIntInRange(level, 'level', 0, MAX_DEVELOPMENT_LEVEL);
  const cut = type === 'luxury' ? level * RENTS.luxuryVacancyCutPerLevel : 0;
  const market = Math.max(RENTS.minVacancyDays, RENTS.vacancyDays[type] - cut);
  const shareBp = Math.max(
    RENTS.minVacancyShareBp,
    BP_ONE + Math.trunc((premiumBp * RENTS.vacancyElasticityBp) / BP_ONE),
  );
  return Math.max(RENTS.minVacancyDays, Math.ceil((market * shareBp) / BP_ONE));
}
