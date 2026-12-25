import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_IDS,
  COLLECTIONS,
  LUXURY_IDS,
  REGIONS,
  luxuriesOf,
  luxuryPrice,
  setReward,
} from '@tycoon/economy';
import {
  GameError,
  achievementValue,
  advance,
  applyIntent,
  awardContract,
  buyLuxury,
  buyPlot,
  cashFlowStatement,
  balanceSheet,
  claimAchievement,
  claimSet,
  collectionsSoFar,
  countBuild,
  foundHolding,
  holdingQuote,
  loadGame,
  migrateV17ToV18,
  netWorth,
  noAchievements,
  noCollections,
  parseIntent,
  previewProject,
  regionOf,
  rentUnit,
  saveGame,
  sellUnit,
  setProgress,
  setReady,
  startProject,
  type Collections,
  type Contract,
  type Facility,
  type GameErrorCode,
  type GameState,
  type Project,
} from '../src/index';
import { DAY, bigPlot, calm, flatMarket, noRivals, richGame } from './helpers';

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

/** A two-flat project under construction and nothing else going on. */
function projectState() {
  const base = quiet();
  const plot = bigPlot(base);
  const s = calm(
    startProject(buyPlot(base, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    }),
  );
  return { s, project: Object.values(s.projects)[0]! };
}

const quiet = (seed = 2): GameState => noRivals(flatMarket(richGame(seed)));
const KADIKOY = 'istanbul-kadikoy';

function collecting(s: GameState, change: Partial<Collections>): GameState {
  return { ...s, collections: { ...s.collections, ...change } };
}

const marmaraDone = (s: GameState) =>
  collecting(s, { builds: { ...s.collections.builds, marmara: 15 } });

const IN_CHALLENGE = { challenge: { week: 1, endsAtMs: 1 } } as unknown as Partial<GameState>;

function contracted(s: GameState): GameState {
  return awardContract(s, {
    tenderId: 't1',
    kind: 'school',
    districtId: KADIKOY,
    m2: 1_000,
    durationDays: 30,
    bid: 100_000_000n,
    cost: 80_000_000n,
  });
}

describe('landmark cards', () => {
  it('know the region of a district', () => {
    expect(regionOf(KADIKOY)).toBe('marmara');
    expect(regionOf('nowhere')).toBeNull();
  });

  it('come with the 1st, 3rd ... 15th piece of work in the region', () => {
    let c = noCollections();
    const cards: number[] = [];
    for (let n = 1; n <= 16; n++) {
      const r = countBuild(c, KADIKOY);
      c = r.collections;
      if (r.card !== null) cards.push(n);
    }
    expect(cards).toEqual([...COLLECTIONS.cardBuilds]);
    expect(c.builds).toMatchObject({ marmara: 16, ege: 0 });
    expect(setProgress(c, 'marmara')).toEqual({ have: 5, need: 5 });
    expect(countBuild(c, 'nowhere')).toEqual({ collections: c, card: null });
  });

  it('are earned by a contract, and only on-time work counts as punctual', () => {
    const s = contracted(quiet());
    const done = advance(s, 31 * DAY);
    expect(done.collections).toMatchObject({ delivered: 1 });
    expect(done.collections.builds.marmara).toBe(1);
    expect(done.inbox.find((m) => m.kind === 'card_earned')?.detail).toBe('galata_tower');
    const [id, c] = Object.entries(s.contracts)[0]!;
    const late = { ...s, contracts: { [id]: { ...c, finishAtMs: c.finishAtMs + DAY } } };
    expect(advance(late, 32 * DAY).collections).toMatchObject({ delivered: 0 });
    // A challenge game reports no cards.
    const played = advance({ ...s, ...IN_CHALLENGE }, 31 * DAY);
    expect(played.inbox.some((m) => m.kind === 'card_earned')).toBe(false);
  });

  it('are earned by a finished project, in any split of the time', () => {
    const { s, project } = projectState();
    const time = project.finishAtMs - s.nowMs;
    const done = advance(s, time);
    expect(done.collections.builds.marmara).toBe(1);
    expect(advance(advance(s, time - 5), 5).collections).toEqual(done.collections);
  });
});

describe('luxury goods', () => {
  it('cost cash and keep their price in the net worth', () => {
    const s = quiet();
    const next = applyIntent(s, parseIntent({ type: 'buyLuxury', id: 'car_roadster' }));
    const price = luxuryPrice('car_roadster');
    expect(next.cash).toBe(s.cash - price);
    expect(netWorth(next).luxuries).toBe(price);
    expect(netWorth(next).total).toBe(netWorth(s).total);
    expect(balanceSheet(next).equity).toBe(netWorth(next).total);
    expect(cashFlowStatement(next, 'all').investing.lines).toContainEqual({
      flow: 'luxury',
      amount: -price,
    });
    expectCode(() => buyLuxury(next, 'car_roadster'), 'ALREADY_OWNED');
    expectCode(() => buyLuxury({ ...s, cash: price - 1n }, 'car_roadster'), 'INSUFFICIENT_CASH');
    expectCode(() => buyLuxury({ ...s, ...IN_CHALLENGE }, 'car_roadster'), 'INVALID_INPUT');
    expect(() => parseIntent({ type: 'buyLuxury', id: 'moon' })).toThrow(GameError);
  });
});

describe('sets', () => {
  it('are claimed once full: gold, a bonus and a frame', () => {
    const s = marmaraDone(quiet());
    expect(setReady(s.collections, 'marmara')).toBe(true);
    expect(setReady(s.collections, 'ege')).toBe(false);
    const next = applyIntent(s, parseIntent({ type: 'claimSet', id: 'marmara' }));
    expect(next.collections.sets).toEqual(['marmara']);
    expect(next.premium.gold - s.premium.gold).toBe(setReward(0).gold);
    expect(next.cosmetics.owned).toEqual([COLLECTIONS.landmarkFrame]);
    expect(next.inbox.at(-1)).toMatchObject({ kind: 'set_done', detail: 'marmara:20' });
    expect(setReady(next.collections, 'marmara')).toBe(false);
    expectCode(() => claimSet(next, 'marmara'), 'ALREADY_OWNED');
    expectCode(() => claimSet(next, 'cars'), 'INVALID_INPUT');
    expectCode(() => claimSet({ ...s, ...IN_CHALLENGE }, 'marmara'), 'INVALID_INPUT');
    const cars = claimSet(collecting(next, { luxuries: luxuriesOf('cars') }), 'cars');
    expect(cars.cosmetics.owned).toEqual([COLLECTIONS.landmarkFrame, COLLECTIONS.luxuryFrame]);
    // The next region gives no second frame.
    const builds = { ...next.collections.builds, ege: 15 };
    expect(claimSet(collecting(cars, { builds }), 'ege').cosmetics).toEqual(cars.cosmetics);
  });

  it('make sales and rents pay more and building cost less', () => {
    const base = projectState();
    const s = calm(base.s);
    const [first, second] = base.project.unitIds as [string, string];
    const withSets = (g: GameState) => collecting(g, { sets: ['marmara', 'ege', 'karadeniz'] });
    const built = advance(s, base.project.finishAtMs - s.nowMs);
    expect(rentUnit(withSets(built), first).units[first]!.lease!.monthlyRent).toBeGreaterThan(
      rentUnit(built, first).units[first]!.lease!.monthlyRent,
    );
    const sold = sellUnit(built, second);
    const sale = sold.units[second]!.sale!;
    const wait = sale.closesAtMs - sold.nowMs;
    const plain = advance(sold, wait);
    expect(advance(withSets(sold), wait).cash - plain.cash).toBe(
      (sale.price * 100n + 5_000n) / 10_000n,
    );
    const plot = Object.values(s.plots).find((p) => p.owner === 'market')!;
    const input = {
      plotId: plot.id,
      mix: { '1+1': 1, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard' as const,
      subcontractor: 'standard' as const,
      amenities: [],
      targetBuyer: 'family' as const,
      saleMode: 'hold' as const,
    };
    expect(previewProject(withSets(s), input).cost).toBeLessThan(previewProject(s, input).cost);
  });
});

describe('achievements', () => {
  const s: GameState = {
    ...quiet(),
    stats: {
      projects_started: 0,
      projects_finished: 1,
      units_sold: 2,
      units_rented: 3,
      plots_bought: 4,
      facilities_started: 5,
      improvements_started: 6,
    },
    collections: { ...noCollections(), delivered: 7, sets: ['cars', 'ege'] },
    holding: { stars: 8, foundedAtMs: 0 },
  };

  it('read the record of the company', () => {
    const values = Object.fromEntries(ACHIEVEMENT_IDS.map((id) => [id, achievementValue(s, id)]));
    expect(values).toEqual({
      builder: 1,
      seller: 2,
      landlord: 3,
      land: 4,
      investor: 5,
      beautifier: 6,
      punctual: 7,
      wealth: Number(netWorth(s).total / 100_000_000n),
      explorer: 1,
      collector: 2,
      holding: 8,
    });
    expect(achievementValue({ ...s, cash: -1n }, 'wealth')).toBe(0);
  });

  it('are claimed tier by tier, with a title at silver', () => {
    const rich = {
      ...s,
      stats: { ...s.stats, projects_finished: ACHIEVEMENTS.builder.targets[1] },
    };
    const bronze = applyIntent(rich, parseIntent({ type: 'claimAchievement', id: 'builder' }));
    expect(bronze.achievements.builder).toBe(1);
    expect(bronze.premium.gold - rich.premium.gold).toBe(5);
    expect(bronze.cosmetics.owned).toEqual([]);
    expect(bronze.inbox.at(-1)).toMatchObject({ kind: 'achievement', detail: 'builder:1:5' });
    const silver = claimAchievement(bronze, 'builder');
    expect(silver.cosmetics.owned).toEqual(['title_mason']);
    expectCode(() => claimAchievement(silver, 'builder'), 'INVALID_INPUT');
    const done = { ...silver, achievements: { ...silver.achievements, builder: 3 } };
    expectCode(() => claimAchievement(done, 'builder'), 'ALREADY_OWNED');
    expectCode(() => claimAchievement({ ...rich, ...IN_CHALLENGE }, 'builder'), 'INVALID_INPUT');
  });
});

describe('founding a holding', () => {
  it('keeps collections and achievements, but luxury goods do not count towards it', () => {
    const s = { ...quiet(), cash: 25_000_000_000n };
    expect(holdingQuote(s).blockers).toEqual([]);
    const bought = buyLuxury(s, 'car_roadster');
    expect(holdingQuote(bought).blockers).toEqual(['net_worth']);
    const claimed = {
      ...claimSet(marmaraDone({ ...bought, cash: s.cash }), 'marmara'),
      achievements: { ...noAchievements(), builder: 2 },
    };
    const next = foundHolding(claimed);
    expect(next.collections).toEqual(claimed.collections);
    expect(next.achievements).toEqual(claimed.achievements);
  });
});

describe('schema 18', () => {
  const work = {
    projects: {
      a: { status: 'completed', districtId: KADIKOY } as Project,
      b: { status: 'under_construction', districtId: KADIKOY } as Project,
    },
    facilities: {
      a: { status: 'open', districtId: KADIKOY } as Facility,
      b: { status: 'building', districtId: KADIKOY } as Facility,
    },
    contracts: {
      a: { status: 'completed', districtId: KADIKOY, finishAtMs: 5, dueAtMs: 5 } as Contract,
      b: { status: 'completed', districtId: KADIKOY, finishAtMs: 6, dueAtMs: 5 } as Contract,
      c: { status: 'running', districtId: KADIKOY } as Contract,
    },
  };

  it('counts the work finished so far', () => {
    const c = collectionsSoFar(work);
    expect(c).toMatchObject({ delivered: 1, luxuries: [], sets: [] });
    expect(REGIONS.map((r) => c.builds[r])).toEqual([4, 0, 0, 0, 0, 0, 0]);
  });

  it('migrates a version 17 save and leaves a broken one for the shape check', () => {
    const json = JSON.parse(saveGame(quiet())) as Record<string, unknown>;
    const old = { ...json, schemaVersion: 17, collections: undefined, achievements: undefined };
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded.collections).toEqual(noCollections());
    expect(loaded.achievements).toEqual(noAchievements());
    expect(migrateV17ToV18({ ...old, ...work })['collections']).toEqual(collectionsSoFar(work));
    for (const key of ['projects', 'contracts', 'facilities']) {
      const bad = { ...old, [key]: null };
      expect(migrateV17ToV18(bad)).toBe(bad);
    }
    expect(LUXURY_IDS).toHaveLength(16);
  });
});
