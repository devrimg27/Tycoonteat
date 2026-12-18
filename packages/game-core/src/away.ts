/**
 * What happened while the player was away, and when constructions will finish. Both are read from
 * two states the server sent (the one on screen before the app went to the background and the one
 * fetched on resume); nothing here changes the game.
 */
import { gameDay } from './clock';
import type { GameState, Id, InboxKind } from './types';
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
const PROBLEM_KINDS: ReadonlySet<InboxKind> = new Set(['complaint', 'defects_found', 'loan_late']);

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
        summary.rivalPurchases += 1;
        break;
      case 'contract_done':
        summary.contractsDone += 1;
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

/** True when the summary has anything worth a card: a game day passed or something happened. */
export function awayWorthShowing(summary: AwaySummary): boolean {
  return (
    summary.days > 0 ||
    summary.unitsSold > 0 ||
    summary.rentTotal > 0n ||
    summary.dividendTotal > 0n ||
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
