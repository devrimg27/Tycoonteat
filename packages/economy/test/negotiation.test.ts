import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  NEGOTIATION,
  OWNER_TRAITS,
  OWNER_TRAIT_PROFILES,
  createNegotiator,
  createRng,
  floorForLandShareBp,
  isLowball,
  landownerUnits,
  minOffer,
  respondToOffer,
  restorePatience,
  tl,
  type Negotiator,
} from '../src/index';

const base: Negotiator = {
  trait: 'stubborn',
  reservePrice: tl(9_000_000),
  currentAsk: tl(10_000_000),
  patience: 5,
  maxPatience: 5,
};

describe('createNegotiator', () => {
  it('rolls reserve and patience inside the trait ranges', async () => {
    for (const trait of OWNER_TRAITS) {
      const p = OWNER_TRAIT_PROFILES[trait];
      for (let seed = 0; seed < 200; seed++) {
        const n = createNegotiator(createRng(seed), tl(10_000_000), trait);
        expect(n.trait).toBe(trait);
        expect(n.currentAsk).toBe(tl(10_000_000));
        expect(n.reservePrice).toBeGreaterThanOrEqual(
          (tl(10_000_000) * BigInt(p.reserveBp[0])) / 10_000n,
        );
        expect(n.reservePrice).toBeLessThanOrEqual(
          (tl(10_000_000) * BigInt(p.reserveBp[1])) / 10_000n,
        );
        expect(n.patience).toBeGreaterThanOrEqual(p.patience[0]);
        expect(n.patience).toBeLessThanOrEqual(p.patience[1]);
        expect(n.maxPatience).toBe(n.patience);
      }
    }
    expect(() => createNegotiator(createRng(1), -1n, 'hasty')).toThrow(RangeError);
  });
  it('is deterministic for a seed', async () => {
    expect(createNegotiator(createRng(5), tl(1), 'hasty')).toEqual(
      createNegotiator(createRng(5), tl(1), 'hasty'),
    );
  });
});

describe('respondToOffer', () => {
  it('accepts an offer at or above the ask at the ask', async () => {
    expect(respondToOffer(base, tl(10_000_000)).outcome).toEqual({
      kind: 'accepted',
      price: tl(10_000_000),
    });
    expect(respondToOffer(base, tl(12_000_000)).outcome).toEqual({
      kind: 'accepted',
      price: tl(10_000_000),
    });
  });
  it('accepts an offer above the reserve that is close enough to the ask', async () => {
    // stubborn closeEnough = 1.5% of 10M = 150k
    expect(respondToOffer(base, tl(9_850_000)).outcome).toEqual({
      kind: 'accepted',
      price: tl(9_850_000),
    });
  });
  it('counters toward the offer by the trait concession, costing 1 patience', async () => {
    const { negotiator, outcome } = respondToOffer(base, tl(9_200_000));
    // gap 800k × 25% = 200k concession
    expect(outcome).toEqual({ kind: 'counter', ask: tl(9_800_000), patienceLost: 1 });
    expect(negotiator.currentAsk).toBe(tl(9_800_000));
    expect(negotiator.patience).toBe(4);
  });
  it('never counters below the reserve', async () => {
    const hasty = { ...base, trait: 'hasty' as const };
    const { outcome } = respondToOffer(hasty, tl(8_000_000));
    expect(outcome).toEqual({ kind: 'counter', ask: tl(9_000_000), patienceLost: 1 });
  });
  it('a lowball concedes nothing and costs extra patience (more for suspicious owners)', async () => {
    expect(isLowball(base, tl(7_640_000))).toBe(true);
    expect(isLowball(base, tl(7_650_000))).toBe(false);
    expect(respondToOffer(base, tl(5_000_000)).outcome).toEqual({
      kind: 'insulted',
      ask: tl(10_000_000),
      patienceLost: 2,
    });
    const suspicious = { ...base, trait: 'suspicious' as const };
    expect(respondToOffer(suspicious, tl(5_000_000)).outcome).toEqual({
      kind: 'insulted',
      ask: tl(10_000_000),
      patienceLost: 3,
    });
  });
  it('refuses when patience runs out, and keeps refusing at zero patience', async () => {
    const tired = { ...base, patience: 1 };
    const { negotiator, outcome } = respondToOffer(tired, tl(9_200_000));
    expect(outcome).toEqual({ kind: 'refused', patienceLost: 1 });
    expect(negotiator.patience).toBe(0);
    expect(respondToOffer(negotiator, tl(10_000_000)).outcome).toEqual({
      kind: 'refused',
      patienceLost: 0,
    });
    const lowballTired = respondToOffer({ ...base, patience: 1 }, tl(1));
    expect(lowballTired.outcome).toEqual({ kind: 'refused', patienceLost: 1 });
    expect(restorePatience(negotiator).patience).toBe(5);
  });
  it('rejects negative offers', async () => {
    expect(() => respondToOffer(base, -1n)).toThrow(RangeError);
  });
  it('minOffer is half of the current ask', async () => {
    expect(minOffer(base)).toBe((tl(10_000_000) * BigInt(NEGOTIATION.minOfferShareBp)) / 10_000n);
  });
});

const negotiatorArb = fc
  .record({
    seed: fc.nat(),
    ask: fc.bigInt({ min: 100n, max: 10n ** 13n }),
    trait: fc.constantFrom(...OWNER_TRAITS),
  })
  .map(({ seed, ask, trait }) => createNegotiator(createRng(seed), ask, trait));

describe('negotiation properties', () => {
  it('an accepted price is never below the reserve nor above the ask', async () => {
    await fc.assert(
      fc.property(
        negotiatorArb,
        fc.array(fc.integer({ min: 0, max: 12_000 }), { maxLength: 10 }),
        (n, shares) => {
          let current = n;
          for (const share of shares) {
            const offer = (current.currentAsk * BigInt(share)) / 10_000n;
            const { negotiator, outcome } = respondToOffer(current, offer);
            if (outcome.kind === 'accepted') {
              expect(outcome.price).toBeGreaterThanOrEqual(n.reservePrice);
              expect(outcome.price).toBeLessThanOrEqual(current.currentAsk);
              return;
            }
            expect(negotiator.currentAsk).toBeLessThanOrEqual(current.currentAsk);
            expect(negotiator.currentAsk).toBeGreaterThanOrEqual(n.reservePrice);
            expect(negotiator.patience).toBeLessThan(current.patience);
            if (outcome.kind === 'refused') {
              expect(negotiator.patience).toBe(0);
              return;
            }
            current = negotiator;
          }
        },
      ),
    );
  });
  it('a lowball never costs less patience than a fair counter', async () => {
    await fc.assert(
      fc.property(negotiatorArb, (n) => {
        const low = respondToOffer(n, 0n).negotiator.patience;
        const fair = respondToOffer(n, n.reservePrice).negotiator.patience;
        return low <= fair;
      }),
    );
  });
});

describe('floor-for-land', () => {
  it('owners ask a trait-based share that better reputation lowers, within bounds', async () => {
    expect(floorForLandShareBp('stubborn', 5_000)).toBe(5_200);
    expect(floorForLandShareBp('hasty', 5_000)).toBe(4_200);
    expect(floorForLandShareBp('suspicious', 7_000)).toBe(4_400);
    expect(floorForLandShareBp('suspicious', 3_000)).toBe(5_000);
    expect(floorForLandShareBp('hasty', 10_000)).toBe(NEGOTIATION.floorForLandMinShareBp);
    expect(floorForLandShareBp('stubborn', 0)).toBe(5_950);
    expect(() => floorForLandShareBp('stubborn', 0.5)).toThrow(RangeError);
  });
  it('landownerUnits rounds half up and never exceeds the count', async () => {
    expect(landownerUnits(10, 4_500)).toBe(5);
    expect(landownerUnits(7, 4_000)).toBe(3);
    expect(landownerUnits(1, 10_000)).toBe(1);
    expect(landownerUnits(0, 5_000)).toBe(0);
    expect(() => landownerUnits(-1, 5_000)).toThrow(RangeError);
  });
});
