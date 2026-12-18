/** View helpers for project design and construction (Projeler screen). */
import {
  BP_ONE,
  GROSS_TO_NET_BP,
  PHASES,
  UNIT_TYPES,
  buildableAreaM2,
  phaseAt,
  unitNetM2,
  workDaysDone,
  workProgressBp,
  type Phase,
  type UnitType,
} from '@tycoon/economy';
import {
  mixGrossM2,
  projectCost,
  type GameState,
  type Plot,
  type Project,
  type ProjectSiteEvent,
  type StartProjectInput,
  type UnitMix,
} from '@tycoon/game-core';

export const EMPTY_MIX: UnitMix = { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 };

/** Gross m² one more unit of a type adds (before rounding the whole mix up). */
export function grossPerUnit(type: UnitType): number {
  return (unitNetM2(type) * GROSS_TO_NET_BP) / BP_ONE;
}

/** True when one more unit of `type` still fits the plot's buildable area. */
export function canAddUnit(plot: Plot, mix: UnitMix, type: UnitType): boolean {
  return mixGrossM2({ ...mix, [type]: mix[type] + 1 }) <= buildableAreaM2(plot.spec);
}

/** Share of the buildable area a mix uses, in bp (capped at 10,000). */
export function areaUsedBp(plot: Plot, mix: UnitMix): number {
  const buildable = buildableAreaM2(plot.spec);
  if (buildable === 0) return BP_ONE;
  return Math.min(BP_ONE, Math.floor((mixGrossM2(mix) * BP_ONE) / buildable));
}

/**
 * Default design for a plot: standard 2+1 flats sold on completion, as many as both the buildable
 * area and the company's cash allow (at least one).
 */
export function defaultDesign(state: GameState, plot: Plot): StartProjectInput {
  const design = (count: number): StartProjectInput => ({
    plotId: plot.id,
    mix: { ...EMPTY_MIX, '2+1': count },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'completion',
  });
  // Cost grows with the count, so the largest affordable count is found by binary search.
  let low = 1;
  let high = Math.max(1, Math.floor(buildableAreaM2(plot.spec) / grossPerUnit('2+1')));
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (projectCost(state, design(mid)) <= state.cash) low = mid;
    else high = mid - 1;
  }
  return design(low);
}

/** Total units of a mix. */
export function mixUnits(mix: UnitMix): number {
  return UNIT_TYPES.reduce((sum, type) => sum + mix[type], 0);
}

/** Site events the player has seen so far, in time order. */
export function revealedEvents(project: Project): ProjectSiteEvent[] {
  return project.siteEvents.filter((e) => e.revealed);
}

/** Extra cost of the site events revealed so far. */
export function extraCosts(project: Project): bigint {
  return revealedEvents(project).reduce((sum, e) => sum + e.extraCost, 0n);
}

/** Work progress in bp: elapsed time minus the delays revealed so far, over the planned work. */
export function workProgress(state: GameState, project: Project): number {
  if (project.status === 'completed') return BP_ONE;
  const day = state.msPerGameDay;
  const delays = revealedEvents(project).map((e) => ({
    wallDay: (e.atMs - project.startedAtMs) / day,
    delayDays: e.delayDays,
  }));
  const elapsed = (state.nowMs - project.startedAtMs) / day;
  return workProgressBp(workDaysDone(elapsed, delays), project.durationDays);
}

/** Phase under way, or null once the building is finished. */
export function currentPhase(state: GameState, project: Project): Phase | null {
  return project.status === 'completed' ? null : phaseAt(workProgress(state, project));
}

/** Each phase with its state for the phase stepper. */
export function phaseSteps(
  state: GameState,
  project: Project,
): { phase: Phase; status: 'done' | 'active' | 'todo' }[] {
  const active = currentPhase(state, project);
  const activeIndex = active === null ? PHASES.length : PHASES.indexOf(active);
  return PHASES.map((phase, i) => ({
    phase,
    status: i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'todo',
  }));
}

/** Game day number (1-based) shown for a clock time. */
export function dayNumber(state: GameState, atMs: number): number {
  return Math.floor(atMs / state.msPerGameDay) + 1;
}

export type ProjectView =
  | { kind: 'list' }
  | { kind: 'design'; plotId: string }
  | {
      kind: 'detail';
      projectId: string;
    };

/** Sub-view of the Projeler screen for a location hash. */
export function projectView(hash: string): ProjectView {
  const parts = hash.replace(/^#\/projeler\/?/, '').split('/');
  if (parts[0] === 'tasarla' && parts[1]) return { kind: 'design', plotId: parts[1] };
  if (parts[0]) return { kind: 'detail', projectId: parts[0] };
  return { kind: 'list' };
}

export const projectHash = {
  list: '#/projeler',
  design: (plotId: string) => `#/projeler/tasarla/${plotId}`,
  detail: (projectId: string) => `#/projeler/${projectId}`,
};
