import { formatTL, formatUSD } from '@tycoon/economy';
import {
  collectIncome,
  monthlyIncomeRate,
  netWorth,
  netWorthUsdCents,
  pendingIncome,
  type GameState,
} from '@tycoon/game-core';
import office from '../assets/placeholder/container-office.svg';
import { Donut, type DonutPart } from '../components/Donut';
import { Icon, type IconName } from '../components/Icon';
import { useGame } from '../game/GameContext';
import { formatCount, formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';

/** Counts of what the company owns, from the real state. */
export function assetCounts(
  state: GameState,
): { icon: IconName; label: string; value: number; color: string }[] {
  const units = Object.values(state.units);
  const count = (status: string) => units.filter((u) => u.status === status).length;
  return [
    {
      icon: 'plots',
      label: tr.company.plots,
      value: Object.values(state.plots).filter((p) => p.owner === 'player').length,
      color: '#d9542b',
    },
    {
      icon: 'crane',
      label: tr.company.projects,
      value: Object.keys(state.projects).length,
      color: '#e0a800',
    },
    {
      icon: 'floors',
      label: tr.company.buildings,
      value: Object.keys(state.buildings).length,
      color: '#7b5ea7',
    },
    { icon: 'key', label: tr.company.unitsOwned, value: count('unsold'), color: '#566170' },
    {
      icon: 'cash',
      label: tr.company.unitsSold,
      value: count('sold') + count('listed'),
      color: '#2e9e6b',
    },
    { icon: 'company', label: tr.company.unitsRented, value: count('rented'), color: '#1f6fb2' },
  ];
}

export function CompanyScreen() {
  const { state, act } = useGame();
  const worth = netWorth(state);
  const pending = pendingIncome(state);
  const parts: DonutPart[] = [
    { label: tr.company.cash, value: worth.cash, color: '#2e9e6b' },
    { label: tr.company.receivables, value: worth.receivables, color: '#ffc21a' },
    { label: tr.company.land, value: worth.land, color: '#d9542b' },
    { label: tr.company.construction, value: worth.construction, color: '#7b5ea7' },
    { label: tr.company.units, value: worth.units, color: '#1f6fb2' },
  ];
  return (
    <section className="screen" aria-labelledby="company-title">
      <div className="screen-head">
        <img src={office} alt="" width={60} height={32} />
        <h1 id="company-title">{state.company.name}</h1>
        <p className="muted">{tr.company.title}</p>
      </div>
      <div className="card-grid two">
        <article className="card">
          <h2>{tr.company.breakdown}</h2>
          <div className="donut-row">
            <div className="donut-wrap">
              <Donut parts={parts} label={tr.company.breakdown} size={150} />
              <div className="donut-center">
                <span className="muted small">{tr.company.netWorth}</span>
                <strong data-testid="company-net-worth">{formatTL(worth.total)}</strong>
                <span className="small">{formatUSD(netWorthUsdCents(state))}</span>
              </div>
            </div>
            <dl className="rows legend-rows">
              {parts.map((p) => (
                <div key={p.label}>
                  <dt>
                    <span className="dot" style={{ background: p.color }} />
                    {p.label}
                  </dt>
                  <dd>{formatTL(p.value)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </article>
        <article className="card">
          <h2>{tr.company.income}</h2>
          <dl className="rows">
            <div>
              <dt>
                <Icon name="key" size={14} /> {tr.company.rentRate}
              </dt>
              <dd>{formatTL(monthlyIncomeRate(state))}</dd>
            </div>
            <div>
              <dt>
                <Icon name="cash" size={14} /> {tr.company.pendingRent}
              </dt>
              <dd data-testid="pending-rent">{formatTL(pending)}</dd>
            </div>
            <div>
              <dt>
                <Icon name="rich" size={14} /> {tr.company.reputation}
              </dt>
              <dd>{formatPercentBp(state.reputationBp)}</dd>
            </div>
          </dl>
          <div className="meter reputation">
            <div style={{ width: `${state.reputationBp / 100}%` }} />
          </div>
          <button
            type="button"
            className="primary"
            disabled={pending === 0n}
            onClick={() => act(collectIncome)}
          >
            <Icon name="cash" size={16} /> {tr.company.collect}
          </button>
        </article>
        <article className="card">
          <h2>{tr.company.assets}</h2>
          <div className="asset-grid">
            {assetCounts(state).map((a) => (
              <div key={a.label} className="asset">
                <span className="asset-icon" style={{ background: a.color }}>
                  <Icon name={a.icon} size={16} />
                </span>
                <div>
                  <strong>{formatCount(a.value)}</strong>
                  <span>{a.label}</span>
                </div>
              </div>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
