/** Milestone moments shown as shareable cards. */
import { MILESTONES } from './economy.config';
import type { Kurus } from './money';
import { assertNonNegativeMoney } from './validate';

export const MILESTONE_KINDS = ['first_project', 'first_building', 'first_million'] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

/** True once net worth has grown by the first-million gain over the starting capital. */
export function reachedFirstMillion(netWorth: Kurus, startingCapital: Kurus): boolean {
  assertNonNegativeMoney(startingCapital, 'startingCapital');
  return netWorth - startingCapital >= MILESTONES.firstMillionGain;
}
