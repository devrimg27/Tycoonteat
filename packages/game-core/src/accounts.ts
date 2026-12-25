/**
 * Rates that run between events: rent coming in from leases and the sales agents' payroll going
 * out. Both accrue analytically from a start time in whole game days, so settling them often or
 * rarely yields exactly the same totals and offline time never has to be simulated.
 */
import { DAYS_PER_MONTH, officeMonthlyPayroll, rentForDays } from '@tycoon/economy';
import { dayNumber, settleCentre } from './wasteCentre';
import { LEDGER_MONTHS, cashOf, monthIndex, withEntries, type Entry, type Flow } from './ledger';
import { patronOnIncome } from './premium';
import type {
  Facility,
  GameState,
  Lease,
  Manager,
  Premium,
  Project,
  SalesOffice,
  Unit,
} from './types';

function wholeDays(fromMs: number, toMs: number, msPerGameDay: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / msPerGameDay));
}

/** An accrual at a monthly rate from `sinceMs`, of which `settled` has already been booked. */
export interface Accrual {
  monthly: bigint;
  sinceMs: number;
  settled: bigint;
}

/**
 * Book entries for what an accrual earned (or cost) since it was last settled, up to `nowMs`, one
 * per month it accrued in, so the books do not depend on how often it is settled. Months already
 * out of the books (see LEDGER_MONTHS) are booked as one entry: at most 14 entries, O(1).
 */
export function accrualEntries(
  accrual: Accrual,
  nowMs: number,
  msPerGameDay: number,
  flow: Flow,
  sign: 1n | -1n,
  project?: string,
): Entry[] {
  const earned = (atMs: number) =>
    rentForDays(accrual.monthly, wholeDays(accrual.sinceMs, atMs, msPerGameDay));
  const monthMs = DAYS_PER_MONTH * msPerGameDay;
  const now = monthIndex(nowMs, msPerGameDay);
  const oldest = now - LEDGER_MONTHS + 1;
  const out: Entry[] = [];
  let upper = earned(nowMs);
  // Month 0 starts at time 0, before any accrual, so the walk always ends there at the latest.
  for (let k = now; upper > accrual.settled; k -= 1) {
    const old = k < oldest;
    const lower = old ? accrual.settled : bigMax(accrual.settled, earned(k * monthMs));
    if (upper > lower) {
      const entry: Entry = { flow, amount: sign * (upper - lower), atMs: k * monthMs };
      if (project !== undefined) entry.project = project;
      out.push(entry);
    }
    upper = lower;
  }
  return out.reverse();
}

function bigMax(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

/** Rent a unit's lease has earned up to `nowMs` and not yet moved to cash. */
export function leaseDue(unit: Unit, nowMs: number, msPerGameDay: number): bigint {
  if (unit.lease === null) {
    return 0n;
  }
  const days = wholeDays(unit.lease.startMs, nowMs, msPerGameDay);
  return rentForDays(unit.lease.monthlyRent, days) - unit.lease.collected;
}

/**
 * Income a facility has earned up to `nowMs` and not yet moved to cash (0 unless it is open: a
 * halt or a seal moved its `opensAtMs` later by its length).
 */
export function facilityIncomeDue(facility: Facility, nowMs: number, msPerGameDay: number): bigint {
  if (facility.status !== 'open') return 0n;
  const days = wholeDays(facility.opensAtMs, nowMs, msPerGameDay);
  return rentForDays(facility.monthlyIncome, days) - facility.collected;
}

/** Payroll an office owes its agents up to `nowMs` and has not yet paid. */
export function payrollDue(office: SalesOffice, nowMs: number, msPerGameDay: number): bigint {
  const days = wholeDays(office.payrollSinceMs, nowMs, msPerGameDay);
  return rentForDays(officeMonthlyPayroll(office.agents), days) - office.payrollPaid;
}

/**
 * Pays an office's payroll up to `nowMs` and restarts the accrual at the last whole day, so a new
 * agent count applies from there on without losing the part of a day already worked.
 */
export function restartPayroll(
  office: SalesOffice,
  nowMs: number,
  msPerGameDay: number,
  projectId: string,
): { office: SalesOffice; paid: bigint; entries: Entry[] } {
  const paid = payrollDue(office, nowMs, msPerGameDay);
  const days = wholeDays(office.payrollSinceMs, nowMs, msPerGameDay);
  return {
    office: {
      ...office,
      payrollSinceMs: office.payrollSinceMs + days * msPerGameDay,
      payrollPaid: 0n,
    },
    paid,
    entries: payrollEntries(office, nowMs, msPerGameDay, projectId),
  };
}

/** Book entries of an office's payroll due up to `nowMs`. */
function payrollEntries(
  office: SalesOffice,
  nowMs: number,
  msPerGameDay: number,
  projectId: string,
): Entry[] {
  const accrual = {
    monthly: officeMonthlyPayroll(office.agents),
    sinceMs: office.payrollSinceMs,
    settled: office.payrollPaid,
  };
  return accrualEntries(accrual, nowMs, msPerGameDay, 'agents', -1n, projectId);
}

/** Book entries of a manager's salary due up to `nowMs`. */
function salaryEntries(manager: Manager, nowMs: number, msPerGameDay: number): Entry[] {
  const accrual = {
    monthly: manager.monthlySalary,
    sinceMs: manager.payrollSinceMs,
    settled: manager.payrollPaid,
  };
  return accrualEntries(accrual, nowMs, msPerGameDay, 'managers', -1n);
}

/** Salary a manager is owed up to `nowMs` and has not been paid yet. */
export function salaryDue(manager: Manager, nowMs: number, msPerGameDay: number): bigint {
  const days = wholeDays(manager.payrollSinceMs, nowMs, msPerGameDay);
  return rentForDays(manager.monthlySalary, days) - manager.payrollPaid;
}

/**
 * Pays a manager's salary up to `nowMs` and restarts the accrual at the last whole day, so a new
 * salary applies from there on.
 */
export function restartSalary(
  manager: Manager,
  nowMs: number,
  msPerGameDay: number,
): { manager: Manager; paid: bigint; entries: Entry[] } {
  const paid = salaryDue(manager, nowMs, msPerGameDay);
  const days = wholeDays(manager.payrollSinceMs, nowMs, msPerGameDay);
  return {
    manager: {
      ...manager,
      payrollSinceMs: manager.payrollSinceMs + days * msPerGameDay,
      payrollPaid: 0n,
    },
    paid,
    entries: salaryEntries(manager, nowMs, msPerGameDay),
  };
}

/** The waste business settled up to `nowMs`; the same object when no day has passed. */
export function settleWaste(
  accounts: Pick<GameState, 'waste' | 'seed'>,
  nowMs: number,
  msPerGameDay: number,
): { waste: GameState['waste']; entries: Entry[] } {
  const { waste, seed } = accounts;
  if (waste.centre === null) return { waste, entries: [] };
  const day = dayNumber(nowMs, msPerGameDay);
  const { centre, entries } = settleCentre(waste.centre, seed, day, msPerGameDay);
  return { waste: centre === waste.centre ? waste : { ...waste, centre }, entries };
}

/** What settle() works on: the state's income sources and payrolls. */
export type Accounts = Pick<
  GameState,
  'units' | 'projects' | 'managers' | 'facilities' | 'premium' | 'waste' | 'seed'
>;

export interface Settlement {
  units: Record<string, Unit>;
  projects: Record<string, Project>;
  managers: Record<string, Manager>;
  facilities: Record<string, Facility>;
  premium: Premium;
  waste: GameState['waste'];
  /** Net of the waste business: fees and sales less its running costs. */
  wasteNet: bigint;
  /** Rent and facility income. */
  rent: bigint;
  /** Patron bonus on that income (0 when Patron did not run). */
  bonus: bigint;
  /** Sales agents' and managers' pay. */
  payroll: bigint;
  /** The same money for the books, by month: rent and agents' pay per project, managers' pay. */
  entries: Entry[];
}

/**
 * Settles the waste business, moves all accrued rent and facility income in (with the Patron bonus on it, see premium.ts) and
 * all accrued payroll and salaries out, as of `nowMs`.
 */
export function settle(accounts: Accounts, nowMs: number, msPerGameDay: number): Settlement {
  const { units, projects, managers, facilities } = accounts;
  let rent = 0n;
  let payroll = 0n;
  const entries: Entry[] = [];
  let nextUnits = units;
  let nextProjects = projects;
  for (const unit of Object.values(units)) {
    const due = leaseDue(unit, nowMs, msPerGameDay);
    if (due > 0n && unit.lease !== null) {
      if (nextUnits === units) nextUnits = { ...units };
      rent += due;
      const lease = {
        monthly: unit.lease.monthlyRent,
        sinceMs: unit.lease.startMs,
        settled: unit.lease.collected,
      };
      entries.push(...accrualEntries(lease, nowMs, msPerGameDay, 'rent', 1n, unit.projectId));
      nextUnits[unit.id] = {
        ...unit,
        lease: { ...unit.lease, collected: unit.lease.collected + due },
      };
    }
  }
  for (const project of Object.values(projects)) {
    const office = project.salesOffice;
    if (office === null) continue;
    const due = payrollDue(office, nowMs, msPerGameDay);
    if (due > 0n) {
      if (nextProjects === projects) nextProjects = { ...projects };
      payroll += due;
      entries.push(...payrollEntries(office, nowMs, msPerGameDay, project.id));
      nextProjects[project.id] = {
        ...project,
        salesOffice: { ...office, payrollPaid: office.payrollPaid + due },
      };
    }
  }
  let nextManagers = managers;
  let salaries = 0n;
  for (const manager of Object.values(managers)) {
    const due = salaryDue(manager, nowMs, msPerGameDay);
    if (due > 0n) {
      if (nextManagers === managers) nextManagers = { ...managers };
      salaries += due;
      entries.push(...salaryEntries(manager, nowMs, msPerGameDay));
      nextManagers[manager.id] = { ...manager, payrollPaid: manager.payrollPaid + due };
    }
  }
  payroll += salaries;
  let nextFacilities = facilities;
  for (const facility of Object.values(facilities)) {
    const due = facilityIncomeDue(facility, nowMs, msPerGameDay);
    if (due > 0n) {
      if (nextFacilities === facilities) nextFacilities = { ...facilities };
      rent += due;
      const accrual = {
        monthly: facility.monthlyIncome,
        sinceMs: facility.opensAtMs,
        settled: facility.collected,
      };
      entries.push(
        ...accrualEntries(accrual, nowMs, msPerGameDay, 'facility_income', 1n, facility.id),
      );
      nextFacilities[facility.id] = { ...facility, collected: facility.collected + due };
    }
  }
  const { waste, entries: wasteEntries } = settleWaste(accounts, nowMs, msPerGameDay);
  entries.push(...wasteEntries);
  const patron = patronOnIncome(accounts.premium, rent, nowMs);
  if (patron.bonus > 0n) entries.push({ flow: 'boost_bonus', amount: patron.bonus });
  return {
    units: nextUnits,
    projects: nextProjects,
    managers: nextManagers,
    facilities: nextFacilities,
    premium: patron.premium,
    waste,
    wasteNet: cashOf(wasteEntries),
    rent,
    bonus: patron.bonus,
    payroll,
    entries,
  };
}

/**
 * Rent of leases that end at `nowMs`, settled up to it with any Patron bonus. Leases that are
 * alike (same start, rent, collected share and project) are booked once and counted, so ending
 * many tenancies at once costs one booking per kind of lease.
 */
export function settleLeases(
  units: readonly Unit[],
  premium: Premium,
  nowMs: number,
  msPerGameDay: number,
): { rent: bigint; premium: Premium; entries: Entry[] } {
  const groups = new Map<string, { unit: Unit; lease: Lease; count: bigint }>();
  for (const unit of units) {
    const lease = unit.lease;
    if (lease === null) continue;
    const key = `${lease.startMs}|${lease.monthlyRent}|${lease.collected}|${unit.projectId}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { unit, lease, count: 1n });
    else group.count += 1n;
  }
  let rent = 0n;
  const entries: Entry[] = [];
  for (const { unit, lease, count } of groups.values()) {
    const due = leaseDue(unit, nowMs, msPerGameDay);
    if (due <= 0n) continue;
    rent += due * count;
    const accrual = {
      monthly: lease.monthlyRent,
      sinceMs: lease.startMs,
      settled: lease.collected,
    };
    for (const e of accrualEntries(accrual, nowMs, msPerGameDay, 'rent', 1n, unit.projectId)) {
      entries.push({ ...e, amount: e.amount * count });
    }
  }
  const patron = patronOnIncome(premium, rent, nowMs);
  if (patron.bonus > 0n) entries.push({ flow: 'boost_bonus', amount: patron.bonus });
  return { rent, premium: patron.premium, entries };
}

/**
 * Settles rent, facility income and payroll into cash as of the current clock. Payroll is paid
 * even if cash goes negative (wages are owed). Returns the same state when nothing is due.
 */
export function collectIncome(state: GameState): GameState {
  const result = settle(state, state.nowMs, state.msPerGameDay);
  if (result.rent === 0n && result.payroll === 0n && result.waste === state.waste) {
    return state;
  }
  return {
    ...withEntries(state, result.entries),
    units: result.units,
    projects: result.projects,
    managers: result.managers,
    facilities: result.facilities,
    premium: result.premium,
    waste: result.waste,
  };
}

/** Rent accrued on a unit's lease and not yet collected. */
export function accruedRent(state: GameState, unit: Unit): bigint {
  return leaseDue(unit, state.nowMs, state.msPerGameDay);
}
