/**
 * Construction phases and seeded random site events.
 *
 * Time on site is measured in two ways: work days (planned work actually done) and wall days
 * (calendar days since the start). Delays stop the work clock while the wall clock runs on.
 */
import { BP_ONE, FOUNDATION_SHARE_BP, PHASES, PHASE_SHARE_BP, SITE_EVENTS } from './economy.config';
import { applyBps, mulDiv, type Kurus } from './money';
import { randomInt, rollBp, type Rng } from './rng';
import { rollWalkOff, type Subcontractor } from './construction';
import { soilFoundationAdjustment, type SoilType, type SurveyKind } from './survey';
import { assertInt, assertNonNegativeMoney } from './validate';

export type Phase = (typeof PHASES)[number];
export type SiteEventKind =
  'rebar_jump' | 'rain' | 'rock' | 'boulder' | 'walk_off' | 'accident' | 'quake';

/** Work day (from the start) on which a phase begins. */
export function phaseStartDay(phase: Phase, plannedDays: number): number {
  assertInt(plannedDays, 'plannedDays');
  let shareBp = 0;
  for (const other of PHASES) {
    if (other === phase) {
      break;
    }
    shareBp += PHASE_SHARE_BP[other];
  }
  return Math.floor((plannedDays * shareBp) / BP_ONE);
}

/** Phase under way at a work progress in bp (10_000 and above means the last phase is done). */
export function phaseAt(progressBp: number): Phase {
  assertInt(progressBp, 'progressBp');
  let endBp = 0;
  for (const phase of PHASES) {
    endBp += PHASE_SHARE_BP[phase];
    if (progressBp < endBp) {
      return phase;
    }
  }
  return 'landscaping';
}

/** A delay on site: the work clock stops for `delayDays` from wall day `wallDay`. */
export interface SiteDelay {
  wallDay: number;
  delayDays: number;
}

/**
 * Work days done after `elapsedDays` wall days, given the delays known so far. Delays that start
 * after `elapsedDays` are ignored. Fractional days are allowed.
 */
export function workDaysDone(elapsedDays: number, delays: readonly SiteDelay[]): number {
  if (elapsedDays <= 0) {
    return 0;
  }
  let lost = 0;
  for (const delay of delays) {
    if (delay.wallDay <= elapsedDays) {
      lost += Math.min(delay.delayDays, elapsedDays - delay.wallDay);
    }
  }
  return elapsedDays - lost;
}

/** Work progress in bp (0 to 10_000) after `workDays` of `plannedDays` planned work. */
export function workProgressBp(workDays: number, plannedDays: number): number {
  assertInt(plannedDays, 'plannedDays', 1);
  return Math.min(BP_ONE, Math.max(0, Math.floor((workDays * BP_ONE) / plannedDays)));
}

/** One site event rolled at the start of a project. */
export interface SiteEvent {
  kind: SiteEventKind;
  /** Work day on which it happens. */
  workDay: number;
  /** Wall day on which it happens (work day plus all earlier delays). */
  wallDay: number;
  /** Extra cost charged when it happens. */
  extraCost: Kurus;
  /** Game days the work stops. */
  delayDays: number;
}

export interface SiteEventInput {
  /** Planned work days (without delays). */
  plannedDays: number;
  /** Building cost without amenities and soil adjustment (base for rebar and foundation). */
  buildingCost: Kurus;
  /** Total cost the project paid (base for the walk-off premium on the remaining work). */
  totalCost: Kurus;
  /** Soil the plan assumed (the survey result, or firm without a survey). */
  plannedSoil: SoilType;
  /** The plot's real soil. */
  trueSoil: SoilType;
  /** Survey done before the start, if any. */
  survey: SurveyKind | null;
  subcontractor: Subcontractor;
}

/** Uniform integer in [range[0], range[1]]. */
export function randomInRange(rng: Rng, range: readonly [number, number]): number {
  return range[0] + randomInt(rng, range[1] - range[0] + 1);
}

/** Probability (bp) of hitting rock or a boulder in the excavation. */
export function rockChanceBp(
  plannedSoil: SoilType,
  trueSoil: SoilType,
  survey: SurveyKind | null,
): number {
  if (trueSoil === 'rock') {
    return plannedSoil === 'rock' ? 0 : SITE_EVENTS.rockWhenUnplannedBp;
  }
  return survey === 'detailed' ? SITE_EVENTS.boulderSurveyedBp : SITE_EVENTS.boulderUnsurveyedBp;
}

/**
 * Rolls every site event of a project in a fixed order (rock, rain, rebar, walk-off) and returns
 * them sorted by work day, each with its wall day. Rock and boulders hit during the foundation,
 * rain during foundation or structure work, a rebar jump during the structure.
 */
export function rollSiteEvents(rng: Rng, input: SiteEventInput): SiteEvent[] {
  assertInt(input.plannedDays, 'plannedDays', 1);
  assertNonNegativeMoney(input.buildingCost, 'buildingCost');
  assertNonNegativeMoney(input.totalCost, 'totalCost');
  const days = input.plannedDays;
  const structureStart = phaseStartDay('structure', days);
  const finishingStart = phaseStartDay('finishing', days);
  const events: Omit<SiteEvent, 'wallDay'>[] = [];

  if (rollBp(rng, rockChanceBp(input.plannedSoil, input.trueSoil, input.survey))) {
    const rock = input.trueSoil === 'rock';
    events.push({
      kind: rock ? 'rock' : 'boulder',
      workDay: randomInt(rng, Math.max(1, structureStart)),
      extraCost: rock
        ? soilFoundationAdjustment(input.buildingCost, 'rock')
        : applyBps(input.buildingCost, [FOUNDATION_SHARE_BP, SITE_EVENTS.boulderCostBp]),
      delayDays: randomInRange(rng, SITE_EVENTS.rockDelayDays),
    });
  }
  if (rollBp(rng, SITE_EVENTS.rainChanceBp)) {
    events.push({
      kind: 'rain',
      workDay: randomInt(rng, Math.max(1, finishingStart)),
      extraCost: 0n,
      delayDays: randomInRange(rng, SITE_EVENTS.rainDelayDays),
    });
  }
  if (rollBp(rng, SITE_EVENTS.rebarJumpChanceBp)) {
    events.push({
      kind: 'rebar_jump',
      workDay: structureStart + randomInt(rng, Math.max(1, finishingStart - structureStart)),
      extraCost: applyBps(input.buildingCost, [
        SITE_EVENTS.rebarShareOfCostBp,
        randomInRange(rng, SITE_EVENTS.rebarJumpBp),
      ]),
      delayDays: 0,
    });
  }
  const walkOff = rollWalkOff(rng, input.subcontractor, days);
  if (walkOff.walksOff) {
    const remaining = mulDiv(input.totalCost, BigInt(days - walkOff.day), BigInt(days));
    events.push({
      kind: 'walk_off',
      workDay: walkOff.day,
      extraCost: applyBps(remaining, [SITE_EVENTS.walkOffPremiumBp]),
      delayDays: randomInRange(rng, SITE_EVENTS.walkOffDelayDays),
    });
  }

  // Stable sort keeps the roll order for events on the same work day.
  events.sort((a, b) => a.workDay - b.workDay);
  let delayed = 0;
  return events.map((event) => {
    const wallDay = event.workDay + delayed;
    delayed += event.delayDays;
    return { ...event, wallDay };
  });
}

/** Total delay days of a list of events. */
export function totalDelayDays(events: readonly { delayDays: number }[]): number {
  return events.reduce((sum, event) => sum + event.delayDays, 0);
}
