/**
 * Collections and achievements. Finished work (a project, a contract, a facility) counts for its
 * region and earns landmark cards; luxury goods are bought with game money. A full set and a
 * reached achievement tier are claimed by the player, so advance() only counts. Both are kept
 * through a holding reset. Only the main game has them.
 */
import {
  ACHIEVEMENT_IDS,
  COLLECTIONS,
  LANDMARKS,
  REGIONS,
  achievementReward,
  achievementTier,
  cardsEarned,
  isLuxurySet,
  luxuriesOf,
  luxuryPrice,
  setReward,
  type AchievementId,
  type CosmeticId,
  type LuxuryId,
  type Region,
  type SetId,
} from '@tycoon/economy';
import { GameError } from './errors';
import { findDistrict, findProvince } from './geo/provinces';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { isSideGame } from './sideGame';
import type { Collections, Contract, Facility, GameState, InboxKind, Project } from './types';
import { netWorth } from './wealth';

const KURUS_PER_MILLION_TL = 100_000_000n;

/** A collection with nothing in it. */
export function noCollections(): Collections {
  return {
    builds: Object.fromEntries(REGIONS.map((r) => [r, 0])) as Record<Region, number>,
    delivered: 0,
    luxuries: [],
    sets: [],
  };
}

export function noAchievements(): Record<AchievementId, number> {
  return Object.fromEntries(ACHIEVEMENT_IDS.map((id) => [id, 0])) as Record<AchievementId, number>;
}

/** The region a district is in, or null for an unknown district. */
export function regionOf(districtId: string): Region | null {
  return findProvince(findDistrict(districtId)?.provinceId)?.region ?? null;
}

/** Counts one finished piece of work, and the landmark card it earned (or null). */
export function countBuild(
  collections: Collections,
  districtId: string,
): { collections: Collections; card: { region: Region; index: number } | null } {
  const region = regionOf(districtId);
  if (region === null) return { collections, card: null };
  const before = collections.builds[region];
  const next = { ...collections, builds: { ...collections.builds, [region]: before + 1 } };
  const cards = cardsEarned(before + 1);
  return {
    collections: next,
    card: cards > cardsEarned(before) ? { region, index: cards - 1 } : null,
  };
}

/** The collection of a company from before collections: its finished work so far counts. */
export function collectionsSoFar(
  state: Pick<GameState, 'projects' | 'contracts' | 'facilities'>,
): Collections {
  let collections = noCollections();
  const count = (districtId: string) => {
    collections = countBuild(collections, districtId).collections;
  };
  for (const p of Object.values<Project>(state.projects)) {
    if (p.status === 'completed') count(p.districtId);
  }
  for (const f of Object.values<Facility>(state.facilities)) {
    if (f.status !== 'building') count(f.districtId);
  }
  for (const c of Object.values<Contract>(state.contracts)) {
    if (c.status !== 'completed') continue;
    count(c.districtId);
    if (c.finishAtMs <= c.dueAtMs) {
      collections = { ...collections, delivered: collections.delivered + 1 };
    }
  }
  return collections;
}

/** Pieces of a set the company has, and how many the set needs. */
export function setProgress(collections: Collections, set: SetId): { have: number; need: number } {
  if (isLuxurySet(set)) {
    const goods = luxuriesOf(set);
    return {
      have: goods.filter((id) => collections.luxuries.includes(id)).length,
      need: goods.length,
    };
  }
  return { have: cardsEarned(collections.builds[set]), need: LANDMARKS[set].length };
}

/** Whether a set is full and its reward not claimed yet. */
export function setReady(collections: Collections, set: SetId): boolean {
  const { have, need } = setProgress(collections, set);
  return have === need && !collections.sets.includes(set);
}

function mainGameOnly(state: GameState): void {
  if (isSideGame(state)) {
    throw new GameError('INVALID_INPUT', 'only the main game has collections and achievements');
  }
}

/** Gives gold and a look (nothing for a look the company already owns), with a message. */
function reward(
  state: GameState,
  gold: number,
  look: CosmeticId | null,
  kind: InboxKind,
  detail: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const { owned } = state.cosmetics;
  return {
    ...next,
    premium: { ...next.premium, gold: next.premium.gold + gold },
    cosmetics:
      look === null || owned.includes(look)
        ? next.cosmetics
        : { ...next.cosmetics, owned: [...owned, look] },
    inbox: [
      ...next.inbox,
      { id, atMs: state.nowMs, kind, refId: null, amount: null, read: false, detail },
    ],
  };
}

/** Buys a luxury good at its price. It cannot be sold again. */
export function buyLuxury(state: GameState, id: LuxuryId): GameState {
  mainGameOnly(state);
  const { luxuries } = state.collections;
  if (luxuries.includes(id)) throw new GameError('ALREADY_OWNED', `${id} is owned`);
  const price = luxuryPrice(id);
  if (state.cash < price) throw new GameError('INSUFFICIENT_CASH', `${id} costs ${price}`);
  const paid = withEntries(state, [{ flow: 'luxury', amount: -price }]);
  return { ...paid, collections: { ...paid.collections, luxuries: [...luxuries, id] } };
}

/** Claims a full set: its bonus (while bonuses are left), gold and, for the first, a frame. */
export function claimSet(state: GameState, set: SetId): GameState {
  mainGameOnly(state);
  const { collections } = state;
  if (collections.sets.includes(set)) throw new GameError('ALREADY_OWNED', `${set} was claimed`);
  if (!setReady(collections, set)) throw new GameError('INVALID_INPUT', `${set} is not full`);
  const { gold } = setReward(collections.sets.length);
  const frame = isLuxurySet(set) ? COLLECTIONS.luxuryFrame : COLLECTIONS.landmarkFrame;
  const claimed = { ...state, collections: { ...collections, sets: [...collections.sets, set] } };
  return reward(claimed, gold, frame, 'set_done', `${set}:${gold}`);
}

/** Where the company stands on an achievement (see ACHIEVEMENTS for the units). */
export function achievementValue(state: GameState, id: AchievementId): number {
  switch (id) {
    case 'builder':
      return state.stats.projects_finished;
    case 'seller':
      return state.stats.units_sold;
    case 'landlord':
      return state.stats.units_rented;
    case 'land':
      return state.stats.plots_bought;
    case 'investor':
      return state.stats.facilities_started;
    case 'beautifier':
      return state.stats.improvements_started;
    case 'punctual':
      return state.collections.delivered;
    case 'wealth': {
      const { total } = netWorth(state);
      return total <= 0n ? 0 : Number(total / KURUS_PER_MILLION_TL);
    }
    case 'explorer':
      return state.provinces.unlocked.length;
    case 'collector':
      return state.collections.sets.length;
    case 'holding':
      return state.holding.stars;
  }
}

/** Claims the next tier of an achievement. */
export function claimAchievement(state: GameState, id: AchievementId): GameState {
  mainGameOnly(state);
  const tier = state.achievements[id] + 1;
  if (tier > 3) throw new GameError('ALREADY_OWNED', `${id} is complete`);
  if (achievementTier(id, achievementValue(state, id)) < tier) {
    throw new GameError('INVALID_INPUT', `tier ${tier} of ${id} is not reached`);
  }
  const { gold, title } = achievementReward(id, tier as 1 | 2 | 3);
  const claimed = { ...state, achievements: { ...state.achievements, [id]: tier } };
  return reward(claimed, gold, title, 'achievement', `${id}:${tier}:${gold}`);
}
