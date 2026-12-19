/** The premium part of a new game state (no imports, so any module may use it). */
import type { Premium } from './types';

/** Premium state of a new company: no gold, no boosts, no ads watched. */
export function emptyPremium(): Premium {
  return {
    gold: 0,
    boosts: { patron: null, builder: null, sales: null },
    patronBase: 0n,
    patronPaid: 0n,
    ads: { day: 0, cash: 0, week: 0, patron: 0, patronGiven: false },
    starterBought: false,
  };
}
