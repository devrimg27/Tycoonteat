import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  phaseAt,
  phaseStartDay,
  randomInRange,
  rockChanceBp,
  rollSiteEvents,
  totalDelayDays,
  workDaysDone,
  workProgressBp,
  type SiteEventInput,
} from '../src/site';
import { FOUNDATION_SHARE_BP, SITE_EVENTS, SUBCONTRACTOR_PROFILES } from '../src/economy.config';
import { createRng, type Rng } from '../src/rng';
import { applyBps, tl } from '../src/money';
import { soilFoundationAdjustment } from '../src/survey';

/** RNG that always returns the same raw value (0 = every roll succeeds, max = every roll fails). */
function constantRng(value: number): Rng {
  return { nextUint32: () => value, state: () => value };
}
const ALWAYS = constantRng(0);
const NEVER = constantRng(0xffff_ffff);

const base: SiteEventInput = {
  plannedDays: 200,
  buildingCost: tl(10_000_000),
  totalCost: tl(12_000_000),
  plannedSoil: 'firm',
  trueSoil: 'firm',
  survey: null,
  subcontractor: SUBCONTRACTOR_PROFILES.standard,
};

describe('phases', () => {
  it('start at the cumulative share of the planned work', () => {
    expect(phaseStartDay('foundation', 200)).toBe(0);
    expect(phaseStartDay('structure', 200)).toBe(40);
    expect(phaseStartDay('finishing', 200)).toBe(120);
    expect(phaseStartDay('landscaping', 200)).toBe(180);
    expect(() => phaseStartDay('structure', 1.5)).toThrow(RangeError);
  });
  it('follow work progress', () => {
    expect(phaseAt(0)).toBe('foundation');
    expect(phaseAt(1_999)).toBe('foundation');
    expect(phaseAt(2_000)).toBe('structure');
    expect(phaseAt(6_000)).toBe('finishing');
    expect(phaseAt(9_000)).toBe('landscaping');
    expect(phaseAt(10_000)).toBe('landscaping');
    expect(() => phaseAt(0.5)).toThrow(RangeError);
  });
});

describe('work time', () => {
  it('stops during delays that have started', () => {
    const delays = [
      { wallDay: 10, delayDays: 5 },
      { wallDay: 30, delayDays: 10 },
    ];
    expect(workDaysDone(0, delays)).toBe(0);
    expect(workDaysDone(-3, delays)).toBe(0);
    expect(workDaysDone(10, delays)).toBe(10);
    expect(workDaysDone(12, delays)).toBe(10);
    expect(workDaysDone(15, delays)).toBe(10);
    expect(workDaysDone(20, delays)).toBe(15);
    expect(workDaysDone(35, delays)).toBe(25);
    expect(workDaysDone(50, delays)).toBe(35);
    expect(workDaysDone(12.5, [])).toBe(12.5);
  });
  it('turns into progress in bp, clamped', () => {
    expect(workProgressBp(0, 200)).toBe(0);
    expect(workProgressBp(50, 200)).toBe(2_500);
    expect(workProgressBp(50.5, 200)).toBe(2_525);
    expect(workProgressBp(300, 200)).toBe(10_000);
    expect(workProgressBp(-1, 200)).toBe(0);
    expect(() => workProgressBp(1, 0)).toThrow(RangeError);
  });
});

describe('randomInRange', () => {
  it('stays inside the inclusive range', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 0xffff_ffff }), async (seed) => {
        const value = randomInRange(createRng(seed), [3, 10]);
        expect(value).toBeGreaterThanOrEqual(3);
        expect(value).toBeLessThanOrEqual(10);
      }),
    );
    expect(randomInRange(ALWAYS, [3, 10])).toBe(3);
    expect(randomInRange(NEVER, [3, 10])).toBe(10);
  });
});

describe('rockChanceBp', () => {
  it('is high on unplanned rock, zero on planned rock, small otherwise', () => {
    expect(rockChanceBp('firm', 'rock', 'cheap')).toBe(SITE_EVENTS.rockWhenUnplannedBp);
    expect(rockChanceBp('rock', 'rock', 'cheap')).toBe(0);
    expect(rockChanceBp('firm', 'firm', null)).toBe(SITE_EVENTS.boulderUnsurveyedBp);
    expect(rockChanceBp('firm', 'firm', 'cheap')).toBe(SITE_EVENTS.boulderUnsurveyedBp);
    expect(rockChanceBp('soft', 'soft', 'detailed')).toBe(SITE_EVENTS.boulderSurveyedBp);
  });
});

describe('rollSiteEvents', () => {
  it('rolls nothing when every roll fails', () => {
    expect(rollSiteEvents(NEVER, base)).toEqual([]);
  });
  it('rolls every event when every roll succeeds, sorted with wall days', () => {
    const events = rollSiteEvents(ALWAYS, { ...base, subcontractor: SUBCONTRACTOR_PROFILES.cheap });
    expect(events.map((event) => event.kind)).toEqual([
      'boulder',
      'rain',
      'walk_off',
      'rebar_jump',
    ]);
    const [boulder, rain, walkOff, rebar] = events;
    expect(boulder).toEqual({
      kind: 'boulder',
      workDay: 0,
      wallDay: 0,
      extraCost: applyBps(base.buildingCost, [FOUNDATION_SHARE_BP, SITE_EVENTS.boulderCostBp]),
      delayDays: SITE_EVENTS.rockDelayDays[0],
    });
    expect(rain).toMatchObject({ workDay: 0, wallDay: 5, extraCost: 0n, delayDays: 3 });
    expect(walkOff).toMatchObject({
      workDay: 0,
      wallDay: 8,
      extraCost: applyBps(base.totalCost, [SITE_EVENTS.walkOffPremiumBp]),
      delayDays: SITE_EVENTS.walkOffDelayDays[0],
    });
    expect(rebar).toMatchObject({
      workDay: 40,
      wallDay: 40 + 5 + 3 + 15,
      extraCost: applyBps(base.buildingCost, [
        SITE_EVENTS.rebarShareOfCostBp,
        SITE_EVENTS.rebarJumpBp[0],
      ]),
      delayDays: 0,
    });
    expect(totalDelayDays(events)).toBe(23);
  });
  it('charges the rock surcharge when unplanned rock is hit', () => {
    const [rock] = rollSiteEvents(ALWAYS, { ...base, trueSoil: 'rock' });
    expect(rock).toMatchObject({
      kind: 'rock',
      extraCost: soilFoundationAdjustment(base.buildingCost, 'rock'),
    });
  });
  it('is deterministic for a seed and keeps events inside their phases', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 0xffff_ffff }),
        fc.integer({ min: 1, max: 600 }),
        async (seed, plannedDays) => {
          const input = { ...base, plannedDays, subcontractor: SUBCONTRACTOR_PROFILES.cheap };
          const events = rollSiteEvents(createRng(seed), input);
          expect(rollSiteEvents(createRng(seed), input)).toEqual(events);
          let delayed = 0;
          for (const event of events) {
            expect(event.workDay).toBeGreaterThanOrEqual(0);
            expect(event.workDay).toBeLessThan(plannedDays);
            expect(event.wallDay).toBe(event.workDay + delayed);
            expect(event.extraCost).toBeGreaterThanOrEqual(0n);
            delayed += event.delayDays;
          }
        },
      ),
    );
  });
  it('validates its input', () => {
    expect(() => rollSiteEvents(NEVER, { ...base, plannedDays: 0 })).toThrow(RangeError);
    expect(() => rollSiteEvents(NEVER, { ...base, buildingCost: -1n })).toThrow(RangeError);
    expect(() => rollSiteEvents(NEVER, { ...base, totalCost: -1n })).toThrow(RangeError);
  });
});
