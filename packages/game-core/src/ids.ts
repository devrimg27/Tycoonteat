/** Deterministic id allocation from the state's counter. */
import type { GameState } from './types';

/** Returns a new id with the given prefix and the state with the counter advanced. */
export function allocateId(state: GameState, prefix: string): { id: string; state: GameState } {
  return { id: `${prefix}${state.nextId}`, state: { ...state, nextId: state.nextId + 1 } };
}

/** Numeric part of an id, used as a stable tie-breaker when ordering events. */
export function idNumber(id: string): number {
  return Number(id.replace(/^\D+/, ''));
}
