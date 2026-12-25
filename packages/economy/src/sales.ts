/**
 * Presale vs sale on completion, and rent.
 */
import { BP_ONE, DAYS_PER_MONTH, HOME_COUNTRY, RENT_YIELD_BP, SALES } from './economy.config';
import { countryEffectBp, type CountryId } from './countryProfiles';
import { applyBp, mulDiv, type Kurus } from './money';
import type { UnitType } from './demand';
import { assertInt, assertNonNegativeMoney } from './validate';

/** Presale discount for a sale `daysUntilCompletion` days before delivery. */
export function presaleDiscountBp(daysUntilCompletion: number): number {
  assertInt(daysUntilCompletion, 'daysUntilCompletion');
  const months = Math.ceil(daysUntilCompletion / DAYS_PER_MONTH);
  return Math.min(
    SALES.presaleMaxDiscountBp,
    SALES.presaleBaseDiscountBp + months * SALES.presaleDiscountBpPerMonth,
  );
}

/** Cash schedule of one sale. */
export interface SaleCash {
  /** Agreed price paid by the buyer. */
  price: Kurus;
  /** Cash received when the contract is signed. */
  cashAtSigning: Kurus;
  /** Cash received at delivery of the finished unit. */
  cashAtDelivery: Kurus;
  /** Sales commission paid by the seller. */
  commission: Kurus;
  /** price - commission. */
  netProceeds: Kurus;
}

function withCommission(price: Kurus, cashAtSigning: Kurus): SaleCash {
  const commission = applyBp(price, SALES.salesCommissionBp);
  return {
    price,
    cashAtSigning,
    cashAtDelivery: price - cashAtSigning,
    commission,
    netProceeds: price - commission,
  };
}

/** Sale of a finished unit at its market price: all cash at signing. */
export function completionSale(marketPrice: Kurus): SaleCash {
  assertNonNegativeMoney(marketPrice, 'marketPrice');
  return withCommission(marketPrice, marketPrice);
}

/**
 * Presale (off-plan) of a unit whose completion value is `completionPrice`:
 * cheaper, with a down payment at signing and the rest at delivery.
 */
export function presale(completionPrice: Kurus, daysUntilCompletion: number): SaleCash {
  assertNonNegativeMoney(completionPrice, 'completionPrice');
  const price = applyBp(completionPrice, BP_ONE - presaleDiscountBp(daysUntilCompletion));
  return withCommission(price, applyBp(price, SALES.presaleDownPaymentBp));
}

/**
 * Sale at a price agreed with a buyer (no further discount): all cash at signing for a finished
 * unit, the presale down payment at signing and the rest at delivery for a unit being built.
 */
export function agreedSale(price: Kurus, presold: boolean): SaleCash {
  assertNonNegativeMoney(price, 'price');
  return withCommission(price, presold ? applyBp(price, SALES.presaleDownPaymentBp) : price);
}

/** Default gross annual rent yield (bp) of a unit type in a country. */
export function rentYieldBp(type: UnitType, country: CountryId = HOME_COUNTRY): number {
  return Math.round((RENT_YIELD_BP[type] * countryEffectBp(country, 'rent')) / BP_ONE);
}

/** Monthly rent from unit value and gross annual yield. */
export function monthlyRent(unitValue: Kurus, annualYieldBp: number): Kurus {
  assertNonNegativeMoney(unitValue, 'unitValue');
  assertInt(annualYieldBp, 'annualYieldBp');
  return mulDiv(unitValue, BigInt(annualYieldBp), BigInt(BP_ONE) * 12n);
}

/** Rent earned over whole game days at a monthly rate (rounded down, never overpays). */
export function rentForDays(monthly: Kurus, days: number): Kurus {
  assertNonNegativeMoney(monthly, 'monthly');
  assertInt(days, 'days');
  return (monthly * BigInt(days)) / BigInt(DAYS_PER_MONTH);
}

/** Gross annual yield in bp implied by a monthly rent and a value (0 for a zero value). */
export function impliedYieldBp(monthly: Kurus, unitValue: Kurus): number {
  assertNonNegativeMoney(monthly, 'monthly');
  assertNonNegativeMoney(unitValue, 'unitValue');
  if (unitValue === 0n) {
    return 0;
  }
  return Number(mulDiv(monthly * 12n, BigInt(BP_ONE), unitValue));
}
