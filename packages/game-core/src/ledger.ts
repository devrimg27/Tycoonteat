/**
 * The company's books: every change of cash is booked under a flow (land, construction, sales,
 * rent, payroll, loans, trading, ...) in the month it happens, in a running total, and per project
 * and plot. The financial statements (statements.ts) are built from these books and the state.
 *
 * Invariant: openingCash + the sum of every cash flow in `total` equals the company's cash.
 */
import { DAYS_PER_MONTH } from '@tycoon/economy';
import type { GameState, Id } from './types';

/** Flows that move cash, signed: positive in, negative out. */
export const CASH_FLOWS = [
  'land',
  'survey',
  'construction',
  'site_events',
  'speed_up',
  'repairs',
  'sales_office',
  'agents',
  'unit_sales',
  'rent',
  'compensation',
  'managers',
  'recruiting',
  'loan_in',
  'loan_fees',
  'loan_repay',
  'interest',
  'market_buy',
  'market_sell',
  'stock_buy',
  'stock_sell',
  'dividends',
  'contract_cost',
  'contract_income',
  'licences',
  'expansion',
  'facility_build',
  'facility_income',
  'protests',
  'fines',
  'development',
  'boost_bonus',
  'ad_reward',
  'season_reward',
  'research',
  'brand_bonus',
  'insurance',
  'insurance_payout',
  'luxury',
  'country_open',
  'transfer',
  'waste_income',
  'waste_cost',
  'waste_build',
  'gift',
] as const;

/**
 * Memo flows move no cash: the cost basis (negative) of market lots and shares sold, so the
 * realised gain of a period is proceeds + cost basis sold.
 */
export const MEMO_FLOWS = ['market_cost_sold', 'stock_cost_sold'] as const;

export type CashFlow = (typeof CASH_FLOWS)[number];
export type MemoFlow = (typeof MEMO_FLOWS)[number];
export type Flow = CashFlow | MemoFlow;
export type Flows = Partial<Record<Flow, bigint>>;

export interface LedgerMonth {
  /** Month number since the game started (30 game days each). */
  index: number;
  flows: Flows;
}

export interface Ledger {
  /** Cash when the books were opened (game start, or the upgrade of an older save). */
  openingCash: bigint;
  /** The months of the books with any flow, oldest first: at most LEDGER_MONTHS up to now. */
  months: LedgerMonth[];
  total: Flows;
  projects: Record<Id, Flows>;
  plots: Record<Id, Flows>;
}

/** Months kept in the books: this month and the twelve before it. */
export const LEDGER_MONTHS = 13;

export interface Entry {
  flow: Flow;
  amount: bigint;
  project?: Id;
  plot?: Id;
  /** When it happened, if not when it is booked (an accrual booked in the month it accrued). */
  atMs?: number;
}

const CASH = new Set<Flow>(CASH_FLOWS);

export function isCashFlow(flow: Flow): flow is CashFlow {
  return CASH.has(flow);
}

/** Empty books opened with `openingCash`. */
export function openLedger(openingCash: bigint): Ledger {
  return { openingCash, months: [], total: {}, projects: {}, plots: {} };
}

/** Month number of a clock time. */
export function monthIndex(atMs: number, msPerGameDay: number): number {
  return Math.floor(atMs / (DAYS_PER_MONTH * msPerGameDay));
}

function addTo(flows: Flows, flow: Flow, amount: bigint): void {
  flows[flow] = (flows[flow] ?? 0n) + amount;
}

/**
 * Books entries in place on a private copy of a ledger: containers are copied on the first write,
 * so many entries (every payment of a long offline window) cost little. `result()` hands the books
 * back as an ordinary immutable value.
 */
export class LedgerWriter {
  private readonly months: LedgerMonth[];
  private readonly total: Flows;
  private readonly projects: Record<Id, Flows>;
  private readonly plots: Record<Id, Flows>;
  private readonly owned = new Set<Flows>();

  constructor(
    private readonly base: Ledger,
    private readonly msPerGameDay: number,
  ) {
    this.months = [...base.months];
    this.total = { ...base.total };
    this.projects = { ...base.projects };
    this.plots = { ...base.plots };
  }

  private own(container: Record<Id, Flows>, id: Id): Flows {
    const current = container[id];
    if (current !== undefined && this.owned.has(current)) return current;
    const copy: Flows = { ...current };
    this.owned.add(copy);
    container[id] = copy;
    return copy;
  }

  /** The flows of a month, created in order if new. */
  private month(index: number): Flows {
    const months = this.months;
    let pos = months.length;
    while (pos > 0 && (months[pos - 1] as LedgerMonth).index > index) pos -= 1;
    const found = months[pos - 1];
    if (found !== undefined && found.index === index) {
      if (this.owned.has(found.flows)) return found.flows;
      const copy = { index, flows: { ...found.flows } };
      this.owned.add(copy.flows);
      months[pos - 1] = copy;
      return copy.flows;
    }
    const fresh: LedgerMonth = { index, flows: {} };
    this.owned.add(fresh.flows);
    months.splice(pos, 0, fresh);
    return fresh.flows;
  }

  /** Drops the months that are out of the books at `atMs` (see LEDGER_MONTHS). */
  trim(atMs: number): void {
    const floor = monthIndex(atMs, this.msPerGameDay) - LEDGER_MONTHS;
    while (this.months.length > 0 && (this.months[0] as LedgerMonth).index <= floor) {
      this.months.shift();
    }
  }

  /**
   * Books an entry at `atMs` (in the month of its own time, if it has one). A month already out
   * of the books at `atMs` gets nothing, only the totals do.
   */
  add(atMs: number, entry: Entry): void {
    this.trim(atMs);
    if (entry.amount === 0n) return;
    const index = monthIndex(entry.atMs ?? atMs, this.msPerGameDay);
    if (index > monthIndex(atMs, this.msPerGameDay) - LEDGER_MONTHS) {
      addTo(this.month(index), entry.flow, entry.amount);
    }
    addTo(this.total, entry.flow, entry.amount);
    if (entry.project !== undefined)
      addTo(this.own(this.projects, entry.project), entry.flow, entry.amount);
    if (entry.plot !== undefined) addTo(this.own(this.plots, entry.plot), entry.flow, entry.amount);
  }

  result(): Ledger {
    return {
      openingCash: this.base.openingCash,
      months: this.months,
      total: this.total,
      projects: this.projects,
      plots: this.plots,
    };
  }
}

/** The books at `atMs`: months out of the books dropped (the same books if none is). */
export function trimLedger(ledger: Ledger, atMs: number, msPerGameDay: number): Ledger {
  const floor = monthIndex(atMs, msPerGameDay) - LEDGER_MONTHS;
  const first = ledger.months[0];
  if (first === undefined || first.index > floor) return ledger;
  return { ...ledger, months: ledger.months.filter((m) => m.index > floor) };
}

/** Net cash of entries (memo flows excluded). */
export function cashOf(entries: readonly Entry[]): bigint {
  let sum = 0n;
  for (const e of entries) if (isCashFlow(e.flow)) sum += e.amount;
  return sum;
}

/** The state with the entries booked at the current clock and their cash applied. */
export function withEntries(state: GameState, entries: readonly Entry[]): GameState {
  const writer = new LedgerWriter(state.ledger, state.msPerGameDay);
  for (const e of entries) writer.add(state.nowMs, e);
  return { ...state, cash: state.cash + cashOf(entries), ledger: writer.result() };
}

/** Sum of flows (memo flows included) over a list of flow maps. */
export function sumFlows(list: readonly Flows[]): Flows {
  const out: Flows = {};
  for (const flows of list) {
    for (const [flow, amount] of Object.entries(flows) as [Flow, bigint][])
      addTo(out, flow, amount);
  }
  return out;
}

/** Net cash of a flow map (memo flows excluded). */
export function netCash(flows: Flows): bigint {
  let sum = 0n;
  for (const [flow, amount] of Object.entries(flows) as [Flow, bigint][]) {
    if (isCashFlow(flow)) sum += amount;
  }
  return sum;
}

/** One flow of a map (0 when absent). */
export function flowOf(flows: Flows | undefined, flow: Flow): bigint {
  return flows?.[flow] ?? 0n;
}
