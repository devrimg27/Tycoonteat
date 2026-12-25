/**
 * Where a facility may be built, and what happens when the people around an energy or
 * heavy-industry site protest: settling, going to court, or cheating (a forged impact report),
 * with fines, a sealed facility and a ban on state work for a company that is caught.
 */
import { ABROAD_PLANT_MAX_DENSITY, ABROAD_SITES } from './countries.config';
import { countryOfPlace, type CountryId } from './countryProfiles';
import { BP_ONE, HOME_COUNTRY, PROTESTS, SANCTIONS, SITES, type SiteRule } from './economy.config';
import { density, type ProvinceSize } from './geo';
import type { InvestmentKind } from './investments';
import { applyBp, maxMoney } from './money';
import { assertInt, assertIntInRange } from './validate';

/** Facts about a candidate site. */
export interface SiteFacts {
  provinceId: string;
  provinceSize: ProvinceSize;
  /** Residents of the district. */
  population: number;
  /** Surface of the district, km². */
  areaKm2: number;
}

/** Why a site is refused: the first rule it breaks, in the order the rule lists them. */
export type SiteRefusal = 'country' | 'province' | 'size' | 'population' | 'density';

/**
 * The location rule of a kind in a country, or null where it may not be built at all: defence work
 * is for Türkiye only. Abroad, heavy industry and energy keep out of the biggest cities, and the
 * regional plants stand only in the provinces known for them.
 */
export function siteRule(kind: InvestmentKind, country: CountryId = HOME_COUNTRY): SiteRule | null {
  if (country === HOME_COUNTRY) return SITES[kind];
  if (isStateWork(kind)) return null;
  if (!isHeavyIndustry(kind)) return SITES[kind];
  const maxDensity = ABROAD_PLANT_MAX_DENSITY;
  const slugs = (ABROAD_SITES[country] as Partial<Record<InvestmentKind, readonly string[]>>)[kind];
  if (slugs === undefined) return { maxDensity };
  return { provinces: slugs.map((slug) => `${country}-${slug}`), maxDensity };
}

/** The first rule a site breaks for `kind`, or null if the kind may be built there. */
export function siteRefusal(kind: InvestmentKind, facts: SiteFacts): SiteRefusal | null {
  const rule = siteRule(kind, countryOfPlace(facts.provinceId));
  if (rule === null) return 'country';
  if (rule.provinces !== undefined && !rule.provinces.includes(facts.provinceId)) return 'province';
  if (rule.sizes !== undefined && !rule.sizes.includes(facts.provinceSize)) return 'size';
  if (rule.minPopulation !== undefined && facts.population < rule.minPopulation) {
    return 'population';
  }
  if (
    rule.maxDensity !== undefined &&
    density(facts.population, facts.areaKm2) >= rule.maxDensity
  ) {
    return 'density';
  }
  return null;
}

/** Chance (bp) of a protest at a fully rural site; 0 for kinds that never meet one. */
export function protestImpactBp(kind: InvestmentKind): number {
  return PROTESTS.impactBp[kind] ?? 0;
}

/** Whether a kind is energy or heavy industry (it can meet protests and is closed by a ban). */
export function isHeavyIndustry(kind: InvestmentKind): boolean {
  return protestImpactBp(kind) > 0;
}

/** Whether a kind is state work (military base, defence plant): closed by a ban too. */
export function isStateWork(kind: InvestmentKind): boolean {
  return kind === 'military_base' || kind === 'defence_plant';
}

/** Whether a contracting ban stops new facilities of `kind`. */
export function bannedKind(kind: InvestmentKind): boolean {
  return isHeavyIndustry(kind) || isStateWork(kind);
}

/** Rural factor (bp) of a district by its people per km²: sparse districts care most. */
export function ruralFactorBp(peoplePerKm2: number): number {
  assertInt(peoplePerKm2, 'peoplePerKm2');
  for (const [below, factor] of PROTESTS.ruralFactorBp) {
    if (peoplePerKm2 < below) return factor;
  }
  return PROTESTS.urbanFactorBp;
}

/** Whether the people around a site are villagers (else neighbourhood residents). */
export function villagers(peoplePerKm2: number): boolean {
  assertInt(peoplePerKm2, 'peoplePerKm2');
  return peoplePerKm2 < PROTESTS.villagersBelowDensity;
}

/** Chance (bp) that a facility of `kind` meets a protest in a district of this density. */
export function protestChanceBp(kind: InvestmentKind, peoplePerKm2: number): number {
  return Math.round((protestImpactBp(kind) * ruralFactorBp(peoplePerKm2)) / BP_ONE);
}

/**
 * When the protest starts, as game days from the start of construction: `pickBp` (0 to 10,000,
 * a random draw) picks a point between the configured shares of the build time.
 */
export function protestStartDay(buildDays: number, pickBp: number): number {
  assertInt(buildDays, 'buildDays', 1);
  assertIntInRange(pickBp, 'pickBp', 0, BP_ONE);
  const shareBp =
    PROTESTS.startFromBp +
    Math.round(((PROTESTS.startToBp - PROTESTS.startFromBp) * pickBp) / BP_ONE);
  return Math.max(1, Math.floor((buildDays * shareBp) / BP_ONE));
}

/** What settling with the protesters costs: from 8 % of the facility (urban) to 16 % (rural). */
export function settlementCost(cost: bigint, peoplePerKm2: number): bigint {
  const shareBp =
    PROTESTS.settleBaseBp +
    Math.round((PROTESTS.settleRuralBp * ruralFactorBp(peoplePerKm2)) / BP_ONE);
  return applyBp(cost, shareBp);
}

/** Lawyers' fee to take the protest to court. */
export function legalFee(cost: bigint): bigint {
  return applyBp(cost, PROTESTS.legalFeeBp);
}

/** Compensation a court orders when the company loses: 1.5 × the settlement. */
export function courtCompensation(settlement: bigint): bigint {
  return applyBp(settlement, PROTESTS.courtLossBp);
}

/** What cheating costs up front: a forged impact report and a payment under the table. */
export function cheatCost(cost: bigint): bigint {
  return applyBp(cost, PROTESTS.cheatCostBp);
}

/** Game days until the inspection: `pickBp` (0 to 10,000) picks a day in the configured range. */
export function inspectionDay(pickBp: number): number {
  assertIntInRange(pickBp, 'pickBp', 0, BP_ONE);
  const span = PROTESTS.inspectionToDays - PROTESTS.inspectionFromDays;
  return PROTESTS.inspectionFromDays + Math.round((span * pickBp) / BP_ONE);
}

/** Chance (bp) the inspection finds the fraud, rising with every earlier offence. */
export function detectionChanceBp(priorOffences: number): number {
  assertInt(priorOffences, 'priorOffences');
  return Math.min(
    PROTESTS.detectMaxBp,
    PROTESTS.detectBp + PROTESTS.detectPerOffenceBp * priorOffences,
  );
}

/** Fine for a company caught cheating: 40 % of the facility's cost, at least the floor. */
export function cheatFine(cost: bigint): bigint {
  return maxMoney(applyBp(cost, PROTESTS.fineBp), PROTESTS.fineFloor);
}

/** Ban length in game days for the `offence`-th offence (1 for the first). */
export function banDays(offence: number): number {
  assertInt(offence, 'offence', 1);
  const days = SANCTIONS.banDays;
  return days[Math.min(offence, days.length) - 1] as number;
}

/** Fee to appeal a ban: 1 % of the fine, at least the floor. */
export function appealFee(fine: bigint): bigint {
  return maxMoney(applyBp(fine, SANCTIONS.appealFeeBp), SANCTIONS.appealFeeFloor);
}

/** What the compensation programme for the people around the site costs: half the fine. */
export function compensationCost(fine: bigint): bigint {
  return applyBp(fine, SANCTIONS.compensationBp);
}

/** Ban time left (ms) after a won appeal: half of it, rounded down. */
export function afterAppealMs(leftMs: number): number {
  assertInt(leftMs, 'leftMs');
  return Math.floor(leftMs / 2);
}

/** Ban time left (ms) after the compensation programme: a third less. */
export function afterCompensationMs(leftMs: number): number {
  assertInt(leftMs, 'leftMs');
  return leftMs - Math.floor(leftMs / SANCTIONS.compensationCutDivisor);
}
