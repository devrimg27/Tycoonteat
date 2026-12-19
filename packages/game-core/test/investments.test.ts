import { describe, expect, it } from 'vitest';
import {
  INVESTMENT_TIERS,
  investmentCost,
  investmentMonthlyIncome,
  tierLicenceFee,
} from '@tycoon/economy';
import {
  GameError,
  advance,
  applyIntent,
  awaySummary,
  awayWorthShowing,
  balanceSheet,
  buildFacility,
  cashFlowStatement,
  collectIncome,
  encodeIntent,
  facilitiesMonthlyIncome,
  facilitiesOf,
  facilitiesValue,
  facilityAlerts,
  facilityIncomeDue,
  facilityQuote,
  incomeStatement,
  loadGame,
  migrateV7ToV8,
  netWorth,
  newGame,
  nextTierCheck,
  openLedger,
  openTier,
  parseIntent,
  passTime,
  runsTier,
  saveGame,
  takeLoan,
  type GameState,
  SCHEMA_VERSION,
} from '../src/index';
import { DAY, noRivals, richGame } from './helpers';

/** A rich game with no rival plot purchases, so advancing time only moves the facilities. */
function game(): GameState {
  return noRivals(richGame());
}

function only(state: GameState) {
  const all = Object.values(state.facilities);
  expect(all).toHaveLength(1);
  return all[0]!;
}

/** Builds a facility of `kind` and lets it open. */
function opened(state: GameState, kind: Parameters<typeof buildFacility>[1]): GameState {
  const built = buildFacility(state, kind);
  const facility = Object.values(built.facilities).at(-1)!;
  return passTime(built, facility.opensAtMs - built.nowMs);
}

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return (error as GameError).code;
  }
  return 'none';
}

describe('a new game', () => {
  it('starts at tier 1 with no facilities', () => {
    const s = newGame({ seed: 3, companyName: 'A' });
    expect(s.investmentTier).toBe(1);
    expect(s.facilities).toEqual({});
    expect(facilitiesValue(s)).toBe(0n);
    expect(nextTierCheck(s)).toEqual({
      tier: 2,
      fee: tierLicenceFee(2),
      minReputationBp: 5_000,
      runsPrevious: false,
      reputationOk: true,
      cashOk: false,
    });
  });
});

describe('buildFacility', () => {
  it('pays the cost now, books it as an investment and schedules the opening', () => {
    const s = game();
    const quote = facilityQuote(s, 'park');
    expect(quote).toEqual({
      cost: investmentCost('park', 0, 10_000),
      monthlyIncome: investmentMonthlyIncome('park', 0),
      buildDays: 20,
    });
    const next = buildFacility(s, 'park');
    const f = only(next);
    expect(f).toMatchObject({
      kind: 'park',
      ordinal: 0,
      cost: quote.cost,
      monthlyIncome: quote.monthlyIncome,
      startedAtMs: s.nowMs,
      opensAtMs: s.nowMs + 20 * DAY,
      status: 'building',
      collected: 0n,
    });
    expect(next.cash).toBe(s.cash - quote.cost);
    expect(next.ledger.total.facility_build).toBe(-quote.cost);
    expect(next.ledger.projects[f.id]?.facility_build).toBe(-quote.cost);
    expect(next.inbox.at(-1)).toMatchObject({ kind: 'facility_started', refId: f.id });
    expect(facilitiesOf(next, 'park')).toBe(1);
    expect(facilitiesOf(next, 'nursery')).toBe(0);
  });

  it('every further facility of a kind costs more', () => {
    const one = buildFacility(game(), 'park');
    const two = buildFacility(one, 'park');
    const second = Object.values(two.facilities).find((f) => f.ordinal === 1)!;
    expect(second.cost).toBe(investmentCost('park', 1, 10_000));
    expect(second.cost).toBeGreaterThan(only(one).cost);
  });

  it('follows the material prices of the shared market', () => {
    const s = game();
    const dear = { ...s, market: { ...s.market, rebar: s.market.rebar * 2n } };
    expect(facilityQuote(dear, 'park').cost).toBeGreaterThan(facilityQuote(s, 'park').cost);
  });

  it('refuses a locked tier, a short cash balance and an unknown kind', () => {
    const s = game();
    expect(code(() => buildFacility(s, 'hospital'))).toBe('TIER_LOCKED');
    expect(code(() => buildFacility({ ...s, cash: 1n }, 'park'))).toBe('INSUFFICIENT_CASH');
    expect(code(() => buildFacility(s, 'casino' as never))).toBe('INVALID_INPUT');
  });
});

describe('a facility over time', () => {
  it('opens at its time with a message and earns nothing before', () => {
    const built = buildFacility(game(), 'park');
    const f = only(built);
    const before = advance(built, 20 * DAY - 1);
    expect(only(before).status).toBe('building');
    expect(facilityIncomeDue(only(before), before.nowMs, before.msPerGameDay)).toBe(0n);
    const after = advance(built, 20 * DAY);
    expect(only(after).status).toBe('open');
    expect(after.inbox.at(-1)).toMatchObject({
      kind: 'facility_opened',
      refId: f.id,
      amount: f.monthlyIncome,
      atMs: f.opensAtMs,
    });
    expect(runsTier(after, 1)).toBe(true);
    expect(facilitiesMonthlyIncome(after)).toBe(f.monthlyIncome);
    expect(facilitiesMonthlyIncome(built)).toBe(0n);
  });

  it('earns its monthly income as a rate, collected with rent', () => {
    const built = buildFacility(game(), 'park');
    const f = only(built);
    const month = passTime(built, (20 + 30) * DAY);
    expect(month.cash - built.cash).toBe(f.monthlyIncome);
    expect(only(month).collected).toBe(f.monthlyIncome);
    expect(month.ledger.total.facility_income).toBe(f.monthlyIncome);
    expect(collectIncome(month)).toBe(month);
  });

  it('gives the same result however time is split', () => {
    const built = buildFacility(game(), 'nursery');
    const whole = passTime(built, 77 * DAY + 123);
    let split = built;
    for (const step of [DAY / 2, 13.5 * DAY, 20 * DAY + 77, 43 * DAY + 46])
      split = passTime(split, step);
    expect(split.cash).toBe(whole.cash);
    expect(split.facilities).toEqual(whole.facilities);
  });

  it('is settled before a loan falls due', () => {
    const built = buildFacility(game(), 'park');
    const f = only(built);
    const loaned = takeLoan(passTime(built, 20 * DAY), 100_000_000n, 6);
    const due = advance(loaned, 180 * DAY);
    expect(due.loans).toEqual([]);
    expect(only(due).collected).toBe(6n * f.monthlyIncome);
  });
});

describe('openTier', () => {
  it('needs an open facility of the tier below, the reputation and the licence fee', () => {
    const s = game();
    expect(code(() => openTier(s, 2))).toBe('TIER_REQUIREMENTS');
    const building = buildFacility(s, 'park');
    expect(code(() => openTier(building, 2))).toBe('TIER_REQUIREMENTS');
    const running = opened(s, 'park');
    expect(code(() => openTier({ ...running, reputationBp: 4_999 }, 2))).toBe('TIER_REQUIREMENTS');
    expect(code(() => openTier({ ...running, cash: 1n }, 2))).toBe('INSUFFICIENT_CASH');
    expect(code(() => openTier(running, 3))).toBe('INVALID_INPUT');
    const next = openTier(running, 2);
    expect(next.investmentTier).toBe(2);
    expect(next.cash).toBe(running.cash - tierLicenceFee(2));
    expect(next.ledger.total.licences).toBe(-tierLicenceFee(2));
    expect(next.inbox.at(-1)).toMatchObject({
      kind: 'tier_opened',
      amount: tierLicenceFee(2),
      detail: '2',
    });
    expect(buildFacility(next, 'private_school').facilities).not.toEqual(next.facilities);
  });

  it('climbs to the last tier, after which nothing is left to open', () => {
    let s: GameState = { ...game(), reputationBp: 10_000 };
    const firsts = ['park', 'private_school', 'hospital', 'rnd_center'] as const;
    for (let tier = 2; tier <= INVESTMENT_TIERS; tier++) {
      s = openTier(opened(s, firsts[tier - 2]!), tier);
    }
    expect(s.investmentTier).toBe(5);
    expect(nextTierCheck(s)).toBeNull();
    expect(code(() => openTier(s, 6))).toBe('INVALID_INPUT');
    expect(only(buildFacility({ ...s, facilities: {} }, 'defence_plant')).kind).toBe(
      'defence_plant',
    );
  });
});

describe('facilities in the books and the net worth', () => {
  it('count at cost in the net worth and the balance sheet', () => {
    const s = buildFacility(game(), 'park');
    const f = only(s);
    expect(netWorth(s).facilities).toBe(f.cost);
    expect(netWorth(s).total).toBe(netWorth(game()).total);
    expect(balanceSheet(s).assets.facilities).toBe(f.cost);
  });

  it('show income, the licence expense and the investment in the statements', () => {
    const running = passTime(opened(game(), 'park'), 30 * DAY);
    const s = openTier(running, 2);
    const f = only(s);
    const income = incomeStatement(s, 'all');
    expect(income.facilityIncome).toBe(f.collected);
    expect(income.expenses).toContainEqual({ flow: 'licences', amount: -tierLicenceFee(2) });
    const flows = cashFlowStatement(s, 'all');
    expect(flows.investing.lines).toContainEqual({ flow: 'facility_build', amount: -f.cost });
    expect(flows.operating.lines).toContainEqual({ flow: 'facility_income', amount: f.collected });
  });
});

describe('away summary and alerts', () => {
  it('counts facilities opened and their income while away', () => {
    const before = buildFacility(game(), 'park');
    const f = only(before);
    const after = passTime(before, 50 * DAY);
    const summary = awaySummary(before, after);
    expect(summary.facilitiesOpened).toBe(1);
    expect(summary.facilityIncome).toBe(f.monthlyIncome);
    expect(awayWorthShowing({ ...summary, days: 0, facilitiesOpened: 0 })).toBe(true);
    expect(awayWorthShowing({ ...summary, days: 0, facilityIncome: 0n })).toBe(true);
    // A facility built after `before` counts from zero.
    const later = passTime(buildFacility(after, 'nursery'), 40 * DAY);
    expect(awaySummary(after, later).facilityIncome).toBeGreaterThan(f.monthlyIncome);
  });

  it('lists facilities still being built, soonest first', () => {
    const s = buildFacility(buildFacility(game(), 'nursery'), 'park');
    expect(facilityAlerts(s).map((a) => [a.kind, a.inMs])).toEqual([
      ['park', 20 * DAY],
      ['nursery', 25 * DAY],
    ]);
    expect(facilityAlerts(passTime(s, 30 * DAY))).toEqual([]);
  });
});

describe('intents', () => {
  const round = (intent: Parameters<typeof encodeIntent>[0]) =>
    parseIntent(JSON.parse(encodeIntent(intent)));

  it('parses and applies the investment intents', () => {
    expect(round({ type: 'buildFacility', kind: 'park' })).toEqual({
      type: 'buildFacility',
      kind: 'park',
    });
    expect(round({ type: 'openTier', tier: 2 })).toEqual({ type: 'openTier', tier: 2 });
    const s = applyIntent(game(), { type: 'buildFacility', kind: 'park' });
    expect(facilitiesOf(s, 'park')).toBe(1);
    const open = passTime(s, 20 * DAY);
    expect(applyIntent(open, { type: 'openTier', tier: 2 }).investmentTier).toBe(2);
  });

  it('refuses malformed investment intents', () => {
    expect(() => parseIntent({ type: 'buildFacility', kind: 'casino' })).toThrow(GameError);
    expect(() => parseIntent({ type: 'openTier', tier: 1 })).toThrow(GameError);
    expect(() => parseIntent({ type: 'openTier', tier: 6 })).toThrow(GameError);
    expect(() => parseIntent({ type: 'openTier', tier: 2, extra: 1 })).toThrow(GameError);
  });
});

describe('schema v8', () => {
  it('migrates a v7 save to tier 1 with no facilities', () => {
    expect(migrateV7ToV8({ a: 1 })).toEqual({ a: 1, investmentTier: 1, facilities: {} });
    const current = JSON.parse(saveGame(game())) as Record<string, unknown>;
    delete current['investmentTier'];
    delete current['facilities'];
    const loaded = loadGame(JSON.stringify({ ...current, schemaVersion: 7 }));
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.investmentTier).toBe(1);
    expect(loaded.facilities).toEqual({});
  });

  it('keeps facilities through a save and load', () => {
    const s = passTime(buildFacility(game(), 'park'), 25 * DAY);
    expect(loadGame(saveGame(s))).toEqual(s);
  });

  it('refuses a save whose facilities are not an object', () => {
    const raw = JSON.parse(saveGame(game())) as Record<string, unknown>;
    expect(() => loadGame(JSON.stringify({ ...raw, facilities: [] }))).toThrow(GameError);
    expect(() => loadGame(JSON.stringify({ ...raw, investmentTier: 'x' }))).toThrow(GameError);
  });
});

describe('the books stay balanced', () => {
  it('opening cash plus every flow is the cash', () => {
    let s = { ...game(), cash: 10n ** 13n, ledger: openLedger(10n ** 13n) };
    s = passTime(openTier(opened(s, 'park'), 2), 45 * DAY);
    const sum = Object.values(s.ledger.total).reduce((a, b) => a + b, 0n);
    expect(s.ledger.openingCash + sum).toBe(s.cash);
  });
});
