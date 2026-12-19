/**
 * The weekly challenge: every player gets the same world (seeded by the ISO week), the same cash
 * and the same number of game days. The game clock stops at the end; the score is the net worth.
 */
import { CHALLENGE } from './game.config';
import { noTasks } from './seasons';
import { GameError } from './errors';
import { newGame } from './newGame';
import { netWorth } from './wealth';
import type { GameState } from './types';

/** ISO-8601 week of a real time, e.g. "2026-W51" (weeks start on Monday, UTC). */
export function isoWeek(atMs: number): string {
  const date = new Date(atMs);
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  // The Thursday of this week decides the year.
  const thursday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day + 3);
  const year = new Date(thursday).getUTCFullYear();
  const week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * 86_400_000)) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Stable 31-bit seed of a week name. */
export function weekSeed(week: string): number {
  let h = 2166136261;
  for (const ch of week) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h & 0x7fffffff;
}

/** A fresh challenge game for `week`. */
export function newChallengeGame(
  week: string,
  companyName: string,
  msPerGameDay?: number,
): GameState {
  if (!/^\d{4}-W\d{2}$/.test(week)) throw new GameError('INVALID_INPUT', `invalid week ${week}`);
  const state = newGame({
    seed: weekSeed(week),
    companyName,
    districtIds: [CHALLENGE.districtId],
    plotsPerDistrict: CHALLENGE.plots,
    startCash: CHALLENGE.cash,
    ...(msPerGameDay === undefined ? {} : { msPerGameDay }),
  });
  return {
    ...state,
    // Challenge games have no tasks, seasons or events.
    tasks: noTasks(),
    challenge: { week, endsAtMs: CHALLENGE.days * state.msPerGameDay },
  };
}

/** True once a challenge game has reached its end. */
export function challengeOver(state: GameState): boolean {
  return state.challenge !== null && state.nowMs >= state.challenge.endsAtMs;
}

/** Elapsed time a game may still move forward: a challenge stops at its end. */
export function clampElapsed(state: GameState, elapsedMs: number): number {
  if (state.challenge === null) return elapsedMs;
  return Math.max(0, Math.min(elapsedMs, state.challenge.endsAtMs - state.nowMs));
}

/** Throws CHALLENGE_OVER when no more actions are allowed. */
export function assertChallengeOpen(state: GameState): void {
  if (challengeOver(state)) {
    throw new GameError('CHALLENGE_OVER', 'the challenge has ended');
  }
}

/** A challenge score: net worth in kuruş. */
export function challengeScore(state: GameState): bigint {
  return netWorth(state).total;
}
