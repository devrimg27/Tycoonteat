/**
 * Financial statements built from the books (ledger.ts) and the state: balance sheet, income
 * statement, cash flow statement and profitability per project.
 *
 * - Cash flow: straight from the books, grouped into operating, investing and financing.
 * - Income statement: a unit sale is revenue when it closes (net of VAT, the seller's title deed
 *   fee and commission) and carries its share of the project's land and building cost by net m²;
 *   land and construction spending is not an expense until then. A tender contract counts when it
 *   is completed. Facility income counts as it accrues and a tier's licence fee as an expense;
 *   building a facility is an investment, kept at cost on the balance sheet (no depreciation).
 *   Trading shows the gain realised on lots and shares sold.
 */
import { DAYS_PER_MONTH } from '@tycoon/economy';
import {
  flowOf,
  monthIndex,
  netCash,
  sumFlows,
  type CashFlow,
  type Flow,
  type Flows,
} from './ledger';
import { unitValue } from './market';
import { deliveryOf } from './stateWork';
import { netWorth } from './wealth';
import type { GameState, Id, Project, Unit } from './types';

export const PERIODS = ['this_month', 'last_month', 'last_12', 'all'] as const;
export type Period = (typeof PERIODS)[number];

/** Months of a period: first and last month number (inclusive); null bounds = open. */
function periodMonths(state: GameState, period: Period): { first: number | null; last: number } {
  const now = monthIndex(state.nowMs, state.msPerGameDay);
  switch (period) {
    case 'this_month':
      return { first: now, last: now };
    case 'last_month':
      return { first: now - 1, last: now - 1 };
    case 'last_12':
      return { first: now - 11, last: now };
    case 'all':
      return { first: null, last: now };
  }
}

/** Clock range [fromMs, toMs) of a period. */
export function periodRange(state: GameState, period: Period): { fromMs: number; toMs: number } {
  const month = DAYS_PER_MONTH * state.msPerGameDay;
  const { first, last } = periodMonths(state, period);
  return { fromMs: first === null ? 0 : Math.max(0, first * month), toMs: (last + 1) * month };
}

/** Flows booked in a period. */
export function periodFlows(state: GameState, period: Period): Flows {
  if (period === 'all') return state.ledger.total;
  const { first, last } = periodMonths(state, period);
  return sumFlows(
    state.ledger.months
      .filter((m) => (first === null || m.index >= first) && m.index <= last)
      .map((m) => m.flows),
  );
}

const OPERATING: readonly CashFlow[] = [
  'unit_sales',
  'rent',
  'contract_income',
  'facility_income',
  'waste_income',
  'waste_cost',
  'boost_bonus',
  'ad_reward',
  'gift',
  'season_reward',
  'brand_bonus',
  'research',
  'insurance',
  'insurance_payout',
  'land',
  'survey',
  'construction',
  'site_events',
  'speed_up',
  'repairs',
  'contract_cost',
  'sales_office',
  'agents',
  'managers',
  'recruiting',
  'compensation',
  'licences',
  'expansion',
  'protests',
  'fines',
  'development',
  'research',
];
const INVESTING: readonly CashFlow[] = [
  'facility_build',
  'waste_build',
  'luxury',
  'country_open',
  'market_buy',
  'market_sell',
  'stock_buy',
  'stock_sell',
  'dividends',
];
const FINANCING: readonly CashFlow[] = [
  'loan_in',
  'loan_fees',
  'loan_repay',
  'interest',
  'transfer',
];

export interface CashFlowSection {
  lines: { flow: CashFlow; amount: bigint }[];
  total: bigint;
}

export interface CashFlowStatement {
  opening: bigint;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  net: bigint;
  closing: bigint;
}

function section(flows: Flows, list: readonly CashFlow[]): CashFlowSection {
  const lines = list
    .map((flow) => ({ flow, amount: flowOf(flows, flow) }))
    .filter((l) => l.amount !== 0n);
  return { lines, total: lines.reduce((sum, l) => sum + l.amount, 0n) };
}

/** Cash flow statement of a period; closing − opening equals the net flow of the period. */
export function cashFlowStatement(state: GameState, period: Period): CashFlowStatement {
  const flows = periodFlows(state, period);
  const { last } = periodMonths(state, period);
  const later = sumFlows(state.ledger.months.filter((m) => m.index > last).map((m) => m.flows));
  const closing = state.cash - netCash(later);
  const net = netCash(flows);
  return {
    opening: closing - net,
    operating: section(flows, OPERATING),
    investing: section(flows, INVESTING),
    financing: section(flows, FINANCING),
    net,
    closing,
  };
}

const BUILD_FLOWS: readonly Flow[] = ['construction', 'site_events', 'speed_up'];
const LAND_FLOWS: readonly Flow[] = ['land', 'survey'];

function spent(flows: Flows | undefined, list: readonly Flow[]): bigint {
  return -list.reduce((sum, flow) => sum + flowOf(flows, flow), 0n);
}

/** Land and building cost of a project (what its units carry when they are sold). */
export function projectCostBasis(state: GameState, project: Project): bigint {
  return (
    spent(state.ledger.projects[project.id], BUILD_FLOWS) +
    spent(state.ledger.plots[project.plotId], LAND_FLOWS)
  );
}

/** A unit's share of its project's cost basis by net m² (the former owner's units carry none). */
export function unitCostBasis(state: GameState, unit: Unit): bigint {
  const project = state.projects[unit.projectId] as Project;
  let m2 = 0;
  for (const id of project.unitIds) {
    const u = state.units[id] as Unit;
    if (u.status !== 'landowner') m2 += u.netM2;
  }
  return (projectCostBasis(state, project) * BigInt(unit.netM2)) / BigInt(m2);
}

/** Net sale revenue of a unit: what the buyer pays the company, paid or still due. */
export function unitNetRevenue(unit: Unit): bigint {
  return (unit.sale?.payments ?? []).reduce((sum, p) => sum + p.amount, 0n);
}

export interface IncomeStatement {
  unitsSold: number;
  salesRevenue: bigint;
  costOfSales: bigint;
  rent: bigint;
  /** Income of the big investments (parks, schools, hospitals ...). */
  facilityIncome: bigint;
  /** Municipal fees and sorted materials sold. */
  wasteIncome: bigint;
  /** Boost bonuses, rewarded-ad and season cash, and the Ar-Ge and holding sale bonus. */
  premiumIncome: bigint;
  contractRevenue: bigint;
  contractCost: bigint;
  grossProfit: bigint;
  /** Selling and general expenses (negative). */
  expenses: { flow: Flow; amount: bigint }[];
  operatingProfit: bigint;
  /** Loan interest and fees (negative). */
  finance: bigint;
  dividends: bigint;
  /** Gains (or losses) realised on FX, gold and materials sold. */
  marketGains: bigint;
  stockGains: bigint;
  profitBeforeTax: bigint;
}

const EXPENSES: readonly Flow[] = [
  'waste_cost',
  'agents',
  'sales_office',
  'managers',
  'recruiting',
  'repairs',
  'compensation',
  'licences',
  'expansion',
  'protests',
  'fines',
  'development',
  'insurance',
  'insurance_payout',
];

/** Income statement of a period. */
export function incomeStatement(state: GameState, period: Period): IncomeStatement {
  const { fromMs, toMs } = periodRange(state, period);
  const flows = periodFlows(state, period);
  let unitsSold = 0;
  let salesRevenue = 0n;
  let costOfSales = 0n;
  for (const unit of Object.values(state.units)) {
    const sale = unit.sale;
    if (unit.status !== 'sold' || sale === null) continue;
    if (sale.closesAtMs < fromMs || sale.closesAtMs >= toMs) continue;
    unitsSold += 1;
    salesRevenue += unitNetRevenue(unit);
    costOfSales += unitCostBasis(state, unit);
  }
  let contractRevenue = 0n;
  let contractCost = 0n;
  for (const c of Object.values(state.contracts)) {
    if (c.status === 'completed' && c.finishAtMs >= fromMs && c.finishAtMs < toMs) {
      contractRevenue += deliveryOf(c, state.msPerGameDay).paid;
      contractCost += c.cost;
    }
  }
  const rent = flowOf(flows, 'rent');
  const facilityIncome = flowOf(flows, 'facility_income');
  const wasteIncome = flowOf(flows, 'waste_income');
  const premiumIncome =
    flowOf(flows, 'boost_bonus') +
    flowOf(flows, 'ad_reward') +
    flowOf(flows, 'gift') +
    flowOf(flows, 'season_reward') +
    flowOf(flows, 'brand_bonus');
  const grossProfit =
    salesRevenue -
    costOfSales +
    rent +
    facilityIncome +
    wasteIncome +
    premiumIncome +
    contractRevenue -
    contractCost;
  const expenses = EXPENSES.map((flow) => ({ flow, amount: flowOf(flows, flow) })).filter(
    (e) => e.amount !== 0n,
  );
  const operatingProfit = grossProfit + expenses.reduce((sum, e) => sum + e.amount, 0n);
  const finance = flowOf(flows, 'interest') + flowOf(flows, 'loan_fees');
  const dividends = flowOf(flows, 'dividends');
  const marketGains = flowOf(flows, 'market_sell') + flowOf(flows, 'market_cost_sold');
  const stockGains = flowOf(flows, 'stock_sell') + flowOf(flows, 'stock_cost_sold');
  return {
    unitsSold,
    salesRevenue,
    costOfSales,
    rent,
    facilityIncome,
    wasteIncome,
    premiumIncome,
    contractRevenue,
    contractCost,
    grossProfit,
    expenses,
    operatingProfit,
    finance,
    dividends,
    marketGains,
    stockGains,
    profitBeforeTax: operatingProfit + finance + dividends + marketGains + stockGains,
  };
}

export interface BalanceSheet {
  assets: {
    cash: bigint;
    receivables: bigint;
    land: bigint;
    construction: bigint;
    contracts: bigint;
    facilities: bigint;
    waste: bigint;
    units: bigint;
    holdings: bigint;
    shares: bigint;
    luxuries: bigint;
  };
  totalAssets: bigint;
  /** Bank loans with the interest accrued so far. */
  loans: bigint;
  equity: bigint;
}

/** Balance sheet now: assets at the values net worth uses, loans, and equity (= net worth). */
export function balanceSheet(state: GameState): BalanceSheet {
  const w = netWorth(state);
  const assets = {
    cash: w.cash,
    receivables: w.receivables,
    land: w.land,
    construction: w.construction,
    contracts: w.contracts,
    facilities: w.facilities,
    waste: w.waste,
    units: w.units,
    holdings: w.holdings,
    shares: w.shares,
    luxuries: w.luxuries,
  };
  const totalAssets = Object.values(assets).reduce((sum, v) => sum + v, 0n);
  return { assets, totalAssets, loans: w.debt, equity: totalAssets - w.debt };
}

export interface ProjectProfit {
  projectId: Id;
  /** Land, building and selling costs paid so far (positive). */
  spent: bigint;
  /** Sale payments and rent received so far. */
  received: bigint;
  /** Sale payments still due. */
  receivable: bigint;
  /** Unsold and rented units at market value (built), or the open share of the cost (building). */
  stock: bigint;
  /** received − spent. */
  cashProfit: bigint;
  /** cashProfit + receivable + stock: the profit if everything were sold at today's values. */
  projectedProfit: bigint;
}

const PROJECT_COSTS: readonly Flow[] = [
  ...BUILD_FLOWS,
  'sales_office',
  'agents',
  'repairs',
  'compensation',
];

/** Profitability of every project, newest first. */
export function projectProfits(state: GameState): ProjectProfit[] {
  return Object.values(state.projects)
    .sort((a, b) => b.startedAtMs - a.startedAtMs || b.id.localeCompare(a.id))
    .map((project) => {
      const flows = state.ledger.projects[project.id];
      const paid =
        spent(flows, PROJECT_COSTS) + spent(state.ledger.plots[project.plotId], LAND_FLOWS);
      const received = flowOf(flows, 'unit_sales') + flowOf(flows, 'rent');
      let receivable = 0n;
      let stock = 0n;
      let open = 0;
      for (const id of project.unitIds) {
        const unit = state.units[id] as Unit;
        for (const p of unit.sale?.payments ?? []) if (!p.paid) receivable += p.amount;
        if (unit.status === 'unsold' || unit.status === 'rented') {
          if (unit.built) stock += unitValue(state, unit, false);
          else open += 1;
        }
      }
      if (project.status === 'under_construction') {
        stock += (project.cost * BigInt(open)) / BigInt(project.unitIds.length);
      }
      const cashProfit = received - paid;
      return {
        projectId: project.id,
        spent: paid,
        received,
        receivable,
        stock,
        cashProfit,
        projectedProfit: cashProfit + receivable + stock,
      };
    });
}
