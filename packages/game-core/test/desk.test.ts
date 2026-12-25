import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  DESK,
  ORDER_KINDS,
  constructionCostIndexBp,
  orderBonus,
  orderLateFee,
  tenderEstimate,
} from '@tycoon/economy';
import {
  GameError,
  acceptOrder,
  advance,
  applyIntent,
  baseCostPerM2,
  declineOrder,
  deskSource,
  deliveryOf,
  facilityQuote,
  incomeStatement,
  loadGame,
  migrateV16ToV17,
  newDesk,
  openOrders,
  orderComes,
  orderCost,
  ownCostIndexBp,
  ownPlants,
  parseIntent,
  rushContract,
  runningOrders,
  saveGame,
  trustOf,
  type Contract,
  type Facility,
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

const quiet = (seed = 2): GameState => noRivals(flatMarket(richGame(seed)));

/** A quiet company with its first order just in. */
function ordered(seed = 2): GameState {
  const s = quiet(seed);
  return advance(s, s.desk.nextOrderAtMs - s.nowMs);
}

/** The first order accepted, with the setback the test wants. */
function working(setback: { afterDays: number; days: number } | null, seed = 2) {
  const s = ordered(seed);
  const won = acceptOrder(s, openOrders(s)[0]!.id);
  const contract: Contract = {
    ...runningOrders(won)[0]!,
    setback:
      setback === null ? null : { atMs: won.nowMs + setback.afterDays * DAY, days: setback.days },
  };
  return { s: { ...won, contracts: { [contract.id]: contract } }, contract };
}

function plant(id: string, kind: Facility['kind'], status: Facility['status']): Facility {
  return { id, kind, status } as Facility;
}

describe('own materials', () => {
  const s = quiet();
  const withPlants = (...list: Facility[]): GameState => ({
    ...s,
    facilities: Object.fromEntries(list.map((f) => [f.id, f])),
  });

  it('get cheaper only with open plants', () => {
    expect(ownCostIndexBp(s)).toBe(constructionCostIndexBp(s.market));
    const building = withPlants(plant('f1', 'cement_plant', 'building'));
    expect(ownPlants(building, 'cement')).toBe(0);
    expect(ownCostIndexBp(building)).toBe(ownCostIndexBp(s));
    const cement = withPlants(plant('f1', 'cement_plant', 'open'));
    expect(ownPlants(cement, 'cement')).toBe(1);
    expect(ownPlants(cement, 'rebar')).toBe(0);
    // 15 % off an 8 % share of the cost.
    expect(ownCostIndexBp(cement)).toBe(ownCostIndexBp(s) - 120);
    const both = withPlants(
      plant('f1', 'cement_plant', 'open'),
      plant('f2', 'steel_mill', 'open'),
      plant('f3', 'steel_mill', 'open'),
    );
    // A second mill makes rebar 20 % cheaper: 2.4 % of the cost.
    expect(ownCostIndexBp(both)).toBe(ownCostIndexBp(s) - 120 - 240);
  });

  it('lower what the company pays for homes, facilities and orders', () => {
    const both = withPlants(plant('f1', 'cement_plant', 'open'), plant('f2', 'steel_mill', 'open'));
    expect(baseCostPerM2(both)).toBeLessThan(baseCostPerM2(s));
    expect(facilityQuote(both, 'mall').cost).toBeLessThan(facilityQuote(s, 'mall').cost);
    expect(orderCost(both, { m2: 1_000 })).toBeLessThan(orderCost(s, { m2: 1_000 }));
    expect(orderCost(s, { m2: 1_000 })).toBe(
      tenderEstimate(1_000, constructionCostIndexBp(s.market)),
    );
  });
});

describe('orders', () => {
  it('start some days in and depend on the seed', () => {
    const d = newDesk(5, 3 * DAY, DAY);
    expect(newDesk(5, 3 * DAY, DAY)).toEqual(d);
    expect(d).toMatchObject({ offers: [], made: 0 });
    expect(d.nextOrderAtMs).toBeGreaterThanOrEqual(3 * DAY + DESK.firstDays[0] * DAY);
    expect(d.nextOrderAtMs).toBeLessThanOrEqual(3 * DAY + DESK.firstDays[1] * DAY);
  });

  it('come in at the market price, wait and expire', () => {
    const s = ordered();
    const [order] = openOrders(s);
    expect(order).toMatchObject({ id: 'order-1', atMs: s.nowMs });
    expect(ORDER_KINDS).toContain(order!.kind);
    expect(s.districts[order!.districtId]).toBeDefined();
    expect(order!.price).toBeGreaterThan(orderCost(s, order!));
    expect(openOrders({ ...s, nowMs: order!.expiresAtMs })).toEqual([]);
    expectCode(() => acceptOrder({ ...s, nowMs: order!.expiresAtMs }, order!.id), 'NOT_FOUND');
  });

  it('stop at three waiting, and need a district', () => {
    const s = ordered();
    const [order] = openOrders(s);
    const far = { ...order!, expiresAtMs: s.nowMs + 900 * DAY };
    const full = {
      ...s,
      desk: { ...s.desk, offers: [far, { ...far, id: 'order-2' }, { ...far, id: 'order-3' }] },
    };
    const after = orderComes(full, deskSource(full), s.nowMs + DAY);
    expect(after.offers).toEqual(full.desk.offers);
    expect(after.made).toBe(s.desk.made);
    expect(after.nextOrderAtMs).toBeGreaterThan(s.nowMs + DAY);
    // An expired one makes room.
    expect(orderComes(full, deskSource(full), far.expiresAtMs).offers).toHaveLength(1);
    expect(orderComes(s, { ...deskSource(s), districtIds: [] }, s.nowMs).made).toBe(1);
  });

  it('can be turned down', () => {
    const s = ordered();
    const next = applyIntent(s, parseIntent({ type: 'declineOrder', orderId: 'order-1' }));
    expect(openOrders(next)).toEqual([]);
    expect(next.cash).toBe(s.cash);
    expectCode(() => declineOrder(next, 'order-1'), 'NOT_FOUND');
  });
});

describe('private jobs', () => {
  it('start with the cost paid, even while banned from state work', () => {
    const s = ordered();
    const [order] = openOrders(s);
    const banned = { ...s, sanctions: { ...s.sanctions, banUntilMs: s.nowMs + 90 * DAY } };
    const next = applyIntent(banned, parseIntent({ type: 'acceptOrder', orderId: order!.id }));
    const [job] = runningOrders(next);
    expect(next.cash).toBe(s.cash - orderCost(s, order!));
    expect(job).toMatchObject({
      tenderId: 'order-1',
      kind: order!.kind,
      client: order!.client,
      bid: order!.price,
      dueAtMs: s.nowMs + order!.durationDays * DAY,
      status: 'running',
    });
    expect(openOrders(next)).toEqual([]);
    expectCode(() => acceptOrder({ ...s, cash: 0n }, order!.id), 'INSUFFICIENT_CASH');
  });

  it('meet a setback now and then, inside the work time', () => {
    const s = ordered();
    let hit = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const next = acceptOrder({ ...s, desk: { ...s.desk, rngState: seed * 7_919 } }, 'order-1');
      const { setback, finishAtMs } = runningOrders(next)[0]!;
      if (setback === null) continue;
      hit += 1;
      expect(setback.atMs).toBeGreaterThan(s.nowMs);
      expect(setback.atMs).toBeLessThan(finishAtMs);
    }
    expect(hit).toBeGreaterThan(30);
    expect(hit).toBeLessThan(95);
  });

  it('run three at a time', () => {
    const { s, contract } = working(null);
    const [order] = openOrders(ordered());
    const jobs = ['x1', 'x2', 'x3'].map((id) => [id, { ...contract, id }]);
    const full = {
      ...s,
      desk: { ...s.desk, offers: [order!] },
      contracts: Object.fromEntries(jobs),
    };
    expectCode(() => acceptOrder(full, order!.id), 'DESK_FULL');
  });

  it('pay a bonus and reputation on time, and leave the state’s trust alone', () => {
    const { s, contract } = working(null);
    const before = advance(s, contract.finishAtMs - s.nowMs - 1);
    const done = advance(before, 1);
    expect(deliveryOf(contract, DAY).paid).toBe(contract.bid + orderBonus(contract.bid));
    expect(done.cash - before.cash).toBe(contract.bid + orderBonus(contract.bid));
    expect(done.reputationBp - before.reputationBp).toBe(DESK.onTimeReputationBp);
    expect(done.stateWork.onTime).toBe(0);
    expect(trustOf({ ...done, reputationBp: 5_000 })).toBe(trustOf({ ...s, reputationBp: 5_000 }));
    expect(incomeStatement(done, 'all').contractRevenue).toBe(
      contract.bid + orderBonus(contract.bid),
    );
  });

  it('a setback makes them late: a fee and lost reputation', () => {
    const { s, contract } = working({ afterDays: 10, days: 12 });
    const hit = advance(s, 10 * DAY);
    expect(hit.contracts[contract.id]).toMatchObject({
      setback: null,
      finishAtMs: contract.dueAtMs + 12 * DAY,
      dueAtMs: contract.dueAtMs,
    });
    expect(hit.inbox.find((m) => m.kind === 'order_delayed')).toMatchObject({
      refId: contract.id,
      detail: '12',
    });
    const before = advance(hit, contract.dueAtMs + 12 * DAY - hit.nowMs - 1);
    expect(before.contracts[contract.id]!.status).toBe('running');
    const done = advance(before, 1);
    expect(done.contracts[contract.id]!.status).toBe('completed');
    expect(done.cash - before.cash).toBe(contract.bid - orderLateFee(contract.bid, 12));
    expect(done.reputationBp - before.reputationBp).toBe(DESK.lateReputationBp);
    expect(done.stateWork.late).toBe(0);
    // In one jump it ends the same.
    expect(advance(s, done.nowMs - s.nowMs)).toEqual(done);
  });

  it('extra crews win the days back', () => {
    const { s, contract } = working({ afterDays: 10, days: 12 });
    const rushed = rushContract(advance(s, 10 * DAY), contract.id);
    const done = advance(rushed, contract.dueAtMs - rushed.nowMs);
    expect(done.contracts[contract.id]!.status).toBe('completed');
    expect(done.reputationBp).toBe(rushed.reputationBp + DESK.onTimeReputationBp);
  });

  it('advance in any split gives the same game', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 40 }),
        fc.nat(300 * DAY),
        fc.nat(300 * DAY),
        (seed, a, b) => {
          const s = acceptOrder(ordered(seed), 'order-1');
          expect(advance(s, a + b)).toEqual(advance(advance(s, a), b));
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('schema 17', () => {
  it('opens the desk and marks old contracts as public work', () => {
    const { s, contract } = working(null);
    const json = JSON.parse(saveGame(s)) as Record<string, unknown>;
    const old = { ...contract, client: undefined, setback: undefined, bid: { $bigint: '5' } };
    const raw = { ...json, desk: undefined, contracts: { [contract.id]: old } };
    const next = migrateV16ToV17(raw);
    expect(next['desk']).toEqual(newDesk(s.seed, s.nowMs, s.msPerGameDay));
    expect(next['contracts']).toEqual({ [contract.id]: { ...old, client: null, setback: null } });
    const loaded = loadGame(
      JSON.stringify({ ...json, schemaVersion: 16, desk: undefined, contracts: {} }),
    );
    expect(loaded.desk).toEqual(newDesk(s.seed, s.nowMs, s.msPerGameDay));
  });

  it('leaves a broken save for the shape check', () => {
    const json = JSON.parse(saveGame(quiet())) as Record<string, unknown>;
    for (const bad of [{ seed: 'x' }, { nowMs: null }, { msPerGameDay: 0 }, { contracts: [] }]) {
      const raw = { ...json, desk: undefined, ...bad };
      expect(migrateV16ToV17(raw)).toBe(raw);
    }
    expect(() => loadGame(JSON.stringify({ ...json, desk: undefined }))).toThrow(GameError);
  });
});
