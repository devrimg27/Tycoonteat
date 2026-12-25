import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  WASTE,
  WASTE_MATERIALS,
  adCashReward,
  siteWaste,
  sortedWaste,
  tl,
  wasteContractFee,
  wasteDailyCost,
  wasteDailyUpkeep,
  wasteLevelCost,
  wasteRoom,
  wasteTargetPrice,
  type WasteMaterial,
} from '@tycoon/economy';
import {
  advance,
  applyIntent,
  awaySummary,
  balanceSheet,
  buildWasteCentre,
  buyPlot,
  cashFlowStatement,
  centreSmell,
  collectIncome,
  dailyOperatingProfit,
  dayNumber,
  earningPower,
  encodeIntent,
  endWasteContract,
  foundHolding,
  grantProduct,
  improveWaste,
  incomeStatement,
  loadGame,
  migrateV20ToV21,
  netWorth,
  noWaste,
  openLedger,
  openWaste,
  parseIntent,
  passTime,
  saveGame,
  sellWaste,
  setWasteTarget,
  setWasteUpkeep,
  signWaste,
  startProject,
  wasteCostPerDay,
  wasteCosts,
  wasteDensity,
  wasteFeesPerDay,
  wasteFree,
  wasteIntake,
  wasteOffers,
  wastePriceOn,
  wasteQuote,
  wasteStockValue,
  type GameState,
  type Intent,
  type WasteCentre,
} from '../src/index';
import { DAY, bigPlot, calm, flatMarket, noRivals, richGame } from './helpers';

const TOWN = 'istanbul-kadikoy';
const RURAL = 'istanbul-sile';

/** A quiet game (no rivals, no crises) with the business open and reputation for contracts. */
function open(seed = 1): GameState {
  return openWaste({ ...flatMarket(noRivals(richGame(seed))), reputationBp: 7_000 });
}

/** The same with a first-level centre in `district`, working. */
function working(seed = 1, district = RURAL): GameState {
  return passTime(buildWasteCentre(open(seed), district), WASTE.buildDays * DAY);
}

function centreOf(state: GameState): WasteCentre {
  return state.waste.centre!;
}

function withCentre(state: GameState, patch: Partial<WasteCentre>): GameState {
  return { ...state, waste: { ...state.waste, centre: { ...centreOf(state), ...patch } } };
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as { code: string }).code;
  }
  return 'none';
}

function news(state: GameState, kind: string) {
  return state.inbox.filter((m) => m.kind === kind);
}

describe('opening the waste business', () => {
  it('costs game money and needs reputation, once', () => {
    const s = { ...richGame(), reputationBp: 7_000 };
    expect(s.waste).toEqual(noWaste());
    expect(wasteQuote(s)).toEqual({
      price: tl(50_000_000),
      minReputationBp: 5_500,
      reputationOk: true,
      cashOk: true,
    });
    const opened = openWaste(s);
    expect(opened.cash).toBe(s.cash - tl(50_000_000));
    expect(opened.waste).toEqual({ openedAtMs: 0, centre: null });
    expect(news(opened, 'waste_opened')[0]).toMatchObject({ amount: tl(50_000_000) });
    expect(codeOf(() => openWaste(opened))).toBe('ALREADY_OWNED');
    expect(codeOf(() => openWaste({ ...s, reputationBp: 5_499 }))).toBe('TIER_REQUIREMENTS');
    expect(codeOf(() => openWaste({ ...s, cash: 1n }))).toBe('INSUFFICIENT_CASH');
    expect(codeOf(() => openWaste({ ...s, country: 'us' }))).toBe('INVALID_INPUT');
  });

  it('opens the very same business from the store, without price or reputation', () => {
    const s = { ...richGame(), cash: 1n, ledger: openLedger(1n), reputationBp: 100 };
    const bought = grantProduct(s, 'waste');
    expect(bought.cash).toBe(1n);
    expect(bought.waste).toEqual(openWaste({ ...richGame(), reputationBp: 7_000 }).waste);
    expect(news(bought, 'waste_opened')[0]).toMatchObject({ amount: null });
    expect(codeOf(() => grantProduct(bought, 'waste'))).toBe('ALREADY_OWNED');
  });

  it('does not change what opening the next province or country is priced by', () => {
    const s = { ...richGame(), reputationBp: 7_000 };
    expect(dailyOperatingProfit(openWaste(s))).toBe(dailyOperatingProfit(s));
    expect(earningPower(openWaste(s))).toBe(earningPower(s));
  });
});

describe('the recycling centre', () => {
  it('is built once in an opened district and starts working after a month', () => {
    const s = open();
    expect(codeOf(() => buildWasteCentre(richGame(), RURAL))).toBe('TIER_LOCKED');
    expect(codeOf(() => buildWasteCentre(s, 'ankara-cankaya'))).toBe('NOT_FOUND');
    expect(codeOf(() => buildWasteCentre({ ...s, cash: 1n }, RURAL))).toBe('INSUFFICIENT_CASH');
    expect(codeOf(() => setWasteUpkeep(s, true))).toBe('NOT_FOUND');
    const cost = wasteCosts(s).level!;
    expect(wasteCosts(s)).toEqual({ level: cost, filter: null, yard: null });
    const started = buildWasteCentre(s, RURAL);
    expect(started.cash).toBe(s.cash - cost);
    expect(centreOf(started)).toMatchObject({ level: 0, value: cost, nextInspectionDay: null });
    expect(codeOf(() => buildWasteCentre(started, TOWN))).toBe('ALREADY_OWNED');
    expect(codeOf(() => signWaste(started, TOWN, 360))).toBe('NOT_FOUND');
    expect(wasteOffers(started)[0]!.tonnes).toBe(0);
    const almost = passTime(started, 30 * DAY - 1);
    expect(centreOf(almost).level).toBe(0);
    expect(almost.cash).toBe(started.cash);
    const done = passTime(almost, 1);
    expect(centreOf(done)).toMatchObject({ level: 1, building: null });
    expect(centreOf(done).nextInspectionDay).toBeGreaterThanOrEqual(30 + 90);
    expect(news(done, 'waste_built')[0]).toMatchObject({ detail: '1' });
  });

  it('gets more levels over time, filters and yard at once, up to the last', () => {
    let s = working();
    const costs = wasteCosts(s);
    const bigger = improveWaste(s, 'level');
    expect(s.cash - bigger.cash).toBe(costs.level);
    expect(centreOf(bigger).building).toEqual({ level: 2, doneDay: 60 });
    expect(codeOf(() => improveWaste(bigger, 'level'))).toBe('INVALID_INPUT');
    // The next level's price is already quoted while this one is being built.
    expect(wasteCosts(bigger).level).toBeGreaterThan(costs.level!);
    expect(centreOf(passTime(bigger, 30 * DAY)).level).toBe(2);
    for (let i = 1; i <= 3; i++) {
      const value = centreOf(s).value;
      const filter = improveWaste(s, 'filter');
      expect(centreOf(filter)).toMatchObject({ filter: i, value: value + value / 10n });
      s = improveWaste(filter, 'yard');
      expect(centreOf(s).yard).toBe(i);
    }
    expect(codeOf(() => improveWaste(s, 'filter'))).toBe('ALREADY_OWNED');
    expect(codeOf(() => improveWaste(s, 'yard'))).toBe('ALREADY_OWNED');
    expect(codeOf(() => improveWaste(withCentre(s, { level: 5 }), 'level'))).toBe('ALREADY_OWNED');
    expect(codeOf(() => improveWaste({ ...working(), cash: 1n }, 'filter'))).toBe(
      'INSUFFICIENT_CASH',
    );
  });

  it('counts in the net worth at what it cost, with the yard at today’s prices', () => {
    const s = withCentre(working(), {
      stock: { metal: 100, plastic: 0, paper: 0, glass: 0, rubble: 0 },
    });
    const centre = centreOf(s);
    const stock = 100n * wastePriceOn(s.seed, 'metal', centre.settledDay);
    expect(wasteStockValue(centre, s.seed, centre.settledDay)).toBe(stock);
    expect(netWorth(s).waste).toBe(centre.value + stock);
    expect(balanceSheet(s).assets.waste).toBe(centre.value + stock);
    expect(balanceSheet(s).equity).toBe(netWorth(s).total);
    expect(adCashReward(netWorth(s).total)).toBeGreaterThan(0n);
  });
});

describe('municipal contracts', () => {
  it('bring the waste of a district’s people, as much as the centre can take', () => {
    const s = working();
    const offers = wasteOffers(s);
    expect(offers[0]!.waste).toBeGreaterThan(offers.at(-1)!.waste);
    const small = offers.at(-1)!;
    expect(small.tonnes).toBe(small.waste);
    let signed = signWaste(s, small.districtId, 360);
    expect(centreOf(signed).contracts).toEqual([
      {
        districtId: small.districtId,
        tonnes: small.waste,
        term: 360,
        feePerDay: wasteContractFee(small.waste, 360),
        endsDay: 390,
      },
    ]);
    expect(codeOf(() => signWaste(signed, small.districtId, 720))).toBe('ALREADY_OWNED');
    signed = signWaste(signed, offers[0]!.districtId, 720);
    expect(wasteIntake(centreOf(signed))).toBe(150);
    expect(wasteFree(centreOf(signed))).toBe(0);
    expect(wasteOffers(signed)[0]).toMatchObject({ signed: true, tonnes: 0 });
    expect(codeOf(() => signWaste(signed, offers[1]!.districtId, 360))).toBe('WASTE_FULL');
    expect(codeOf(() => signWaste({ ...s, reputationBp: 3_999 }, TOWN, 360))).toBe(
      'TIER_REQUIREMENTS',
    );
    const ended = endWasteContract(signed, small.districtId);
    expect(centreOf(ended).contracts).toHaveLength(1);
    expect(codeOf(() => endWasteContract(ended, small.districtId))).toBe('NOT_FOUND');
  });

  it('pay every day, cost every day and end with a message', () => {
    const s = signWaste(working(), TOWN, 360);
    const centre = centreOf(s);
    const fee = wasteFeesPerDay(centre);
    const cost = wasteCostPerDay(centre);
    expect(cost).toBe(wasteDailyCost(150) + wasteDailyUpkeep(centre.value));
    const later = passTime(s, 10 * DAY);
    expect(later.cash - s.cash).toBe(10n * (fee - cost));
    expect(centreOf(later).stock).toEqual(sortedWaste(1_500));
    const statement = incomeStatement(later, 'all');
    expect(statement.wasteIncome).toBe(10n * fee);
    expect(statement.expenses).toContainEqual({ flow: 'waste_cost', amount: -10n * cost });
    const cash = cashFlowStatement(later, 'all');
    expect(cash.closing).toBe(later.cash);
    expect(cash.closing - cash.opening).toBe(cash.net);
    const over = passTime(later, 360 * DAY);
    expect(centreOf(over).contracts).toEqual([]);
    expect(news(over, 'waste_ended')[0]).toMatchObject({ refId: TOWN, atMs: 390 * DAY });
    const away = awaySummary(later, over);
    expect(away.wasteIncome).toBeGreaterThan(0n);
    expect(away.problems).toBe(1);
  });
});

describe('the yard', () => {
  it('sells by hand at today’s price, or on its own at the target price', () => {
    const s = passTime(signWaste(working(3), TOWN, 720), 20 * DAY);
    const stock = centreOf(s).stock.metal;
    const price = wastePriceOn(s.seed, 'metal', 50);
    const sold = sellWaste(s, 'metal');
    expect(sold.cash - s.cash).toBe(BigInt(stock) * price);
    expect(centreOf(sold).stock.metal).toBe(0);
    expect(codeOf(() => sellWaste(sold, 'metal'))).toBe('NOTHING_TO_SELL');

    const always = setWasteTarget(s, 'metal', 7_000);
    const next = passTime(always, DAY);
    expect(centreOf(next).stock.metal).toBe(0);
    expect(codeOf(() => setWasteTarget(s, 'metal', 7_001))).toBe('INVALID_INPUT');
    expect(centreOf(setWasteTarget(always, 'metal', null)).targets.metal).toBeNull();
    expect(wasteTargetPrice('metal', 7_000)).toBeLessThanOrEqual(price);
  });

  it('sells cheaply what has no room', () => {
    const s = signWaste(working(), TOWN, 720);
    const full = passTime(s, 100 * DAY);
    expect(centreOf(full).stock).toEqual({ ...wasteRoom(1, 0), rubble: 0 });
    const day = passTime(full, DAY);
    const over = WASTE_MATERIALS.reduce((sum, m) => {
      const price = wastePriceOn(s.seed, m, 130);
      return sum + BigInt(sortedWaste(150)[m]) * ((price * 6n) / 10n);
    }, 0n);
    const centre = centreOf(full);
    expect(day.cash - full.cash).toBe(over + wasteFeesPerDay(centre) - wasteCostPerDay(centre));
  });

  it('takes in the waste of the company’s own finished sites', () => {
    let s = working();
    const plot = bigPlot(s);
    s = startProject(buyPlot(s, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 4, '2+1': 4, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    s = calm(s);
    const project = Object.values(s.projects)[0]!;
    const m2 = project.unitIds.reduce((sum, id) => sum + s.units[id]!.netM2, 0);
    const done = advance(s, project.finishAtMs - s.nowMs);
    expect(centreOf(done).stock).toEqual(siteWaste(m2));
    // Without a working centre it is carted away as before.
    const building = { ...s, waste: { ...s.waste, centre: { ...centreOf(s), level: 0 } } };
    expect(centreOf(advance(building, project.finishAtMs - s.nowMs)).stock.metal).toBe(0);
    // What does not fit is sold cheaply the next day.
    const crowded = withCentre(done, { stock: { ...wasteRoom(1, 0), rubble: 10 ** 7 } });
    expect(centreOf(passTime(crowded, DAY)).stock.rubble).toBe(wasteRoom(1, 0).rubble);
  });
});

describe('neighbours and inspectors', () => {
  /** The centre inspected on its next visit in the given condition. */
  function inspected(state: GameState): GameState {
    const day = centreOf(state).nextInspectionDay!;
    return passTime(state, day * DAY - state.nowMs);
  }

  it('praise a clean centre far from homes, without a message', () => {
    const s = working();
    expect(wasteDensity(RURAL)).toBeLessThan(500);
    const after = inspected(s);
    expect(after.reputationBp).toBe(s.reputationBp + 10);
    expect(centreOf(after).lastFinding).toBe('clean');
    expect(after.inbox).toHaveLength(s.inbox.length);
    expect(centreOf(after).nextInspectionDay).toBeGreaterThan(centreOf(s).nextInspectionDay!);
  });

  it('complain about the smell in a crowded district until it has filters', () => {
    const s = signWaste(working(1, TOWN), TOWN, 1_440);
    expect(centreSmell(centreOf(s), wasteDensity(TOWN))).toBeGreaterThan(2_500);
    const after = inspected(s);
    const paid = centreOf(s).value / 50n;
    expect(news(after, 'waste_complaint')[0]).toMatchObject({ amount: paid });
    expect(after.reputationBp).toBe(s.reputationBp - 50);
    // The same complaint again costs again, but is no news.
    const again = inspected(after);
    expect(again.reputationBp).toBe(after.reputationBp - 50);
    expect(news(again, 'waste_complaint')).toHaveLength(1);
    let filtered = again;
    for (let i = 0; i < 3; i++) filtered = improveWaste(filtered, 'filter');
    expect(centreOf(inspected(filtered)).lastFinding).toBe('clean');
  });

  it('fine a neglected centre and order its repair', () => {
    let s = setWasteUpkeep(working(), false);
    expect(wasteCostPerDay(centreOf(s))).toBe(0n);
    while (news(s, 'waste_fine').length === 0) s = inspected(s);
    // A quarter of a point a day: half its condition is gone after 200 days.
    expect(dayNumber(s.nowMs, DAY)).toBeGreaterThan(230);
    const fine = centreOf(s).value / 5n;
    expect(news(s, 'waste_fine')[0]).toMatchObject({ amount: fine });
    expect(centreOf(s)).toMatchObject({ conditionBp: 10_000, lastFinding: 'fine' });
    expect(incomeStatement(s, 'all').expenses).toContainEqual({ flow: 'fines', amount: -fine });
  });
});

describe('time', () => {
  it('gives the same game in any split, collecting on the way or not', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50 }),
        fc.constantFrom(null, 7_000, 10_000, 12_000),
        fc.boolean(),
        fc.array(fc.integer({ min: 1, max: 200 * DAY }), { minLength: 1, maxLength: 5 }),
        (seed, target, upkeep, parts) => {
          let s = signWaste(working(seed, TOWN), TOWN, 360);
          s = setWasteUpkeep(improveWaste(s, 'level'), upkeep);
          for (const m of WASTE_MATERIALS) s = setWasteTarget(s, m, target);
          const total = parts.reduce((sum, p) => sum + p, 0);
          const whole = passTime(s, total);
          let split = s;
          for (const p of parts) split = passTime(split, p);
          expect(saveGame(split)).toBe(saveGame(whole));
          expect(saveGame(collectIncome(advance(s, total)))).toBe(
            saveGame(collectIncome(collectIncome(advance(s, total)))),
          );
          expect(cashFlowStatement(whole, 'all').closing).toBe(whole.cash);
        },
      ),
      {
        numRuns: 40,
        // A day without a sale before one with a sale, in the same month of the books.
        examples: [[22, 10_000, true, [11_459_993, 19, 9, 11_999_979, 1_200_000]]],
      },
    );
  });

  it('keeps the books balanced over years and does nothing within a day', () => {
    const s = signWaste(working(), TOWN, 1_440);
    const whole = passTime(s, 1_300 * DAY);
    const total = Object.values(whole.ledger.total).reduce((sum, v) => sum + v, 0n);
    expect(total + 10n ** 15n).toBe(whole.cash);
    // Entries fall in the months the money came in.
    const months = whole.ledger.months.filter((m) => m.flows.waste_income !== undefined);
    expect(months.length).toBeGreaterThan(10);
    expect(passTime(s, 1).waste).toBe(s.waste);
  });

  it('is quick for a player who was away for years', () => {
    const s = signWaste(working(), TOWN, 1_440);
    const started = performance.now();
    advance(s, 3_600 * DAY);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe('saves, resets and actions', () => {
  it('older saves get a closed business; a new save survives the trip', () => {
    expect(migrateV20ToV21({ a: 1 })).toEqual({ a: 1, waste: noWaste() });
    const s = passTime(signWaste(working(), TOWN, 360), 5 * DAY);
    expect(loadGame(saveGame(s))).toEqual(s);
  });

  it('a holding reset takes the centre but keeps the business open', () => {
    const s = { ...working(), cash: 10n ** 15n, investmentTier: 5 };
    const next = foundHolding({ ...s, ledger: openLedger(s.cash) });
    expect(next.waste).toEqual({ openedAtMs: s.waste.openedAtMs, centre: null });
  });

  it('works through intents, which refuse anything malformed', () => {
    const material: WasteMaterial = 'metal';
    const wire = (intent: Intent) => parseIntent(JSON.parse(encodeIntent(intent)));
    const run = (s: GameState, intent: Intent) => {
      expect(wire(intent)).toEqual(intent);
      return applyIntent(s, wire(intent));
    };
    let s: GameState = { ...flatMarket(noRivals(richGame())), reputationBp: 7_000 };
    s = run(s, { type: 'openWaste' });
    s = run(s, { type: 'buildWasteCentre', districtId: RURAL });
    s = passTime(s, 30 * DAY);
    s = run(s, { type: 'signWaste', districtId: TOWN, term: 720 });
    s = run(s, { type: 'improveWaste', part: 'yard' });
    s = run(s, { type: 'setWasteUpkeep', on: false });
    s = run(s, { type: 'setWasteTarget', material: 'paper', targetBp: 14_000 });
    s = run(s, { type: 'setWasteTarget', material: 'paper', targetBp: null });
    s = passTime(s, 3 * DAY);
    s = run(s, { type: 'sellWaste', material });
    s = run(s, { type: 'endWasteContract', districtId: TOWN });
    expect(centreOf(s)).toMatchObject({ yard: 1, upkeep: false, contracts: [] });
    for (const bad of [
      { type: 'openWaste', x: 1 },
      { type: 'signWaste', districtId: TOWN, term: 100 },
      { type: 'setWasteTarget', material, targetBp: 7_001 },
      { type: 'sellWaste', material: 'gold' },
      { type: 'improveWaste', part: 'roof' },
    ]) {
      expect(codeOf(() => parseIntent(bad))).toBe('INVALID_INPUT');
    }
  });
});

describe('balance', () => {
  it('upkeep is cheaper than being fined for going without', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const kept = working(seed);
      const neglected = setWasteUpkeep(kept, false);
      const span = 1_440 * DAY;
      const saved = passTime(neglected, span);
      expect(news(saved, 'waste_fine').length).toBeGreaterThan(3);
      const maintained = passTime(kept, span);
      expect(maintained.cash, `seed ${seed}`).toBeGreaterThan(saved.cash);
      expect(maintained.reputationBp).toBeGreaterThan(saved.reputationBp);
    }
  });

  it('a full centre pays back in half a year to a year and a half, whatever the prices do', () => {
    for (let seed = 1; seed <= 12; seed++) {
      let s = signWaste(working(seed), TOWN, 1_440);
      for (const m of WASTE_MATERIALS) s = setWasteTarget(s, m, 10_500);
      s = improveWaste(improveWaste(s, 'yard'), 'yard');
      const after = passTime(s, 720 * DAY);
      const daily = Number(after.cash - s.cash) / 720;
      const payback = Number(centreOf(s).value) / daily;
      expect(payback, `seed ${seed}`).toBeGreaterThan(120);
      expect(payback, `seed ${seed}`).toBeLessThan(500);
    }
    expect(wasteLevelCost(1, 10_000)).toBe(tl(40_000_000));
  });
});
