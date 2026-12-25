/**
 * Collections and achievements: landmark cards earned by finishing work in a region, luxury goods
 * bought with game money, the small permanent bonuses of finished sets (at most 5 % in all) and
 * the tiers of achievements. Nothing here is sold for real money or drawn by chance.
 */
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_GOLD,
  COLLECTIONS,
  LANDMARKS,
  LUXURIES,
  REGIONS,
} from './economy.config';
import type { Region } from './geo';
import type { Kurus } from './money';
import type { CosmeticId } from './seasons';
import { assertInt } from './validate';

export type LuxurySetId = keyof typeof LUXURIES;
export type LuxuryId = {
  [S in LuxurySetId]: keyof (typeof LUXURIES)[S];
}[LuxurySetId];
export type LandmarkId = (typeof LANDMARKS)[Region][number];
/** A collection set: a region's landmark cards or a kind of luxury goods. */
export type SetId = Region | LuxurySetId;
export type SetEffect = 'sale' | 'rent' | 'cost';
export type AchievementId = keyof typeof ACHIEVEMENTS;

export const LUXURY_SETS = Object.keys(LUXURIES) as LuxurySetId[];
export const SET_IDS: readonly SetId[] = [...REGIONS, ...LUXURY_SETS];
export const ACHIEVEMENT_IDS = Object.keys(ACHIEVEMENTS) as AchievementId[];

const PRICES = new Map<string, Kurus>(LUXURY_SETS.flatMap((set) => Object.entries(LUXURIES[set])));

export const LUXURY_IDS = [...PRICES.keys()] as LuxuryId[];

export function isLuxurySet(set: SetId): set is LuxurySetId {
  return set in LUXURIES;
}

/** The goods of a luxury set, cheapest first. */
export function luxuriesOf(set: LuxurySetId): LuxuryId[] {
  return Object.keys(LUXURIES[set]) as LuxuryId[];
}

export function luxuryPrice(id: LuxuryId): Kurus {
  return PRICES.get(id) as Kurus;
}

/** What the luxury goods owned are worth: what they cost. */
export function luxuriesValue(owned: readonly LuxuryId[]): Kurus {
  return owned.reduce((sum, id) => sum + luxuryPrice(id), 0n);
}

/** Cards of a region's set earned by `builds` pieces of work finished there. */
export function cardsEarned(builds: number): number {
  assertInt(builds, 'builds');
  return COLLECTIONS.cardBuilds.filter((n) => builds >= n).length;
}

/** Percentage effects of the sets claimed (in the order claimed), bp. */
export function collectionBonus(claimed: readonly SetId[]): Record<SetEffect, number> {
  const bonus = { sale: 0, rent: 0, cost: 0 };
  for (const set of claimed.slice(0, COLLECTIONS.bonusSets)) {
    bonus[COLLECTIONS.effects[set]] += COLLECTIONS.setBp;
  }
  return bonus;
}

/** What claiming one more set gives after `claimed` sets. */
export function setReward(claimed: number): { bonusBp: number; gold: number } {
  assertInt(claimed, 'claimed');
  return claimed < COLLECTIONS.bonusSets
    ? { bonusBp: COLLECTIONS.setBp, gold: COLLECTIONS.gold }
    : { bonusBp: 0, gold: COLLECTIONS.extraGold };
}

/** Tiers (0 to 3) of an achievement that `value` reaches. */
export function achievementTier(id: AchievementId, value: number): number {
  return ACHIEVEMENTS[id].targets.filter((t) => value >= t).length;
}

/** What tier 1, 2 or 3 of an achievement gives: gold, and a title with the silver one. */
export function achievementReward(
  id: AchievementId,
  tier: 1 | 2 | 3,
): { gold: number; title: CosmeticId | null } {
  return {
    gold: ACHIEVEMENT_GOLD[tier - 1] as number,
    title: tier === 2 ? ACHIEVEMENTS[id].title : null,
  };
}
