/**
 * Big investments (park, school, hospital, R&D centre, defence plant ...): what each costs, how
 * long it takes to build, what it earns per month, and what opens each tier.
 *
 * Every tier needs more money than the one below: tier base costs grow about four-fold, a tier
 * opens with a licence fee, and every further facility of the same kind costs more while its
 * income grows less, so the company keeps needing more cash to keep growing.
 */
import {
  BP_ONE,
  DAYS_PER_MONTH,
  HOME_COUNTRY,
  INVESTMENTS,
  INVESTMENT_KINDS,
} from './economy.config';
import { countryBuildDays, countryIncomeBp, costLevelBp, type CountryId } from './countryProfiles';
import { applyBp, applyBps, mulDiv } from './money';
import { assertInt, assertIntInRange } from './validate';

export type InvestmentKind = (typeof INVESTMENT_KINDS)[number];

/** Number of investment tiers. */
export const INVESTMENT_TIERS = INVESTMENTS.tiers.length;

/** Whether `value` names an investment kind. */
export function isInvestmentKind(value: unknown): value is InvestmentKind {
  return typeof value === 'string' && (INVESTMENT_KINDS as readonly string[]).includes(value);
}

/** The tier (1-5) an investment kind belongs to. */
export function investmentTier(kind: InvestmentKind): number {
  return INVESTMENTS.kinds[kind].tier;
}

/** Investment kinds of one tier, in catalogue order. */
export function tierKinds(tier: number): InvestmentKind[] {
  assertIntInRange(tier, 'tier', 1, INVESTMENT_TIERS);
  return INVESTMENT_KINDS.filter((kind) => INVESTMENTS.kinds[kind].tier === tier);
}

/** `factor` repeated `count` times, for applyBps. */
function repeated(factor: number, count: number): number[] {
  return Array.from({ length: count }, () => factor);
}

/**
 * Cost of the next facility of `kind` when the company already has `owned` of that kind, at the
 * construction cost index `costIndexBp` (10,000 = normal material prices).
 */
export function investmentCost(kind: InvestmentKind, owned: number, costIndexBp: number): bigint {
  assertInt(owned, 'owned');
  assertInt(costIndexBp, 'costIndexBp', 1);
  return applyBps(INVESTMENTS.kinds[kind].baseCost, [
    ...repeated(INVESTMENTS.copyCostGrowthBp, owned),
    costIndexBp,
  ]);
}

/**
 * Monthly income of a facility of `kind` that was the company's `ordinal`-th of that kind (0 for
 * the first). It does not depend on material prices: building when they are cheap pays back faster.
 */
export function investmentMonthlyIncome(
  kind: InvestmentKind,
  ordinal: number,
  country: CountryId = HOME_COUNTRY,
): bigint {
  assertInt(ordinal, 'ordinal');
  const spec = INVESTMENTS.kinds[kind];
  const first = mulDiv(spec.baseCost, BigInt(DAYS_PER_MONTH), BigInt(spec.paybackDays));
  return applyBps(first, [
    ...repeated(INVESTMENTS.copyIncomeGrowthBp, ordinal),
    countryIncomeBp(country, kind),
  ]);
}

/** Game days a facility of `kind` takes to build in a country. */
export function investmentBuildDays(
  kind: InvestmentKind,
  country: CountryId = HOME_COUNTRY,
): number {
  return countryBuildDays(country, INVESTMENTS.kinds[kind].buildDays);
}

/** Licence fee that opens `tier` in a country (0 for tier 1). */
export function tierLicenceFee(tier: number, country: CountryId = HOME_COUNTRY): bigint {
  assertIntInRange(tier, 'tier', 1, INVESTMENT_TIERS);
  const { licenceFee } = INVESTMENTS.tiers[tier - 1] as (typeof INVESTMENTS.tiers)[number];
  return applyBp(licenceFee, costLevelBp(country));
}

/** Lowest reputation (bp) that may open `tier`. */
export function tierMinReputationBp(tier: number): number {
  assertIntInRange(tier, 'tier', 1, INVESTMENT_TIERS);
  return (INVESTMENTS.tiers[tier - 1] as (typeof INVESTMENTS.tiers)[number]).minReputationBp;
}

/**
 * Game days a facility takes to earn back what it cost, rounded up (income per day is
 * monthly / 30). Used for the "pays back in N days" shown before building.
 */
export function investmentPaybackDays(cost: bigint, monthlyIncome: bigint): number {
  if (monthlyIncome <= 0n) {
    throw new RangeError('monthlyIncome must be positive');
  }
  const perMonth = BigInt(DAYS_PER_MONTH);
  return Number((cost * perMonth + monthlyIncome - 1n) / monthlyIncome);
}

/** Gross annual yield (bp) of a facility: twelve months of its income over its cost. */
export function annualYieldBp(cost: bigint, monthlyIncome: bigint): number {
  if (cost <= 0n) {
    throw new RangeError('cost must be positive');
  }
  return Number(mulDiv(monthlyIncome * 12n, BigInt(BP_ONE), cost));
}
