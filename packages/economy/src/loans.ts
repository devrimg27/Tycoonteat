/**
 * Bank loans: a credit score from reputation, leverage and repayment history sets the debt limit
 * and the interest rate. Loans are bullet loans with simple interest on a 30/360 basis: interest
 * for any span is one multiplication, so time passing never needs to be simulated.
 */
import { BP_ONE, HOME_COUNTRY, LOANS } from './economy.config';
import { countryLoanRateBp, type CountryId } from './countryProfiles';
import { applyBp, mulDiv, type Kurus } from './money';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

export interface CreditInput {
  reputationBp: number;
  /** Net worth of the company after debt (may be negative). */
  equity: Kurus;
  /** Outstanding loan principal plus accrued interest. */
  debt: Kurus;
  repaidLoans: number;
  latePayments: number;
}

/** Score points from the repayment history. */
export function historyPoints(repaidLoans: number, latePayments: number): number {
  assertInt(repaidLoans, 'repaidLoans');
  assertInt(latePayments, 'latePayments');
  return (
    Math.min(
      LOANS.maxHistoryPoints,
      LOANS.historyBasePoints + repaidLoans * LOANS.repaidLoanPoints,
    ) -
    latePayments * LOANS.latePaymentPoints
  );
}

/** Score points from leverage: all of them without debt, none once debt reaches equity. */
export function leveragePoints(equity: Kurus, debt: Kurus): number {
  assertNonNegativeMoney(debt, 'debt');
  if (equity <= 0n || debt >= equity) {
    return 0;
  }
  return LOANS.leveragePoints - Number(mulDiv(debt, BigInt(LOANS.leveragePoints), equity));
}

/** Credit score 0..1,000 (the bank's view of the company). */
export function creditScore(input: CreditInput): number {
  assertIntInRange(input.reputationBp, 'reputationBp', 0, BP_ONE);
  const reputation = Math.floor((input.reputationBp * LOANS.reputationPoints) / BP_ONE);
  const score =
    reputation +
    leveragePoints(input.equity, input.debt) +
    historyPoints(input.repaidLoans, input.latePayments);
  return Math.min(LOANS.maxScore, Math.max(0, score));
}

/** Annual interest rate (bp) a country's bank offers at a credit score. */
export function loanRateBp(score: number, country: CountryId = HOME_COUNTRY): number {
  assertIntInRange(score, 'score', 0, LOANS.maxScore);
  return (
    LOANS.baseRateBp +
    (LOANS.maxScore - score) * LOANS.spreadBpPerPoint +
    countryLoanRateBp(country)
  );
}

/** Total debt the bank allows at a score: 0 under the minimum score or without equity. */
export function debtLimit(score: number, equity: Kurus): Kurus {
  assertIntInRange(score, 'score', 0, LOANS.maxScore);
  if (score < LOANS.minScore || equity <= 0n) {
    return 0n;
  }
  const shareBp = Math.floor(
    (LOANS.maxDebtToEquityBp * (score - LOANS.minScore)) / (LOANS.maxScore - LOANS.minScore),
  );
  return applyBp(equity, shareBp);
}

/** Simple interest on `principal` for `days` game days at an annual rate (30/360, rounded down). */
export function loanInterest(principal: Kurus, rateBp: number, days: number): Kurus {
  assertNonNegativeMoney(principal, 'principal');
  assertInt(rateBp, 'rateBp');
  assertInt(days, 'days');
  return (principal * BigInt(rateBp) * BigInt(days)) / BigInt(BP_ONE * LOANS.daysPerYear);
}

/** One-off bank fee taken from the principal when the loan is paid out. */
export function originationFee(principal: Kurus): Kurus {
  assertNonNegativeMoney(principal, 'principal');
  return applyBp(principal, LOANS.originationFeeBp);
}
