/**
 * Geography formulas: a province's size class, the market of a district built from its real
 * population and area, and the price of opening a province in game.
 */
import {
  BP_ONE,
  GEO,
  HOME_COUNTRY,
  PROVINCE_SIZES,
  PROVINCE_UNLOCK,
  REGIONS,
} from './economy.config';
import { costLevelBp, countryEffectBp, homeLevelBp, type CountryId } from './countryProfiles';
import { applyBp, applyBps, divRound, maxMoney, type Kurus } from './money';
import type { SoilType } from './survey';
import { assertInt } from './validate';

export type Region = (typeof REGIONS)[number];
export type ProvinceSize = (typeof PROVINCE_SIZES)[number];

export function isRegion(value: unknown): value is Region {
  return typeof value === 'string' && (REGIONS as readonly string[]).includes(value);
}

/** Size class of a province from its population. */
export function provinceSize(population: number): ProvinceSize {
  assertInt(population, 'population');
  if (population >= GEO.largeFromPopulation) return 'large';
  if (population >= GEO.mediumFromPopulation) return 'medium';
  return 'small';
}

/** The value of the first `[at least, value]` step that `x` reaches (steps run high to low). */
export function stepValue(steps: readonly (readonly [number, number])[], x: number): number {
  for (const [from, value] of steps) {
    if (x >= from) return value;
  }
  return (steps[steps.length - 1] as readonly [number, number])[1];
}

/** Facts about a district and its province, from official statistics. */
export interface DistrictFacts {
  population: number;
  areaKm2: number;
  provincePopulation: number;
  /** Whether the province has an urban rail system. */
  rail: boolean;
  /** Country the district lies in; Türkiye when left out. */
  country?: CountryId;
}

/** Everything needed to generate a district's market plots and demand. */
export interface DistrictProfile {
  /** Land price per m² at the reference emsal. */
  landBasePricePerM2: Kurus;
  /** Price per net m² of a 2+1 with no competing supply. */
  unitPricePerM2: Kurus;
  monthlyDemand: { '1+1': number; '2+1': number; '3+1': number; luxury: number };
  plotAreaM2: readonly [number, number];
  emsalChoicesBp: readonly number[];
  floorLimit: readonly [number, number];
  metroDistanceM: readonly [number, number];
  cornerChanceBp: number;
  soilWeights: Readonly<Record<SoilType, number>>;
  /** Market plots on offer at a time. */
  plots: number;
}

/** People per km², rounded down; an area under 1 km² counts as 1 km². */
export function density(population: number, areaKm2: number): number {
  assertInt(population, 'population');
  assertInt(areaKm2, 'areaKm2');
  return Math.floor(population / Math.max(1, areaKm2));
}

/** Rounds a price per m² to whole ₺100. */
function roundPrice(kurus: Kurus): Kurus {
  return divRound(kurus, 10_000n) * 10_000n;
}

/** Splits a monthly total into unit types by the district's density and price level. */
export function demandMix(
  total: number,
  peoplePerKm2: number,
  priceFactorBp: number,
): DistrictProfile['monthlyDemand'] {
  assertInt(total, 'total');
  const luxuryBp = stepValue(GEO.luxuryShareBp, priceFactorBp);
  const smallBp =
    peoplePerKm2 >= GEO.denseFrom ? GEO.smallUnitShareBp.dense : GEO.smallUnitShareBp.other;
  const familyBp =
    peoplePerKm2 < GEO.sparseBelow ? GEO.familyUnitShareBp.sparse : GEO.familyUnitShareBp.other;
  const luxury = Math.max(1, Math.round((total * luxuryBp) / 10_000));
  const small = Math.round((total * smallBp) / 10_000);
  const family = Math.round((total * familyBp) / 10_000);
  return {
    '1+1': small,
    '2+1': Math.max(1, total - luxury - small - family),
    '3+1': family,
    luxury,
  };
}

/** The market of a district built from its facts. */
export function districtProfile(facts: DistrictFacts): DistrictProfile {
  assertInt(facts.provincePopulation, 'provincePopulation');
  const peoplePerKm2 = density(facts.population, facts.areaKm2);
  const provinceBp = stepValue(GEO.provinceFactorBp, facts.provincePopulation);
  const densityBp = stepValue(GEO.densityFactorBp, peoplePerKm2);
  const priceFactorBp = Math.round((provinceBp * densityBp) / 10_000);
  const country = facts.country ?? HOME_COUNTRY;
  const unitPricePerM2 = roundPrice(
    applyBps(GEO.baseUnitPricePerM2, [priceFactorBp, homeLevelBp(country)]),
  );
  // The base price keeps this positive: 0.839 × ₺42.000 − ₺31.300 = ₺3.938 at the lowest. The
  // offset stands for the building cost, so abroad it follows the country's cost level.
  const landBasePricePerM2 = roundPrice(
    applyBp(
      applyBp(unitPricePerM2, GEO.landSlopeBp) - applyBp(GEO.landOffsetPerM2, costLevelBp(country)),
      countryEffectBp(country, 'land'),
    ),
  );
  const absorbed = Math.min(
    GEO.maxMonthlyDemand,
    Math.max(GEO.minMonthlyDemand, Math.round(facts.population / GEO.peoplePerMonthlyUnit)),
  );
  const total = Math.max(
    GEO.minMonthlyDemand,
    Math.round((absorbed * countryEffectBp(country, 'demand')) / BP_ONE),
  );
  const shape =
    peoplePerKm2 >= GEO.denseFrom
      ? GEO.plots.dense
      : peoplePerKm2 >= GEO.ruralBelow
        ? GEO.plots.town
        : GEO.plots.rural;
  const dense = peoplePerKm2 >= GEO.denseFrom;
  return {
    landBasePricePerM2,
    unitPricePerM2,
    monthlyDemand: demandMix(total, peoplePerKm2, priceFactorBp),
    plotAreaM2: shape.areaM2,
    emsalChoicesBp: shape.emsalChoicesBp,
    floorLimit: shape.floorLimit,
    metroDistanceM: facts.rail
      ? dense
        ? GEO.railDistanceM.dense
        : GEO.railDistanceM.other
      : GEO.noRailDistanceM,
    cornerChanceBp: GEO.cornerChanceBp,
    soilWeights: GEO.soilWeights,
    plots: stepValue(GEO.plotsByPopulation, facts.population),
  };
}

/**
 * In-game price of opening a province: the size's floor, or `days` of the average daily
 * operating profit, whichever is higher; rounded up to whole ₺1.000.
 */
export function provinceUnlockPrice(size: ProvinceSize, dailyProfit: Kurus): Kurus {
  const rule = PROVINCE_UNLOCK[size];
  const byProfit = dailyProfit > 0n ? dailyProfit * BigInt(rule.days) : 0n;
  const price = maxMoney(rule.floor, byProfit);
  return ((price + 99_999n) / 100_000n) * 100_000n;
}

/** Reputation (bp) needed to open a province of this size in game. */
export function provinceUnlockReputation(size: ProvinceSize): number {
  return PROVINCE_UNLOCK[size].reputationBp;
}
