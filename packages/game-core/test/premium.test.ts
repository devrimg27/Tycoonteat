import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  ADS,
  GOLD,
  adCashReward,
  boostedLeadIntervalMs,
  buildableAreaM2,
  builderSavedMs,
  maxPatternUnits,
  patternMix,
  patronBonus,
  rentForDays,
  salesPriceBonus,
  type UnitType,
} from '@tycoon/economy';
import {
  GameError,
  activeBoosts,
  adsLeft,
  advance,
  applyIntent,
  boostActive,
  unitCostBasis,
  buildFacility,
  buyPlot,
  collectIncome,
  dismissMilestone,
  emptyPremium,
  encodeIntent,
  goldSpeedUp,
  goldSpeedUpMaxDays,
  grantAd,
  grantProduct,
  incomeStatement,
  loadGame,
  migrateV8ToV9,
  netWorth,
  newGame,
  openSalesOffice,
  parseIntent,
  passTime,
  patronEarning,
  saveGame,
  startProject,
  type GameErrorCode,
  type GameState,
  type Project,
  type StartProjectInput,
  SCHEMA_VERSION,
} from '../src/index';
import { DAY, bigPlot, calm, noRivals, richGame } from './helpers';

function code(fn: () => unknown): GameErrorCode | 'none' {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GameError);
    return (error as GameError).code;
  }
  return 'none';
}

const mix = (m: Partial<Record<UnitType, number>>) => ({
  '1+1': 0,
  '2+1': 0,
  '3+1': 0,
  luxury: 0,
  ...m,
});

function site(state: GameState, overrides: Partial<StartProjectInput> = {}) {
  const plot = bigPlot(state);
  const input: StartProjectInput = {
    plotId: plot.id,
    mix: mix({ '1+1': 4, '2+1': 4 }),
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
    ...overrides,
  };
  const s = calm(startProject(buyPlot(state, plot.id), input));
  return { s, project: Object.values(s.projects)[0] as Project };
}

/** A rich game whose park has opened and earns income. */
function parkGame(): GameState {
  const built = buildFacility(noRivals(richGame()), 'park');
  const park = Object.values(built.facilities)[0]!;
  return passTime(built, park.opensAtMs - built.nowMs);
}

/** Facility income a park earned between two instants (whole days since it opened). */
function parkIncome(state: GameState, fromMs: number, toMs: number): bigint {
  const park = Object.values(state.facilities)[0]!;
  const days = (atMs: number) => Math.floor((atMs - park.opensAtMs) / DAY);
  return (
    rentForDays(park.monthlyIncome, days(toMs)) - rentForDays(park.monthlyIncome, days(fromMs))
  );
}

const MONDAY = Date.UTC(2026, 11, 14, 9, 0); // Monday 12:00 in Turkey

describe('a new game', () => {
  it('has no gold, no boosts and no ads watched', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expect(s.premium).toEqual(emptyPremium());
    expect(activeBoosts(s)).toEqual([]);
    expect(adsLeft(s.premium, MONDAY)).toEqual({ cash: ADS.cashPerDay, patron: 8 });
  });

  it('migrates a v8 save to an empty premium state', () => {
    const current = JSON.parse(saveGame(richGame()));
    delete current.premium;
    const loaded = loadGame(JSON.stringify({ ...current, schemaVersion: 8 }));
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.premium).toEqual(emptyPremium());
    expect(migrateV8ToV9({ a: 1 })).toEqual({ a: 1, premium: emptyPremium() });
  });
});

describe('store products', () => {
  it('adds gold and says so in the inbox', () => {
    const s = grantProduct(richGame(), 'gold_450');
    expect(s.premium.gold).toBe(450);
    expect(s.inbox.at(-1)).toMatchObject({ kind: 'purchase', detail: 'gold_450' });
  });

  it('refuses unknown products and a second starter pack', () => {
    expect(code(() => grantProduct(richGame(), 'free_money'))).toBe('INVALID_INPUT');
    const once = grantProduct(richGame(), 'starter_pack');
    expect(once.premium).toMatchObject({ gold: GOLD.starter.gold, starterBought: true });
    expect(once.premium.boosts.patron).toEqual({
      sinceMs: once.nowMs,
      untilMs: once.nowMs + GOLD.starter.patronDays * DAY,
    });
    expect(code(() => grantProduct(once, 'starter_pack'))).toBe('ALREADY_OWNED');
  });

  it('extends a running boost and makes it permanent', () => {
    const s = richGame();
    const a = grantProduct(s, 'boost_patron_15');
    const b = grantProduct(a, 'boost_patron_30');
    expect(b.premium.boosts.patron).toEqual({ sinceMs: s.nowMs, untilMs: s.nowMs + 45 * DAY });
    const c = grantProduct(b, 'boost_patron_perm');
    expect(c.premium.boosts.patron).toEqual({ sinceMs: s.nowMs, untilMs: null });
    expect(boostActive(c.premium, 'patron', s.nowMs + 10 ** 9)).toBe(true);
    expect(activeBoosts(c)).toEqual(['patron']);
    // Nothing more to buy once it runs for good; other boosts still can be.
    expect(code(() => grantProduct(c, 'boost_patron_60'))).toBe('ALREADY_OWNED');
    expect(grantProduct(c, 'boost_sales_15').premium.boosts.sales).not.toBeNull();
  });
});

describe('Patron', () => {
  it('pays its share of income earned inside its window only', () => {
    const s = parkGame();
    const boosted = grantProduct(s, 'boost_patron_15');
    const since = boosted.nowMs;
    const after = collectIncome(passTime(boosted, 40 * DAY));
    const base = parkIncome(after, since, since + 15 * DAY);
    expect(after.ledger.total.boost_bonus).toBe(patronBonus(base));
    expect(after.premium.patronBase).toBe(base);
    expect(after.premium.patronPaid).toBe(patronBonus(base));
    const plain = collectIncome(passTime(s, 40 * DAY));
    expect(after.cash - plain.cash).toBe(patronBonus(base));
    expect(after.inbox.some((m) => m.kind === 'boost_ended' && m.detail === 'patron')).toBe(true);
    expect(incomeStatement(after, 'all').premiumIncome).toBe(patronBonus(base));
  });

  it('pays the same however often income is collected', async () => {
    const s = grantProduct(parkGame(), 'boost_patron_30');
    const once = collectIncome(passTime(s, 50 * DAY));
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 20 * DAY }), { maxLength: 8 }), (steps) => {
        let t = s;
        let used = 0;
        for (const step of steps) {
          if (used + step > 50 * DAY) break;
          t = collectIncome(passTime(t, step));
          used += step;
        }
        t = collectIncome(passTime(t, 50 * DAY - used));
        return t.cash === once.cash && t.ledger.total.boost_bonus === once.ledger.total.boost_bonus;
      }),
    );
  });

  it('earns nothing on income settled before it started', () => {
    const s = passTime(parkGame(), 10 * DAY);
    const boosted = grantProduct(s, 'boost_patron_perm');
    expect(boosted.premium.patronBase).toBe(0n);
    expect(patronEarning(boosted.premium, boosted.nowMs)).toBe(false);
    expect(patronEarning(boosted.premium, boosted.nowMs + 1)).toBe(true);
    expect(patronEarning(emptyPremium(), 5)).toBe(false);
  });

  it('adds a share of the margin over land and building cost, and Sales adds to the price', () => {
    const plot = bigPlot(richGame());
    const full = patternMix('family', maxPatternUnits('family', buildableAreaM2(plot.spec)));
    const { s, project } = site(richGame(), { saleMode: 'completion', mix: full });
    const days = project.finishAtMs - s.nowMs + 400 * DAY;
    const plain = passTime(s, days);
    expect(Object.values(plain.units).some((u) => u.status === 'sold')).toBe(true);
    expect(plain.ledger.total.boost_bonus ?? 0n).toBe(0n);
    const patron = passTime(grantProduct(s, 'boost_patron_perm'), days);
    const margins = Object.values(patron.units)
      .filter((u) => u.status === 'sold')
      .reduce((sum, u) => {
        const margin = u.sale!.price - unitCostBasis(patron, u);
        return sum + (margin > 0n ? patronBonus(margin) : 0n);
      }, 0n);
    expect(margins).toBeGreaterThan(0n);
    expect(patron.ledger.total.boost_bonus).toBe(margins);
    const sales = passTime(grantProduct(s, 'boost_sales_perm'), days);
    const sold = Object.values(sales.units).filter((u) => u.status === 'sold');
    const expected = sold.reduce((sum, u) => sum + salesPriceBonus(u.sale!.price), 0n);
    expect(sales.ledger.total.boost_bonus).toBe(expected);
  });

  it('pays no margin bonus on units sold at a loss', () => {
    // A half-empty site on an expensive plot: every unit sells below its share of the cost.
    const { s, project } = site(richGame(), { saleMode: 'completion' });
    const out = passTime(grantProduct(s, 'boost_patron_perm'), project.finishAtMs + 400 * DAY);
    const sold = Object.values(out.units).filter((u) => u.status === 'sold');
    expect(sold.length).toBeGreaterThan(0);
    expect(sold.every((u) => u.sale!.price < unitCostBasis(out, u))).toBe(true);
    expect(out.ledger.total.boost_bonus ?? 0n).toBe(0n);
  });
});

describe('Builder', () => {
  it('pulls a running site closer by what 1.1 × pace saves over the window', () => {
    const { s, project } = site(richGame());
    const remaining = project.finishAtMs - s.nowMs;
    const b = grantProduct(s, 'boost_builder_30');
    const saved = builderSavedMs(remaining, 30 * DAY);
    expect(b.projects[project.id]!.finishAtMs).toBe(s.nowMs + remaining - saved);
    // Extending adds only the new days, counted from the end of the running window.
    const c = grantProduct(b, 'boost_builder_15');
    const left = b.projects[project.id]!.finishAtMs - (s.nowMs + 30 * DAY);
    expect(c.projects[project.id]!.finishAtMs).toBeLessThan(b.projects[project.id]!.finishAtMs);
    expect(left).toBeGreaterThan(0);
    // Permanent: the whole speed-up of what is left; it cannot be bought again.
    const p = grantProduct(s, 'boost_builder_perm');
    const full = builderSavedMs(remaining, null);
    expect(p.projects[project.id]!.finishAtMs).toBe(s.nowMs + remaining - full);
    expect(code(() => grantProduct(p, 'boost_builder_perm'))).toBe('ALREADY_OWNED');
    expect(code(() => grantProduct(p, 'boost_builder_15'))).toBe('ALREADY_OWNED');
    // The site still finishes and is delivered.
    const done = passTime(p, remaining);
    expect(done.projects[project.id]!.status).toBe('completed');
  });

  it('speeds up a site started inside the window', () => {
    const base = noRivals(richGame());
    const plot = bigPlot(base);
    const input: StartProjectInput = {
      plotId: plot.id,
      mix: mix({ '1+1': 4, '2+1': 4 }),
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    };
    const start = (s: GameState) => {
      const out = startProject(buyPlot(s, plot.id), input);
      return Object.values(out.projects)[0] as Project;
    };
    const plain = start(base);
    const boosted = start(grantProduct(base, 'boost_builder_60'));
    const duration = plain.finishAtMs - plain.startedAtMs;
    expect(boosted.finishAtMs - boosted.startedAtMs).toBe(
      duration - builderSavedMs(duration, 60 * DAY),
    );
    expect(boosted.pace).not.toBeNull();
  });
});

describe('Sales', () => {
  it('brings walk-in buyers faster while it runs, then back to normal', () => {
    const { s, project } = site(richGame());
    const open = openSalesOffice(s, project.id);
    const normal = open.projects[project.id]!.salesOffice!.leadIntervalMs;
    const fast = grantProduct(open, 'boost_sales_15');
    expect(fast.projects[project.id]!.salesOffice!.leadIntervalMs).toBe(
      boostedLeadIntervalMs(normal),
    );
    const office = openSalesOffice(grantProduct(s, 'boost_sales_15'), project.id);
    expect(office.projects[project.id]!.salesOffice!.leadIntervalMs).toBe(
      boostedLeadIntervalMs(normal),
    );
    const after = passTime(fast, 16 * DAY);
    expect(after.projects[project.id]!.salesOffice!.leadIntervalMs).toBe(normal);
    expect(after.inbox.some((m) => m.kind === 'boost_ended' && m.detail === 'sales')).toBe(true);
  });

  it('a Builder window just ends', () => {
    const s = passTime(grantProduct(richGame(), 'boost_builder_15'), 20 * DAY);
    expect(s.inbox.some((m) => m.kind === 'boost_ended' && m.detail === 'builder')).toBe(true);
    // Outside the window a new site is not sped up.
    expect(site(s).project.pace).toBeNull();
  });
});

describe('rewarded ads', () => {
  it('pays cash by net worth up to the daily limit, and again the next day', () => {
    let s = richGame();
    const reward = adCashReward(netWorth(s).total);
    s = grantAd(s, 'cash', MONDAY);
    expect(s.ledger.total.ad_reward).toBe(reward);
    expect(s.inbox.at(-1)).toMatchObject({ kind: 'ad_reward', amount: reward, detail: 'cash' });
    for (let i = 1; i < ADS.cashPerDay; i++) s = grantAd(s, 'cash', MONDAY + i);
    expect(adsLeft(s.premium, MONDAY).cash).toBe(0);
    expect(code(() => grantAd(s, 'cash', MONDAY + 60_000))).toBe('AD_LIMIT');
    const tomorrow = MONDAY + 86_400_000;
    expect(adsLeft(s.premium, tomorrow).cash).toBe(ADS.cashPerDay);
    expect(grantAd(s, 'cash', tomorrow).premium.ads.cash).toBe(1);
  });

  it('gives a free Patron for 8 Patron ads a week, which cash ads do not count towards', () => {
    let s = grantAd(richGame(), 'cash', MONDAY);
    for (let i = 0; i < ADS.patronAdsPerWeek - 1; i++) s = grantAd(s, 'patron', MONDAY + i);
    expect(s.premium.boosts.patron).toBeNull();
    expect(adsLeft(s.premium, MONDAY).patron).toBe(1);
    s = grantAd(s, 'patron', MONDAY + 100);
    expect(s.premium.boosts.patron).toEqual({
      sinceMs: s.nowMs,
      untilMs: s.nowMs + ADS.patronDays * DAY,
    });
    expect(s.inbox.at(-1)).toMatchObject({ kind: 'ad_reward', detail: 'patron' });
    expect(adsLeft(s.premium, MONDAY).patron).toBe(0);
    expect(code(() => grantAd(s, 'patron', MONDAY + 200))).toBe('AD_LIMIT');
    const nextWeek = MONDAY + 7 * 86_400_000;
    expect(adsLeft(s.premium, nextWeek).patron).toBe(ADS.patronAdsPerWeek);
    expect(grantAd(s, 'patron', nextWeek).premium.ads).toMatchObject({
      patron: 1,
      patronGiven: false,
    });
    // A company with Patron for good is offered no Patron ads.
    const forever = grantProduct(richGame(), 'boost_patron_perm');
    expect(adsLeft(forever.premium, MONDAY).patron).toBe(0);
    expect(code(() => grantAd(forever, 'patron', MONDAY))).toBe('AD_LIMIT');
  });
});

describe('gold', () => {
  it('pulls a site closer for gold, within what is left', () => {
    const { s, project } = site(grantProduct(richGame(), 'gold_80'));
    const max = goldSpeedUpMaxDays(s, project);
    expect(max).toBeGreaterThan(10);
    const sped = goldSpeedUp(s, project.id, 10);
    expect(sped.premium.gold).toBe(70);
    expect(sped.projects[project.id]!.finishAtMs).toBe(project.finishAtMs - 10 * DAY);
    expect(code(() => goldSpeedUp(s, project.id, 0))).toBe('INVALID_INPUT');
    expect(code(() => goldSpeedUp(s, project.id, max + 1))).toBe('INVALID_INPUT');
    expect(code(() => goldSpeedUp({ ...s, premium: emptyPremium() }, project.id, 1))).toBe(
      'INSUFFICIENT_GOLD',
    );
    const done = passTime(s, project.finishAtMs - s.nowMs);
    expect(code(() => goldSpeedUp(done, project.id, 1))).toBe('NOT_UNDER_CONSTRUCTION');
    expect(goldSpeedUpMaxDays(done, project)).toBe(0);
    expect(goldSpeedUpMaxDays(done, done.projects[project.id]!)).toBe(0);
    expect(code(() => goldSpeedUp(s, 'nope', 1))).toBe('NOT_FOUND');
  });

  it('is spent through an intent and earned by closing a milestone card once', () => {
    const { s, project } = site(grantProduct(richGame(), 'gold_80'));
    const intent = parseIntent(
      JSON.parse(encodeIntent({ type: 'goldSpeedUp', projectId: project.id, days: 3 })),
    );
    expect(applyIntent(s, intent).premium.gold).toBe(77);
    expect(() => parseIntent({ type: 'goldSpeedUp', projectId: project.id, days: 0 })).toThrow();
    const reached = s.milestones.first_project === null ? null : s;
    expect(reached).not.toBeNull();
    const closed = dismissMilestone(s, 'first_project');
    expect(closed.premium.gold).toBe(80 + GOLD.milestoneReward);
    expect(dismissMilestone(closed, 'first_project').premium.gold).toBe(80 + GOLD.milestoneReward);
  });

  it('keeps the advance split property with boosts running', async () => {
    const { s } = site(grantProduct(grantProduct(parkGame(), 'boost_patron_30'), 'boost_sales_15'));
    const whole = advance(s, 60 * DAY);
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 * DAY - 1 }), (a) => {
        const split = advance(advance(s, a), 60 * DAY - a);
        return saveGame(split) === saveGame(whole);
      }),
      { numRuns: 25 },
    );
  });
});
