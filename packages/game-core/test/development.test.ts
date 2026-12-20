import { describe, expect, it } from 'vitest';
import {
  AUCTIONS,
  DEVELOPMENT,
  IMPROVEMENT_KINDS,
  RENTS,
  askedRent,
  developedLandPrice,
  improvementCost,
  leaseIncome,
  monthlyRent,
  occupancyBp,
  rentForDays,
  rentYieldBp,
  vacancyDays,
} from '@tycoon/economy';
import {
  GameError,
  advance,
  applyIntent,
  buyPlot,
  collectIncome,
  districtDevelopment,
  districtLevel,
  districtPoints,
  encodeIntent,
  improvementQuote,
  longRunPopulation,
  marketDistrict,
  marketDistrictAt,
  migrateV11ToV12,
  parseIntent,
  populationAt,
  rentQuote,
  rentUnit,
  saveGame,
  setRent,
  stableNumber,
  startImprovement,
  startProject,
  unitValue,
  type DevSource,
  type District,
  type GameState,
  type Unit,
} from '../src/index';
import { DAY, bigPlot, build, calm, flatMarket, noRivals, richGame } from './helpers';

const KADIKOY = 'istanbul-kadikoy';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as GameError).code;
  }
  return 'none';
}

function game(): GameState {
  return flatMarket(noRivals(richGame()));
}

/** The game with extra development sources in a district. */
function developed(state: GameState, districtId: string, sources: DevSource[]): GameState {
  const district = state.districts[districtId]!;
  return {
    ...state,
    districts: {
      ...state.districts,
      [districtId]: { ...district, dev: [...district.dev, ...sources] },
    },
  };
}

/** A finished project of `quality` on the biggest plot, with its units held. */
function finished(quality: 'standard' | 'luxury' = 'standard', base = game()) {
  const plot = bigPlot(base);
  const s = startProject(buyPlot(base, plot.id), {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 1, '3+1': 0, luxury: 1 },
    quality,
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  const calmed = calm(s);
  const project = Object.values(calmed.projects)[0]!;
  const done = advance(calmed, project.finishAtMs - calmed.nowMs);
  return { s: done, project, districtId: plot.districtId };
}

describe('an undeveloped district', () => {
  it('keeps its market and its people', () => {
    const s = game();
    const district = s.districts[KADIKOY]!;
    expect(marketDistrict(s, KADIKOY)).toBe(district);
    const view = districtDevelopment(s, KADIKOY);
    expect(view).toMatchObject({
      level: 0,
      points: 0,
      nextPoints: 5,
      basePopulation: district.basePopulation,
      population: district.basePopulation,
      longRunPopulation: district.basePopulation,
    });
    expect(view.market).toEqual(district.demand);
    expect(view.improvements.map((i) => i.status)).toEqual(['none', 'none', 'none', 'none']);
    expect(view.improvements[0]!.cost).toBe(
      improvementCost('streets', district.demand['2+1'].pricePerM2),
    );
    expect(() => marketDistrict(s, 'nowhere')).toThrow(GameError);
  });
});

describe('neighbourhood projects', () => {
  it('are paid once, refused when they cannot be', () => {
    const s = game();
    expect(code(() => startImprovement(s, KADIKOY, 'marina'))).toBe('INVALID_INPUT');
    expect(code(() => startImprovement(s, 'nowhere', 'streets'))).toBe('NOT_FOUND');
    expect(code(() => startImprovement({ ...s, cash: 0n }, KADIKOY, 'streets'))).toBe(
      'INSUFFICIENT_CASH',
    );
    const cost = improvementQuote(s.districts[KADIKOY]!, 'streets');
    const paid = startImprovement(s, KADIKOY, 'streets');
    expect(paid.cash).toBe(s.cash - cost);
    expect(paid.ledger.total.development).toBe(-cost);
    expect(paid.inbox.at(-1)).toMatchObject({
      kind: 'improvement_started',
      refId: KADIKOY,
      detail: 'streets',
      amount: cost,
    });
    expect(code(() => startImprovement(paid, KADIKOY, 'streets'))).toBe('ALREADY_OWNED');
    const view = districtDevelopment(paid, KADIKOY);
    expect(view.improvements[0]).toMatchObject({
      status: 'building',
      doneAtMs: s.nowMs + 20 * DAY,
    });
    // It counts only once finished.
    expect(view.points).toBe(0);
    expect(view.longRunPopulation).toBeGreaterThan(view.population);
  });

  it('finish on time, raise the level and tell the player', () => {
    let s = startImprovement(game(), KADIKOY, 'streets');
    s = startImprovement(s, KADIKOY, 'square');
    const after = advance(s, 31 * DAY);
    const news = after.inbox.slice(s.inbox.length);
    expect(news.map((m) => [m.kind, m.detail])).toEqual([
      ['improvement_done', 'streets'],
      ['improvement_done', 'square'],
      ['district_level', '1'],
    ]);
    expect(news[2]!.atMs).toBe(s.nowMs + 30 * DAY);
    const district = after.districts[KADIKOY]!;
    expect(districtPoints(district, after.nowMs)).toBe(8);
    expect(districtLevel(district, after.nowMs)).toBe(1);
    expect(
      districtDevelopment(after, KADIKOY)
        .improvements.slice(0, 2)
        .map((i) => i.status),
    ).toEqual(['done', 'done']);
    // Splitting the time changes nothing.
    const split = advance(advance(s, 25 * DAY + 7), 6 * DAY - 7);
    expect(saveGame(split)).toBe(saveGame(after));
  });

  it('lift prices at once and the population over a year', () => {
    const s = startImprovement(startImprovement(game(), KADIKOY, 'streets'), KADIKOY, 'square');
    const base = s.districts[KADIKOY]!;
    const later = advance(s, 30 * DAY);
    const market = marketDistrict(later, KADIKOY);
    expect(market.demand['2+1'].pricePerM2).toBe((base.demand['2+1'].pricePerM2 * 104n) / 100n);
    expect(market.demand.luxury.pricePerM2).toBe((base.demand.luxury.pricePerM2 * 110n) / 100n);
    expect(market.landBasePricePerM2).toBe(developedLandPrice(base.landBasePricePerM2, 1));
    expect(market.demand.luxury.monthlyDemand).toBeGreaterThan(base.demand.luxury.monthlyDemand);
    const pop = base.basePopulation;
    const full =
      Math.floor((pop * 3 * DEVELOPMENT.populationBpPerPoint) / 10_000) +
      Math.floor((pop * 5 * DEVELOPMENT.populationBpPerPoint) / 10_000);
    expect(longRunPopulation(later.districts[KADIKOY]!)).toBe(pop + full);
    const yearOn = advance(later, 400 * DAY);
    expect(populationAt(yearOn.districts[KADIKOY]!, yearOn.nowMs, DAY)).toBe(pop + full);
    expect(districtDevelopment(yearOn, KADIKOY).population).toBe(pop + full);
  });
});

describe('what develops a district', () => {
  it('counts a finished building by its quality', () => {
    const { s, districtId } = finished('luxury');
    const district = s.districts[districtId]!;
    const building = Object.values(s.buildings)[0]!;
    expect(district.dev).toEqual([
      { ref: `b:${building.id}`, atMs: building.completedAtMs, points: 4 },
    ]);
  });

  it('counts an opened facility by its kind, from its opening', () => {
    const s = build({ ...game(), investmentTier: 1 }, 'park');
    const facility = Object.values(s.facilities)[0]!;
    const open = advance(s, facility.opensAtMs - s.nowMs);
    expect(open.districts[facility.districtId]!.dev).toEqual([
      { ref: `f:${facility.id}`, atMs: facility.opensAtMs, points: 3 },
    ]);
  });

  it('lists land dearer in a developed district when a rival buys a plot', () => {
    const base = richGame();
    const target = Object.values(base.plots)
      .filter((p) => p.owner === 'market' && p.rival !== null)
      .sort((a, b) => a.rival!.atMs - b.rival!.atMs)[0]!;
    const plain = base;
    const rich = developed(base, target.districtId, [{ ref: 'i:streets', atMs: 0, points: 50 }]);
    // The rival bids at its time and buys when its auction ends; the new plot is listed then.
    const endMs = target.rival!.atMs + AUCTIONS.days * DAY;
    const fresh = (s: GameState) =>
      Object.values(advance(s, endMs - base.nowMs).plots).find(
        (p) =>
          p.listedAtMs === endMs && p.districtId === target.districtId && !(p.id in base.plots),
      )!;
    expect(fresh(rich).askingPrice).toBeGreaterThan(fresh(plain).askingPrice);
  });

  it('loses people to a polluting plant, never below the floor', () => {
    const s = developed(game(), KADIKOY, [{ ref: 'f:f9', atMs: 0, points: -500 }]);
    const later = advance(s, 400 * DAY);
    const district = later.districts[KADIKOY]!;
    expect(populationAt(district, later.nowMs, DAY)).toBe(Math.floor(district.basePopulation / 2));
    expect(districtLevel(district, later.nowMs)).toBe(0);
  });

  it('prices a completion sale on the developed market', () => {
    const base = developed(game(), bigPlot(game()).districtId, [
      { ref: 'i:streets', atMs: 0, points: 60 },
    ]);
    const plot = bigPlot(base);
    const started = calm(
      startProject(buyPlot(base, plot.id), {
        plotId: plot.id,
        mix: { '1+1': 1, '2+1': 0, '3+1': 0, luxury: 0 },
        quality: 'standard',
        subcontractor: 'standard',
        amenities: [],
        targetBuyer: 'family',
        saleMode: 'completion',
      }),
    );
    const project = Object.values(started.projects)[0]!;
    const done = advance(started, project.finishAtMs - started.nowMs);
    const unit = done.units[project.unitIds[0]!]!;
    expect(unit.status).toBe('listed');
    expect(unit.sale!.price).toBeGreaterThan(0n);
  });
});

describe('rents', () => {
  it('quotes a let at a premium', () => {
    const { s, project } = finished();
    const unit = s.units[project.unitIds[0]!]!;
    const market = monthlyRent(unitValue(s, unit, false), rentYieldBp(unit.type));
    const quote = rentQuote(s, unit, 2_000);
    expect(quote).toEqual({
      marketRent: market,
      askedRent: askedRent(market, 2_000),
      occupancyBp: 6_000,
      income: leaseIncome(askedRent(market, 2_000), 6_000),
      vacancyDays: vacancyDays(unit.type, 2_000, 0),
    });
    expect(code(() => rentQuote(s, unit, RENTS.maxPremiumBp + 1))).toBe('INVALID_INPUT');
    expect(code(() => rentUnit(s, unit.id, -5_000))).toBe('INVALID_INPUT');
  });

  it('lets at the asked rent once a tenant is found', () => {
    const { s, project } = finished();
    const id = project.unitIds[0]!;
    const quote = rentQuote(s, s.units[id]!, 1_000);
    const let1 = rentUnit(s, id, 1_000);
    expect(let1.units[id]!.lease).toEqual({
      startMs: s.nowMs + quote.vacancyDays * DAY,
      monthlyRent: quote.income,
      askedRent: quote.askedRent,
      premiumBp: 1_000,
      occupancyBp: quote.occupancyBp,
      collected: 0n,
    });
  });

  it('applies a lower rent at once and keeps what was earned', () => {
    const { s, project } = finished();
    const id = project.unitIds[0]!;
    const let1 = rentUnit(s, id, 0);
    const start = let1.units[id]!.lease!.startMs;
    const later = advance(let1, start - let1.nowMs + 40 * DAY + 999);
    const earned = rentForDays(let1.units[id]!.lease!.monthlyRent, 40);
    const lower = setRent(later, id, -1_000);
    expect(lower.cash).toBe(later.cash + earned);
    const lease = lower.units[id]!.lease!;
    expect(lease.startMs).toBe(start + 40 * DAY);
    expect(lease.collected).toBe(0n);
    expect(lease.premiumBp).toBe(-1_000);
    expect(lease.askedRent).toBe(rentQuote(later, later.units[id]!, -1_000).askedRent);
    // Collecting again finds nothing more.
    expect(collectIncome(lower)).toBe(lower);
  });

  it('makes the tenant leave when the rent goes up', () => {
    const { s, project } = finished();
    const id = project.unitIds[0]!;
    const let1 = rentUnit(s, id, 0);
    const later = advance(let1, let1.units[id]!.lease!.startMs - let1.nowMs + 10 * DAY);
    const higher = setRent(later, id, 3_000);
    const unit = later.units[id] as Unit;
    expect(higher.units[id]!.lease!.startMs).toBe(
      later.nowMs + vacancyDays(unit.type, 3_000, 0) * DAY,
    );
    expect(higher.units[id]!.lease!.occupancyBp).toBe(occupancyBp(3_000, 0));
  });

  it('keeps the search when a waiting rent is lowered', () => {
    const { s, project } = finished();
    const id = project.unitIds[0]!;
    const let1 = rentUnit(s, id, 2_000);
    const lowered = setRent(let1, id, 0);
    expect(lowered.units[id]!.lease!.startMs).toBe(let1.units[id]!.lease!.startMs);
    expect(code(() => setRent(s, id, 0))).toBe('UNIT_NOT_AVAILABLE');
  });
});

describe('intents', () => {
  it('carry rents and neighbourhood projects', () => {
    const { s, project } = finished();
    const id = project.unitIds[0]!;
    const round = (intent: Parameters<typeof encodeIntent>[0]) =>
      parseIntent(JSON.parse(encodeIntent(intent)));
    const rent = round({ type: 'rentUnits', unitIds: [id], premiumBp: 500 });
    const let1 = applyIntent(s, rent);
    expect(let1.units[id]!.lease!.premiumBp).toBe(500);
    const change = round({ type: 'setRent', unitIds: [id], premiumBp: -500 });
    expect(applyIntent(let1, change).units[id]!.lease!.premiumBp).toBe(-500);
    const improve = round({ type: 'startImprovement', districtId: KADIKOY, kind: 'culture' });
    expect(applyIntent(s, improve).districts[KADIKOY]!.dev[0]!.ref).toBe('i:culture');
    expect(() => parseIntent({ type: 'setRent', unitIds: [id], premiumBp: 9_000 })).toThrow(
      GameError,
    );
    expect(() => parseIntent({ type: 'rentUnits', unitIds: [id] })).toThrow(GameError);
    expect(() =>
      parseIntent({ type: 'startImprovement', districtId: KADIKOY, kind: 'marina' }),
    ).toThrow(GameError);
  });
});

describe('save upgrade to v12', () => {
  it('rebuilds what develops each district and keeps old leases whole', () => {
    const { s, project, districtId } = finished('luxury');
    const parkGame = build({ ...s, investmentTier: 1 }, 'park');
    const park = Object.values(parkGame.facilities)[0]!;
    const sealedPark = { ...park, id: 'f99', status: 'sealed' as const, opensAtMs: 10 ** 12 };
    const withFacilities = {
      ...parkGame,
      facilities: {
        [park.id]: { ...park, status: 'open' as const },
        f99: sealedPark,
        f100: { ...park, id: 'f100' },
      },
    };
    const let1 = rentUnit(withFacilities, project.unitIds[0]!, 0);
    const raw = JSON.parse(saveGame(let1), (_k, v: unknown) => v) as Record<string, unknown>;
    const districts = raw['districts'] as Record<string, Record<string, unknown>>;
    for (const d of Object.values(districts)) {
      delete d['basePopulation'];
      delete d['dev'];
    }
    const units = raw['units'] as Record<string, { lease: Record<string, unknown> | null }>;
    const leased = units[project.unitIds[0]!]!.lease!;
    delete leased['askedRent'];
    delete leased['premiumBp'];
    delete leased['occupancyBp'];
    const out = migrateV11ToV12(raw);
    const outDistricts = out['districts'] as Record<string, District>;
    const building = Object.values(s.buildings)[0]!;
    expect(outDistricts[districtId]!.dev).toContainEqual({
      ref: `b:${building.id}`,
      atMs: building.completedAtMs,
      points: 4,
    });
    expect(outDistricts[park.districtId]!.dev).toContainEqual({
      ref: `f:${park.id}`,
      atMs: Math.min(park.opensAtMs, let1.nowMs),
      points: 3,
    });
    expect(outDistricts[park.districtId]!.dev).toContainEqual({
      ref: 'f:f99',
      atMs: let1.nowMs,
      points: 3,
    });
    expect(outDistricts[park.districtId]!.dev.some((d) => d.ref === 'f:f100')).toBe(false);
    expect(outDistricts[KADIKOY]!.basePopulation).toBe(s.districts[KADIKOY]!.basePopulation);
    const lease = (out['units'] as Record<string, Unit>)[project.unitIds[0]!]!.lease!;
    expect(lease).toMatchObject({ premiumBp: 0, occupancyBp: 10_000 });
    expect(lease.askedRent).toEqual(lease.monthlyRent);
    const other = (out['units'] as Record<string, Unit>)[project.unitIds[1]!]!;
    expect(other.lease).toBeNull();
  });

  it('copes with saves that have nothing yet', () => {
    const out = migrateV11ToV12({
      nowMs: 0,
      districts: { 'mars-crater': { id: 'mars-crater' } },
      buildings: { b1: { id: 'b1', projectId: 'gone', districtId: 'mars-crater' } },
    });
    expect((out['districts'] as Record<string, District>)['mars-crater']).toEqual({
      id: 'mars-crater',
      basePopulation: 1,
      dev: [],
    });
    expect(out['units']).toEqual({});
  });
});

describe('event order', () => {
  it('gives districts a stable tie-breaker', () => {
    expect(stableNumber(KADIKOY)).toBe(stableNumber(KADIKOY));
    expect(stableNumber(KADIKOY)).not.toBe(stableNumber('istanbul-besiktas'));
  });

  it('develops two districts on the same day in a fixed order', () => {
    let s = startImprovement(game(), KADIKOY, 'square');
    s = startImprovement(s, 'istanbul-besiktas', 'square');
    s = startImprovement(s, KADIKOY, 'streets');
    const after = advance(s, 31 * DAY);
    expect(after.inbox.filter((m) => m.kind === 'improvement_done')).toHaveLength(3);
    expect(IMPROVEMENT_KINDS).toContain('square');
    expect(marketDistrictAt(after.districts[KADIKOY]!, 0, DAY).demand).toEqual(
      after.districts[KADIKOY]!.demand,
    );
  });
});
