import { describe, expect, it } from 'vitest';
import {
  agreedSale,
  completionSale,
  impliedYieldBp,
  monthlyRent,
  presale,
  presaleDiscountBp,
  rentForDays,
  rentYieldBp,
} from '../src/sales';
import { SALES } from '../src/economy.config';
import { tl } from '../src/money';

describe('presaleDiscountBp', () => {
  it('starts at the base discount and grows per month, capped', () => {
    expect(presaleDiscountBp(0)).toBe(SALES.presaleBaseDiscountBp);
    expect(presaleDiscountBp(1)).toBe(600);
    expect(presaleDiscountBp(180)).toBe(1_100);
    expect(presaleDiscountBp(10_000)).toBe(SALES.presaleMaxDiscountBp);
    expect(() => presaleDiscountBp(-1)).toThrow(RangeError);
  });
});

describe('completionSale', () => {
  it('pays everything at signing minus commission', () => {
    expect(completionSale(tl(5_000_000))).toEqual({
      price: tl(5_000_000),
      cashAtSigning: tl(5_000_000),
      cashAtDelivery: 0n,
      commission: tl(100_000),
      netProceeds: tl(4_900_000),
    });
    expect(() => completionSale(-1n)).toThrow(RangeError);
  });
});

describe('presale', () => {
  it('is cheaper, with a down payment at signing and the rest at delivery', () => {
    const sale = presale(tl(5_000_000), 180);
    expect(sale.price).toBe(tl(4_450_000));
    expect(sale.cashAtSigning).toBe(tl(2_225_000));
    expect(sale.cashAtDelivery).toBe(tl(2_225_000));
    expect(sale.commission).toBe(tl(89_000));
    expect(sale.netProceeds).toBe(tl(4_361_000));
    expect(() => presale(-1n, 10)).toThrow(RangeError);
  });
});

describe('rent', () => {
  it('has a default yield per unit type', () => {
    expect(rentYieldBp('1+1')).toBeGreaterThan(rentYieldBp('luxury'));
  });
  it('computes monthly rent from value and yield', () => {
    expect(monthlyRent(tl(6_000_000), 600)).toBe(tl(30_000));
    expect(() => monthlyRent(-1n, 600)).toThrow(RangeError);
    expect(() => monthlyRent(1n, -1)).toThrow(RangeError);
  });
  it('accrues rent per day, rounding down', () => {
    expect(rentForDays(tl(30_000), 30)).toBe(tl(30_000));
    expect(rentForDays(tl(30_000), 1)).toBe(tl(1_000));
    expect(rentForDays(100n, 1)).toBe(3n);
    expect(() => rentForDays(-1n, 1)).toThrow(RangeError);
    expect(() => rentForDays(1n, -1)).toThrow(RangeError);
  });
  it('derives the implied yield', () => {
    expect(impliedYieldBp(tl(30_000), tl(6_000_000))).toBe(600);
    expect(impliedYieldBp(tl(30_000), 0n)).toBe(0);
    expect(() => impliedYieldBp(-1n, 1n)).toThrow(RangeError);
    expect(() => impliedYieldBp(1n, -1n)).toThrow(RangeError);
  });
});

describe('agreedSale', () => {
  it('takes all cash at signing for a finished unit', () => {
    expect(agreedSale(tl(1_000_000), false)).toEqual({
      price: tl(1_000_000),
      cashAtSigning: tl(1_000_000),
      cashAtDelivery: 0n,
      commission: tl(20_000),
      netProceeds: tl(980_000),
    });
  });

  it('splits a presold unit into a down payment and the rest at delivery', () => {
    const s = agreedSale(tl(1_000_000), true);
    expect(s.cashAtSigning).toBe(tl(500_000));
    expect(s.cashAtDelivery).toBe(tl(500_000));
    expect(() => agreedSale(-1n, true)).toThrow(RangeError);
  });
});
