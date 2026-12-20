/**
 * The market's mood: where the company's property cycle stands, with the demand cut of a running
 * interest-rate shock, and what running crises add to costs and loan rates.
 */
import { BP_ONE, marketMood, type MarketMood } from '@tycoon/economy';
import type { ActiveCrisis, Hazards } from './types';

/** Largest demand cut crises can add up to. */
const MAX_DEMAND_CUT_BP = 9_000;

function running(crisis: ActiveCrisis, atMs: number): boolean {
  return crisis.startMs <= atMs && atMs < crisis.untilMs;
}

/** Sum of a field over the crises running at `atMs`. */
export function crisisBp(
  hazards: Hazards,
  atMs: number,
  field: 'costBp' | 'loanRateBp' | 'demandCutBp',
): number {
  let sum = 0;
  for (const crisis of hazards.active) if (running(crisis, atMs)) sum += crisis[field];
  return sum;
}

/** The market's mood at `atMs`. */
export function moodAt(hazards: Hazards, atMs: number, msPerGameDay: number): MarketMood {
  const day = Math.floor(atMs / msPerGameDay);
  const cut = Math.min(MAX_DEMAND_CUT_BP, crisisBp(hazards, atMs, 'demandCutBp'));
  return marketMood(hazards.cycle, day, cut);
}

/** True when a mood changes nothing. */
export function neutralMood(mood: MarketMood): boolean {
  return mood.priceBp === BP_ONE && mood.demandBp === BP_ONE;
}
