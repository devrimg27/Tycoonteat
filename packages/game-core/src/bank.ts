/**
 * Bank loans. The bank scores the company (reputation, leverage, repayment history), which sets the
 * debt limit and the rate. Loans are bullet loans with simple interest: principal and interest are
 * due at maturity (an event in advance()) or on early repayment.
 */
import { crisisLoanRateBp } from './hazards';
import { withEntries } from './ledger';
import {
  LOANS,
  creditScore,
  debtLimit,
  loanInterest,
  loanRateBp,
  originationFee,
} from '@tycoon/economy';
import { daysToMs } from './clock';
import { GameError } from './errors';
import { allocateId } from './ids';
import { loanDebt, netWorth, outstandingDebt } from './wealth';
import type { GameState, InboxMessage, Loan } from './types';

export interface BankOffer {
  score: number;
  /** Annual rate for a new loan. */
  rateBp: number;
  /** Total debt the bank allows. */
  limit: bigint;
  /** What can still be borrowed now (limit − current debt, at least 0). */
  available: bigint;
  debt: bigint;
}

/** The company's credit score if it had this equity and debt. */
export function creditScoreWith(
  state: Pick<GameState, 'reputationBp' | 'credit'>,
  equity: bigint,
  debt: bigint,
): number {
  return creditScore({
    reputationBp: state.reputationBp,
    equity,
    debt,
    repaidLoans: state.credit.repaidLoans,
    latePayments: state.credit.latePayments,
  });
}

/** The company's credit score now. */
export function companyCreditScore(state: GameState): number {
  return creditScoreWith(state, netWorth(state).total, outstandingDebt(state));
}

/** What the bank offers the company now. */
export function bankOffer(state: GameState): BankOffer {
  const score = companyCreditScore(state);
  const debt = outstandingDebt(state);
  const limit = debtLimit(score, netWorth(state).total);
  return {
    score,
    rateBp: loanRateBp(score, state.country) + crisisLoanRateBp(state),
    limit,
    available: limit > debt ? limit - debt : 0n,
    debt,
  };
}

/** Principal plus the full term's interest: what the bank collects at maturity. */
export function loanDueAtMaturity(loan: Loan): bigint {
  return loan.principal + loanInterest(loan.principal, loan.rateBp, loan.termMonths * 30);
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  refId: string,
  amount: bigint,
): GameState {
  const alloc = allocateId(state, 'm');
  const inbox: InboxMessage = {
    id: alloc.id,
    atMs: state.nowMs,
    kind,
    refId,
    amount,
    read: false,
  };
  return { ...alloc.state, inbox: [...state.inbox, inbox] };
}

/** Takes a loan. The bank pays out the principal less its fee; the rate is fixed now. */
export function takeLoan(state: GameState, principal: bigint, termMonths: number): GameState {
  if (!(LOANS.termMonths as readonly number[]).includes(termMonths)) {
    throw new GameError('INVALID_INPUT', `Unknown loan term ${termMonths}`);
  }
  if (principal < LOANS.minPrincipal) {
    throw new GameError('INVALID_INPUT', 'Loan is below the bank minimum');
  }
  const offer = bankOffer(state);
  if (offer.limit === 0n) {
    throw new GameError('NOT_ENOUGH_CREDIT', 'The bank does not lend at this credit score');
  }
  if (principal > offer.available) {
    throw new GameError('LOAN_LIMIT', 'Loan exceeds the credit limit');
  }
  const alloc = allocateId(state, 'l');
  const loan: Loan = {
    id: alloc.id,
    principal,
    rateBp: offer.rateBp,
    takenAtMs: state.nowMs,
    termMonths,
    dueAtMs: state.nowMs + daysToMs(state, termMonths * 30),
  };
  const next = {
    ...withEntries(alloc.state, [
      { flow: 'loan_in', amount: principal },
      { flow: 'loan_fees', amount: -originationFee(principal) },
    ]),
    loans: [...state.loans, loan],
  };
  return message(next, 'loan_taken', loan.id, principal);
}

/** Repays a loan early: principal plus interest for the whole game days it ran. */
export function repayLoan(state: GameState, loanId: string): GameState {
  const loan = state.loans.find((l) => l.id === loanId);
  if (loan === undefined) {
    throw new GameError('NOT_FOUND', `Loan ${loanId} not found`);
  }
  const due = loanDebt(loan, state.nowMs, state.msPerGameDay);
  if (state.cash < due) {
    throw new GameError('INSUFFICIENT_CASH', 'Not enough cash to repay the loan');
  }
  const next: GameState = {
    ...withEntries(state, [
      { flow: 'loan_repay', amount: -loan.principal },
      { flow: 'interest', amount: loan.principal - due },
    ]),
    loans: state.loans.filter((l) => l.id !== loanId),
    credit: { ...state.credit, repaidLoans: state.credit.repaidLoans + 1 },
  };
  return message(next, 'loan_repaid', loanId, due);
}
