import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  armCanBuy,
  armDebtPart,
  armInterest,
  armMaxPrice,
  armProjectCost,
  armReserve,
  armRunwayMs,
  armSaleValue,
  auctionMinBid,
  grudgeAfter,
  isPersonality,
  poachSalary,
  raiseGrudge,
  rivalCounterBid,
  rollAuctionMax,
  rollBuildDays,
  rollLiquidationPrice,
  rollLiquidationRival,
  rollPoachDelayDays,
  rollPoachRaiseBp,
  rollRefoundDays,
  targetTenderBid,
  type Personality,
} from '../src/rivalry';
import {
  AUCTIONS,
  MEGA_TENDERS,
  MEGA_TENDER_KINDS,
  POACHING,
  RIVALRY,
  RIVAL_PERSONALITIES,
} from '../src/economy.config';
import {
  generateMegaTender,
  isContractKind,
  isMegaTenderKind,
  rivalTenderBids,
  tenderEstimate,
} from '../src/tenders';
import { createRng } from '../src/rng';

const seeds = fc.integer({ min: 0, max: 0xffff_ffff });
const personalities = fc.constantFrom(...RIVAL_PERSONALITIES);
const DAY = 60_000;
const TL = 100n;

describe('construction company money', () => {
  it('knows the personalities', () => {
    expect(isPersonality('aggressive')).toBe(true);
    expect(isPersonality('reckless')).toBe(false);
    expect(isPersonality(3)).toBe(false);
  });

  it('prices a project and the borrowed part', () => {
    expect(armProjectCost(1_000_000n * TL)).toBe(2_500_000n * TL);
    expect(armDebtPart(1_000_000n, 'aggressive')).toBe(750_000n);
    expect(armDebtPart(1_000_000n, 'cautious')).toBe(250_000n);
    expect(() => armProjectCost(-1n)).toThrow(RangeError);
  });

  it('charges interest by the year', () => {
    // 30 % a year on ₺1 Mn for 365 days is ₺300,000.
    expect(armInterest(1_000_000n * TL, 3_000, 365 * DAY, DAY)).toBe(300_000n * TL);
    expect(armInterest(1_000_000n * TL, 3_000, 0, DAY)).toBe(0n);
    expect(() => armInterest(1n, 3_000, 1, 0)).toThrow(RangeError);
  });

  it('finds the first instant interest is more than the cash', async () => {
    expect(armRunwayMs(100n, 0n, 3_000, DAY)).toBeNull();
    expect(armRunwayMs(100n, 100n, 0, DAY)).toBeNull();
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.bigInt({ min: 1n, max: 10n ** 12n }),
        fc.integer({ min: 1, max: 6_000 }),
        (cash, debt, rate) => {
          const ms = armRunwayMs(cash, debt, rate, DAY) as number;
          // Runways past the largest safe number are capped (checked below).
          if (ms === Number.MAX_SAFE_INTEGER) return;
          expect(armInterest(debt, rate, ms, DAY)).toBeGreaterThan(cash);
          expect(armInterest(debt, rate, ms - 1, DAY)).toBeLessThanOrEqual(cash);
        },
      ),
    );
    // A tiny debt on a huge cash pile never runs out within a safe number.
    expect(armRunwayMs(10n ** 30n, 1n, 1, DAY)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('keeps a reserve by personality', () => {
    // ₺1 Mn at 30 %: 90 days ≈ ₺73,972, 360 days ≈ ₺295,890.
    expect(armReserve(1_000_000n * TL, 3_000, 'aggressive')).toBe(7_397_260n);
    expect(armReserve(1_000_000n * TL, 3_000, 'cautious')).toBe(29_589_041n);
  });

  it('buys only what it can carry, and the most it can carry is the edge', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 13n }),
        fc.bigInt({ min: 0n, max: 10n ** 13n }),
        fc.integer({ min: 0, max: 6_000 }),
        personalities,
        (cash, debt, rate, personality) => {
          const max = armMaxPrice(cash, debt, rate, personality);
          if (max > 0n) expect(armCanBuy(cash, debt, rate, personality, max)).toBe(true);
          // A little more does not fit.
          expect(armCanBuy(cash, debt, rate, personality, max + max / 1_000n + 1_000n)).toBe(false);
        },
      ),
    );
    expect(armMaxPrice(0n, 0n, 3_000, 'aggressive')).toBe(0n);
    expect(armMaxPrice(-5n, 0n, 3_000, 'aggressive')).toBe(0n);
    expect(armMaxPrice(10n, 10n ** 12n, 3_000, 'cautious')).toBe(0n);
    // ₺100 Mn of cash, no debt: an aggressive company carries a plot of about ₺140 Mn.
    const max = armMaxPrice(RIVALRY.startCash.aggressive, 0n, 3_000, 'aggressive');
    expect(max).toBeGreaterThan(13_000_000_000n);
    expect(max).toBeLessThan(15_000_000_000n);
  });

  it('sells at its margin, moved by the market', () => {
    const neutral = { priceBp: 10_000, demandBp: 10_000 };
    expect(armSaleValue(1_000_000n, 'aggressive', neutral)).toBe(1_250_000n);
    expect(armSaleValue(1_000_000n, 'cautious', neutral)).toBe(1_180_000n);
    // A hot market's extra demand does not add; prices do.
    expect(armSaleValue(1_000_000n, 'cautious', { priceBp: 11_000, demandBp: 12_000 })).toBe(
      1_298_000n,
    );
    // A slump: prices −15 %, demand −40 % (half of it: −20 %).
    expect(armSaleValue(1_000_000n, 'aggressive', { priceBp: 8_500, demandBp: 6_000 })).toBe(
      850_000n,
    );
  });
});

describe('rolls', () => {
  it('stays in its ranges', async () => {
    await fc.assert(
      fc.property(seeds, personalities, (seed, personality: Personality) => {
        const rng = createRng(seed);
        const build = rollBuildDays(rng);
        expect(build).toBeGreaterThanOrEqual(RIVALRY.buildDays[0]);
        expect(build).toBeLessThanOrEqual(RIVALRY.buildDays[1]);
        const refound = rollRefoundDays(rng);
        expect(refound).toBeGreaterThanOrEqual(RIVALRY.refoundDays[0]);
        expect(refound).toBeLessThanOrEqual(RIVALRY.refoundDays[1]);
        const max = rollAuctionMax(rng, personality, 1_000_000n, 0);
        const [low, high] = RIVALRY.maxBidBp[personality];
        expect(max).toBeGreaterThanOrEqual(BigInt(low) * 100n);
        expect(max).toBeLessThanOrEqual(BigInt(high) * 100n);
        const price = rollLiquidationPrice(rng, 1_000_000n);
        expect(price).toBeGreaterThanOrEqual(BigInt(AUCTIONS.liquidationBp[0]) * 100n);
        expect(price).toBeLessThanOrEqual(BigInt(AUCTIONS.liquidationBp[1]) * 100n);
        expect(typeof rollLiquidationRival(rng)).toBe('boolean');
        const first = rollPoachDelayDays(rng, true);
        expect(first).toBeGreaterThanOrEqual(POACHING.firstDays[0]);
        expect(first).toBeLessThanOrEqual(POACHING.firstDays[1]);
        const gap = rollPoachDelayDays(rng, false);
        expect(gap).toBeGreaterThanOrEqual(POACHING.gapDays[0]);
        expect(gap).toBeLessThanOrEqual(POACHING.gapDays[1]);
        const raise = rollPoachRaiseBp(rng);
        expect(raise).toBeGreaterThanOrEqual(POACHING.raiseBp[0]);
        expect(raise).toBeLessThanOrEqual(POACHING.raiseBp[1]);
      }),
    );
  });

  it('bids higher with a grudge', () => {
    const calm = rollAuctionMax(createRng(5), 'cautious', 1_000_000n, 0);
    const angry = rollAuctionMax(createRng(5), 'cautious', 1_000_000n, 10_000);
    expect(angry - calm).toBe(100_000n);
  });
});

describe('grudges', () => {
  it('fade by the day and never go negative', () => {
    expect(grudgeAfter(3_000, 10)).toBe(3_000 - 10 * RIVALRY.grudgeDecayPerDayBp);
    expect(grudgeAfter(100, 1_000)).toBe(0);
    expect(() => grudgeAfter(10_001, 1)).toThrow(RangeError);
  });

  it('rise up to a full grudge', () => {
    expect(raiseGrudge(1_000, 2_000)).toBe(3_000);
    expect(raiseGrudge(9_000, 2_000)).toBe(10_000);
  });
});

describe('auctions', () => {
  it('raises by 5 % or ₺10,000, whichever is more', () => {
    expect(auctionMinBid(1_000_000_000n)).toBe(1_050_000_000n);
    expect(auctionMinBid(1_000_000n)).toBe(2_000_000n);
  });

  it('lets a rival answer while it can beat the player', () => {
    expect(rivalCounterBid(1_000n, 1_000n)).toBeNull();
    expect(rivalCounterBid(2_000_000_000n, 1_000_000_000n)).toBe(1_050_000_000n);
    // Its highest bid is less than a full step but still beats the player.
    expect(rivalCounterBid(1_020_000_000n, 1_000_000_000n)).toBe(1_020_000_000n);
  });
});

describe('poaching and tenders', () => {
  it('offers a raise in whole ₺100', () => {
    expect(poachSalary(25_000_000n, 3_000)).toBe(32_500_000n);
    expect(poachSalary(12_345_678n, 2_000)).toBe(14_820_000n);
  });

  it('bids tight on a tender, but never below the floor', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const bid = targetTenderBid(createRng(seed), 1_000_000n, 850_000n);
        expect(bid).toBeGreaterThanOrEqual(860_000n);
        expect(bid).toBeLessThanOrEqual(940_000n);
      }),
    );
    expect(targetTenderBid(createRng(1), 1_000_000n, 990_000n)).toBe(990_000n);
  });
});

describe('consortium tenders', () => {
  it('draws mega projects inside the configured ranges', async () => {
    await fc.assert(
      fc.property(seeds, fc.integer({ min: 1, max: 9 }), (seed, n) => {
        const t = generateMegaTender(createRng(seed), n, 10_000);
        expect(MEGA_TENDER_KINDS).toContain(t.kind);
        expect(isMegaTenderKind(t.kind)).toBe(true);
        expect(isContractKind(t.kind)).toBe(true);
        expect(t.districtIndex).toBeLessThan(n);
        expect(t.m2 % 1_000).toBe(0);
        expect(t.m2).toBeGreaterThanOrEqual(MEGA_TENDERS.m2[0]);
        expect(t.m2).toBeLessThanOrEqual(MEGA_TENDERS.m2[1]);
        expect(t.durationDays).toBeGreaterThanOrEqual(MEGA_TENDERS.durationDays[0]);
        expect(t.durationDays).toBeLessThanOrEqual(MEGA_TENDERS.durationDays[1]);
        expect(t.estimate).toBe(tenderEstimate(t.m2, 10_000));
        const bids = rivalTenderBids(createRng(seed + 1), t, MEGA_TENDERS.rivalBidders);
        expect(bids.length).toBeGreaterThanOrEqual(2);
        expect(bids.length).toBeLessThanOrEqual(3);
      }),
    );
  });

  it('tells contract kinds apart', () => {
    expect(isContractKind('school')).toBe(true);
    expect(isContractKind('stadium')).toBe(true);
    expect(isMegaTenderKind('school')).toBe(false);
    expect(isContractKind('castle')).toBe(false);
    expect(isMegaTenderKind(7)).toBe(false);
  });
});
