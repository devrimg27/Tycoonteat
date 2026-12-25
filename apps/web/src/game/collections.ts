/** View data of the Koleksiyon and Başarımlar tabs: sets, cards, goods, bonuses, tiers. */
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_IDS,
  COLLECTIONS,
  LANDMARKS,
  REGIONS,
  SET_IDS,
  achievementReward,
  achievementTier,
  cardsEarned,
  collectionBonus,
  isLuxurySet,
  luxuriesOf,
  luxuryPrice,
  setReward,
  type AchievementId,
  type CosmeticId,
  type LandmarkId,
  type LuxuryId,
  type LuxurySetId,
  type Region,
  type SetEffect,
  type SetId,
} from '@tycoon/economy';
import {
  achievementValue,
  setProgress,
  setReady,
  type GameState,
  isSideGame,
} from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { formatCount } from './format';
import { claimableTasks } from './seasons';

export function setName(set: SetId): string {
  return isLuxurySet(set) ? tr.collections.luxurySets[set] : tr.geo.regions[set];
}

/** The set a message's detail names, or null. */
export function isSetId(value: unknown): value is SetId {
  return SET_IDS.includes(value as SetId);
}

export function isAchievementId(value: unknown): value is AchievementId {
  return ACHIEVEMENT_IDS.includes(value as AchievementId);
}

export function landmarkName(id: unknown): string {
  return (tr.collections.landmarks as Record<string, string>)[String(id)] ?? '';
}

export interface SetView {
  set: SetId;
  have: number;
  need: number;
  effect: SetEffect;
  /** What claiming it gives now (a claimed set: what its place in the order gave). */
  reward: { bonusBp: number; gold: number };
  ready: boolean;
  claimed: boolean;
}

function setView(state: GameState, set: SetId): SetView {
  const { sets } = state.collections;
  const place = sets.indexOf(set);
  return {
    set,
    ...setProgress(state.collections, set),
    effect: COLLECTIONS.effects[set],
    reward: setReward(place === -1 ? sets.length : place),
    ready: setReady(state.collections, set),
    claimed: place !== -1,
  };
}

export interface LandmarkSetView extends SetView {
  region: Region;
  cards: { id: LandmarkId; earned: boolean; at: number }[];
  builds: number;
  /** Finished work the next card needs in all, or null once the set is full. */
  nextAt: number | null;
}

/** The seven regions' landmark sets. */
export function landmarkSets(state: GameState): LandmarkSetView[] {
  return REGIONS.map((region) => {
    const builds = state.collections.builds[region];
    const earned = cardsEarned(builds);
    return {
      ...setView(state, region),
      region,
      builds,
      nextAt: COLLECTIONS.cardBuilds[earned] ?? null,
      cards: LANDMARKS[region].map((id, i) => ({
        id,
        earned: i < earned,
        at: COLLECTIONS.cardBuilds[i] as number,
      })),
    };
  });
}

export interface LuxurySetView extends SetView {
  goods: { id: LuxuryId; owned: boolean; price: bigint; affordable: boolean }[];
}

/** The four sets of luxury goods. */
export function luxurySets(state: GameState): LuxurySetView[] {
  return SET_IDS.filter(isLuxurySet).map((set: LuxurySetId) => ({
    ...setView(state, set),
    goods: luxuriesOf(set).map((id) => ({
      id,
      owned: state.collections.luxuries.includes(id),
      price: luxuryPrice(id),
      affordable: state.cash >= luxuryPrice(id),
    })),
  }));
}

/** The bonuses the claimed sets give now, and how much of the limit is used (bp). */
export function bonusView(state: GameState): {
  effects: { effect: SetEffect; bp: number }[];
  total: number;
  max: number;
} {
  const bonus = collectionBonus(state.collections.sets);
  const effects = (['sale', 'rent', 'cost'] as const).map((effect) => ({
    effect,
    bp: bonus[effect],
  }));
  return {
    effects,
    total: effects.reduce((sum, e) => sum + e.bp, 0),
    max: COLLECTIONS.setBp * COLLECTIONS.bonusSets,
  };
}

export interface AchievementView {
  id: AchievementId;
  value: number;
  /** Tiers claimed (0 to 3). */
  claimed: number;
  /** The tier to reach or claim next, or null once complete. */
  next: { tier: 1 | 2 | 3; target: number; gold: number } | null;
  ready: boolean;
  /** Progress towards the next tier, in whole percent. */
  pct: number;
  title: CosmeticId;
  titleOwned: boolean;
}

export function achievementViews(state: GameState): AchievementView[] {
  return ACHIEVEMENT_IDS.map((id) => {
    const value = achievementValue(state, id);
    const claimed = state.achievements[id];
    const { targets, title } = ACHIEVEMENTS[id];
    const target = targets[claimed];
    const tier = (claimed + 1) as 1 | 2 | 3;
    return {
      id,
      value,
      claimed,
      next: target === undefined ? null : { tier, target, gold: achievementReward(id, tier).gold },
      ready: target !== undefined && achievementTier(id, value) > claimed,
      pct: target === undefined ? 100 : Math.min(100, Math.floor((value * 100) / target)),
      title,
      titleOwned: state.cosmetics.owned.includes(title),
    };
  });
}

/** An achievement's figure: a count, or net worth in millions of TL. */
export function achievementFigure(id: AchievementId, value: number): string {
  if (id !== 'wealth') return formatCount(value);
  if (value < 1_000) return `₺${formatCount(value)} Mn`;
  return value < 1_000_000
    ? `₺${formatCount(Math.floor(value / 1_000))} Mr`
    : `₺${formatCount(Math.floor(value / 1_000_000))} Tn`;
}

export function claimableSets(state: GameState): number {
  if (isSideGame(state)) return 0;
  return SET_IDS.filter((set) => setReady(state.collections, set)).length;
}

export function claimableAchievements(state: GameState): number {
  if (isSideGame(state)) return 0;
  return achievementViews(state).filter((a) => a.ready).length;
}

/** Rewards waiting on the Görevler screen: tasks, full sets and reached tiers. */
export function claimableRewards(state: GameState): number {
  return claimableTasks(state) + claimableSets(state) + claimableAchievements(state);
}

/** Where a look that is not on sale comes from. */
export function lookSource(id: CosmeticId): string {
  if (id === COLLECTIONS.landmarkFrame || id === COLLECTIONS.luxuryFrame) {
    return tr.collections.lookFromSet;
  }
  return ACHIEVEMENT_IDS.some((a) => ACHIEVEMENTS[a].title === id)
    ? tr.achievements.lookFromAchievement
    : tr.seasons.seasonOnly;
}
