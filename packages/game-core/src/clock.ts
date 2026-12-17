/** Game clock helpers. */
import { GameError } from './errors';
import type { GameState } from './types';

/** Current game day (0-based). */
export function gameDay(state: GameState): number {
  return Math.floor(state.nowMs / state.msPerGameDay);
}

/** Converts whole game days to clock milliseconds. */
export function daysToMs(state: GameState, days: number): number {
  return days * state.msPerGameDay;
}

/** Whole game days from now until `atMs` (rounded up, never negative). */
export function daysUntil(state: GameState, atMs: number): number {
  return Math.max(0, Math.ceil((atMs - state.nowMs) / state.msPerGameDay));
}

/** Validates a non-negative integer duration in milliseconds. */
export function assertElapsed(elapsedMs: number): void {
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) {
    throw new GameError(
      'INVALID_INPUT',
      `elapsedMs must be a non-negative safe integer, got ${elapsedMs}`,
    );
  }
}
