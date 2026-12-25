/**
 * What happened while the player was away, and when constructions will finish. Both are read from
 * two states the server sent (the one on screen before the app went to the background and the one
 * fetched on resume); nothing here changes the game.
 */
import type { InvestmentKind } from '@tycoon/economy';
import { facilityIncomeDue } from './accounts';
import { gameDay } from './clock';
import { flowOf } from './ledger';
import type { Facility, GameState, Id, InboxKind } from './types';
import { netWorth } from './wealth';

/** The "sen yokken" summary: changes between two states of the same game. */
export interface AwaySummary {
  /** Whole game days that passed. */
  days: number;
  cashDelta: bigint;
  netWorthDelta: bigint;
  /** Units sold while away, and what they brought in. */
  unitsSold: number;
  salesTotal: bigint;
  /** Rent collected while away. */
  rentTotal: bigint;
  /** Dividends received while away. */
  dividendTotal: bigint;
  /** Income the big investments earned while away. */
  facilityIncome: bigint;
  /** Fees and sales of the waste business while away. */
  wasteIncome: bigint;
  /** Facilities that opened while away. */
  facilitiesOpened: number;
  /** Projects whose construction finished while away. */
  finishedProjects: Id[];
  /** Plots that rival holdings bought before the player did. */
  rivalPurchases: number;
  /** Tender contracts completed (and paid) while away. */
  contractsDone: number;
  /** Complaints and defects that surfaced while away. */
  problems: number;
  /** Site events while away (weather, price rises, inspections ...). */
  siteEvents: number;
}

/** Inbox kinds that count as a problem the player should look at. */
const PROBLEM_KINDS: ReadonlySet<InboxKind> = new Set([
  'complaint',
  'defects_found',
  'loan_late',
  'manager_poached',
  'contract_late',
  'order_delayed',
  'waste_ended',
  'waste_fine',
  'waste_complaint',
]);

/**
 * The summary of what happened between `before` and `after`. Messages count when they are dated
 * after `before`'s clock and are not in `before`'s inbox (actions the player took just before
 * leaving are not news).
 */
export function awaySummary(before: GameState, after: GameState): AwaySummary {
  const known = new Set(before.inbox.map((m) => m.id));
  const summary: AwaySummary = {
    days: Math.max(0, gameDay(after) - gameDay(before)),
    cashDelta: after.cash - before.cash,
    netWorthDelta: netWorth(after).total - netWorth(before).total,
    unitsSold: 0,
    salesTotal: 0n,
    rentTotal: 0n,
    dividendTotal: 0n,
    facilityIncome: facilityIncomeBetween(before, after),
    wasteIncome:
      flowOf(after.ledger.total, 'waste_income') - flowOf(before.ledger.total, 'waste_income'),
    facilitiesOpened: 0,
    finishedProjects: [],
    rivalPurchases: 0,
    contractsDone: 0,
    problems: 0,
    siteEvents: 0,
  };
  for (const message of after.inbox) {
    if (known.has(message.id) || message.atMs <= before.nowMs) continue;
    const amount = message.amount ?? 0n;
    switch (message.kind) {
      case 'unit_sold':
        summary.unitsSold += 1;
        summary.salesTotal += amount;
        break;
      case 'rent_collected':
        summary.rentTotal += amount;
        break;
      case 'dividend':
        summary.dividendTotal += amount;
        break;
      case 'construction_done':
        if (message.refId !== null) summary.finishedProjects.push(message.refId);
        break;
      case 'rival_bought':
      case 'auction_lost':
        summary.rivalPurchases += 1;
        break;
      case 'contract_done':
        summary.contractsDone += 1;
        break;
      case 'facility_opened':
        summary.facilitiesOpened += 1;
        break;
      case 'site_event':
        summary.siteEvents += 1;
        break;
      default:
        if (PROBLEM_KINDS.has(message.kind)) summary.problems += 1;
    }
  }
  return summary;
}

/** What a facility has earned in all up to the state's clock (collected or not). */
function earned(facility: Facility, state: GameState): bigint {
  return facility.collected + facilityIncomeDue(facility, state.nowMs, state.msPerGameDay);
}

/** Income all facilities earned between the two states' clocks. */
function facilityIncomeBetween(before: GameState, after: GameState): bigint {
  let total = 0n;
  for (const facility of Object.values(after.facilities)) {
    const old = before.facilities[facility.id];
    total += earned(facility, after) - (old === undefined ? 0n : earned(old, before));
  }
  return total;
}

/** True when the summary has anything worth a card: a game day passed or something happened. */
export function awayWorthShowing(summary: AwaySummary): boolean {
  return (
    summary.days > 0 ||
    summary.unitsSold > 0 ||
    summary.rentTotal > 0n ||
    summary.dividendTotal > 0n ||
    summary.facilityIncome > 0n ||
    summary.wasteIncome > 0n ||
    summary.facilitiesOpened > 0 ||
    summary.finishedProjects.length > 0 ||
    summary.rivalPurchases > 0 ||
    summary.contractsDone > 0 ||
    summary.problems > 0 ||
    summary.siteEvents > 0
  );
}

/** A construction that will finish: when, in real milliseconds from the state's clock. */
export interface ConstructionAlert {
  projectId: Id;
  districtId: string;
  units: number;
  inMs: number;
}

/**
 * Constructions still running, soonest first, with the time until each finishes. The game clock
 * runs at real time, so the game milliseconds left are the real milliseconds left. Finishes come
 * from the project's own finish time, which already includes every delay and overtime push.
 */
export function constructionAlerts(state: GameState): ConstructionAlert[] {
  return Object.values(state.projects)
    .filter((p) => p.status === 'under_construction' && p.finishAtMs > state.nowMs)
    .map((p) => ({
      projectId: p.id,
      districtId: p.districtId,
      units: p.unitIds.length,
      inMs: p.finishAtMs - state.nowMs,
    }))
    .sort((a, b) => a.inMs - b.inMs || a.projectId.localeCompare(b.projectId));
}

/** A facility that will open: when, in real milliseconds from the state's clock. */
export interface FacilityAlert {
  facilityId: Id;
  kind: InvestmentKind;
  inMs: number;
}

/** Facilities still being built, soonest first, with the time until each opens. */
export function facilityAlerts(state: GameState): FacilityAlert[] {
  return Object.values(state.facilities)
    .filter((f) => f.status === 'building' && f.opensAtMs > state.nowMs)
    .map((f) => ({ facilityId: f.id, kind: f.kind, inMs: f.opensAtMs - state.nowMs }))
    .sort((a, b) => a.inMs - b.inMs || a.facilityId.localeCompare(b.facilityId));
}
