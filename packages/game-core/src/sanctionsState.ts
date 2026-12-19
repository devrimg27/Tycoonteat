/** The company's record with the state: offences and the ban (see protests.ts). */
import type { GameState, Sanctions } from './types';

/** A clean record. */
export function noSanctions(): Sanctions {
  return {
    offences: 0,
    banUntilMs: 0,
    lastFine: 0n,
    appealUsed: false,
    compensationUsed: false,
  };
}

/** Whether the company is banned from state work and heavy industry now. */
export function isBanned(state: Pick<GameState, 'sanctions' | 'nowMs'>): boolean {
  return state.nowMs < state.sanctions.banUntilMs;
}

/** Ban time left in ms (0 when not banned). */
export function banLeftMs(state: Pick<GameState, 'sanctions' | 'nowMs'>): number {
  return Math.max(0, state.sanctions.banUntilMs - state.nowMs);
}
