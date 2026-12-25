/**
 * The property cycle, crises (earthquake, materials, interest rates) and insurance (SGK, DASK,
 * şantiye all-risk). Pure formulas; every roll comes through an injected Rng.
 */
import {
  BP_ONE,
  CRISES,
  CRISIS_KINDS,
  CYCLE,
  CYCLE_PHASES,
  HOME_COUNTRY,
  INSURANCE,
  SEISMIC,
  SEISMIC_RISKS,
} from './economy.config';
import { ABROAD_SEISMIC } from './countries.config';
import { countryEffectBp, countryOfPlace, type CountryId } from './countryProfiles';
import type { Quality } from './construction';
import type { DistrictDemand } from './demand';
import { applyBp, applyBps, mulDiv, type Kurus } from './money';
import { randomInt, type Rng } from './rng';
import { randomInRange } from './site';
import type { SurveyKind } from './survey';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

export type CyclePhase = (typeof CYCLE_PHASES)[number];
export type CrisisKind = (typeof CRISIS_KINDS)[number];
export type TimedCrisisKind = Exclude<CrisisKind, 'earthquake'>;
export type SeismicRisk = (typeof SEISMIC_RISKS)[number];
export type QuakeDamage = 'none' | 'light' | 'heavy' | 'collapse';

// ---------------------------------------------------------------------------
// Property cycle
// ---------------------------------------------------------------------------

/** One company's property cycle. Day 0 of the game is `offsetDays` into it. */
export interface PropertyCycle {
  periodDays: number;
  offsetDays: number;
  priceAmpBp: number;
  demandAmpBp: number;
}

/** Rolls a company's property cycle. */
export function rollCycle(rng: Rng, startDay: number): PropertyCycle {
  assertInt(startDay, 'startDay');
  const periodDays = randomInRange(rng, CYCLE.periodDays);
  const neutral = Math.floor(periodDays / 4);
  return {
    periodDays,
    // The game day `startDay` sits where the wave crosses zero on the way up.
    offsetDays: (((neutral - startDay) % periodDays) + periodDays) % periodDays,
    priceAmpBp: randomInRange(rng, CYCLE.priceAmpBp),
    demandAmpBp: randomInRange(rng, CYCLE.demandAmpBp),
  };
}

function cycleDay(cycle: PropertyCycle, day: number): number {
  assertInt(day, 'day');
  assertInt(cycle.periodDays, 'periodDays', 4);
  return (day + cycle.offsetDays) % cycle.periodDays;
}

/**
 * Where the cycle stands on a game day: −10,000 at the bottom, +10,000 at the peak, a straight
 * line in between (a triangle wave).
 */
export function cycleWaveBp(cycle: PropertyCycle, day: number): number {
  const p = cycleDay(cycle, day);
  const period = cycle.periodDays;
  return BP_ONE - Math.round((2 * BP_ONE * Math.abs(2 * p - period)) / period);
}

/** The phase of a game day: each phase is a quarter of the cycle, the bottom and peak centred. */
export function cyclePhase(cycle: PropertyCycle, day: number): CyclePhase {
  const p = cycleDay(cycle, day);
  const quarter = Math.floor((8 * p + cycle.periodDays) / (2 * cycle.periodDays)) % 4;
  return CYCLE_PHASES[quarter] as CyclePhase;
}

/** Game days until the phase changes. */
export function daysToNextPhase(cycle: PropertyCycle, day: number): number {
  const phase = cyclePhase(cycle, day);
  let days = 1;
  while (cyclePhase(cycle, day + days) === phase) days += 1;
  return days;
}

/** Multipliers (bp) the cycle and a running crisis put on a market's prices and demand. */
export interface MarketMood {
  priceBp: number;
  demandBp: number;
}

/** The market's mood on a game day, with the demand cut of a running interest-rate shock. */
export function marketMood(cycle: PropertyCycle, day: number, demandCutBp: number): MarketMood {
  assertIntInRange(demandCutBp, 'demandCutBp', 0, BP_ONE - 1);
  const wave = cycleWaveBp(cycle, day);
  const demandBp = BP_ONE + Math.round((cycle.demandAmpBp * wave) / BP_ONE);
  return {
    priceBp: BP_ONE + Math.round((cycle.priceAmpBp * wave) / BP_ONE),
    demandBp: Math.round((demandBp * (BP_ONE - demandCutBp)) / BP_ONE),
  };
}

/** A district's demand in a given mood: prices and monthly demand scaled. */
export function moodDemand(demand: DistrictDemand, mood: MarketMood): DistrictDemand {
  const out = {} as DistrictDemand;
  for (const [type, entry] of Object.entries(demand) as [
    keyof DistrictDemand,
    DistrictDemand[keyof DistrictDemand],
  ][]) {
    out[type] = {
      pricePerM2: applyBp(entry.pricePerM2, mood.priceBp),
      monthlyDemand: Math.round((entry.monthlyDemand * mood.demandBp) / BP_ONE),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Crises
// ---------------------------------------------------------------------------

/** Game days to the next crisis (the first one, or the one after another). */
export function rollCrisisDelayDays(rng: Rng, first: boolean): number {
  return randomInRange(rng, first ? CRISES.firstDelayDays : CRISES.gapDays);
}

/** How likely each kind of crisis is in a country, given the seismic risk of its open provinces. */
export function crisisWeights(
  country: CountryId,
  provinceIds: readonly string[],
): Record<CrisisKind, number> {
  const { earthquake, materials, rates } = CRISES.weights;
  const shakes = provinceIds.some((id) => seismicRisk(id) !== 'none');
  return {
    earthquake: shakes ? (earthquake * countryEffectBp(country, 'quakes')) / BP_ONE : 0,
    materials: (materials * countryEffectBp(country, 'material_crises')) / BP_ONE,
    rates,
  };
}

/** Which kind of crisis comes, by weight. */
export function rollCrisisKind(
  rng: Rng,
  weights: Readonly<Record<CrisisKind, number>> = CRISES.weights,
): CrisisKind {
  const total = CRISIS_KINDS.reduce((sum, kind) => sum + weights[kind], 0);
  let pick = randomInt(rng, total);
  let i = 0;
  while (pick >= weights[CRISIS_KINDS[i] as CrisisKind]) {
    pick -= weights[CRISIS_KINDS[i] as CrisisKind];
    i += 1;
  }
  return CRISIS_KINDS[i] as CrisisKind;
}

/** A crisis that lasts: how long, and what it does while it runs. */
export interface TimedCrisis {
  kind: TimedCrisisKind;
  days: number;
  /** Extra construction and big-investment cost (materials). */
  costBp: number;
  /** Extra interest on new loans (rates). */
  loanRateBp: number;
  /** Fewer buyers and tenants (rates). */
  demandCutBp: number;
}

/** Rolls the length and strength of a materials crisis or an interest-rate shock. */
export function rollTimedCrisis(rng: Rng, kind: TimedCrisisKind): TimedCrisis {
  if (kind === 'materials') {
    const spec = CRISES.materials;
    return {
      kind,
      costBp: randomInRange(rng, spec.costBp),
      days: randomInRange(rng, spec.days),
      loanRateBp: 0,
      demandCutBp: 0,
    };
  }
  const spec = CRISES.rates;
  return {
    kind,
    costBp: 0,
    loanRateBp: randomInRange(rng, spec.loanRateBp),
    demandCutBp: randomInRange(rng, spec.demandCutBp),
    days: randomInRange(rng, spec.days),
  };
}

/** Seismic risk of a province. */
export function seismicRisk(provinceId: string): SeismicRisk {
  const country = countryOfPlace(provinceId);
  if (country !== HOME_COUNTRY) {
    const map = ABROAD_SEISMIC[country];
    const slug = provinceId.slice(country.length + 1);
    return SEISMIC_RISKS.find((risk) => map[risk]?.includes(slug)) ?? map.base;
  }
  if ((SEISMIC.high as readonly string[]).includes(provinceId)) return 'high';
  if ((SEISMIC.low as readonly string[]).includes(provinceId)) return 'low';
  return 'medium';
}

/** Which of the given provinces an earthquake strikes, weighted by seismic risk. */
export function pickQuakeProvince(rng: Rng, provinceIds: readonly string[]): string {
  const weights = provinceIds.map(
    (id): number => CRISES.earthquake.provinceWeight[seismicRisk(id)],
  );
  if (weights.every((w) => w === 0)) throw new RangeError('no province has earthquakes');
  let pick = randomInt(
    rng,
    weights.reduce((sum, w) => sum + w, 0),
  );
  let i = 0;
  while (pick >= (weights[i] as number)) {
    pick -= weights[i] as number;
    i += 1;
  }
  return provinceIds[i] as string;
}

/** Magnitude × 10. */
export function rollMagnitude(rng: Rng): number {
  return randomInRange(rng, CRISES.earthquake.magnitude);
}

/** Chances (bp) of light damage, heavy damage and collapse for a building. */
export function quakeChancesBp(
  magnitude: number,
  quality: Quality,
): { light: number; heavy: number; collapse: number } {
  const spec = CRISES.earthquake;
  assertIntInRange(magnitude, 'magnitude', spec.magnitude[0], spec.magnitude[1]);
  const band = spec.bands.find((b) => magnitude <= b.upTo) as (typeof spec.bands)[number];
  const factor = spec.qualityFactorBp[quality];
  return {
    light: band.light,
    heavy: Math.round((band.heavy * factor) / BP_ONE),
    collapse: Math.round((band.collapse * factor) / BP_ONE),
  };
}

/** Rolls the damage a building takes, and its loss as a share of the value. */
export function rollQuakeDamage(
  rng: Rng,
  magnitude: number,
  quality: Quality,
): { level: QuakeDamage; lossBp: number } {
  const chances = quakeChancesBp(magnitude, quality);
  const roll = randomInt(rng, BP_ONE);
  if (roll < chances.collapse) return { level: 'collapse', lossBp: BP_ONE };
  if (roll < chances.collapse + chances.heavy) {
    return { level: 'heavy', lossBp: randomInRange(rng, CRISES.earthquake.heavyBp) };
  }
  if (roll < chances.collapse + chances.heavy + chances.light) {
    return { level: 'light', lossBp: randomInRange(rng, CRISES.earthquake.lightBp) };
  }
  return { level: 'none', lossBp: 0 };
}

/** What an earthquake costs a site: a share of the work done is lost and the work stops. */
export function siteQuakeLoss(
  rng: Rng,
  level: Exclude<QuakeDamage, 'none'>,
  workDone: Kurus,
): { loss: Kurus; delayDays: number } {
  assertNonNegativeMoney(workDone, 'workDone');
  const spec = CRISES.earthquake;
  return {
    loss: applyBp(workDone, spec.siteLossBp[level]),
    delayDays: randomInRange(rng, spec.siteDelayDays[level]),
  };
}

// ---------------------------------------------------------------------------
// Insurance
// ---------------------------------------------------------------------------

/** The employer's SGK premiums inside a construction cost (its labour share). */
export function sgkPremium(cost: Kurus): Kurus {
  assertNonNegativeMoney(cost, 'cost');
  return applyBps(cost, [INSURANCE.sgk.labourShareBp, INSURANCE.sgk.employerRateBp]);
}

/** Rolls a work accident for a project: on which work day, and how long the work stops. */
export function rollAccident(
  rng: Rng,
  plannedDays: number,
): { workDay: number; delayDays: number } | null {
  assertInt(plannedDays, 'plannedDays', 1);
  if (randomInt(rng, BP_ONE) >= INSURANCE.accident.chanceBp) return null;
  return {
    workDay: randomInt(rng, plannedDays),
    delayDays: randomInRange(rng, INSURANCE.accident.delayDays),
  };
}

/** A year of DASK for a building's company-held units worth `value`. */
export function daskPremium(value: Kurus, risk: SeismicRisk): Kurus {
  assertNonNegativeMoney(value, 'value');
  return applyBp(value, INSURANCE.dask.rateBp[risk]);
}

/** Şantiye all-risk premium for a project of this cost, by the soil survey done before. */
export function allRiskPremium(cost: Kurus, survey: SurveyKind | null): Kurus {
  assertNonNegativeMoney(cost, 'cost');
  return applyBp(cost, INSURANCE.allRisk.rateBp[survey ?? 'none']);
}

/** What a policy pays for a loss: the loss less its deductible share. */
export function insurancePayout(loss: Kurus, deductibleBp: number): Kurus {
  assertNonNegativeMoney(loss, 'loss');
  assertIntInRange(deductibleBp, 'deductibleBp', 0, BP_ONE);
  return loss - mulDiv(loss, BigInt(deductibleBp), BigInt(BP_ONE));
}
