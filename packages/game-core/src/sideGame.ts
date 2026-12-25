/** Games beside the main one: the weekly challenge and the branches abroad. */
import { HOME_COUNTRY } from '@tycoon/economy';
import type { GameState } from './types';

/**
 * Whether this is not the player's main game. Tasks, seasons, weekend events, collections,
 * achievements and holdings belong to the main game only.
 */
export function isSideGame(state: Pick<GameState, 'challenge' | 'country'>): boolean {
  return state.challenge !== null || state.country !== HOME_COUNTRY;
}
