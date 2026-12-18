/**
 * Overtime on a site: pay extra and the rest of the construction (its finish and every site event
 * still ahead) moves closer by a fixed share. Payments already agreed with presale buyers keep
 * their contracted handover date.
 */
import { withEntries } from './ledger';
import { SPEED_UP, compressedAtMs, speedUpCost } from '@tycoon/economy';
import { GameError, mustFind } from './errors';
import { expectedFinishAtMs, workProgressBpAt } from './market';
import type { GameState, Project } from './types';

/** Overtime cost of speeding up a project now; throws when it cannot be sped up. */
export function speedUpQuote(state: GameState, project: Project): bigint {
  if (project.status !== 'under_construction' || project.finishAtMs <= state.nowMs) {
    throw new GameError('NOT_UNDER_CONSTRUCTION', `Project ${project.id} is not being built`);
  }
  if (project.speedUps >= SPEED_UP.maxPerProject) {
    throw new GameError('SPEED_UP_LIMIT', `Project ${project.id} cannot be sped up again`);
  }
  return speedUpCost(
    project.cost,
    project.finishAtMs - state.nowMs,
    project.finishAtMs - project.startedAtMs,
  );
}

/** True when the project can be sped up now (whatever the cash). */
export function canSpeedUp(state: GameState, project: Project): boolean {
  return (
    project.status === 'under_construction' &&
    project.finishAtMs > state.nowMs &&
    project.speedUps < SPEED_UP.maxPerProject
  );
}

/** Pays overtime on a project: its finish and its future site events move closer. */
export function speedUpProject(state: GameState, projectId: string): GameState {
  const project = mustFind(state.projects, projectId, 'Project');
  const cost = speedUpQuote(state, project);
  if (state.cash < cost) {
    throw new GameError('INSUFFICIENT_CASH', 'Not enough cash for overtime');
  }
  const now = state.nowMs;
  const expected = expectedFinishAtMs(project, state.msPerGameDay);
  const sped: Project = {
    ...project,
    speedUps: project.speedUps + 1,
    pace: {
      atMs: now,
      progressBp: workProgressBpAt(project, now, state.msPerGameDay),
      shiftMs: (project.pace?.shiftMs ?? 0) + expected - compressedAtMs(now, expected),
    },
    finishAtMs: compressedAtMs(now, project.finishAtMs),
    siteEvents: project.siteEvents.map((e) =>
      e.revealed ? e : { ...e, atMs: compressedAtMs(now, e.atMs) },
    ),
  };
  return {
    ...withEntries(state, [{ flow: 'speed_up', amount: -cost, project: projectId }]),
    projects: { ...state.projects, [projectId]: sped },
  };
}

/**
 * Speeds up every project that can be sped up, earliest finish first, as long as the cash lasts.
 * Returns the state and how many projects were sped up.
 */
export function speedUpAll(state: GameState): { state: GameState; count: number } {
  const projects = Object.values(state.projects)
    .filter((p) => canSpeedUp(state, p))
    .sort((a, b) => a.finishAtMs - b.finishAtMs || a.id.localeCompare(b.id));
  let next = state;
  let count = 0;
  for (const project of projects) {
    if (speedUpQuote(next, project) <= next.cash) {
      next = speedUpProject(next, project.id);
      count += 1;
    }
  }
  return { state: next, count };
}
