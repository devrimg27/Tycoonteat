import { describe, expect, it } from 'vitest';
import {
  NEGOTIATION,
  OWNER_TRAITS,
  applyBp,
  createRng,
  floorForLandShareBp,
  landownerUnits,
  titleDeedFee,
  type OwnerTrait,
} from '@tycoon/economy';
import {
  GameError,
  OWNER_FIRST_NAMES,
  OWNER_LAST_NAMES,
  acceptFloorForLand,
  advance,
  buyPlot,
  createSeller,
  currentSeller,
  isRefusing,
  makeOffer,
  netWorth,
  rentUnit,
  requestFloorForLand,
  sellUnit,
  startProject,
  walkAway,
  type GameState,
  type Plot,
} from '../src/index';
import { DAY, bigPlot, richGame } from './helpers';

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
  }
}

/** First market plot whose owner has the given trait (searching several seeds). */
function withTrait(trait: OwnerTrait): { s: GameState; plot: Plot } {
  for (let seed = 1; seed < 50; seed++) {
    const s = richGame(seed);
    const plot = Object.values(s.plots).find(
      (p) => p.owner === 'market' && p.seller?.negotiator.trait === trait,
    );
    if (plot) return { s, plot };
  }
  throw new Error(`no ${trait} owner`);
}

const seller = (s: GameState, id: string) => s.plots[id]!.seller!;

describe('createSeller', () => {
  it('rolls a fictional owner with a trait-driven hidden reserve', () => {
    const rng = createRng(4);
    const a = createSeller(rng, 1_000_000n);
    const [first, last] = a.name.split(' ');
    expect(OWNER_FIRST_NAMES).toContain(first);
    expect(OWNER_LAST_NAMES).toContain(last);
    expect(OWNER_TRAITS).toContain(a.negotiator.trait);
    expect(a.negotiator.currentAsk).toBe(1_000_000n);
    expect(a.negotiator.reservePrice).toBeLessThan(1_000_000n);
    expect(a).toMatchObject({
      refusesUntilMs: null,
      lastOffer: null,
      lastOutcome: null,
      floorForLandShareBp: null,
    });
    // Deterministic for the same generator state.
    expect(createSeller(createRng(4), 1_000_000n)).toEqual(a);
  });
  it('every trait appears across a new game', () => {
    const traits = new Set(Object.values(richGame().plots).map((p) => p.seller?.negotiator.trait));
    for (const t of OWNER_TRAITS) expect(traits).toContain(t);
  });
});

describe('refusal window', () => {
  it('is evaluated lazily and restores patience once over', () => {
    const base = createSeller(createRng(1), 500_000n);
    const angry = {
      ...base,
      negotiator: { ...base.negotiator, patience: 0 },
      refusesUntilMs: 3 * DAY,
      lastOffer: 1n,
      lastOutcome: { kind: 'refused' as const, patienceLost: 1 },
    };
    expect(isRefusing(base, 0)).toBe(false);
    expect(isRefusing(angry, 3 * DAY - 1)).toBe(true);
    expect(isRefusing(angry, 3 * DAY)).toBe(false);
    expect(currentSeller(base, 10 * DAY)).toBe(base);
    expect(currentSeller(angry, 3 * DAY - 1)).toBe(angry);
    expect(currentSeller(angry, 3 * DAY)).toEqual({
      ...angry,
      negotiator: { ...angry.negotiator, patience: angry.negotiator.maxPatience },
      refusesUntilMs: null,
      lastOffer: null,
      lastOutcome: null,
    });
  });
});

describe('makeOffer', () => {
  it('buys at the ask when the offer meets it, never paying more than asked', () => {
    const { s, plot } = withTrait('hasty');
    const s1 = makeOffer(s, plot.id, plot.askingPrice + 1_000n);
    const total = plot.askingPrice + titleDeedFee(plot.askingPrice).buyer;
    expect(s1.cash).toBe(s.cash - total);
    expect(s1.plots[plot.id]).toMatchObject({
      owner: 'player',
      seller: null,
      purchasePrice: total,
      landShareBp: 0,
    });
    expect(s1.inbox.at(-1)).toMatchObject({ kind: 'plot_bought', refId: plot.id, amount: total });
  });

  it('counters twice and then sells at the lowered ask', () => {
    const { s, plot } = withTrait('stubborn');
    const offer = applyBp(plot.askingPrice, 9_000);
    const s1 = makeOffer(s, plot.id, offer);
    const first = seller(s1, plot.id);
    expect(first.lastOutcome?.kind).toBe('counter');
    expect(first.lastOffer).toBe(offer);
    expect(first.negotiator.currentAsk).toBeLessThan(plot.askingPrice);
    expect(first.negotiator.patience).toBe(plot.seller!.negotiator.patience - 1);
    const s2 = makeOffer(s1, plot.id, offer);
    const second = seller(s2, plot.id);
    expect(second.lastOutcome?.kind).toBe('counter');
    expect(second.negotiator.currentAsk).toBeLessThanOrEqual(first.negotiator.currentAsk);
    expect(second.negotiator.currentAsk).toBeGreaterThanOrEqual(second.negotiator.reservePrice);
    const price = second.negotiator.currentAsk;
    const s3 = makeOffer(s2, plot.id, price);
    expect(s3.plots[plot.id]!.owner).toBe('player');
    expect(s3.plots[plot.id]!.purchasePrice).toBe(price + titleDeedFee(price).buyer);
  });

  it('treats a lowball as an insult and refuses for 3 game days at zero patience', () => {
    const { s, plot } = withTrait('suspicious');
    const lowball = applyBp(plot.askingPrice, 5_000);
    const s1 = makeOffer(s, plot.id, lowball);
    expect(seller(s1, plot.id).lastOutcome).toMatchObject({ kind: 'insulted', patienceLost: 3 });
    expect(seller(s1, plot.id).negotiator.currentAsk).toBe(plot.askingPrice);
    let st = s1;
    while (!isRefusing(seller(st, plot.id), st.nowMs)) {
      st = makeOffer(st, plot.id, lowball);
    }
    expect(seller(st, plot.id).lastOutcome?.kind).toBe('refused');
    expect(seller(st, plot.id).refusesUntilMs).toBe(st.nowMs + NEGOTIATION.refusalDays * DAY);
    expectCode(() => makeOffer(st, plot.id, plot.askingPrice), 'OWNER_REFUSES');
    expectCode(() => buyPlot(st, plot.id), 'OWNER_REFUSES');
    expectCode(() => requestFloorForLand(st, plot.id), 'OWNER_REFUSES');
    expectCode(() => acceptFloorForLand(st, plot.id), 'OWNER_REFUSES');
    // Walking away is always possible and keeps the refusal.
    expect(isRefusing(seller(walkAway(st, plot.id), plot.id), st.nowMs)).toBe(true);
    const later = advance(st, NEGOTIATION.refusalDays * DAY);
    const fresh = makeOffer(later, plot.id, plot.askingPrice);
    expect(fresh.plots[plot.id]!.owner).toBe('player');
  });

  it('rejects invalid, unaffordable and not-for-sale offers', () => {
    const { s, plot } = withTrait('hasty');
    expectCode(() => makeOffer(s, plot.id, 0n), 'INVALID_INPUT');
    expectCode(
      () => makeOffer({ ...s, cash: plot.askingPrice }, plot.id, plot.askingPrice),
      'INSUFFICIENT_CASH',
    );
    expectCode(() => makeOffer(s, 'nope', 1n), 'NOT_FOUND');
    const owned = buyPlot(s, plot.id);
    expectCode(() => makeOffer(owned, plot.id, 1n), 'NOT_FOR_SALE');
    expectCode(() => walkAway(owned, plot.id), 'NOT_FOR_SALE');
  });
});

describe('walkAway', () => {
  it('clears the open offer but keeps the lowered ask and lost patience', () => {
    const { s, plot } = withTrait('stubborn');
    const s1 = makeOffer(s, plot.id, applyBp(plot.askingPrice, 9_000));
    const s2 = walkAway(s1, plot.id);
    expect(seller(s2, plot.id)).toEqual({
      ...seller(s1, plot.id),
      lastOffer: null,
      lastOutcome: null,
    });
  });
});

describe('floor-for-land (kat karşılığı)', () => {
  it('owner names a share; accepting takes the plot without cash', () => {
    const { s, plot } = withTrait('hasty');
    expectCode(() => acceptFloorForLand(s, plot.id), 'NO_FLOOR_FOR_LAND_OFFER');
    const s1 = requestFloorForLand(s, plot.id);
    const share = floorForLandShareBp('hasty', s.reputationBp);
    expect(seller(s1, plot.id).floorForLandShareBp).toBe(share);
    const s2 = acceptFloorForLand(s1, plot.id);
    expect(s2.cash).toBe(s.cash);
    expect(s2.plots[plot.id]).toMatchObject({
      owner: 'player',
      seller: null,
      landShareBp: share,
      purchasePrice: 0n,
    });
    expect(s2.inbox.at(-1)).toMatchObject({ kind: 'plot_bought', amount: 0n });
    // Only the company's share of the land counts toward net worth.
    const land = (plot.askingPrice * BigInt(10_000 - share)) / 10_000n;
    expect(netWorth(s2).land).toBe(land);
  });

  it('gives the owner their share of each unit type, which the player cannot sell or rent', () => {
    const base = richGame();
    const plot = bigPlot(base);
    const s1 = acceptFloorForLand(requestFloorForLand(base, plot.id), plot.id);
    const share = s1.plots[plot.id]!.landShareBp;
    const mix = { '1+1': 3, '2+1': 4, '3+1': 2, luxury: 1 } as const;
    const s2 = startProject(s1, {
      plotId: plot.id,
      mix,
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    const units = Object.values(s2.units);
    for (const [type, count] of Object.entries(mix)) {
      const owners = units.filter((u) => u.type === type && u.status === 'landowner');
      expect(owners).toHaveLength(landownerUnits(count, share));
    }
    const landowner = units.find((u) => u.status === 'landowner')!;
    const done = advance(s2, 2_000 * DAY);
    expectCode(() => sellUnit(done, landowner.id), 'UNIT_NOT_AVAILABLE');
    expectCode(() => rentUnit(done, landowner.id), 'UNIT_NOT_AVAILABLE');
    const before = netWorth(done).units;
    const all = Object.values(done.units).filter((u) => u.status === 'unsold').length;
    expect(all).toBe(units.length - units.filter((u) => u.status === 'landowner').length);
    expect(before).toBeGreaterThan(0n);
  });
});
