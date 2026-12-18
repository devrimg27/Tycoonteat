/** Read-only queries over the game state. */
import { accruedRent, payrollDue } from './accounts';
import type { GameState, InboxMessage } from './types';

/** Rent accrued on all leases and not yet collected. */
export function pendingIncome(state: GameState): bigint {
  let total = 0n;
  for (const unit of Object.values(state.units)) {
    total += accruedRent(state, unit);
  }
  return total;
}

/** Payroll accrued at all sales offices and not yet paid. */
export function pendingPayroll(state: GameState): bigint {
  let total = 0n;
  for (const project of Object.values(state.projects)) {
    if (project.salesOffice !== null) {
      total += payrollDue(project.salesOffice, state.nowMs, state.msPerGameDay);
    }
  }
  return total;
}

/** Rent income rate of all leases per game month. */
export function monthlyIncomeRate(state: GameState): bigint {
  let total = 0n;
  for (const unit of Object.values(state.units)) {
    if (unit.lease !== null) {
      total += unit.lease.monthlyRent;
    }
  }
  return total;
}

/** Unread inbox messages, oldest first. */
export function unreadMessages(state: GameState): InboxMessage[] {
  return state.inbox.filter((m) => !m.read);
}

/** Cash still to be received from closed or pending sales. */
export function receivables(state: GameState): bigint {
  let total = 0n;
  for (const unit of Object.values(state.units)) {
    for (const payment of unit.sale?.payments ?? []) {
      if (!payment.paid) {
        total += payment.amount;
      }
    }
  }
  return total;
}
