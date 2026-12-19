import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  COSMETIC_IDS,
  EVENT_KINDS,
  SEASON,
  TASKS,
  adDay,
  adWeek,
  cosmeticGoldPrice,
  cosmeticKind,
  currentOrNextEvent,
  dailyTaskKinds,
  dayStartMs,
  eventAt,
  eventBuildCost,
  eventFacilityCost,
  eventImprovementCost,
  eventOfWeek,
  eventTask,
  eventVacancyDays,
  findProduct,
  isCosmeticId,
  isStatKind,
  seasonAt,
  seasonEndMs,
  seasonFirstWeek,
  seasonOfWeek,
  seasonReward,
  seasonTier,
  taskSpec,
  weekStartMs,
  weekday,
  weeklyTaskKinds,
} from '../src';

/** Monday 14 December 2026, 00:00 Turkey time (21:00 UTC the day before). */
const SEASON_ONE = Date.UTC(2026, 11, 13, 21);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('calendar', () => {
  it('starts days at Turkey midnight and weeks on Monday', () => {
    const day = adDay(SEASON_ONE);
    expect(dayStartMs(day)).toBe(SEASON_ONE);
    expect(adDay(SEASON_ONE - 1)).toBe(day - 1);
    expect(adWeek(SEASON_ONE)).toBe(SEASON.firstWeek);
    expect(weekStartMs(SEASON.firstWeek)).toBe(SEASON_ONE);
    expect(weekday(SEASON_ONE)).toBe(0);
    expect(weekday(SEASON_ONE + 6 * DAY)).toBe(6);
    expect(() => dayStartMs(-1)).toThrow(RangeError);
    expect(() => weekStartMs(0)).toThrow(RangeError);
  });
});

describe('tasks', () => {
  it('draws three distinct daily and weekly counters from the calendar alone', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), (n) => {
        const daily = dailyTaskKinds(n);
        const weekly = weeklyTaskKinds(n);
        expect(new Set(daily).size).toBe(TASKS.dailyCount);
        expect(new Set(weekly).size).toBe(TASKS.weeklyCount);
        expect(daily.every((k) => k in TASKS.daily)).toBe(true);
        expect(weekly.every(isStatKind)).toBe(true);
        expect(dailyTaskKinds(n)).toEqual(daily);
      }),
    );
  });

  it('varies from day to day', () => {
    const days = new Set(Array.from({ length: 20 }, (_, i) => dailyTaskKinds(i).join()));
    expect(days.size).toBeGreaterThan(3);
    const weeks = new Set(Array.from({ length: 20 }, (_, i) => weeklyTaskKinds(i).join()));
    expect(weeks.size).toBeGreaterThan(3);
  });

  it('gives targets and XP per period', () => {
    expect(taskSpec('daily', 'units_sold')).toEqual(TASKS.daily.units_sold);
    expect(taskSpec('weekly', 'facilities_started')).toEqual(TASKS.weekly.facilities_started);
    expect(() => taskSpec('daily', 'facilities_started')).toThrow(RangeError);
    expect(isStatKind('units_sold')).toBe(true);
    expect(isStatKind('cash')).toBe(false);
    expect(() => dailyTaskKinds(-1)).toThrow(RangeError);
    expect(() => weeklyTaskKinds(1.5)).toThrow(RangeError);
  });
});

describe('weekend events', () => {
  it('runs one event each week from Friday to Monday, rotating through the kinds', () => {
    const event = eventOfWeek(SEASON.firstWeek);
    expect(event.startMs).toBe(SEASON_ONE + 4 * DAY);
    expect(event.endMs).toBe(SEASON_ONE + 7 * DAY);
    expect(eventAt(SEASON_ONE + 4 * DAY - 1)).toBeNull();
    expect(eventAt(SEASON_ONE + 4 * DAY)).toEqual(event);
    expect(eventAt(SEASON_ONE + 7 * DAY - 1)).toEqual(event);
    expect(eventAt(SEASON_ONE + 7 * DAY)).toBeNull();
    const kinds = [0, 1, 2, 3].map((i) => eventOfWeek(SEASON.firstWeek + i).kind);
    expect(new Set(kinds)).toEqual(new Set(EVENT_KINDS));
    expect(() => eventOfWeek(0)).toThrow(RangeError);
  });

  it('names the running event or the next one', () => {
    expect(currentOrNextEvent(SEASON_ONE).week).toBe(SEASON.firstWeek);
    expect(currentOrNextEvent(SEASON_ONE + 5 * DAY).week).toBe(SEASON.firstWeek);
    expect(currentOrNextEvent(SEASON_ONE + 7 * DAY - 1).week).toBe(SEASON.firstWeek);
    expect(currentOrNextEvent(SEASON_ONE + 7 * DAY).week).toBe(SEASON.firstWeek + 1);
  });

  it('gives each event a task on its own counter', () => {
    expect(eventTask('build_fair')).toEqual({ stat: 'projects_started', target: 3, xp: 150 });
    for (const kind of EVENT_KINDS) expect(isStatKind(eventTask(kind).stat)).toBe(true);
  });

  it('lowers only the cost its event is about', () => {
    expect(eventBuildCost(100_000n, 'build_fair')).toBe(95_000n);
    expect(eventBuildCost(100_000n, 'urban_renewal')).toBe(100_000n);
    expect(eventBuildCost(100_000n, null)).toBe(100_000n);
    expect(eventFacilityCost(100_000n, 'investment_summit')).toBe(95_000n);
    expect(eventFacilityCost(100_000n, 'build_fair')).toBe(100_000n);
    expect(eventImprovementCost(100_000n, 'urban_renewal')).toBe(90_000n);
    expect(eventImprovementCost(100_000n, 'tenant_festival')).toBe(100_000n);
    expect(eventVacancyDays(10, 'tenant_festival')).toBe(5);
    expect(eventVacancyDays(7, 'tenant_festival')).toBe(4);
    expect(eventVacancyDays(1, 'tenant_festival')).toBe(1);
    expect(eventVacancyDays(0, 'tenant_festival')).toBe(1);
    expect(eventVacancyDays(10, null)).toBe(10);
    expect(() => eventVacancyDays(-1, null)).toThrow(RangeError);
  });
});

describe('seasons', () => {
  it('numbers four-week seasons from the first week', () => {
    expect(seasonOfWeek(SEASON.firstWeek)).toBe(0);
    expect(seasonOfWeek(SEASON.firstWeek + 3)).toBe(0);
    expect(seasonOfWeek(SEASON.firstWeek + 4)).toBe(1);
    expect(seasonOfWeek(SEASON.firstWeek - 1)).toBe(-1);
    expect(seasonAt(SEASON_ONE)).toBe(0);
    expect(seasonAt(SEASON_ONE - 1)).toBe(-1);
    expect(seasonFirstWeek(2)).toBe(SEASON.firstWeek + 8);
    expect(seasonEndMs(0)).toBe(SEASON_ONE + 28 * DAY);
    expect(seasonAt(seasonEndMs(0))).toBe(1);
  });

  it('climbs a tier every xpPerTier, up to the last tier', () => {
    expect(seasonTier(0)).toBe(0);
    expect(seasonTier(SEASON.xpPerTier - 1)).toBe(0);
    expect(seasonTier(SEASON.xpPerTier)).toBe(1);
    expect(seasonTier(SEASON.xpPerTier * 100)).toBe(SEASON.tiers);
    expect(() => seasonTier(-1)).toThrow(RangeError);
  });

  it('pays cash, a little gold and looks on the free track', () => {
    expect(seasonReward(0, 1, 'free')).toEqual({ kind: 'cash', ads: SEASON.freeCashAds });
    expect(seasonReward(0, 5, 'free')).toEqual({ kind: 'gold', gold: SEASON.freeGold });
    expect(seasonReward(0, 10, 'free')).toEqual({ kind: 'cosmetic', id: 'frame_emerald' });
    expect(seasonReward(0, 30, 'free')).toEqual({ kind: 'cosmetic', id: 'title_architect' });
    expect(seasonReward(1, 10, 'free')).toEqual({ kind: 'cosmetic', id: 'frame_ruby' });
    expect(seasonReward(-1, 10, 'free')).toEqual({ kind: 'cosmetic', id: 'frame_obsidian' });
  });

  it('pays only gold and looks on the Sezon Kartı track', () => {
    for (let tier = 1; tier <= SEASON.tiers; tier++) {
      expect(seasonReward(3, tier, 'premium').kind).not.toBe('cash');
    }
    expect(seasonReward(0, 1, 'premium')).toEqual({ kind: 'gold', gold: SEASON.premiumGold });
    expect(seasonReward(0, 10, 'premium')).toEqual({ kind: 'cosmetic', id: 'frame_ruby' });
    expect(seasonReward(0, 20, 'premium')).toEqual({ kind: 'cosmetic', id: 'frame_marble' });
    expect(seasonReward(0, 30, 'premium')).toEqual({ kind: 'cosmetic', id: 'title_star' });
    expect(() => seasonReward(0, 0, 'free')).toThrow(RangeError);
    expect(() => seasonReward(0, SEASON.tiers + 1, 'premium')).toThrow(RangeError);
  });

  it('sells the Sezon Kartı in the store', () => {
    expect(findProduct('season_pass')).toEqual({
      id: 'season_pass',
      type: 'season_pass',
      priceKurus: SEASON.passPriceKurus,
    });
  });
});

describe('cosmetics', () => {
  it('tells frames from titles and prices the ones on sale', () => {
    expect(cosmeticKind('frame_gold')).toBe('frame');
    expect(cosmeticKind('title_star')).toBe('title');
    expect(cosmeticGoldPrice('frame_bronze')).toBe(100);
    expect(cosmeticGoldPrice('frame_emerald')).toBeNull();
    expect(isCosmeticId('title_tycoon')).toBe(true);
    expect(isCosmeticId('crown')).toBe(false);
    expect(COSMETIC_IDS.every(isCosmeticId)).toBe(true);
    // Season looks are never on sale for gold.
    for (const id of [...SEASON.seasonFrames, ...SEASON.seasonTitles]) {
      expect(cosmeticGoldPrice(id)).toBeNull();
    }
  });
});
