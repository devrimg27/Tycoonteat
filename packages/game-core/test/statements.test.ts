import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { tl } from '@tycoon/economy';
import {
  PERIODS,
  advance,
  applyTrade,
  awardContract,
  balanceSheet,
  buyPlot,
  cashFlowStatement,
  incomeStatement,
  netWorth,
  newGame,
  passTime,
  periodFlows,
  periodRange,
  projectCostBasis,
  projectProfits,
  receiveDividend,
  rentUnit,
  sellUnit,
  startProject,
  takeLoan,
  unitCostBasis,
  unitNetRevenue,
  type GameState,
  type Project,
} from '../src/index';
import { stateArb } from './arbitraries';
import { DAY, bigPlot, calm, richGame } from './helpers';

const MONTH = 30 * DAY;

/** A project of four units: three sold before completion, one rented after it. */
function story() {
  const base = richGame();
  const plot = bigPlot(base);
  let s = calm(
    startProject(buyPlot(base, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 2, '2+1': 2, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    }),
  );
  const project = Object.values(s.projects)[0]!;
  for (const id of project.unitIds.slice(0, 3)) s = sellUnit(s, id);
  s = takeLoan(s, tl(10_000_000), 12);
  s = applyTrade(s, { asset: 'gold', quantity: 10n, total: tl(50_000) });
  s = passTime(s, project.finishAtMs - s.nowMs + DAY);
  s = rentUnit(s, project.unitIds[3]!);
  s = applyTrade(s, { asset: 'gold', quantity: -4n, total: tl(30_000) });
  s = receiveDividend(s, 'MRCMT', tl(1_000));
  s = awardContract(s, {
    tenderId: 't1',
    kind: 'hospital',
    districtId: 'istanbul-kadikoy',
    m2: 4_000,
    durationDays: 20,
    bid: tl(9_000_000),
    cost: tl(7_000_000),
  });
  s = passTime(s, 400 * DAY);
  return { s, project: s.projects[project.id]! };
}

function checkCashFlow(state: GameState): void {
  const all = cashFlowStatement(state, 'all');
  expect(all.opening).toBe(state.ledger.openingCash);
  expect(all.closing).toBe(state.cash);
  for (const period of PERIODS) {
    const cf = cashFlowStatement(state, period);
    expect(cf.operating.total + cf.investing.total + cf.financing.total).toBe(cf.net);
    expect(cf.closing - cf.opening).toBe(cf.net);
  }
  expect(cashFlowStatement(state, 'this_month').closing).toBe(state.cash);
  expect(cashFlowStatement(state, 'last_month').closing).toBe(
    cashFlowStatement(state, 'this_month').opening,
  );
}

describe('periods', () => {
  it('cover this month, last month, the last twelve months and everything', () => {
    const s = { ...richGame(), nowMs: 14 * MONTH + 5 * DAY };
    expect(periodRange(s, 'this_month')).toEqual({ fromMs: 14 * MONTH, toMs: 15 * MONTH });
    expect(periodRange(s, 'last_month')).toEqual({ fromMs: 13 * MONTH, toMs: 14 * MONTH });
    expect(periodRange(s, 'last_12')).toEqual({ fromMs: 3 * MONTH, toMs: 15 * MONTH });
    expect(periodRange(s, 'all')).toEqual({ fromMs: 0, toMs: 15 * MONTH });
    expect(periodRange(richGame(), 'last_month')).toEqual({ fromMs: 0, toMs: 0 });
    expect(periodRange(richGame(), 'last_12')).toEqual({ fromMs: 0, toMs: MONTH });
    expect(periodFlows(richGame(), 'all')).toEqual({});
  });
});

describe('a new company', () => {
  it('has cash only and nothing to report', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const cf = cashFlowStatement(s, 'all');
    expect(cf).toEqual({
      opening: s.cash,
      operating: { lines: [], total: 0n },
      investing: { lines: [], total: 0n },
      financing: { lines: [], total: 0n },
      net: 0n,
      closing: s.cash,
    });
    const is = incomeStatement(s, 'all');
    expect(is.unitsSold).toBe(0);
    expect(is.profitBeforeTax).toBe(0n);
    expect(is.expenses).toEqual([]);
    const bs = balanceSheet(s);
    expect(bs.totalAssets).toBe(s.cash);
    expect(bs.equity).toBe(s.cash);
    expect(bs.loans).toBe(0n);
    expect(projectProfits(s)).toEqual([]);
  });
});

describe('statements of a company with a sold project, a loan, trading and a contract', () => {
  const { s, project } = story();

  it('the cash flow statement reconciles cash in every period', () => {
    checkCashFlow(s);
    const all = cashFlowStatement(s, 'all');
    const flows = (section: typeof all.operating) => section.lines.map((l) => l.flow);
    expect(flows(all.operating)).toEqual(
      expect.arrayContaining(['unit_sales', 'rent', 'land', 'construction', 'contract_cost']),
    );
    expect(flows(all.investing)).toEqual(['market_buy', 'market_sell', 'dividends']);
    expect(flows(all.financing)).toEqual(
      expect.arrayContaining(['loan_in', 'loan_fees', 'loan_repay', 'interest']),
    );
  });

  it('the income statement matches sales to their share of the cost', () => {
    const is = incomeStatement(s, 'all');
    const sold = project.unitIds.slice(0, 3).map((id) => s.units[id]!);
    expect(sold.every((u) => u.status === 'sold')).toBe(true);
    expect(is.unitsSold).toBe(3);
    expect(is.salesRevenue).toBe(sold.reduce((sum, u) => sum + unitNetRevenue(u), 0n));
    expect(is.costOfSales).toBe(sold.reduce((sum, u) => sum + unitCostBasis(s, u), 0n));
    // The rented unit keeps its share of the cost on the balance sheet.
    const rented = s.units[project.unitIds[3]!]!;
    const basis = projectCostBasis(s, project);
    expect(basis).toBeGreaterThan(project.cost);
    expect(basis - is.costOfSales - unitCostBasis(s, rented)).toBeGreaterThanOrEqual(0n);
    expect(basis - is.costOfSales - unitCostBasis(s, rented)).toBeLessThan(4n);
    expect(is.rent).toBe(s.ledger.total.rent);
    expect(is.rent).toBeGreaterThan(0n);
    expect(is.contractRevenue).toBe(tl(9_000_000));
    expect(is.contractCost).toBe(tl(7_000_000));
    expect(is.grossProfit).toBe(
      is.salesRevenue - is.costOfSales + is.rent + is.contractRevenue - is.contractCost,
    );
    expect(is.finance).toBeLessThan(0n);
    expect(is.dividends).toBe(tl(1_000));
    expect(is.marketGains).toBe(tl(30_000) - tl(20_000));
    expect(is.stockGains).toBe(0n);
    expect(is.profitBeforeTax).toBe(
      is.operatingProfit + is.finance + is.dividends + is.marketGains + is.stockGains,
    );
    // Sales that closed in an earlier month are not in this month.
    expect(incomeStatement(s, 'this_month').unitsSold).toBe(0);
    expect(incomeStatement(s, 'this_month').contractRevenue).toBe(0n);
  });

  it('the balance sheet balances against net worth', () => {
    const bs = balanceSheet(s);
    const w = netWorth(s);
    expect(bs.equity).toBe(w.total);
    expect(bs.totalAssets - bs.loans).toBe(w.total);
    expect(bs.assets.cash).toBe(s.cash);
    expect(bs.assets.units).toBe(w.units);
  });

  it('project profitability adds cash, receivables and stock', () => {
    const [row] = projectProfits(s);
    expect(row!.projectId).toBe(project.id);
    expect(row!.cashProfit).toBe(row!.received - row!.spent);
    expect(row!.projectedProfit).toBe(row!.cashProfit + row!.receivable + row!.stock);
    expect(row!.stock).toBeGreaterThan(0n);
    expect(row!.receivable).toBe(0n);
  });
});

describe('project profitability while building', () => {
  it('counts the open share of the cost as stock and newest projects first', () => {
    const base = richGame();
    const plots = Object.values(base.plots)
      .filter((p) => p.owner === 'market')
      .slice(0, 2);
    let s: GameState = base;
    const design = (plotId: string) => ({
      plotId,
      mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard' as const,
      subcontractor: 'standard' as const,
      amenities: [],
      targetBuyer: 'family' as const,
      saleMode: 'hold' as const,
    });
    s = startProject(buyPlot(s, plots[0]!.id), design(plots[0]!.id));
    s = advance(s, DAY);
    s = startProject(buyPlot(s, plots[1]!.id), design(plots[1]!.id));
    const [first, second] = Object.values(s.projects) as [Project, Project];
    s = sellUnit(s, second.unitIds[0]!);
    const rows = projectProfits(s);
    expect(rows.map((r) => r.projectId)).toEqual([second.id, first.id]);
    expect(rows[0]!.stock).toBe(second.cost / 2n);
    expect(rows[0]!.receivable).toBeGreaterThan(0n);
    expect(rows[1]!.stock).toBe(first.cost);
    // Same start time: the id decides.
    const tie = {
      ...s,
      projects: { ...s.projects, [first.id]: { ...first, startedAtMs: second.startedAtMs } },
    };
    expect(projectProfits(tie).map((r) => r.projectId)).toEqual(
      [first.id, second.id].sort().reverse(),
    );
  });
});

describe('property: statements reconcile for any reachable company', () => {
  it('holds after random play and time', async () => {
    await fc.assert(
      fc.property(stateArb, fc.nat(500 * DAY), (state, elapsed) => {
        const later = passTime(state, elapsed);
        checkCashFlow(later);
        const is = incomeStatement(later, 'all');
        expect(is.profitBeforeTax).toBe(
          is.operatingProfit + is.finance + is.dividends + is.marketGains + is.stockGains,
        );
        const bs = balanceSheet(later);
        expect(bs.equity).toBe(netWorth(later).total);
        for (const row of projectProfits(later)) {
          expect(row.projectedProfit).toBe(row.cashProfit + row.receivable + row.stock);
        }
      }),
      { numRuns: 40 },
    );
  });
});
