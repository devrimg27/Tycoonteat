/**
 * Sales office with a show flat: setup cost, agents' payroll and walk-in buyer leads.
 * Leads arrive at a steady rate and wait (up to a cap) for an agent to talk to them; the number
 * waiting at any time is computed from an anchor time in O(1), never by stepping through days.
 */
import { BP_ONE, DAYS_PER_MONTH, SALES_OFFICE } from './economy.config';
import type { Kurus } from './money';
import { fittedMonthlyDemand } from './buyers';
import { reputationDemandBp, scaledDemand } from './reputation';
import { assertInt, assertIntInRange } from './validate';

/** Setup cost of a sales office for a project with `units` units. */
export function salesOfficeCost(units: number): Kurus {
  assertInt(units, 'units');
  return SALES_OFFICE.setupFixed + SALES_OFFICE.setupPerUnit * BigInt(units);
}

/** Monthly payroll of an office with `agents` agents. */
export function officeMonthlyPayroll(agents: number): Kurus {
  assertIntInRange(agents, 'agents', 0, SALES_OFFICE.maxAgents);
  return SALES_OFFICE.agentMonthlySalary * BigInt(agents);
}

/** Walk-in buyers per game month (in bp of one buyer) for `agents` agents at a reputation. */
export function monthlyLeadsBp(agents: number, reputationBp: number): number {
  assertIntInRange(agents, 'agents', 1, SALES_OFFICE.maxAgents);
  return agents * SALES_OFFICE.leadsPerAgentPerMonth * reputationDemandBp(reputationBp);
}

/** Time between two walk-in buyers, in clock units given the length of a game day. */
export function leadIntervalMs(agents: number, reputationBp: number, msPerGameDay: number): number {
  assertInt(msPerGameDay, 'msPerGameDay', 1);
  return Math.ceil((DAYS_PER_MONTH * msPerGameDay * BP_ONE) / monthlyLeadsBp(agents, reputationBp));
}

/** Buyers waiting at `nowMs` when leads have been arriving since `anchorMs` (capped). */
export function waitingLeads(anchorMs: number, nowMs: number, intervalMs: number): number {
  assertInt(intervalMs, 'intervalMs', 1);
  if (nowMs <= anchorMs) {
    return 0;
  }
  return Math.min(SALES_OFFICE.maxWaitingLeads, Math.floor((nowMs - anchorMs) / intervalMs));
}

/**
 * New anchor after one waiting buyer is taken at `nowMs`. Buyers beyond the cap have already
 * left, so the anchor first moves up to the cap, then by one interval.
 */
export function anchorAfterLead(anchorMs: number, nowMs: number, intervalMs: number): number {
  if (waitingLeads(anchorMs, nowMs, intervalMs) === 0) {
    throw new RangeError('No buyer is waiting');
  }
  return Math.max(anchorMs, nowMs - SALES_OFFICE.maxWaitingLeads * intervalMs) + intervalMs;
}

/**
 * Anchor that keeps the buyers waiting at `nowMs` when the arrival interval changes (an agent is
 * hired or leaves): the same number keep waiting and the next one comes a full new interval later.
 */
export function reanchorLeads(
  anchorMs: number,
  nowMs: number,
  oldIntervalMs: number,
  newIntervalMs: number,
): number {
  assertInt(newIntervalMs, 'newIntervalMs', 1);
  return nowMs - waitingLeads(anchorMs, nowMs, oldIntervalMs) * newIntervalMs;
}

/** Monthly demand multiplier (bp) for a project's listings with or without an open office. */
export function officeDemandBp(open: boolean): number {
  return open ? BP_ONE + SALES_OFFICE.listingDemandBoostBp : BP_ONE;
}

/**
 * Monthly demand that sets how fast a listed unit sells: the district's demand for its type,
 * scaled by the buyer fit, the company's reputation and an open sales office.
 */
export function listingMonthlyDemand(
  monthlyDemand: number,
  fitDemandBp: number,
  reputationBp: number,
  officeOpen: boolean,
): number {
  const fitted = fittedMonthlyDemand(monthlyDemand, fitDemandBp);
  return scaledDemand(
    scaledDemand(fitted, reputationDemandBp(reputationBp)),
    officeDemandBp(officeOpen),
  );
}
