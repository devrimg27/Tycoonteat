import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  anchorAfterLead,
  leadIntervalMs,
  listingMonthlyDemand,
  monthlyLeadsBp,
  officeDemandBp,
  officeMonthlyPayroll,
  reanchorLeads,
  salesOfficeCost,
  waitingLeads,
} from '../src/office';
import { SALES_OFFICE } from '../src/economy.config';
import { tl } from '../src/money';

describe('office costs', () => {
  it('charges a fixed part plus a part per unit', () => {
    expect(salesOfficeCost(0)).toBe(tl(150_000));
    expect(salesOfficeCost(20)).toBe(tl(350_000));
    expect(() => salesOfficeCost(-1)).toThrow(RangeError);
  });

  it('pays every agent', () => {
    expect(officeMonthlyPayroll(0)).toBe(0n);
    expect(officeMonthlyPayroll(3)).toBe(tl(135_000));
    expect(() => officeMonthlyPayroll(SALES_OFFICE.maxAgents + 1)).toThrow(RangeError);
  });
});

describe('walk-in buyers', () => {
  it('arrive faster with more agents and a better reputation', () => {
    expect(monthlyLeadsBp(1, 5_000)).toBe(20_000);
    expect(monthlyLeadsBp(2, 10_000)).toBe(52_000);
    expect(() => monthlyLeadsBp(0, 5_000)).toThrow(RangeError);
    // 2 buyers a month, 1 game day = 1,000 ms → one buyer every 15 days.
    expect(leadIntervalMs(1, 5_000, 1_000)).toBe(15_000);
    expect(leadIntervalMs(5, 5_000, 1_000)).toBe(3_000);
    expect(() => leadIntervalMs(1, 5_000, 0)).toThrow(RangeError);
  });

  it('wait up to the cap', () => {
    expect(waitingLeads(0, 0, 100)).toBe(0);
    expect(waitingLeads(50, 10, 100)).toBe(0);
    expect(waitingLeads(0, 199, 100)).toBe(1);
    expect(waitingLeads(0, 10_000, 100)).toBe(SALES_OFFICE.maxWaitingLeads);
    expect(() => waitingLeads(0, 10, 0)).toThrow(RangeError);
  });

  it('taking a buyer leaves one fewer waiting', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 1, max: 5_000 }),
        (anchor, elapsed, interval) => {
          const now = anchor + elapsed;
          const before = waitingLeads(anchor, now, interval);
          if (before === 0) {
            expect(() => anchorAfterLead(anchor, now, interval)).toThrow(RangeError);
            return;
          }
          const next = anchorAfterLead(anchor, now, interval);
          expect(waitingLeads(next, now, interval)).toBe(before - 1);
          // The next arrival keeps the regular rhythm.
          expect(waitingLeads(next, now + interval, interval)).toBe(before);
        },
      ),
    );
  });

  it('keep waiting when the rhythm changes', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 1, max: 5_000 }),
        fc.integer({ min: 1, max: 5_000 }),
        (anchor, elapsed, oldInterval, newInterval) => {
          const now = anchor + elapsed;
          const next = reanchorLeads(anchor, now, oldInterval, newInterval);
          expect(waitingLeads(next, now, newInterval)).toBe(waitingLeads(anchor, now, oldInterval));
        },
      ),
    );
    expect(() => reanchorLeads(0, 10, 1, 0)).toThrow(RangeError);
  });
});

describe('listing demand', () => {
  it('stacks buyer fit, reputation and an open office', () => {
    expect(officeDemandBp(false)).toBe(10_000);
    expect(officeDemandBp(true)).toBe(12_000);
    expect(listingMonthlyDemand(10, 10_000, 5_000, false)).toBe(10);
    expect(listingMonthlyDemand(10, 12_000, 10_000, true)).toBe(18);
    expect(listingMonthlyDemand(10, 10_000, 0, false)).toBe(7);
  });
});
