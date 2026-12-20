import { describe, expect, it } from 'vitest';
import {
  CRISES,
  INSURANCE,
  allRiskPremium,
  createRng,
  cycleWaveBp,
  daskPremium,
  insurancePayout,
  rollCrisisKind,
  type CrisisKind,
} from '@tycoon/economy';
import {
  DASK_RENEW_DAYS,
  GameError,
  HAZARDS_QUAKES_KEPT,
  advance,
  applyIntent,
  bankOffer,
  buildingDamage,
  buyPlot,
  commissionSurvey,
  crisisCost,
  crisisLoanRateBp,
  daskActive,
  daskQuote,
  encodeIntent,
  inDamagedBuilding,
  insureBuilding,
  insureSite,
  loadGame,
  marketDistrict,
  migrateV14ToV15,
  moodAt,
  netWorth,
  newHazards,
  noInsurance,
  parseIntent,
  pendingIncome,
  rentUnit,
  repairDamage,
  runningCrises,
  saveGame,
  sellUnit,
  settleLeases,
  siteClaim,
  siteQuote,
  startProject,
  strikeCrisis,
  withAccident,
  type GameState,
  type Intent,
  type ProjectSiteEvent,
} from '../src/index';
import { DAY, bigPlot, calm, flatMarket, richGame } from './helpers';

/** A generator state whose next crisis is of `kind` (crises roll their kind first). */
function stateFor(kind: CrisisKind, from = 1): number {
  for (let seed = from; ; seed++) {
    if (rollCrisisKind(createRng(seed)) === kind) return seed;
  }
}

/** The game about to be struck by a crisis of `kind`, rolled from generator state `seed`. */
function struck(state: GameState, seed: number): GameState {
  return strikeCrisis({ ...state, hazards: { ...state.hazards, rngState: seed } });
}

function onlyProject(s: GameState) {
  return Object.values(s.projects)[0]!;
}

/** A company with one standard building finished in Kadıköy (its province: İstanbul) and a site. */
function company() {
  const base = flatMarket(richGame(3));
  const plot = bigPlot(base);
  let s = startProject(buyPlot(base, plot.id), {
    plotId: plot.id,
    mix: { '1+1': 6, '2+1': 4, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  s = calm(s);
  s = advance(s, onlyProject(s).finishAtMs - s.nowMs);
  const project = onlyProject(s);
  const buildingId = project.buildingId!;
  // Rent half of the units.
  for (const id of project.unitIds.slice(0, 5)) s = rentUnit(s, id);
  return { s, project, buildingId };
}

/** A generator state whose quake damages the company's building at `level` (or worse). */
function quakeSeed(s: GameState, test: (next: GameState) => boolean): number {
  let seed = stateFor('earthquake');
  for (let tries = 0; tries < 2_000; tries++) {
    if (test(struck(s, seed))) return seed;
    seed = stateFor('earthquake', seed + 1);
  }
  throw new Error('no such quake');
}

describe('a new company’s hazards', () => {
  it('start on a neutral, rising cycle with the first crisis 90-200 days away', () => {
    const h = newHazards(7, 5 * DAY, DAY);
    expect(newHazards(7, 5 * DAY, DAY)).toEqual(h);
    expect(newHazards(8, 5 * DAY, DAY)).not.toEqual(h);
    expect(Math.abs(cycleWaveBp(h.cycle, 5))).toBeLessThanOrEqual(400);
    const days = (h.nextCrisisAtMs - 5 * DAY) / DAY;
    expect(days).toBeGreaterThanOrEqual(CRISES.firstDelayDays[0]);
    expect(days).toBeLessThanOrEqual(CRISES.firstDelayDays[1]);
    expect(h.active).toEqual([]);
    expect(h.quakes).toEqual([]);
    expect(noInsurance()).toEqual({ dask: {}, site: {}, damage: {} });
    expect(richGame().hazards.nextCrisisAtMs).toBeGreaterThan(0);
  });

  it('come with the v15 migration; a broken save gets none, for the shape check', () => {
    const s = richGame(4);
    const raw = JSON.parse(saveGame(s)) as Record<string, unknown>;
    const migrated = migrateV14ToV15({ ...raw, hazards: undefined, insurance: undefined });
    expect(migrated['insurance']).toEqual(noInsurance());
    expect(JSON.stringify(migrated['hazards'])).toBe(
      JSON.stringify(newHazards(s.seed, s.nowMs, s.msPerGameDay)),
    );
    for (const broken of [
      { seed: 'x', nowMs: 0, msPerGameDay: 1 },
      { seed: 1, nowMs: 0.5, msPerGameDay: 1 },
      { seed: 1, nowMs: 0, msPerGameDay: 1.5 },
      { seed: 1, nowMs: 0, msPerGameDay: 0 },
    ]) {
      expect(migrateV14ToV15(broken)['hazards']).toBeUndefined();
    }
    const v14: Record<string, unknown> = { ...raw, schemaVersion: 14 };
    delete v14['hazards'];
    delete v14['insurance'];
    expect(loadGame(JSON.stringify(v14)).hazards.cycle).toEqual(s.hazards.cycle);
  });
});

describe('the property cycle', () => {
  it('moves prices and demand with the company’s own wave', () => {
    const s = richGame(5);
    const district = s.districts['istanbul-kadikoy']!;
    // A quarter of the cycle on, the peak: prices are up by the amplitude.
    const peak = { ...s, nowMs: Math.ceil(s.hazards.cycle.periodDays / 4) * DAY };
    const mood = moodAt(peak.hazards, peak.nowMs, DAY);
    expect(mood.priceBp).toBeGreaterThan(10_000);
    const market = marketDistrict(peak, 'istanbul-kadikoy');
    expect(market.demand['2+1'].pricePerM2).toBeGreaterThan(district.demand['2+1'].pricePerM2);
    expect(market.landBasePricePerM2).toBeGreaterThan(district.landBasePricePerM2);
    // Three quarters on, the bottom.
    const bottom = { ...s, nowMs: Math.ceil((3 * s.hazards.cycle.periodDays) / 4) * DAY };
    expect(marketDistrict(bottom, 'istanbul-kadikoy').demand['2+1'].pricePerM2).toBeLessThan(
      district.demand['2+1'].pricePerM2,
    );
  });
});

describe('timed crises', () => {
  it('a materials crisis makes building dearer and charges sites the extra on work left', () => {
    const base = flatMarket(richGame(6));
    const plot = bigPlot(base);
    let s = startProject(buyPlot(base, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 4, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    s = { ...s, nowMs: s.nowMs + 10 * DAY };
    const cash = s.cash;
    const hit = struck(s, stateFor('materials'));
    const crisis = runningCrises(hit)[0]!;
    expect(crisis.kind).toBe('materials');
    expect(crisis.costBp).toBeGreaterThanOrEqual(CRISES.materials.costBp[0]);
    expect((crisis.untilMs - hit.nowMs) / DAY).toBeGreaterThanOrEqual(CRISES.materials.days[0]);
    expect(hit.cash).toBeLessThan(cash);
    expect(hit.ledger.total.site_events).toBe(hit.cash - cash);
    expect(crisisCost(hit, 10_000n)).toBe(10_000n + (10_000n * BigInt(crisis.costBp)) / 10_000n);
    expect(crisisCost(s, 10_000n)).toBe(10_000n);
    expect(hit.inbox.at(-1)).toMatchObject({
      kind: 'crisis',
      detail: expect.stringMatching(/^materials:/),
    });
    // The next crisis is set at least a gap later.
    expect((hit.hazards.nextCrisisAtMs - hit.nowMs) / DAY).toBeGreaterThanOrEqual(
      CRISES.gapDays[0],
    );
    // A later crisis drops the ones that have ended.
    const later = { ...hit, nowMs: crisis.untilMs + DAY };
    expect(runningCrises(later)).toEqual([]);
    expect(struck(later, stateFor('rates')).hazards.active).toHaveLength(1);
  });

  it('an interest-rate shock raises loan rates and thins demand', () => {
    const s = flatMarket(richGame(7));
    const hit = struck(s, stateFor('rates'));
    const crisis = runningCrises(hit)[0]!;
    expect(crisis.kind).toBe('rates');
    expect(crisisLoanRateBp(hit)).toBe(crisis.loanRateBp);
    expect(crisisLoanRateBp(s)).toBe(0);
    expect(bankOffer(hit).rateBp).toBe(bankOffer(s).rateBp + crisis.loanRateBp);
    const before = marketDistrict(s, 'istanbul-kadikoy').demand['2+1'];
    const after = marketDistrict(hit, 'istanbul-kadikoy').demand['2+1'];
    expect(after.monthlyDemand).toBeLessThan(before.monthlyDemand);
    // Shocks add up, but demand never vanishes.
    let deep = hit;
    for (let i = 0; i < 5; i++) deep = struck(deep, stateFor('rates'));
    expect(moodAt(deep.hazards, deep.nowMs, DAY).demandBp).toBeGreaterThan(0);
  });
});

describe('earthquakes', () => {
  it('damage an uninsured building: its units cannot be sold or let until repaired', () => {
    const { s, project, buildingId } = company();
    const seed = quakeSeed(s, (n) => buildingDamage(n, buildingId)?.level === 'light');
    const hit = struck(s, seed);
    const damage = buildingDamage(hit, buildingId)!;
    expect(damage.repairCost).toBeGreaterThan(0n);
    expect(hit.cash).toBe(s.cash);
    const free = project.unitIds[9]!;
    expect(inDamagedBuilding(hit, hit.units[free]!)).toBe(true);
    expect(() => sellUnit(hit, free)).toThrow(/repair/);
    expect(() => rentUnit(hit, free)).toThrow(GameError);
    // Light damage keeps the tenants.
    expect(hit.units[project.unitIds[0]!]!.status).toBe('rented');
    // The damage comes off net worth until repaired.
    expect(netWorth(hit).units).toBe(netWorth(s).units - damage.repairCost);
    const record = hit.hazards.quakes.at(-1)!;
    expect(record).toMatchObject({ provinceId: 'istanbul', damaged: 1, paid: 0n });
    expect(record.loss).toBe(damage.repairCost);
    expect(hit.inbox.at(-1)).toMatchObject({ kind: 'quake', amount: damage.repairCost });

    expect(() => repairDamage(s, buildingId)).toThrow(/no quake damage/);
    expect(() => repairDamage({ ...hit, cash: 0n }, buildingId)).toThrow(/costs/);
    const repaired = repairDamage(hit, buildingId);
    expect(buildingDamage(repaired, buildingId)).toBeNull();
    expect(repaired.cash).toBe(hit.cash - damage.repairCost);
    expect(repaired.ledger.total.repairs).toBe(-damage.repairCost);
    expect(sellUnit(repaired, free).units[free]!.status).not.toBe('unsold');
  });

  it('heavy damage sends tenants away, paying their rent up to the quake', () => {
    const { s, project, buildingId } = company();
    const later = { ...s, nowMs: s.nowMs + 40 * DAY };
    const seed = quakeSeed(later, (n) => {
      const level = buildingDamage(n, buildingId)?.level;
      return level === 'heavy' || level === 'collapse';
    });
    const owed = pendingIncome(later);
    expect(owed).toBeGreaterThan(0n);
    const hit = struck(later, seed);
    for (const id of project.unitIds.slice(0, 5)) {
      expect(hit.units[id]).toMatchObject({ status: 'unsold', lease: null });
    }
    expect(pendingIncome(hit)).toBe(0n);
    expect(hit.cash).toBe(later.cash + owed);
    expect(hit.ledger.total.rent).toBe(owed);
    // A second quake adds to the damage, never past the value.
    const again = struck(
      hit,
      quakeSeed(hit, (n) => buildingDamage(n, buildingId) !== null),
    );
    const before = buildingDamage(hit, buildingId)!.repairCost;
    expect(buildingDamage(again, buildingId)!.repairCost).toBeGreaterThanOrEqual(before);
    expect(buildingDamage(again, buildingId)!.repairCost).toBeLessThanOrEqual(
      daskQuote(s, buildingId).value,
    );
  });

  it('with DASK are repaired at once and paid less the deductible', () => {
    const { s, buildingId } = company();
    const quote = daskQuote(s, buildingId);
    expect(quote).toMatchObject({ risk: 'high', policy: null, canBuy: true });
    expect(quote.premium).toBe(daskPremium(quote.value, 'high'));
    const insured = insureBuilding(s, buildingId);
    expect(insured.cash).toBe(s.cash - quote.premium);
    expect(insured.ledger.total.insurance).toBe(-quote.premium);
    expect(daskActive(insured, buildingId, insured.nowMs)).toBe(true);
    const seed = quakeSeed(s, (n) => buildingDamage(n, buildingId) !== null);
    const loss = buildingDamage(struck(s, seed), buildingId)!.repairCost;
    const hit = struck(insured, seed);
    expect(buildingDamage(hit, buildingId)).toBeNull();
    const payout = insurancePayout(loss, INSURANCE.dask.deductibleBp);
    expect(hit.cash).toBe(insured.cash - loss + payout);
    expect(hit.ledger.total.insurance_payout).toBe(payout);
    expect(hit.hazards.quakes.at(-1)!.paid).toBe(payout);
    expect(hit.inbox.at(-1)).toMatchObject({ kind: 'insurance_paid', amount: payout });
    // An expired policy covers nothing.
    const expired = { ...insured, nowMs: insured.insurance.dask[buildingId]!.untilMs };
    expect(daskActive(expired, buildingId, expired.nowMs)).toBe(false);
  });

  it('pay DASK only up to the insured value', () => {
    const { s, buildingId } = company();
    const insured = insureBuilding(s, buildingId);
    const policy = insured.insurance.dask[buildingId]!;
    const tiny = {
      ...insured,
      insurance: {
        ...insured.insurance,
        dask: { [buildingId]: { ...policy, insuredValue: 1n } },
      },
    };
    const seed = quakeSeed(s, (n) => buildingDamage(n, buildingId) !== null);
    expect(struck(tiny, seed).hazards.quakes.at(-1)!.paid).toBe(1n);
    // Nothing paid, no payout message.
    const none = {
      ...tiny,
      insurance: { ...tiny.insurance, dask: { [buildingId]: { ...policy, insuredValue: 0n } } },
    };
    const hit = struck(none, seed);
    expect(hit.ledger.total.insurance_payout ?? 0n).toBe(0n);
    expect(hit.inbox.at(-1)!.kind).toBe('quake');
  });

  it('stop sites, take back work done and pay all-risk; other provinces stay untouched', () => {
    const base = flatMarket(richGame(8));
    const plot = bigPlot(base);
    let s = startProject(buyPlot(base, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 8, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'economy',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    const project = onlyProject(s);
    s = { ...s, nowMs: s.nowMs + 30 * DAY };
    const insured = insureSite(s, project.id);
    const seed = quakeSeed(s, (n) => onlyProject(n).finishAtMs > project.finishAtMs);
    const hit = struck(s, seed);
    const moved = onlyProject(hit);
    const quake = moved.siteEvents.at(-1)!;
    expect(quake).toMatchObject({ kind: 'quake', revealed: true, atMs: s.nowMs });
    expect(moved.finishAtMs).toBe(project.finishAtMs + quake.delayDays * DAY);
    expect(hit.cash).toBe(s.cash - quake.extraCost);
    const paid = struck(insured, seed);
    const payout = insurancePayout(quake.extraCost, INSURANCE.allRisk.deductibleBp);
    expect(paid.cash).toBe(insured.cash - quake.extraCost + payout);
    expect(paid.insurance.site[project.id]!.paid).toBe(payout);
    // Only five quakes are kept.
    let many = hit;
    for (let i = 0; i < HAZARDS_QUAKES_KEPT + 2; i++) many = struck(many, stateFor('earthquake'));
    expect(many.hazards.quakes).toHaveLength(HAZARDS_QUAKES_KEPT);
    // A quake in a province where the company has nothing changes no record.
    const far = {
      ...s,
      districts: {
        ...s.districts,
        [project.districtId]: { ...s.districts[project.districtId]!, provinceId: 'nowhere' },
      },
    };
    const calmHit = struck(far, seed);
    expect(calmHit.projects).toBe(far.projects);
    expect(calmHit.hazards.quakes.at(-1)!.damaged).toBe(0);
  });
});

describe('insurance', () => {
  it('DASK needs units of the company, renews in its last month, and costs cash', () => {
    const { s, project, buildingId } = company();
    expect(() => insureBuilding({ ...s, cash: 0n }, buildingId)).toThrow(/DASK costs/);
    const insured = insureBuilding(s, buildingId);
    expect(daskQuote(insured, buildingId).canBuy).toBe(false);
    expect(() => insureBuilding(insured, buildingId)).toThrow(/is insured/);
    const policy = insured.insurance.dask[buildingId]!;
    expect((policy.untilMs - policy.startMs) / DAY).toBe(INSURANCE.dask.termDays);
    const late = { ...insured, nowMs: policy.untilMs - DASK_RENEW_DAYS * DAY };
    const renewed = insureBuilding(late, buildingId);
    expect(renewed.insurance.dask[buildingId]!.startMs).toBe(policy.untilMs);
    // Sold units are not the company's to insure.
    let sold = s;
    for (const id of project.unitIds.slice(5)) sold = sellUnit(sold, id);
    sold = advance(sold, 400 * DAY);
    const leases = { ...sold, units: { ...sold.units } };
    for (const id of project.unitIds.slice(0, 5)) {
      leases.units[id] = { ...leases.units[id]!, status: 'sold', lease: null };
    }
    expect(daskQuote(leases, buildingId).value).toBe(0n);
    expect(() => insureBuilding(leases, buildingId)).toThrow(/no units/);
    expect(() => daskQuote(s, 'nope')).toThrow(GameError);
  });

  it('all-risk covers a site until completion, priced by the soil survey', () => {
    const base = flatMarket(richGame(9));
    const plot = bigPlot(base);
    const input = {
      plotId: plot.id,
      mix: { '1+1': 4, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard' as const,
      subcontractor: 'standard' as const,
      amenities: [],
      targetBuyer: 'family' as const,
      saleMode: 'hold' as const,
    };
    let s = startProject(buyPlot(base, plot.id), input);
    const project = onlyProject(s);
    expect(siteQuote(s, project.id)).toBe(allRiskPremium(project.cost, null));
    expect(() => insureSite({ ...s, cash: 0n }, project.id)).toThrow(/all-risk costs/);
    s = insureSite(s, project.id);
    expect(() => insureSite(s, project.id)).toThrow(/is insured/);
    const done = advance(calm(s), project.finishAtMs - s.nowMs);
    expect(() => insureSite(done, project.id)).toThrow(/not under construction/);
    // A detailed survey makes it cheaper.
    let surveyed = commissionSurvey(buyPlot(base, plot.id), plot.id, 'detailed');
    surveyed = advance(surveyed, 30 * DAY);
    surveyed = startProject(surveyed, input);
    const p2 = onlyProject(surveyed);
    expect(siteQuote(surveyed, p2.id)).toBe(allRiskPremium(p2.cost, 'detailed'));
    expect(siteQuote(surveyed, p2.id)).toBeLessThan(allRiskPremium(p2.cost, null));
  });

  it('all-risk pays physical site losses, not price jumps, and only from its purchase', () => {
    const insurance = {
      ...noInsurance(),
      site: { pr1: { startMs: 100, premium: 5n, paid: 0n } },
    };
    const event = (kind: ProjectSiteEvent['kind'], atMs = 200, extraCost = 1_000n) => ({
      kind,
      atMs,
      extraCost,
      delayDays: 3,
      revealed: true,
    });
    const rock = siteClaim(insurance, 'pr1', event('rock'));
    expect(rock.payout).toBe(insurancePayout(1_000n, INSURANCE.allRisk.deductibleBp));
    expect(rock.insurance.site['pr1']!.paid).toBe(rock.payout);
    expect(siteClaim(insurance, 'pr1', event('rebar_jump')).payout).toBe(0n);
    expect(siteClaim(insurance, 'pr1', event('rock', 50)).payout).toBe(0n);
    expect(siteClaim(insurance, 'pr1', event('rock', 200, 0n)).payout).toBe(0n);
    expect(siteClaim(insurance, 'pr2', event('rock')).insurance).toBe(insurance);
  });

  it('all-risk claims are paid inside advance()', () => {
    // Find a project whose first site event is a covered one.
    for (let seed = 1; seed < 200; seed++) {
      const base = flatMarket(richGame(seed));
      const plot = bigPlot(base);
      const s = startProject(buyPlot(base, plot.id), {
        plotId: plot.id,
        mix: { '1+1': 8, '2+1': 0, '3+1': 0, luxury: 0 },
        quality: 'standard',
        subcontractor: 'cheap',
        amenities: [],
        targetBuyer: 'family',
        saleMode: 'hold',
      });
      const project = onlyProject(s);
      const first = project.siteEvents[0];
      if (first === undefined || !['rock', 'boulder', 'walk_off'].includes(first.kind)) continue;
      if (first.extraCost === 0n) continue;
      const insured = insureSite(s, project.id);
      const after = advance(
        { ...insured, hazards: { ...insured.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER } },
        first.atMs - s.nowMs,
      );
      const payout = insurancePayout(first.extraCost, INSURANCE.allRisk.deductibleBp);
      expect(after.ledger.total.insurance_payout).toBe(payout);
      expect(after.inbox.some((m) => m.kind === 'insurance_paid' && m.amount === payout)).toBe(
        true,
      );
      return;
    }
    throw new Error('no covered site event found');
  });
});

describe('work accidents', () => {
  it('stop the work for an inspection and cost nothing (SGK pays)', () => {
    const events = [
      { kind: 'rock' as const, workDay: 10, wallDay: 10, extraCost: 500n, delayDays: 4 },
      { kind: 'rebar_jump' as const, workDay: 60, wallDay: 64, extraCost: 300n, delayDays: 2 },
    ];
    const hazards = richGame().hazards;
    let found = 0;
    for (let seed = 1; seed < 200; seed++) {
      const out = withAccident({ ...hazards, rngState: seed }, events, 100);
      expect(out.hazards.rngState).not.toBe(seed);
      const accident = out.events.find((e) => e.kind === 'accident');
      if (accident === undefined) {
        expect(out.events).toEqual(events);
        continue;
      }
      found += 1;
      expect(accident.extraCost).toBe(0n);
      expect(out.events).toHaveLength(3);
      // Wall days follow the delays before each event.
      let delay = 0;
      for (const e of out.events) {
        expect(e.wallDay).toBe(e.workDay + delay);
        delay += e.delayDays;
      }
    }
    // About 8% of projects.
    expect(found).toBeGreaterThan(5);
    expect(found).toBeLessThan(40);
  });
});

describe('crises in advance()', () => {
  it('strike at their time, the same in one window or in pieces', () => {
    const s = richGame(10);
    const first = s.hazards.nextCrisisAtMs;
    const once = advance(s, 3_000 * DAY);
    expect(once.hazards.nextCrisisAtMs).toBeGreaterThan(once.nowMs);
    expect(once.inbox.some((m) => m.kind === 'crisis' || m.kind === 'quake')).toBe(true);
    expect(once.hazards.rngState).not.toBe(s.hazards.rngState);
    let split = s;
    for (let i = 0; i < 30; i++) split = advance(split, 100 * DAY);
    expect(saveGame(split)).toBe(saveGame(once));
    // Nothing strikes before its time.
    expect(advance(s, first - s.nowMs - 1).hazards).toEqual(s.hazards);
  });

  it('delay the sites a quake hits inside the window', () => {
    const { s } = company();
    const base = flatMarket(s);
    const plot = Object.values(base.plots).find(
      (p) => p.owner === 'market' && p.spec.areaM2 > 800,
    )!;
    let started = startProject(buyPlot(base, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 4, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'economy',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    started = calm(started);
    const site = Object.values(started.projects).find((p) => p.status === 'under_construction')!;
    const at = started.nowMs + 5 * DAY;
    const ready = { ...started, nowMs: at };
    const seed = quakeSeed(ready, (n) => n.projects[site.id]!.finishAtMs > site.finishAtMs);
    const primed = {
      ...started,
      hazards: { ...started.hazards, rngState: seed, nextCrisisAtMs: at },
    };
    const done = advance(primed, site.finishAtMs - started.nowMs + 200 * DAY);
    expect(done.projects[site.id]!.status).toBe('completed');
    expect(done.projects[site.id]!.siteEvents.some((e) => e.kind === 'quake')).toBe(true);
    expect(done.projects[site.id]!.finishAtMs).toBeGreaterThan(site.finishAtMs);
  });
});

describe('lease settlement', () => {
  it('books alike leases once, counted', () => {
    const { s, project } = company();
    const later = { ...s, nowMs: s.nowMs + 70 * DAY };
    const units = project.unitIds.slice(0, 5).map((id) => later.units[id]!);
    const all = settleLeases(
      [...units, later.units[project.unitIds[9]!]!],
      later.premium,
      later.nowMs,
      DAY,
    );
    expect(all.rent).toBe(pendingIncome(later));
    expect(all.entries.reduce((sum, e) => sum + e.amount, 0n)).toBe(all.rent);
    expect(settleLeases(units, later.premium, s.nowMs - DAY, DAY).rent).toBe(0n);
  });
});

describe('insurance intents', () => {
  it('parse and apply', () => {
    const { s, buildingId } = company();
    const intents: Intent[] = [
      { type: 'insureBuilding', buildingId },
      { type: 'repairDamage', buildingId },
      { type: 'insureSite', projectId: 'pr1' },
    ];
    for (const intent of intents) {
      expect(parseIntent(JSON.parse(encodeIntent(intent)))).toEqual(intent);
    }
    expect(() => parseIntent({ type: 'insureSite' })).toThrow(GameError);
    expect(applyIntent(s, intents[0]!).insurance.dask[buildingId]).toBeDefined();
    expect(() => applyIntent(s, intents[1]!)).toThrow(/no quake damage/);
    expect(() => applyIntent(s, intents[2]!)).toThrow(GameError);
  });
});
