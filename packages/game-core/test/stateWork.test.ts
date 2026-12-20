import { describe, expect, it } from 'vitest';
import {
  MEGA_TENDER_KINDS,
  STATE_WORK,
  constructionCostIndexBp,
  createRng,
  holdingThreshold,
  lateFee,
  rollCrisisKind,
  rushCost,
  stateTrust,
  tenderEstimate,
} from '@tycoon/economy';
import {
  GameError,
  acceptStateOffer,
  advance,
  applyIntent,
  awardContract,
  contractDelayDays,
  declineStateOffer,
  deliveryOf,
  foundHolding,
  newStateWork,
  openStateOffer,
  parseIntent,
  rushContract,
  rushQuote,
  stateLooks,
  strikeCrisis,
  trustLevel,
  trustOf,
  type Contract,
  type GameErrorCode,
  type GameState,
} from '../src/index';
import { DAY, flatMarket, noRivals, richGame } from './helpers';

function expectCode(fn: () => unknown, code: GameErrorCode) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

/** A quiet company the state trusts this much (by reputation and on-time work). */
function trusted(reputationBp: number, onTime = 0, seed = 2): GameState {
  const s = noRivals(flatMarket(richGame(seed)));
  return { ...s, reputationBp, stateWork: { ...s.stateWork, onTime } };
}

/** The company `trusted` makes with an offer open now. */
function offered(level: 1 | 2 = 1): GameState {
  const s = level === 1 ? trusted(8_000, 1) : trusted(10_000, 4);
  return advance(s, s.stateWork.nextOfferAtMs - s.nowMs);
}

function district(s: GameState): string {
  return Object.keys(s.districts).sort()[0] as string;
}

/** A 30-day contract of the company's own, won now. */
function contracted(s: GameState, tenderId = 't9'): { s: GameState; contract: Contract } {
  const next = awardContract(s, {
    tenderId,
    kind: 'school',
    districtId: district(s),
    m2: 1_000,
    durationDays: 30,
    bid: 1_000_000_00n,
    cost: 800_000_00n,
  });
  return { s: next, contract: Object.values(next.contracts).at(-1)! };
}

function delayed(s: GameState, contract: Contract, days: number): GameState {
  return {
    ...s,
    contracts: {
      ...s.contracts,
      [contract.id]: { ...contract, finishAtMs: contract.finishAtMs + days * DAY },
    },
  };
}

describe('the state’s record of a company', () => {
  it('starts empty, with the first look 60-120 days away', () => {
    const w = newStateWork(5, 3 * DAY, DAY);
    expect(newStateWork(5, 3 * DAY, DAY)).toEqual(w);
    expect(newStateWork(6, 3 * DAY, DAY)).not.toEqual(w);
    expect(w).toMatchObject({ onTime: 0, late: 0, offer: null, offers: 0 });
    expect(w.nextOfferAtMs).toBeGreaterThanOrEqual(3 * DAY + STATE_WORK.gapDays[0] * DAY);
    expect(w.nextOfferAtMs).toBeLessThanOrEqual(3 * DAY + STATE_WORK.gapDays[1] * DAY);
  });

  it('trusts reputation and on-time work, not cheating', () => {
    const s = trusted(8_000, 2);
    expect(trustOf(s)).toBe(stateTrust({ reputationBp: 8_000, onTime: 2, late: 0, offences: 0 }));
    expect(trustLevel(trusted(5_000))).toBe(0);
    expect(trustLevel(trusted(8_000, 1))).toBe(1);
    expect(trustLevel(trusted(10_000, 4))).toBe(2);
    const caught = { ...s, sanctions: { ...s.sanctions, offences: 1 } };
    expect(trustOf(caught)).toBe(trustOf(s) - STATE_WORK.cleanPoints - STATE_WORK.offencePoints);
  });
});

describe('state offers', () => {
  it('go only to a trusted company that is not banned', () => {
    const low = trusted(5_000);
    const look = stateLooks(low, low.stateWork.nextOfferAtMs);
    expect(look.offer).toBeNull();
    expect(look.stateWork.offers).toBe(0);
    expect(look.stateWork.nextOfferAtMs).toBeGreaterThan(low.stateWork.nextOfferAtMs);
    const s = trusted(10_000, 4);
    const at = s.stateWork.nextOfferAtMs;
    const banned = { ...s, sanctions: { ...s.sanctions, banUntilMs: at + 1 } };
    expect(stateLooks(banned, at).offer).toBeNull();
    expect(stateLooks({ ...s, districts: {} }, at).offer).toBeNull();
  });

  it('are big, long and priced at a fixed profit over today’s cost', () => {
    const s = trusted(10_000, 4);
    const at = s.stateWork.nextOfferAtMs;
    const { offer, stateWork } = stateLooks(s, at);
    expect(stateLooks(s, at)).toEqual({ offer, stateWork });
    expect(offer).not.toBeNull();
    expect(MEGA_TENDER_KINDS).toContain(offer!.kind);
    expect(s.districts[offer!.districtId]).toBeDefined();
    expect(offer).toMatchObject({ id: 'state:1', atMs: at });
    expect(offer!.expiresAtMs).toBe(at + STATE_WORK.answerDays * DAY);
    expect(offer!.durationDays).toBeGreaterThanOrEqual(STATE_WORK.durationDays[0]);
    expect(offer!.cost).toBe(tenderEstimate(offer!.m2, constructionCostIndexBp(s.market)));
    expect(offer!.price).toBe(offer!.cost + (offer!.cost * BigInt(offer!.marginBp)) / 10_000n);
    expect(stateWork).toMatchObject({ offer, offers: 1 });
  });

  it('arrive in the inbox as time passes, one every few months', () => {
    const s = trusted(8_000, 1);
    const first = advance(s, s.stateWork.nextOfferAtMs - s.nowMs);
    const offer = openStateOffer(first)!;
    expect(first.inbox.at(-1)).toMatchObject({
      kind: 'state_offer',
      refId: offer.id,
      amount: offer.price,
      detail: `${offer.kind}:${offer.districtId}`,
    });
    // A whole year in one step or in two: the same looks and offers.
    const year = advance(s, 365 * DAY);
    expect(advance(advance(s, 200 * DAY), 165 * DAY).stateWork).toEqual(year.stateWork);
    expect(year.stateWork.offers).toBeGreaterThanOrEqual(3);
    expect(year.inbox.filter((m) => m.kind === 'state_offer')).toHaveLength(year.stateWork.offers);
  });

  it('can be taken: the cost is paid now and the fixed price on delivery', () => {
    const s = offered();
    const offer = openStateOffer(s)!;
    const taken = applyIntent(s, parseIntent({ type: 'acceptStateOffer' }));
    expect(taken.contracts).toEqual(acceptStateOffer(s).contracts);
    const contract = Object.values(taken.contracts).at(-1)!;
    expect(contract).toMatchObject({
      tenderId: offer.id,
      kind: offer.kind,
      bid: offer.price,
      cost: offer.cost,
      shareBp: 10_000,
      dueAtMs: s.nowMs + offer.durationDays * DAY,
    });
    expect(taken.cash).toBe(s.cash - offer.cost);
    expect(taken.stateWork.offer).toBeNull();
    expectCode(() => acceptStateOffer(taken), 'NO_STATE_OFFER');
    expectCode(() => acceptStateOffer({ ...s, cash: 0n }), 'INSUFFICIENT_CASH');
  });

  it('can be turned down, and run out after the answer time', () => {
    const s = offered(2);
    const declined = applyIntent(s, parseIntent({ type: 'declineStateOffer' }));
    expect(declined.stateWork).toEqual(declineStateOffer(s).stateWork);
    expect(declined.stateWork.offer).toBeNull();
    expect(trustOf(declined)).toBe(trustOf(s));
    expectCode(() => declineStateOffer(declined), 'NO_STATE_OFFER');
    const late = advance(s, STATE_WORK.answerDays * DAY);
    expect(openStateOffer(late)).toBeNull();
    expectCode(() => acceptStateOffer(late), 'NO_STATE_OFFER');
  });

  it('lapse when the company starts over as a holding; the record stays', () => {
    const s = offered();
    const record = { ...s.stateWork, onTime: 3, late: 1 };
    const fresh = foundHolding({
      ...s,
      stateWork: record,
      cash: holdingThreshold(s.holding.stars)!,
    });
    expect(fresh.stateWork).toEqual({ ...record, offer: null });
  });
});

describe('delivery', () => {
  it('on time is paid in full and goes on the record', () => {
    const { s, contract } = contracted(trusted(5_000));
    expect(contract.dueAtMs).toBe(contract.finishAtMs);
    const done = advance(s, 30 * DAY);
    expect(done.cash).toBe(s.cash + contract.bid);
    expect(done.stateWork).toMatchObject({ onTime: 1, late: 0 });
    expect(done.inbox.at(-1)).toMatchObject({ kind: 'contract_done', amount: contract.bid });
  });

  it('late is fined for each day and costs trust', () => {
    const { s: won, contract } = contracted(trusted(8_000, 1));
    const s = delayed(won, contract, 12);
    const late = s.contracts[contract.id]!;
    expect(contractDelayDays(late, DAY)).toBe(12);
    const fee = lateFee(contract.bid, 12);
    expect(deliveryOf(late, DAY)).toEqual({ paid: contract.bid - fee, fee, lateDays: 12 });
    // Nothing is paid at the due date: the work is not done.
    expect(advance(s, 30 * DAY).cash).toBe(s.cash);
    const done = advance(s, 42 * DAY);
    expect(done.cash).toBe(s.cash + contract.bid - fee);
    expect(done.stateWork).toMatchObject({ onTime: 1, late: 1 });
    expect(trustOf(done)).toBeLessThan(trustOf(s));
    const messages = done.inbox.slice(-2);
    expect(messages[0]).toMatchObject({ kind: 'contract_late', amount: fee, detail: '12' });
    expect(messages[1]).toMatchObject({ kind: 'contract_done', amount: contract.bid - fee });
  });

  it('can be rushed back to the due date at a price', () => {
    const { s: won, contract } = contracted(trusted(5_000));
    expect(rushQuote(won, contract.id)).toBe(0n);
    expectCode(() => rushContract(won, contract.id), 'NOT_LATE');
    const s = delayed(won, contract, 10);
    const cost = rushCost(contract.cost, 10);
    expect(rushQuote(s, contract.id)).toBe(cost);
    expectCode(() => rushContract({ ...s, cash: cost - 1n }, contract.id), 'INSUFFICIENT_CASH');
    expectCode(() => rushContract(s, 'c999'), 'NOT_FOUND');
    const rushed = applyIntent(s, parseIntent({ type: 'rushContract', contractId: contract.id }));
    expect(rushed.contracts).toEqual(rushContract(s, contract.id).contracts);
    expect(rushed.cash).toBe(s.cash - cost);
    expect(rushed.contracts[contract.id]!.finishAtMs).toBe(contract.dueAtMs);
    expect(advance(rushed, 30 * DAY).stateWork.onTime).toBe(1);
    // Past the due date the work is done now.
    const overdue = advance(s, 35 * DAY);
    const now = rushContract(overdue, contract.id);
    expect(now.contracts[contract.id]!.finishAtMs).toBe(overdue.nowMs);
    expect(advance(now, 0).stateWork.late).toBe(1);
    // A delivered contract has nothing to rush.
    expect(rushQuote(advance(s, 40 * DAY), contract.id)).toBe(0n);
  });
});

describe('quakes and public work', () => {
  /** A generator state whose earthquake hits the running contract. */
  function hittingSeed(s: GameState, id: string): number {
    for (let seed = 1; seed < 20_000; seed++) {
      if (rollCrisisKind(createRng(seed)) !== 'earthquake') continue;
      const next = strikeCrisis({ ...s, hazards: { ...s.hazards, rngState: seed } });
      if (next.contracts[id] !== s.contracts[id]) return seed;
    }
    throw new Error('no such quake');
  }

  it('delay running work in the province and cost the work done', () => {
    const { s: won, contract } = contracted(trusted(5_000));
    // A second, finished contract is left alone.
    const two = {
      ...won,
      contracts: {
        ...won.contracts,
        old: { ...contract, id: 'old', tenderId: 'old', status: 'completed' as const },
      },
    };
    const mid = advance(two, 15 * DAY);
    const seed = hittingSeed(mid, contract.id);
    const quaked = strikeCrisis({ ...mid, hazards: { ...mid.hazards, rngState: seed } });
    const hit = quaked.contracts[contract.id]!;
    expect(hit.finishAtMs).toBeGreaterThan(contract.finishAtMs);
    expect(hit.dueAtMs).toBe(contract.dueAtMs);
    expect(quaked.contracts['old']).toBe(mid.contracts['old']);
    expect(quaked.cash).toBeLessThanOrEqual(mid.cash);
    // Inside advance: the old delivery is skipped and the late one paid once.
    const planned = {
      ...mid,
      hazards: { ...mid.hazards, rngState: seed, nextCrisisAtMs: mid.nowMs + DAY },
    };
    const run = advance(planned, 400 * DAY);
    const done = run.inbox.filter((m) => m.kind === 'contract_done' && m.refId === contract.id);
    expect(done).toHaveLength(1);
    expect(run.contracts[contract.id]!.status).toBe('completed');
    expect(advance(advance(planned, 20 * DAY), 380 * DAY).cash).toBe(run.cash);
  });
});
