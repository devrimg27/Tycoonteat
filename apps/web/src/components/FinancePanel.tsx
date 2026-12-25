/**
 * Şirketim → Finans: the company's statements, built by game-core from its books. Balance sheet
 * now; income statement and cash flow for a chosen period; profitability of every project.
 */
import { useState } from 'react';
import {
  PERIODS,
  balanceSheet,
  cashFlowStatement,
  idNumber,
  incomeStatement,
  projectProfits,
  type CashFlowSection,
  type Period,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { projectHash } from '../game/projects';
import { tr } from '../i18n/tr';
import { formatMoney } from '../game/money';

function signed(value: bigint): string {
  return value < 0n ? `−${formatMoney(-value)}` : formatMoney(value);
}

function tone(value: bigint): string {
  return value > 0n ? 'good' : value < 0n ? 'bad' : '';
}

function Line({
  label,
  value,
  strong = false,
  testId,
}: {
  label: string;
  value: bigint;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div className={strong ? 'total' : undefined}>
      <dt>{label}</dt>
      <dd className={strong ? tone(value) : undefined} data-testid={testId}>
        {signed(value)}
      </dd>
    </div>
  );
}

function BalanceSheetCard() {
  const { state } = useGame();
  const sheet = balanceSheet(state);
  const assets = [
    [tr.company.cash, sheet.assets.cash],
    [tr.company.receivables, sheet.assets.receivables],
    [tr.company.land, sheet.assets.land],
    [tr.company.construction, sheet.assets.construction],
    [tr.company.contracts, sheet.assets.contracts],
    [tr.company.units, sheet.assets.units],
    [tr.company.holdings, sheet.assets.holdings],
    [tr.company.shares, sheet.assets.shares],
    [tr.company.facilities, sheet.assets.facilities],
    [tr.company.waste, sheet.assets.waste],
    [tr.company.luxuries, sheet.assets.luxuries],
  ] as const;
  return (
    <article className="card" data-testid="balance-sheet">
      <h2>{tr.finance.balance}</h2>
      <dl className="rows statement">
        {assets
          .filter(([, v]) => v !== 0n)
          .map(([label, value]) => (
            <Line key={label} label={label} value={value} />
          ))}
        <Line label={tr.finance.totalAssets} value={sheet.totalAssets} strong />
        <Line label={tr.finance.loans} value={-sheet.loans} />
        <Line label={tr.finance.equity} value={sheet.equity} strong testId="balance-equity" />
      </dl>
    </article>
  );
}

function IncomeCard({ period }: { period: Period }) {
  const { state } = useGame();
  const s = incomeStatement(state, period);
  return (
    <article className="card" data-testid="income-statement">
      <div className="card-title">
        <h2>{tr.finance.income}</h2>
        <span className="muted small">{tr.finance.unitsSold(s.unitsSold)}</span>
      </div>
      <dl className="rows statement">
        <Line label={tr.finance.salesRevenue} value={s.salesRevenue} />
        <Line label={tr.finance.costOfSales} value={-s.costOfSales} />
        {s.rent !== 0n && <Line label={tr.finance.rent} value={s.rent} />}
        {s.facilityIncome !== 0n && (
          <Line label={tr.finance.facilityIncome} value={s.facilityIncome} />
        )}
        {s.wasteIncome !== 0n && <Line label={tr.finance.wasteIncome} value={s.wasteIncome} />}
        {s.premiumIncome !== 0n && (
          <Line label={tr.finance.premiumIncome} value={s.premiumIncome} />
        )}
        {s.contractRevenue !== 0n && (
          <>
            <Line label={tr.finance.contractRevenue} value={s.contractRevenue} />
            <Line label={tr.finance.contractCost} value={-s.contractCost} />
          </>
        )}
        <Line label={tr.finance.grossProfit} value={s.grossProfit} strong />
        {s.expenses.map((e) => (
          <Line
            key={e.flow}
            label={(tr.finance.expenses as Record<string, string>)[e.flow] ?? e.flow}
            value={e.amount}
          />
        ))}
        <Line label={tr.finance.operatingProfit} value={s.operatingProfit} strong />
        {s.finance !== 0n && <Line label={tr.finance.finance} value={s.finance} />}
        {s.dividends !== 0n && <Line label={tr.finance.dividends} value={s.dividends} />}
        {s.marketGains !== 0n && <Line label={tr.finance.marketGains} value={s.marketGains} />}
        {s.stockGains !== 0n && <Line label={tr.finance.stockGains} value={s.stockGains} />}
        <Line
          label={tr.finance.profitBeforeTax}
          value={s.profitBeforeTax}
          strong
          testId="income-profit"
        />
      </dl>
      <p className="muted small">{tr.finance.taxNote}</p>
    </article>
  );
}

function Section({ title, section }: { title: string; section: CashFlowSection }) {
  return (
    <>
      <div className="section-head">
        <dt>{title}</dt>
        <dd className={tone(section.total)}>{signed(section.total)}</dd>
      </div>
      {section.lines.map((l) => (
        <div key={l.flow} className="sub">
          <dt>{tr.finance.flows[l.flow]}</dt>
          <dd>{signed(l.amount)}</dd>
        </div>
      ))}
    </>
  );
}

function CashFlowCard({ period }: { period: Period }) {
  const { state } = useGame();
  const s = cashFlowStatement(state, period);
  return (
    <article className="card" data-testid="cash-flow">
      <h2>{tr.finance.cashFlow}</h2>
      <dl className="rows statement">
        <Line label={tr.finance.opening} value={s.opening} />
        <Section title={tr.finance.operating} section={s.operating} />
        <Section title={tr.finance.investing} section={s.investing} />
        <Section title={tr.finance.financing} section={s.financing} />
        <Line label={tr.finance.net} value={s.net} strong />
        <Line label={tr.finance.closing} value={s.closing} strong testId="cash-closing" />
      </dl>
    </article>
  );
}

function ProjectsCard() {
  const { state } = useGame();
  const rows = projectProfits(state);
  return (
    <article className="card" data-testid="project-profits">
      <h2>{tr.finance.projects}</h2>
      {rows.length === 0 ? (
        <p className="muted small">{tr.finance.noProjects}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{tr.finance.project}</th>
                <th className="num">{tr.finance.spent}</th>
                <th className="num">{tr.finance.received}</th>
                <th className="num">{tr.finance.receivable}</th>
                <th className="num">{tr.finance.stock}</th>
                <th className="num">{tr.finance.cashProfit}</th>
                <th className="num">{tr.finance.projectedProfit}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const project = state.projects[p.projectId];
                const district = state.districts[project?.districtId ?? '']?.name ?? '';
                return (
                  <tr key={p.projectId}>
                    <td>
                      <a href={projectHash.detail(p.projectId)}>
                        {tr.finance.projectName(district, idNumber(p.projectId))}
                      </a>
                    </td>
                    <td className="num">{formatMoney(p.spent)}</td>
                    <td className="num">{formatMoney(p.received)}</td>
                    <td className="num">{formatMoney(p.receivable)}</td>
                    <td className="num">{formatMoney(p.stock)}</td>
                    <td className={`num ${tone(p.cashProfit)}`}>{signed(p.cashProfit)}</td>
                    <td className={`num ${tone(p.projectedProfit)}`}>
                      {signed(p.projectedProfit)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

export function FinancePanel() {
  const [period, setPeriod] = useState<Period>('this_month');
  return (
    <>
      <div className="chips" role="radiogroup" aria-label={tr.finance.period}>
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={period === p}
            className={`chip${period === p ? ' active' : ''}`}
            onClick={() => setPeriod(p)}
          >
            {tr.finance.periods[p]}
          </button>
        ))}
      </div>
      <div className="card-grid three">
        <IncomeCard period={period} />
        <CashFlowCard period={period} />
        <BalanceSheetCard />
      </div>
      <ProjectsCard />
    </>
  );
}
