import { formatTL, formatUSD } from '@tycoon/economy';
import {
  collectIncome,
  monthlyIncomeRate,
  netWorth,
  netWorthUsdCents,
  pendingIncome,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';

export function CompanyScreen() {
  const { state, act } = useGame();
  const worth = netWorth(state);
  const pending = pendingIncome(state);
  const rows: [string, bigint][] = [
    [tr.company.cash, worth.cash],
    [tr.company.receivables, worth.receivables],
    [tr.company.land, worth.land],
    [tr.company.construction, worth.construction],
    [tr.company.units, worth.units],
  ];
  return (
    <section className="screen" aria-labelledby="company-title">
      <div className="screen-head">
        <h1 id="company-title">{state.company.name}</h1>
        <p className="muted">{tr.company.title}</p>
      </div>
      <div className="card-grid two">
        <article className="card">
          <h2>{tr.company.breakdown}</h2>
          <dl className="rows">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{formatTL(value)}</dd>
              </div>
            ))}
            <div className="total">
              <dt>{tr.company.netWorth}</dt>
              <dd data-testid="company-net-worth">{formatTL(worth.total)}</dd>
            </div>
            <div>
              <dt>{tr.company.netWorthUsd}</dt>
              <dd>{formatUSD(netWorthUsdCents(state))}</dd>
            </div>
          </dl>
        </article>
        <article className="card">
          <h2>{tr.company.income}</h2>
          <dl className="rows">
            <div>
              <dt>{tr.company.rentRate}</dt>
              <dd>{formatTL(monthlyIncomeRate(state))}</dd>
            </div>
            <div>
              <dt>{tr.company.pendingRent}</dt>
              <dd data-testid="pending-rent">{formatTL(pending)}</dd>
            </div>
            <div>
              <dt>{tr.company.reputation}</dt>
              <dd>{formatPercentBp(state.reputationBp)}</dd>
            </div>
          </dl>
          <button
            type="button"
            className="primary"
            disabled={pending === 0n}
            onClick={() => act(collectIncome)}
          >
            {tr.company.collect}
          </button>
        </article>
      </div>
    </section>
  );
}
