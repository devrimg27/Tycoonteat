import { useEffect, useState } from 'react';
import { formatUSD } from '@tycoon/economy';
import { officeMonthlyPayroll } from '@tycoon/economy';
import {
  bankOffer,
  monthlyIncomeRate,
  netWorth,
  totalWorth,
  pendingIncome,
  type GameState,
} from '@tycoon/game-core';
import { BankCard } from '../components/BankCard';
import { AccountPanel } from '../components/AccountPanel';
import { FinancePanel } from '../components/FinancePanel';
import { InvestmentsPanel } from '../components/InvestmentsPanel';
import { Management } from '../components/Management';
import { PoachCard } from '../components/PoachCard';
import { ResearchPanel } from '../components/ResearchPanel';
import { RiskPanel } from '../components/RiskPanel';
import { WastePanel } from '../components/WastePanel';
import { rateText, speedFactorText } from '../game/sales';
import office from '../assets/placeholder/container-office.svg';
import { Donut, type DonutPart } from '../components/Donut';
import { Icon, type IconName } from '../components/Icon';
import { useGame } from '../game/GameContext';
import { formatCount, formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';
import { formatMoney, worthUsdCents } from '../game/money';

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

/** Monthly pay of sales agents and managers. */
export function monthlyPayroll(state: GameState): bigint {
  const agents = Object.values(state.projects).reduce(
    (sum, p) => sum + (p.salesOffice === null ? 0n : officeMonthlyPayroll(p.salesOffice.agents)),
    0n,
  );
  return Object.values(state.managers).reduce((sum, m) => sum + m.monthlySalary, agents);
}

export const COMPANY_TABS = {
  overview: '#/sirketim',
  investments: '#/sirketim/yatirimlar',
  finance: '#/sirketim/finans',
  management: '#/sirketim/yonetim',
  account: '#/sirketim/hesap',
  research: '#/sirketim/arge',
  risk: '#/sirketim/sigorta',
  waste: '#/sirketim/atik',
} as const;

export type CompanyTab = keyof typeof COMPANY_TABS;

/** Şirketim tab for a location hash. */
export function companyTab(hash: string): CompanyTab {
  if (hash.startsWith(COMPANY_TABS.investments)) return 'investments';
  if (hash.startsWith(COMPANY_TABS.finance)) return 'finance';
  if (hash.startsWith(COMPANY_TABS.management)) return 'management';
  if (hash.startsWith(COMPANY_TABS.account)) return 'account';
  if (hash.startsWith(COMPANY_TABS.research)) return 'research';
  if (hash.startsWith(COMPANY_TABS.risk)) return 'risk';
  if (hash.startsWith(COMPANY_TABS.waste)) return 'waste';
  return 'overview';
}

function useCompanyTab() {
  const [tab, setTab] = useState(() => companyTab(window.location.hash));
  useEffect(() => {
    const onHash = () => setTab(companyTab(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return tab;
}

export function CompanyScreen() {
  const { state } = useGame();
  const tab = useCompanyTab();
  return (
    <section className="screen" aria-labelledby="company-title">
      <div className="screen-head">
        <img src={office} alt="" width={60} height={32} />
        <h1 id="company-title">{state.company.name}</h1>
        <p className="muted">{tr.company.title}</p>
      </div>
      <PoachCard />
      <nav className="chips tabs" aria-label={tr.company.title}>
        {(
          [
            'overview',
            'investments',
            'waste',
            'research',
            'risk',
            'finance',
            'management',
            'account',
          ] as const
        ).map((id) => (
          <a
            key={id}
            href={COMPANY_TABS[id]}
            className={`chip${tab === id ? ' active' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
          >
            {tr.management.tabs[id]}
          </a>
        ))}
      </nav>
      {tab === 'investments' ? (
        <InvestmentsPanel />
      ) : tab === 'management' ? (
        <Management />
      ) : tab === 'account' ? (
        <AccountPanel />
      ) : tab === 'research' ? (
        <ResearchPanel />
      ) : tab === 'risk' ? (
        <RiskPanel />
      ) : tab === 'waste' ? (
        <WastePanel />
      ) : tab === 'finance' ? (
        <FinancePanel />
      ) : (
        <Overview />
      )}
    </section>
  );
}

function Overview() {
  const { state } = useGame();
  const worth = netWorth(state);
  const branches = totalWorth(state) - worth.total;
  const pending = pendingIncome(state);
  const payroll = monthlyPayroll(state);
  const parts: DonutPart[] = [
    { label: tr.company.cash, value: worth.cash, color: '#2e9e6b' },
    { label: tr.company.receivables, value: worth.receivables, color: '#ffc21a' },
    { label: tr.company.land, value: worth.land, color: '#d9542b' },
    { label: tr.company.construction, value: worth.construction, color: '#7b5ea7' },
    { label: tr.company.units, value: worth.units, color: '#1f6fb2' },
    { label: tr.company.holdings, value: worth.holdings, color: '#0f8a9c' },
    { label: tr.company.shares, value: worth.shares, color: '#c2417a' },
    { label: tr.company.contracts, value: worth.contracts, color: '#8a6d3b' },
    { label: tr.company.facilities, value: worth.facilities, color: '#3f8f5a' },
    { label: tr.company.waste, value: worth.waste, color: '#7fae4a' },
    { label: tr.company.luxuries, value: worth.luxuries, color: '#e08a5b' },
    { label: tr.world.branches, value: branches, color: '#5f7f8c' },
    // Shares, contracts, facilities, the waste business, luxury goods and branches abroad only once the company has any.
  ].filter((p, i) => i < 6 || p.value > 0n);
  return (
    <div className="card-grid two">
      <article className="card">
        <h2>{tr.company.breakdown}</h2>
        <div className="donut-row">
          <div className="donut-wrap">
            <Donut parts={parts} label={tr.company.breakdown} size={150} />
            <div className="donut-center">
              <span className="muted small">{tr.company.netWorth}</span>
              <strong data-testid="company-net-worth">{formatMoney(worth.total + branches)}</strong>
              <span className="small">{formatUSD(worthUsdCents(state))}</span>
            </div>
          </div>
          <dl className="rows legend-rows">
            {parts.map((p) => (
              <div key={p.label}>
                <dt>
                  <span className="dot" style={{ background: p.color }} />
                  {p.label}
                </dt>
                <dd>{formatMoney(p.value)}</dd>
              </div>
            ))}
            <div>
              <dt>
                <span className="dot" style={{ background: '#b3261e' }} />
                {tr.company.debt}
              </dt>
              <dd className={worth.debt > 0n ? 'bad' : ''}>
                {worth.debt > 0n ? `−${formatMoney(worth.debt)}` : formatMoney(0n)}
              </dd>
            </div>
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
            <dd>{formatMoney(monthlyIncomeRate(state))}</dd>
          </div>
          <div>
            <dt>
              <Icon name="cash" size={14} /> {tr.company.pendingRent}
            </dt>
            <dd data-testid="pending-rent">{formatMoney(pending)}</dd>
          </div>
          <div>
            <dt>
              <Icon name="people" size={14} /> {tr.company.payroll}
            </dt>
            <dd>{formatMoney(payroll)}</dd>
          </div>
        </dl>
        <p className="muted small">{tr.company.autoCollect}</p>
        <h3>
          <Icon name="rich" size={14} /> {tr.reputation.title}{' '}
          <span data-testid="reputation">{formatPercentBp(state.reputationBp)}</span>
        </h3>
        <div className="meter reputation">
          <div style={{ width: `${state.reputationBp / 100}%` }} />
        </div>
        <ul className="effects small">
          <li>{tr.reputation.speed(speedFactorText(state.reputationBp))}</li>
          <li>{tr.reputation.rate(rateText(bankOffer(state).rateBp))}</li>
          <li>{tr.reputation.land}</li>
        </ul>
        <p className="muted small">{tr.reputation.hint}</p>
      </article>
      <BankCard />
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
  );
}
