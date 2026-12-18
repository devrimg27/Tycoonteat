import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  creditScore,
  debtLimit,
  historyPoints,
  leveragePoints,
  loanInterest,
  loanRateBp,
  originationFee,
} from '../src/loans';
import { LOANS } from '../src/economy.config';
import { tl } from '../src/money';

describe('credit score parts', () => {
  it('history: base, repaid loans (capped) and late payments', () => {
    expect(historyPoints(0, 0)).toBe(150);
    expect(historyPoints(2, 0)).toBe(210);
    expect(historyPoints(50, 0)).toBe(300);
    expect(historyPoints(0, 2)).toBe(-150);
    expect(() => historyPoints(-1, 0)).toThrow(RangeError);
    expect(() => historyPoints(0, -1)).toThrow(RangeError);
  });

  it('leverage: full without debt, none at or above equity', () => {
    expect(leveragePoints(tl(1_000), 0n)).toBe(300);
    expect(leveragePoints(tl(1_000), tl(500))).toBe(150);
    expect(leveragePoints(tl(1_000), tl(1_000))).toBe(0);
    expect(leveragePoints(0n, 0n)).toBe(0);
    expect(leveragePoints(-tl(5), 0n)).toBe(0);
    expect(() => leveragePoints(tl(1), -1n)).toThrow(RangeError);
  });
});

describe('creditScore', () => {
  const fresh = {
    reputationBp: 5_000,
    equity: tl(10_000_000),
    debt: 0n,
    repaidLoans: 0,
    latePayments: 0,
  };

  it('a new company scores 650', () => {
    expect(creditScore(fresh)).toBe(200 + 300 + 150);
  });

  it('is clamped to 0..1,000 and checks reputation', () => {
    expect(creditScore({ ...fresh, reputationBp: 10_000, repaidLoans: 20 })).toBe(1_000);
    expect(creditScore({ ...fresh, reputationBp: 0, equity: 0n, latePayments: 5 })).toBe(0);
    expect(() => creditScore({ ...fresh, reputationBp: 10_001 })).toThrow(RangeError);
  });

  it('never rises with more debt', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 12n }),
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        (equity, debt, extra) => {
          const a = creditScore({ ...fresh, equity, debt });
          const b = creditScore({ ...fresh, equity, debt: debt + extra });
          expect(b).toBeLessThanOrEqual(a);
        },
      ),
    );
  });
});

describe('loan terms', () => {
  it('rate falls with the score', () => {
    expect(loanRateBp(1_000)).toBe(LOANS.baseRateBp);
    expect(loanRateBp(650)).toBe(1_800 + 700);
    expect(() => loanRateBp(1_001)).toThrow(RangeError);
  });

  it('limit grows with the score and needs equity', () => {
    expect(debtLimit(349, tl(1_000))).toBe(0n);
    expect(debtLimit(1_000, 0n)).toBe(0n);
    expect(debtLimit(350, tl(1_000))).toBe(0n);
    expect(debtLimit(1_000, tl(1_000))).toBe(tl(1_500));
    expect(debtLimit(675, tl(1_000))).toBe(tl(750));
    expect(() => debtLimit(-1, tl(1))).toThrow(RangeError);
  });

  it('simple interest on 30/360', () => {
    expect(loanInterest(tl(1_000_000), 1_800, 360)).toBe(tl(180_000));
    expect(loanInterest(tl(1_000_000), 1_800, 30)).toBe(tl(15_000));
    expect(loanInterest(tl(1_000_000), 1_800, 0)).toBe(0n);
    expect(() => loanInterest(-1n, 1, 1)).toThrow(RangeError);
    expect(() => loanInterest(1n, -1, 1)).toThrow(RangeError);
    expect(() => loanInterest(1n, 1, -1)).toThrow(RangeError);
  });

  it('interest for split spans never exceeds the whole span', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.integer({ min: 0, max: 5_000 }),
        fc.integer({ min: 0, max: 720 }),
        fc.integer({ min: 0, max: 720 }),
        (p, rate, a, b) => {
          expect(loanInterest(p, rate, a) + loanInterest(p, rate, b)).toBeLessThanOrEqual(
            loanInterest(p, rate, a + b),
          );
        },
      ),
    );
  });

  it('origination fee is 1%', () => {
    expect(originationFee(tl(1_000_000))).toBe(tl(10_000));
    expect(() => originationFee(-1n)).toThrow(RangeError);
  });
});
