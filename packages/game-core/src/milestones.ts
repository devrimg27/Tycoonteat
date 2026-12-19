/** Milestone moments (first project, first building, first million) shown as shareable cards. */
import { MILESTONE_KINDS, reachedFirstMillion, type MilestoneKind } from '@tycoon/economy';
import { GameError } from './errors';
import { milestoneGold } from './premium';
import { START_CASH } from './game.config';
import { netWorth } from './wealth';
import type { GameState, Milestone } from './types';

/** No milestone reached yet. */
export function noMilestones(): Record<MilestoneKind, Milestone | null> {
  return { first_project: null, first_building: null, first_million: null };
}

/** Records a milestone at `atMs` unless it was already reached. */
export function withMilestone(
  milestones: Record<MilestoneKind, Milestone | null>,
  kind: MilestoneKind,
  atMs: number,
): Record<MilestoneKind, Milestone | null> {
  if (milestones[kind] !== null) {
    return milestones;
  }
  return { ...milestones, [kind]: { atMs, seen: false } };
}

/**
 * Records the first million once net worth is ₺1M above the starting capital. Net worth moves with
 * market values, so this is checked by the client on every clock tick and after every action.
 * Returns the same state when nothing changes.
 */
export function checkMilestones(state: GameState): GameState {
  if (state.milestones.first_million !== null) {
    return state;
  }
  if (!reachedFirstMillion(netWorth(state).total, START_CASH)) {
    return state;
  }
  return { ...state, milestones: withMilestone(state.milestones, 'first_million', state.nowMs) };
}

/** The earliest reached milestone whose card the player has not closed yet. */
export function unseenMilestone(state: GameState): MilestoneKind | null {
  let best: MilestoneKind | null = null;
  for (const kind of MILESTONE_KINDS) {
    const milestone = state.milestones[kind];
    if (milestone !== null && !milestone.seen) {
      const current = best === null ? null : (state.milestones[best] as Milestone);
      if (current === null || milestone.atMs < current.atMs) {
        best = kind;
      }
    }
  }
  return best;
}

/** Closes a milestone card; the first time it pays GOLD.milestoneReward gold. */
export function dismissMilestone(state: GameState, kind: MilestoneKind): GameState {
  const milestone = state.milestones[kind];
  if (milestone === null) {
    throw new GameError('NOT_FOUND', `Milestone ${kind} not reached`);
  }
  const seen = {
    ...state,
    milestones: { ...state.milestones, [kind]: { ...milestone, seen: true } },
  };
  // Closing a card the first time pays its gold.
  return milestone.seen ? seen : milestoneGold(seen);
}
