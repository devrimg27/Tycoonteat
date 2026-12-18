/**
 * Rates that run between events: rent coming in from leases and the sales agents' payroll going
 * out. Both accrue analytically from a start time in whole game days, so settling them often or
 * rarely yields exactly the same totals and offline time never has to be simulated.
 */
import { officeMonthlyPayroll, rentForDays } from '@tycoon/economy';
import type { GameState, Manager, Project, SalesOffice, Unit } from './types';

function wholeDays(fromMs: number, toMs: number, msPerGameDay: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / msPerGameDay));
}

/** Rent a unit's lease has earned up to `nowMs` and not yet moved to cash. */
export function leaseDue(unit: Unit, nowMs: number, msPerGameDay: number): bigint {
  if (unit.lease === null) {
    return 0n;
  }
  const days = wholeDays(unit.lease.startMs, nowMs, msPerGameDay);
  return rentForDays(unit.lease.monthlyRent, days) - unit.lease.collected;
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
): { office: SalesOffice; paid: bigint } {
  const paid = payrollDue(office, nowMs, msPerGameDay);
  const days = wholeDays(office.payrollSinceMs, nowMs, msPerGameDay);
  return {
    office: {
      ...office,
      payrollSinceMs: office.payrollSinceMs + days * msPerGameDay,
      payrollPaid: 0n,
    },
    paid,
  };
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
): { manager: Manager; paid: bigint } {
  const paid = salaryDue(manager, nowMs, msPerGameDay);
  const days = wholeDays(manager.payrollSinceMs, nowMs, msPerGameDay);
  return {
    manager: {
      ...manager,
      payrollSinceMs: manager.payrollSinceMs + days * msPerGameDay,
      payrollPaid: 0n,
    },
    paid,
  };
}

export interface Settlement {
  units: Record<string, Unit>;
  projects: Record<string, Project>;
  managers: Record<string, Manager>;
  rent: bigint;
  /** Sales agents' and managers' pay. */
  payroll: bigint;
}

/** Moves all accrued rent in and all accrued payroll and salaries out, as of `nowMs`. */
export function settle(
  units: Record<string, Unit>,
  projects: Record<string, Project>,
  managers: Record<string, Manager>,
  nowMs: number,
  msPerGameDay: number,
): Settlement {
  let rent = 0n;
  let payroll = 0n;
  let nextUnits = units;
  let nextProjects = projects;
  for (const unit of Object.values(units)) {
    const due = leaseDue(unit, nowMs, msPerGameDay);
    if (due > 0n && unit.lease !== null) {
      if (nextUnits === units) nextUnits = { ...units };
      rent += due;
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
      nextProjects[project.id] = {
        ...project,
        salesOffice: { ...office, payrollPaid: office.payrollPaid + due },
      };
    }
  }
  let nextManagers = managers;
  for (const manager of Object.values(managers)) {
    const due = salaryDue(manager, nowMs, msPerGameDay);
    if (due > 0n) {
      if (nextManagers === managers) nextManagers = { ...managers };
      payroll += due;
      nextManagers[manager.id] = { ...manager, payrollPaid: manager.payrollPaid + due };
    }
  }
  return { units: nextUnits, projects: nextProjects, managers: nextManagers, rent, payroll };
}

/**
 * Settles rent and payroll into cash as of the current clock. Payroll is paid even if cash goes
 * negative (wages are owed). Returns the same state when nothing is due.
 */
export function collectIncome(state: GameState): GameState {
  const result = settle(
    state.units,
    state.projects,
    state.managers,
    state.nowMs,
    state.msPerGameDay,
  );
  if (result.rent === 0n && result.payroll === 0n) {
    return state;
  }
  return {
    ...state,
    cash: state.cash + result.rent - result.payroll,
    units: result.units,
    projects: result.projects,
    managers: result.managers,
  };
}

/** Rent accrued on a unit's lease and not yet collected. */
export function accruedRent(state: GameState, unit: Unit): bigint {
  return leaseDue(unit, state.nowMs, state.msPerGameDay);
}
