/**
 * The bank: credit score, rate and limit from packages/economy (via game-core's bankOffer), a loan
 * form with the full cost shown before signing, and the open loans with early repayment.
 */
import { useState } from 'react';
import { LOANS } from '@tycoon/economy';
import { bankOffer, loanDebt } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { loanAmountAt, loanQuote, rateText } from '../game/sales';
import { dayNumber } from '../game/projects';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

const STEPS = 100;

export function BankCard() {
  const { state, act } = useGame();
  const [position, setPosition] = useState(25);
  const [months, setMonths] = useState<number>(12);
  const offer = bankOffer(state);
  const canBorrow = offer.available >= LOANS.minPrincipal;
  const amount = loanAmountAt(offer.available, position, STEPS);
  const quote = loanQuote(amount, offer.rateBp, months);
  return (
    <article className="card bank-card" data-testid="bank">
      <h2>
        <Icon name="cash" size={16} /> {tr.bank.title}
      </h2>
      <div className="score-row">
        <div className="score" data-testid="credit-score">
          <strong>{offer.score}</strong>
          <span className="muted small">/ {LOANS.maxScore}</span>
        </div>
        <div className="score-meta">
          <span className="small">{tr.bank.score}</span>
          <div className="meter score-meter">
            <div style={{ width: `${(offer.score * 100) / LOANS.maxScore}%` }} />
          </div>
          <span className="muted small">
            {tr.bank.history(state.credit.repaidLoans, state.credit.latePayments)}
          </span>
        </div>
      </div>
      <dl className="rows">
        <div>
          <dt>{tr.bank.rate}</dt>
          <dd data-testid="loan-rate">%{rateText(offer.rateBp)}</dd>
        </div>
        <div>
          <dt>{tr.bank.limit}</dt>
          <dd>{formatMoney(offer.limit)}</dd>
        </div>
        <div>
          <dt>{tr.bank.debt}</dt>
          <dd>{formatMoney(offer.debt)}</dd>
        </div>
      </dl>
      {canBorrow ? (
        <div className="loan-form">
          <label className="offer-label" htmlFor="loan-slider">
            <span className="muted small">{tr.bank.amount}</span>
            <strong data-testid="loan-amount">{formatMoney(amount)}</strong>
          </label>
          <input
            id="loan-slider"
            type="range"
            aria-label={tr.bank.amount}
            min={0}
            max={STEPS}
            value={position}
            onChange={(e) => setPosition(Number(e.target.value))}
          />
          <div className="chips" role="radiogroup" aria-label={tr.bank.term}>
            {LOANS.termMonths.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={months === m}
                className={`chip${months === m ? ' active' : ''}`}
                onClick={() => setMonths(m)}
              >
                {tr.bank.months(m)}
              </button>
            ))}
          </div>
          <p className="muted small" data-testid="loan-quote">
            {tr.bank.interest(formatMoney(quote.interest))} · {tr.bank.fee(formatMoney(quote.fee))}{' '}
            · {tr.bank.dueTotal(formatMoney(quote.dueTotal))}
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => act({ type: 'takeLoan', principal: amount, termMonths: months })}
          >
            <Icon name="cash" size={16} /> {tr.bank.take}
          </button>
        </div>
      ) : (
        <p className="muted small">{offer.limit === 0n ? tr.bank.noCredit : tr.bank.limit}</p>
      )}
      <h3>{tr.bank.loans}</h3>
      {state.loans.length === 0 ? (
        <p className="muted small">{tr.bank.noLoans}</p>
      ) : (
        <ul className="loans">
          {state.loans.map((loan) => {
            const payoff = loanDebt(loan, state.nowMs, state.msPerGameDay);
            return (
              <li key={loan.id} data-testid={`loan-${loan.id}`}>
                <div>
                  <strong>{formatMoney(loan.principal)}</strong>
                  <span className="muted small">
                    {' '}
                    %{rateText(loan.rateBp)} · {tr.bank.due(dayNumber(state, loan.dueAtMs))}
                  </span>
                  <span className="small block">{tr.bank.payoff(formatMoney(payoff))}</span>
                </div>
                <button
                  type="button"
                  className="ghost"
                  disabled={state.cash < payoff}
                  onClick={() => act({ type: 'repayLoan', loanId: loan.id })}
                >
                  {tr.bank.repay}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
