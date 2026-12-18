import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  BUYER_TRAIT_PROFILES,
  OWNER_TRAITS,
  OWNER_TRAIT_PROFILES,
  createBuyerNegotiator,
  createRng,
  isHighball,
  maxAsk,
  respond,
  respondToAsk,
  respondToOffer,
  tl,
  type Negotiator,
} from '../src/index';

const buyer: Negotiator = {
  trait: 'hasty',
  reservePrice: tl(10_000_000),
  currentAsk: tl(9_000_000),
  patience: 3,
  maxPatience: 3,
};

describe('createBuyerNegotiator', () => {
  it('rolls a reserve and an opening bid inside the trait ranges, shifted by reputation', () => {
    const value = tl(10_000_000);
    for (const trait of OWNER_TRAITS) {
      const b = BUYER_TRAIT_PROFILES[trait];
      const o = OWNER_TRAIT_PROFILES[trait];
      for (let seed = 0; seed < 100; seed++) {
        const n = createBuyerNegotiator(createRng(seed), value, trait, 5_000);
        expect(n.reservePrice).toBeGreaterThanOrEqual((value * BigInt(b.reserveBp[0])) / 10_000n);
        expect(n.reservePrice).toBeLessThanOrEqual((value * BigInt(b.reserveBp[1])) / 10_000n);
        expect(n.currentAsk).toBeGreaterThanOrEqual((value * BigInt(b.openingBidBp[0])) / 10_000n);
        expect(n.currentAsk).toBeLessThanOrEqual(n.reservePrice);
        expect(n.patience).toBeGreaterThanOrEqual(o.patience[0]);
        expect(n.patience).toBeLessThanOrEqual(o.patience[1]);
        const famous = createBuyerNegotiator(createRng(seed), value, trait, 10_000);
        expect(famous.reservePrice - n.reservePrice).toBe((value * 300n) / 10_000n);
      }
    }
    expect(() => createBuyerNegotiator(createRng(1), -1n, 'hasty', 5_000)).toThrow(RangeError);
  });

  it('never opens above its reserve', () => {
    const n = createBuyerNegotiator(createRng(3), tl(1_000_000), 'hasty', 0);
    expect(n.currentAsk).toBeLessThanOrEqual(n.reservePrice);
  });
});

describe('respondToAsk', () => {
  it('accepts an ask at or under the bid at the bid', () => {
    expect(respondToAsk(buyer, tl(8_000_000)).outcome).toEqual({
      kind: 'accepted',
      price: tl(9_000_000),
    });
  });

  it('accepts an ask close to the bid within the reserve at the ask', () => {
    const near = { ...buyer, currentAsk: tl(9_800_000) };
    expect(respondToAsk(near, tl(10_000_000)).outcome).toEqual({
      kind: 'accepted',
      price: tl(10_000_000),
    });
  });

  it('counters upward but never above the reserve', () => {
    const { negotiator, outcome } = respondToAsk(buyer, tl(11_000_000));
    expect(outcome.kind).toBe('counter');
    expect(negotiator.currentAsk).toBe(tl(10_000_000));
    expect(negotiator.patience).toBe(2);
    const step = respondToAsk(buyer, tl(10_000_000));
    expect(step.negotiator.currentAsk).toBe(tl(9_550_000));
  });

  it('takes a far too high ask as an insult', () => {
    expect(isHighball(buyer, tl(11_500_001))).toBe(true);
    expect(isHighball(buyer, tl(11_500_000))).toBe(false);
    const { negotiator, outcome } = respondToAsk(buyer, tl(12_000_000));
    expect(outcome).toEqual({ kind: 'insulted', ask: tl(9_000_000), patienceLost: 2 });
    expect(negotiator.patience).toBe(1);
  });

  it('leaves when patience runs out', () => {
    const tired = { ...buyer, patience: 1 };
    expect(respondToAsk(tired, tl(11_000_000)).outcome.kind).toBe('refused');
    expect(respondToAsk({ ...buyer, patience: 0 }, tl(1)).outcome).toEqual({
      kind: 'refused',
      patienceLost: 0,
    });
  });

  it('the ask slider goes up to 150% of the bid', () => {
    expect(maxAsk(buyer)).toBe(tl(13_500_000));
  });

  it('is the same engine as the owners’ one, mirrored', () => {
    const owner = { ...buyer, reservePrice: tl(9_000_000), currentAsk: tl(10_000_000) };
    expect(respondToOffer(owner, tl(9_500_000))).toEqual(respond(owner, tl(9_500_000), 'seller'));
    expect(respondToAsk(buyer, tl(9_500_000))).toEqual(respond(buyer, tl(9_500_000), 'buyer'));
    expect(() => respond(buyer, -1n, 'buyer')).toThrow(RangeError);
  });

  it('a buyer never pays more than its reserve or less than its bid', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: tl(20_000_000) }), (ask) => {
        const { negotiator, outcome } = respondToAsk(buyer, ask);
        expect(negotiator.currentAsk).toBeLessThanOrEqual(buyer.reservePrice);
        expect(negotiator.currentAsk).toBeGreaterThanOrEqual(buyer.currentAsk);
        if (outcome.kind === 'accepted') {
          expect(outcome.price).toBeLessThanOrEqual(buyer.reservePrice);
          expect(outcome.price).toBeGreaterThanOrEqual(buyer.currentAsk);
        }
      }),
    );
  });
});
