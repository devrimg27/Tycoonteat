/**
 * Taxes: title deed fee (tapu harcı), VAT (KDV), corporate tax (kurumlar vergisi).
 */
import { BP_ONE, HOME_COUNTRY, TAX } from './economy.config';
import { countryEffectBp, type CountryId } from './countryProfiles';
import { applyBp, applyBps, mulDiv, type Kurus } from './money';
import { assertInt, assertNonNegativeMoney } from './validate';

/** Title deed fee split between buyer and seller on a declared value, in a country. */
export function titleDeedFee(
  declaredValue: Kurus,
  country: CountryId = HOME_COUNTRY,
): { buyer: Kurus; seller: Kurus } {
  assertNonNegativeMoney(declaredValue, 'declaredValue');
  return {
    buyer: applyBps(declaredValue, [TAX.titleDeedBuyerBp, countryEffectBp(country, 'buyer_fee')]),
    seller: applyBps(declaredValue, [
      TAX.titleDeedSellerBp,
      countryEffectBp(country, 'seller_fee'),
    ]),
  };
}

/** VAT rate (bp) on a residential unit by its net area. */
export function residentialVatRateBp(netM2: number): number {
  assertInt(netM2, 'netM2');
  return netM2 >= TAX.vatLargeUnitThresholdM2 ? TAX.vatLargeUnitBp : TAX.vatSmallUnitBp;
}

/** VAT added on top of a net (VAT-exclusive) amount. */
export function vatOnNet(net: Kurus, rateBp: number): Kurus {
  assertNonNegativeMoney(net, 'net');
  assertInt(rateBp, 'rateBp');
  return applyBp(net, rateBp);
}

/** VAT contained in a gross (VAT-inclusive) amount: gross × rate / (1 + rate). */
export function vatFromGross(gross: Kurus, rateBp: number): Kurus {
  assertNonNegativeMoney(gross, 'gross');
  assertInt(rateBp, 'rateBp');
  return mulDiv(gross, BigInt(rateBp), BigInt(BP_ONE + rateBp));
}

/** Result of corporate tax with loss carry-forward. */
export interface CorporateTaxResult {
  /** Tax due this period. */
  tax: Kurus;
  /** Profit after offsetting carried losses (0 when there is no taxable profit). */
  taxableProfit: Kurus;
  /** Losses still available to offset future profits. */
  lossCarryForward: Kurus;
}

/**
 * Corporate tax on a period's profit. Losses are carried forward and offset future profits.
 * Tax is never negative.
 */
export function corporateTax(periodProfit: Kurus, lossCarryForward: Kurus): CorporateTaxResult {
  assertNonNegativeMoney(lossCarryForward, 'lossCarryForward');
  if (periodProfit <= 0n) {
    return { tax: 0n, taxableProfit: 0n, lossCarryForward: lossCarryForward - periodProfit };
  }
  const offset = periodProfit < lossCarryForward ? periodProfit : lossCarryForward;
  const taxableProfit = periodProfit - offset;
  return {
    tax: applyBp(taxableProfit, TAX.corporateTaxBp),
    taxableProfit,
    lossCarryForward: lossCarryForward - offset,
  };
}
