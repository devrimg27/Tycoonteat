import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  RIVALS,
  RIVAL_PROFILES,
  STOCK_MARKET,
  STOCK_SYMBOLS,
  TENDERS,
  TENDER_KINDS,
} from '../src/economy.config';
import { modelBand, modelQuote } from '../src/exchange';
import { rivalById, rivalPlotInterest, rivalStockOrder, rivalTenderBid } from '../src/rivals';
import { createRng, type Rng } from '../src/rng';
import {
  dividendFor,
  earningsBetween,
  fairPrice,
  founderShares,
  hasControl,
  isStockSymbol,
  listingPrices,
  ownershipBp,
  quarterOf,
  quarterRoeBp,
  rivalMaxShares,
  splitProfit,
  stockDepth,
  stockModel,
} from '../src/stocks';
import {
  contractProfit,
  generateTender,
  isTenderKind,
  marginBp,
  rankTenderBids,
  rivalTenderBids,
  tenderEstimate,
  validTenderBid,
} from '../src/tenders';

/** An rng whose every draw is `value` (0 → every roll succeeds, max → every roll fails). */
function fixedRng(value: number): Rng {
  return { nextUint32: () => value, state: () => 0 };
}

describe('rivals', () => {
  it('looks rivals up by id', () => {
    expect(rivalById('npc-lodos').name).toBe('Lodos Holding');
    expect(() => rivalById('npc-nope')).toThrow('unknown rival npc-nope');
    expect(RIVALS[0]!.tradingCash).toBe((3_200_000_000n * 4_250n) / 10n);
  });

  it('gives about a third of listed plots a rival bidder, within its personality delays', () => {
    const rng = createRng(42);
    let hits = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 4_000; i++) {
      const interest = rivalPlotInterest(rng);
      if (interest === null) continue;
      hits++;
      const rival = rivalById(interest.rivalId);
      seen.add(rival.personality);
      const [min, max] = RIVAL_PROFILES[rival.personality].plotDelayDays;
      expect(interest.delayDays).toBeGreaterThanOrEqual(min);
      expect(interest.delayDays).toBeLessThanOrEqual(max);
    }
    expect(hits / 4_000).toBeGreaterThan(0.32);
    expect(hits / 4_000).toBeLessThan(0.38);
    expect(seen.size).toBe(3);
  });

  it('bids in tenders inside its margin range', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 }),
        fc.constantFrom('aggressive', 'cautious', 'opportunist' as const),
        fc.bigInt({ min: 1_000_000n, max: 10n ** 13n }),
        (seed, personality, estimate) => {
          const bid = rivalTenderBid(createRng(seed), personality, estimate);
          const [lo, hi] = RIVAL_PROFILES[personality].tenderMarginBp;
          expect(bid).toBeGreaterThanOrEqual((estimate * BigInt(10_000 + lo)) / 10_000n);
          expect(bid).toBeLessThanOrEqual((estimate * BigInt(10_000 + hi)) / 10_000n);
        },
      ),
    );
  });

  describe('stock orders', () => {
    const base = {
      price: 10_000n,
      fair: 10_000n,
      lastMoveBp: 0,
      depth: 1_000_000n,
      held: 5_000n,
      maxHold: 1_000_000n,
      cash: 10n ** 12n,
    };
    const yes = fixedRng(0);

    it('sometimes stays out', () => {
      expect(
        rivalStockOrder(fixedRng(2 ** 32 - 1), 'aggressive', { ...base, lastMoveBp: 50 }),
      ).toBe(0n);
    });

    it('value traders buy cheap, sell dear and wait in between', () => {
      // 5 bp of a 1,000,000-share depth = 500 shares.
      expect(rivalStockOrder(yes, 'cautious', { ...base, price: 9_400n })).toBe(500n);
      expect(rivalStockOrder(yes, 'cautious', { ...base, price: 10_600n })).toBe(-500n);
      expect(rivalStockOrder(yes, 'cautious', { ...base, price: 10_200n })).toBe(0n);
    });

    it('momentum follows the last move, contrarian goes against it', () => {
      expect(rivalStockOrder(yes, 'aggressive', { ...base, lastMoveBp: 30 })).toBe(800n);
      expect(rivalStockOrder(yes, 'aggressive', { ...base, lastMoveBp: -30 })).toBe(-800n);
      expect(rivalStockOrder(yes, 'opportunist', { ...base, lastMoveBp: 30 })).toBe(-600n);
      expect(rivalStockOrder(yes, 'opportunist', { ...base, lastMoveBp: 0 })).toBe(0n);
    });

    it('is limited by cash, the holding cap and the shares held', () => {
      const up = { ...base, lastMoveBp: 10 };
      expect(rivalStockOrder(yes, 'aggressive', { ...up, cash: 3_000_000n })).toBe(300n);
      expect(rivalStockOrder(yes, 'aggressive', { ...up, maxHold: 5_100n })).toBe(100n);
      expect(rivalStockOrder(yes, 'aggressive', { ...up, maxHold: 5_000n })).toBe(0n);
      expect(rivalStockOrder(yes, 'aggressive', { ...base, lastMoveBp: -10, held: 70n })).toBe(
        -70n,
      );
      expect(rivalStockOrder(yes, 'aggressive', { ...base, lastMoveBp: -10, held: 0n })).toBe(-0n);
    });
  });
});

describe('stocks', () => {
  it('prices a share at book value per share times the multiple', () => {
    expect(fairPrice('MRCMT', 1_600_000_000_000n)).toBe(10_400n);
    expect(fairPrice('MRCMT', 0n)).toBe(1n);
    expect(listingPrices()).toEqual({
      MRCMT: 10_400n,
      BGZGY: 5_400n,
      ANDLJ: 6_400n,
      KZLDM: 6_600n,
      YSLTK: 4_200n,
      KYCAM: 1_800n,
    });
    expect(isStockSymbol('KYCAM')).toBe(true);
    expect(isStockSymbol('XXX')).toBe(false);
    expect(stockModel(10_400n)).toEqual({ ...STOCK_MARKET.model, equilibrium: 10_400n });
  });

  it('has depth from the share count and the active players', () => {
    expect(stockDepth('MRCMT', 0)).toBe(60_000_000n);
    expect(stockDepth('MRCMT', 10)).toBe(60_200_000n);
  });

  it('draws quarter regimes deterministically around the base return', () => {
    const base = 1_600;
    const allowed = STOCK_MARKET.regimes.map((r) => Math.trunc((base * r.roeFactorBp) / 10_000));
    const counts = new Map<number, number>();
    for (let q = 0; q < 2_000; q++) {
      const roe = quarterRoeBp('MRCMT', q);
      expect(allowed).toContain(roe);
      counts.set(roe, (counts.get(roe) ?? 0) + 1);
    }
    expect(quarterRoeBp('MRCMT', 7)).toBe(quarterRoeBp('MRCMT', 7));
    expect(counts.size).toBe(4);
    // Loss quarters have weight 1 of 10.
    expect(counts.get(allowed[3]!)! / 2_000).toBeGreaterThan(0.07);
    expect(counts.get(allowed[3]!)! / 2_000).toBeLessThan(0.13);
    expect(quarterOf(STOCK_MARKET.quarterMs - 1)).toBe(0);
    expect(quarterOf(STOCK_MARKET.quarterMs)).toBe(1);
  });

  it('accrues earnings quarter by quarter', async () => {
    const q = STOCK_MARKET.quarterMs;
    const book = 1_000_000_000_000n;
    const roe = BigInt(quarterRoeBp('KYCAM', 0));
    expect(earningsBetween('KYCAM', book, 0, q)).toBe(
      (book * roe * BigInt(q)) / (10_000n * BigInt(STOCK_MARKET.yearMs)),
    );
    expect(earningsBetween('KYCAM', book, 5, 5)).toBe(0n);
    // Splitting at a quarter boundary changes nothing; elsewhere at most a kuruş per piece.
    expect(earningsBetween('KYCAM', book, 0, 3 * q)).toBe(
      earningsBetween('KYCAM', book, 0, q) + earningsBetween('KYCAM', book, q, 3 * q),
    );
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20 * q }),
        fc.integer({ min: 0, max: 20 * q }),
        fc.integer({ min: 0, max: 20 * q }),
        (x, y, z) => {
          const [a, b, c] = [x, y, z].sort((m, n) => m - n) as [number, number, number];
          const whole = earningsBetween('ANDLJ', book, a, c);
          const parts = earningsBetween('ANDLJ', book, a, b) + earningsBetween('ANDLJ', book, b, c);
          const diff = whole - parts;
          expect(diff >= -2n && diff <= 2n).toBe(true);
        },
      ),
    );
    expect(() => earningsBetween('KYCAM', book, 10, 5)).toThrow('toMs must not be before fromMs');
  });

  it('splits profit into dividend and retained earnings', () => {
    expect(splitProfit(1_000n, 7_000)).toEqual({ dividend: 700n, retained: 300n });
    expect(splitProfit(-50n, 7_000)).toEqual({ dividend: 0n, retained: -50n });
    expect(splitProfit(0n, 10_000)).toEqual({ dividend: 0n, retained: 0n });
    expect(() => splitProfit(10n, 10_001)).toThrow('payoutBp');
    expect(dividendFor('KYCAM', 6_000n, 30_000_000n)).toBe(3_000n);
  });

  it('gives control from 51 % and caps rivals at 30 %', () => {
    expect(ownershipBp('KYCAM', 30_600_000n)).toBe(5_100);
    expect(hasControl('KYCAM', 30_600_000n)).toBe(true);
    expect(hasControl('KYCAM', 30_599_999n)).toBe(false);
    expect(rivalMaxShares('KYCAM')).toBe(18_000_000n);
    expect(founderShares('KYCAM')).toBe(7_200_000n);
    for (const s of STOCK_SYMBOLS) expect(founderShares(s)).toBeLessThan(rivalMaxShares(s));
  });

  it('moves stock prices with the shared impact formula inside the band', () => {
    const m = stockModel(10_400n);
    const quote = modelQuote(m, 10_400n, stockDepth('MRCMT', 0), 600_000n);
    // 1 % of the depth moves the price 1 %.
    expect(quote).toMatchObject({ ok: true, newPrice: 10_504n, impactBp: 100 });
    expect(modelBand(m)).toEqual({ low: 8_320n, high: 12_480n });
    expect(() => modelBand(stockModel(0n))).toThrow('price must be positive');
  });
});

describe('tenders', () => {
  it('estimates cost at the material index', () => {
    expect(tenderEstimate(1_000, 10_000)).toBe(2_200_000_000n);
    expect(tenderEstimate(1_000, 11_000)).toBe(2_420_000_000n);
    expect(() => tenderEstimate(0, 10_000)).toThrow('m2');
  });

  it('draws tenders inside the configured ranges', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 }),
        fc.integer({ min: 1, max: 9 }),
        (seed, n) => {
          const t = generateTender(createRng(seed), n, 10_000);
          expect(TENDER_KINDS).toContain(t.kind);
          expect(t.districtIndex).toBeLessThan(n);
          expect(t.m2 % 100).toBe(0);
          expect(t.m2).toBeGreaterThanOrEqual(TENDERS.m2[0]);
          expect(t.m2).toBeLessThanOrEqual(TENDERS.m2[1]);
          expect(t.durationDays).toBeGreaterThanOrEqual(TENDERS.durationDays[0]);
          expect(t.durationDays).toBeLessThanOrEqual(TENDERS.durationDays[1]);
          expect(t.estimate).toBe(tenderEstimate(t.m2, 10_000));
          expect(t.floor).toBe((t.estimate * 8_500n) / 10_000n);
          expect(t.ceiling).toBe((t.estimate * 12_000n) / 10_000n);
          const bids = rivalTenderBids(createRng(seed + 1), t);
          expect(bids.length).toBeGreaterThanOrEqual(2);
          expect(bids.length).toBeLessThanOrEqual(4);
          expect(new Set(bids.map((b) => b.bidder)).size).toBe(bids.length);
          for (const b of bids) expect(validTenderBid(t, b.amount)).toBe(true);
        },
      ),
    );
  });

  it('clamps rival bids into the accepted range', () => {
    const t = { ...generateTender(createRng(1), 5, 10_000) };
    const low = rivalTenderBids(fixedRng(0), {
      ...t,
      floor: t.estimate * 2n,
      ceiling: t.estimate * 3n,
    });
    expect(low.every((b) => b.amount === t.estimate * 2n)).toBe(true);
    const high = rivalTenderBids(fixedRng(0), { ...t, floor: 1n, ceiling: 2n });
    expect(high.every((b) => b.amount === 2n)).toBe(true);
  });

  it('ranks bids lowest first, earlier first on a tie', () => {
    const ranked = rankTenderBids([
      { bidder: 'a', amount: 120n, seq: 0 },
      { bidder: 'b', amount: 100n, seq: 2 },
      { bidder: 'c', amount: 100n, seq: 1 },
      { bidder: 'd', amount: 130n, seq: 3 },
    ]);
    expect(ranked.map((b) => b.bidder)).toEqual(['c', 'b', 'a', 'd']);
    expect(validTenderBid({ floor: 10n, ceiling: 20n }, 9n)).toBe(false);
    expect(validTenderBid({ floor: 10n, ceiling: 20n }, 21n)).toBe(false);
    expect(contractProfit(110n, 100n)).toBe(10n);
    expect(marginBp(95n, 100n)).toBe(-500);
    expect(isTenderKind('school')).toBe(true);
    expect(isTenderKind('castle')).toBe(false);
  });
});
