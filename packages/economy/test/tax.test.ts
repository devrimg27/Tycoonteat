import { describe, expect, it } from 'vitest';
import {
  corporateTax,
  residentialVatRateBp,
  titleDeedFee,
  vatFromGross,
  vatOnNet,
} from '../src/tax';
import { tl } from '../src/money';

describe('titleDeedFee', () => {
  it('charges 2% to each side', () => {
    expect(titleDeedFee(tl(10_000_000))).toEqual({ buyer: tl(200_000), seller: tl(200_000) });
    expect(() => titleDeedFee(-1n)).toThrow(RangeError);
  });
});

describe('VAT', () => {
  it('uses the higher rate at or above 150 m² net', () => {
    expect(residentialVatRateBp(149)).toBe(1_000);
    expect(residentialVatRateBp(150)).toBe(2_000);
    expect(() => residentialVatRateBp(-1)).toThrow(RangeError);
  });
  it('adds VAT to a net amount', () => {
    expect(vatOnNet(tl(1_000), 2_000)).toBe(tl(200));
    expect(() => vatOnNet(-1n, 100)).toThrow(RangeError);
    expect(() => vatOnNet(1n, -1)).toThrow(RangeError);
  });
  it('extracts VAT from a gross amount', () => {
    expect(vatFromGross(tl(1_200), 2_000)).toBe(tl(200));
    expect(vatFromGross(tl(1_100), 1_000)).toBe(tl(100));
    expect(() => vatFromGross(-1n, 100)).toThrow(RangeError);
    expect(() => vatFromGross(1n, 0.5)).toThrow(RangeError);
  });
});

describe('corporateTax', () => {
  it('taxes profit at 25%', () => {
    expect(corporateTax(tl(1_000_000), 0n)).toEqual({
      tax: tl(250_000),
      taxableProfit: tl(1_000_000),
      lossCarryForward: 0n,
    });
  });
  it('adds a loss to the carry-forward and charges no tax', () => {
    expect(corporateTax(-tl(300), tl(100))).toEqual({
      tax: 0n,
      taxableProfit: 0n,
      lossCarryForward: tl(400),
    });
    expect(corporateTax(0n, tl(100))).toEqual({
      tax: 0n,
      taxableProfit: 0n,
      lossCarryForward: tl(100),
    });
  });
  it('offsets carried losses against profit', () => {
    expect(corporateTax(tl(1_000), tl(400))).toEqual({
      tax: tl(150),
      taxableProfit: tl(600),
      lossCarryForward: 0n,
    });
    expect(corporateTax(tl(300), tl(400))).toEqual({
      tax: 0n,
      taxableProfit: 0n,
      lossCarryForward: tl(100),
    });
  });
  it('rejects a negative carry-forward', () => {
    expect(() => corporateTax(1n, -1n)).toThrow(RangeError);
  });
});
