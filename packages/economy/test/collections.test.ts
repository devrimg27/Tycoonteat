import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_IDS,
  COLLECTIONS,
  LANDMARKS,
  LUXURY_IDS,
  LUXURY_SETS,
  REGIONS,
  SET_IDS,
  achievementReward,
  achievementTier,
  brandSaleBonus,
  brandedRent,
  cardsEarned,
  collectionBonus,
  cosmeticGoldPrice,
  cosmeticKind,
  isLuxurySet,
  luxuriesOf,
  luxuriesValue,
  luxuryPrice,
  noResearch,
  researchedBuildCost,
  setReward,
} from '../src';

describe('collections', () => {
  it('have a set of five landmarks per region and four sets of goods', () => {
    for (const r of REGIONS) expect(LANDMARKS[r]).toHaveLength(COLLECTIONS.cardBuilds.length);
    const cards = Object.values(LANDMARKS).flat();
    expect(new Set(cards).size).toBe(35);
    expect(SET_IDS).toHaveLength(11);
    expect(SET_IDS.filter(isLuxurySet)).toEqual(LUXURY_SETS);
    expect(LUXURY_IDS).toHaveLength(16);
  });

  it('price goods from the cheapest up and value them at what they cost', () => {
    for (const set of LUXURY_SETS) {
      const prices = luxuriesOf(set).map(luxuryPrice);
      expect([...prices].sort((a, b) => Number(a - b))).toEqual(prices);
    }
    expect(luxuriesValue([])).toBe(0n);
    expect(luxuriesValue(['car_roadster', 'yacht_gulet'])).toBe(5_500_000_000n);
  });

  it('earn cards as work is finished', () => {
    expect([0, 1, 2, 3, 6, 10, 14, 15, 90].map(cardsEarned)).toEqual([0, 1, 1, 2, 3, 4, 4, 5, 5]);
    expect(() => cardsEarned(-1)).toThrow(RangeError);
  });

  it('give 1 % for each of the first five sets, never more than 5 % in all', () => {
    expect(collectionBonus([])).toEqual({ sale: 0, rent: 0, cost: 0 });
    expect(collectionBonus(['marmara', 'karadeniz', 'ege'])).toEqual({
      sale: 100,
      rent: 100,
      cost: 100,
    });
    const all = collectionBonus(SET_IDS);
    expect(all.sale + all.rent + all.cost).toBe(500);
    expect(setReward(0)).toEqual({ bonusBp: 100, gold: 20 });
    expect(setReward(4)).toEqual({ bonusBp: 100, gold: 20 });
    expect(setReward(5)).toEqual({ bonusBp: 0, gold: 40 });
  });

  it('add to what research and stars already give', () => {
    const none = noResearch();
    expect(researchedBuildCost(10_000n, none, 200)).toBe(9_800n);
    expect(brandedRent(10_000n, none, 1, 100)).toBe(10_600n);
    expect(brandSaleBonus(10_000n, none, 1, 300)).toBe(400n);
  });
});

describe('achievements', () => {
  it('have three rising tiers', () => {
    for (const id of ACHIEVEMENT_IDS) {
      const [bronze, silver, gold] = ACHIEVEMENTS[id].targets;
      expect(bronze).toBeLessThan(silver);
      expect(silver).toBeLessThan(gold);
      expect(achievementTier(id, 0)).toBe(0);
      expect(achievementTier(id, bronze)).toBe(1);
      expect(achievementTier(id, gold - 1)).toBe(2);
      expect(achievementTier(id, gold)).toBe(3);
    }
  });

  it('give gold, and their own title with silver, which is never on sale', () => {
    expect(achievementReward('builder', 1)).toEqual({ gold: 5, title: null });
    expect(achievementReward('builder', 2)).toEqual({ gold: 10, title: 'title_mason' });
    expect(achievementReward('builder', 3)).toEqual({ gold: 25, title: null });
    const titles = ACHIEVEMENT_IDS.map((id) => ACHIEVEMENTS[id].title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const t of titles) {
      expect(cosmeticKind(t)).toBe('title');
      expect(cosmeticGoldPrice(t)).toBeNull();
    }
  });
});
