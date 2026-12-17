/**
 * District demand per unit type and market saturation.
 * Every unit already on sale in a district lowers the price and raises time-to-sell.
 */
import { BP_ONE, DAYS_PER_MONTH, DEMAND, UNIT_NET_M2 } from './economy.config';
import { applyBps, type Kurus } from './money';
import { assertInt, assertNonNegativeMoney } from './validate';

export const UNIT_TYPES = ['1+1', '2+1', '3+1', 'luxury'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

/** Demand of one district for one unit type. */
export interface UnitDemand {
  /** Market price per net m² for a standard-quality unit with no competing supply. */
  pricePerM2: Kurus;
  /** Units of this type the district absorbs per game month. */
  monthlyDemand: number;
}

/** Demand profile of a district for every unit type. */
export type DistrictDemand = Record<UnitType, UnitDemand>;

/** Net m² of a unit type. */
export function unitNetM2(type: UnitType): number {
  return UNIT_NET_M2[type];
}

/**
 * Price drop caused by competing supply: proportional to months of supply on sale, capped.
 * No demand at all means the full drop.
 */
export function saturationDropBp(unitsOnSale: number, monthlyDemand: number): number {
  assertInt(unitsOnSale, 'unitsOnSale');
  assertInt(monthlyDemand, 'monthlyDemand');
  if (monthlyDemand === 0) {
    return unitsOnSale === 0 ? 0 : DEMAND.maxSaturationDropBp;
  }
  const drop = Math.floor((unitsOnSale * DEMAND.saturationDropBpPerMonthOfSupply) / monthlyDemand);
  return Math.min(DEMAND.maxSaturationDropBp, drop);
}

export interface MarketPriceInput {
  demand: UnitDemand;
  /** Net area of the unit in m². */
  netM2: number;
  /** Units of the same type already on sale in the district (excluding this one). */
  unitsOnSale: number;
  /** Quality price factor in bp (10_000 = standard). */
  qualityFactorBp: number;
}

/** Market price of one unit after quality and saturation. */
export function unitMarketPrice(input: MarketPriceInput): Kurus {
  assertNonNegativeMoney(input.demand.pricePerM2, 'pricePerM2');
  assertInt(input.netM2, 'netM2');
  assertInt(input.qualityFactorBp, 'qualityFactorBp');
  const drop = saturationDropBp(input.unitsOnSale, input.demand.monthlyDemand);
  return applyBps(BigInt(input.netM2) * input.demand.pricePerM2, [
    input.qualityFactorBp,
    BP_ONE - drop,
  ]);
}

export interface TimeToSellInput {
  /** Units of this type the district absorbs per game month. */
  monthlyDemand: number;
  /** Units of the same type already on sale in the district (queue in front of this one). */
  unitsOnSale: number;
  /** Asking price relative to market in bp: +500 = 5% above market, -500 = 5% below. */
  askingPremiumBp: number;
}

/**
 * Expected game days until the unit sells: a minimum closing time plus the time the market needs
 * to absorb the queue in front of it and the unit itself; stretched by an asking premium and
 * shortened (down to a floor) by a discount.
 */
export function timeToSellDays(input: TimeToSellInput): number {
  assertInt(input.unitsOnSale, 'unitsOnSale');
  assertInt(input.monthlyDemand, 'monthlyDemand');
  assertInt(input.askingPremiumBp, 'askingPremiumBp', -BP_ONE);
  if (input.monthlyDemand === 0) {
    return DEMAND.maxDaysToSell;
  }
  const queueDays = Math.ceil(((input.unitsOnSale + 1) * DAYS_PER_MONTH) / input.monthlyDemand);
  const premiumShareBp = Math.max(
    DEMAND.minDiscountTimeShareBp,
    BP_ONE + Math.trunc((input.askingPremiumBp * DEMAND.premiumDaysElasticityBp) / 100),
  );
  const days = DEMAND.minDaysToSell + Math.ceil((queueDays * premiumShareBp) / BP_ONE);
  return Math.min(DEMAND.maxDaysToSell, days);
}
