import { describe, expect, it } from 'vitest';
import {
  PROVINCE_PRICES,
  PROVINCE_UNLOCK,
  provinceProductId,
  regionProductId,
  REGIONS,
} from '@tycoon/economy';
import {
  CALIBRATED_DISTRICTS,
  CHALLENGE,
  DISTRICTS,
  GameError,
  LEGACY_DISTRICT_IDS,
  POPULATION_WEIGHT,
  PROVINCES,
  SCHEMA_VERSION,
  STARTER_PLOTS,
  advance,
  applyIntent,
  buyPlot,
  dailyOperatingProfit,
  districtAtPopulation,
  findDistrict,
  findProvince,
  grantProduct,
  grantProvince,
  grantRegion,
  hasProvince,
  incomeStatement,
  loadGame,
  migrateV9ToV10,
  newChallengeGame,
  newGame,
  parseIntent,
  periodFlows,
  provinceDistricts,
  provinceQuote,
  regionProvinces,
  saveGame,
  starterDistrictId,
  unlockProvince,
  type GameErrorCode,
  type GameState,
} from '../src/index';
import { DAY, plotIn, richGame } from './helpers';

function code(fn: () => unknown): GameErrorCode | 'none' {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    return (e as GameError).code;
  }
  return 'none';
}

describe('Turkey geography', () => {
  it('has 81 provinces in plate order and 973 districts with unique ids', () => {
    expect(PROVINCES).toHaveLength(81);
    expect(PROVINCES.map((p) => p.plate)).toEqual(PROVINCES.map((_, i) => i + 1));
    expect(DISTRICTS).toHaveLength(973);
    expect(new Set(DISTRICTS.map((d) => d.id)).size).toBe(973);
    expect(PROVINCES.reduce((n, p) => n + p.districtIds.length, 0)).toBe(973);
    expect(new Set(PROVINCES.map((p) => p.region))).toEqual(new Set(REGIONS));
    for (const p of PROVINCES) {
      expect(p.population).toBe(provinceDistricts(p.id).reduce((n, d) => n + d.population, 0));
    }
  });
  it('sizes provinces by population and keeps the calibrated İstanbul districts', () => {
    expect(findProvince('istanbul')!.size).toBe('large');
    expect(findProvince('ankara')!.size).toBe('large');
    expect(findProvince('samsun')!.size).toBe('medium');
    expect(findProvince('bayburt')!.size).toBe('small');
    expect(findProvince('bayburt')!.villages).toBeGreaterThan(0);
    expect(findProvince('istanbul')!.districtIds).toHaveLength(39);
    for (const fixed of CALIBRATED_DISTRICTS) {
      expect(findDistrict(fixed.id)).toMatchObject({
        ...fixed,
        provinceId: 'istanbul',
      });
    }
    expect(findDistrict('istanbul-kadikoy')!.name).toBe('Kadıköy');
  });
  it('finds nothing for unknown or non-string ids', () => {
    expect(findProvince('atlantis')).toBeNull();
    expect(findProvince(7)).toBeNull();
    expect(findDistrict('istanbul-atlantis')).toBeNull();
    expect(findDistrict(null)).toBeNull();
    expect(provinceDistricts('atlantis')).toEqual([]);
  });
  it('picks districts in proportion to their population', () => {
    const weight = (id: string) => Math.max(1, Math.round(findDistrict(id)!.population / 1_000));
    expect(POPULATION_WEIGHT).toBe(DISTRICTS.reduce((n, d) => n + weight(d.id), 0));
    expect(districtAtPopulation(0)).toBe(DISTRICTS[0]);
    expect(districtAtPopulation(weight(DISTRICTS[0]!.id) - 1)).toBe(DISTRICTS[0]);
    expect(districtAtPopulation(weight(DISTRICTS[0]!.id))).toBe(DISTRICTS[1]);
    expect(districtAtPopulation(POPULATION_WEIGHT - 1)).toBe(DISTRICTS.at(-1));
    for (const bad of [-1, POPULATION_WEIGHT, 1.5]) {
      expect(() => districtAtPopulation(bad)).toThrow(RangeError);
    }
    // Istanbul holds about a fifth of the country.
    const istanbul = provinceDistricts('istanbul').reduce((n, d) => n + weight(d.id), 0);
    expect(istanbul / POPULATION_WEIGHT).toBeGreaterThan(0.17);
    expect(istanbul / POPULATION_WEIGHT).toBeLessThan(0.21);
  });
  it('groups provinces by region', () => {
    const all = REGIONS.flatMap((r) => regionProvinces(r).map((p) => p.id));
    expect(all.sort()).toEqual(PROVINCES.map((p) => p.id).sort());
    expect(regionProvinces('marmara').map((p) => p.id)).toContain('istanbul');
  });
  it('puts starter plots in Esenyurt, elsewhere in the most populous district', () => {
    expect(starterDistrictId('istanbul')).toBe(STARTER_PLOTS.istanbulDistrictId);
    const ankara = provinceDistricts('ankara');
    const top = Math.max(...ankara.map((d) => d.population));
    expect(findDistrict(starterDistrictId('ankara'))!.population).toBe(top);
    expect(findDistrict(starterDistrictId('ankara'))!.provinceId).toBe('ankara');
  });
});

describe('new game in a province', () => {
  it('starts in the chosen province with its districts, plots and starter plots', () => {
    const s = newGame({ seed: 4, companyName: 'Ankara Yapı', provinceId: 'ankara' });
    const districts = provinceDistricts('ankara');
    expect(s.provinces).toEqual({ start: 'ankara', unlocked: ['ankara'] });
    expect(Object.keys(s.districts)).toEqual(districts.map((d) => d.id));
    expect(Object.keys(s.policies)).toEqual(districts.map((d) => d.id));
    expect(Object.keys(s.plots)).toHaveLength(
      districts.reduce((n, d) => n + d.plots, 0) + STARTER_PLOTS.count,
    );
    expect(Object.values(s.plots).every((p) => p.districtId.startsWith('ankara-'))).toBe(true);
  });
  it('rejects unknown provinces and districts', () => {
    expect(code(() => newGame({ seed: 1, companyName: 'A', provinceId: 'atlantis' }))).toBe(
      'INVALID_INPUT',
    );
    expect(
      code(() =>
        newGame({ seed: 1, companyName: 'A', districtIds: ['istanbul-kadikoy', 'nowhere'] }),
      ),
    ).toBe('INVALID_INPUT');
  });
  it('with exact districts opens their provinces, the first as the start', () => {
    const s = newGame({
      seed: 1,
      companyName: 'A',
      districtIds: ['izmir-konak', 'istanbul-kadikoy'],
      plotsPerDistrict: 2,
    });
    expect(Object.keys(s.districts)).toEqual(['istanbul-kadikoy', 'izmir-konak']);
    expect(s.provinces).toEqual({ start: 'istanbul', unlocked: ['istanbul', 'izmir'] });
    expect(Object.keys(s.plots)).toHaveLength(4);
  });
});

describe('opening provinces in game', () => {
  it('earns no daily profit before a full day, then averages the last twelve months', () => {
    const s = richGame();
    expect(dailyOperatingProfit(s)).toBe(0n);
    const later = advance(s, 10 * DAY);
    expect(dailyOperatingProfit(later)).toBe(
      incomeStatement(later, 'last_12').operatingProfit / 10n,
    );
  });
  it('quotes the floor price and reputation of the size', () => {
    const s = richGame();
    const small = provinceQuote(s, 'bayburt');
    expect(small).toEqual({
      provinceId: 'bayburt',
      size: 'small',
      price: PROVINCE_UNLOCK.small.floor,
      minReputationBp: PROVINCE_UNLOCK.small.reputationBp,
      reputationOk: true,
      cashOk: true,
    });
    const large = provinceQuote({ ...s, cash: 0n }, 'ankara');
    expect(large).toMatchObject({ size: 'large', reputationOk: false, cashOk: false });
    expect(code(() => provinceQuote(s, 'atlantis'))).toBe('NOT_FOUND');
  });
  it('opens a province: pays, lists its districts and plots, and sends a message', () => {
    const s = advance(richGame(), DAY);
    const quote = provinceQuote(s, 'bayburt');
    const opened = unlockProvince(s, 'bayburt');
    const districts = provinceDistricts('bayburt');
    expect(hasProvince(opened, 'bayburt')).toBe(true);
    expect(opened.provinces).toEqual({ start: 'istanbul', unlocked: ['istanbul', 'bayburt'] });
    expect(opened.cash).toBe(s.cash - quote.price);
    expect(periodFlows(opened, 'all')['expansion']).toBe(-quote.price);
    for (const d of districts) {
      expect(opened.districts[d.id]!.provinceId).toBe('bayburt');
      expect(opened.policies[d.id]).toEqual(opened.policies['istanbul-kadikoy']);
    }
    const added = Object.values(opened.plots).filter((p) => p.districtId.startsWith('bayburt-'));
    expect(added).toHaveLength(districts.reduce((n, d) => n + d.plots, 0));
    expect(added.every((p) => p.owner === 'market' && p.listedAtMs === s.nowMs)).toBe(true);
    expect(opened.inbox.at(-1)).toMatchObject({
      kind: 'province_opened',
      refId: 'bayburt',
      amount: quote.price,
      atMs: s.nowMs,
    });
    // The new plots can be bought, and ids keep counting up.
    const plot = plotIn(opened, districts[0]!.id);
    expect(buyPlot(opened, plot.id).plots[plot.id]!.owner).toBe('player');
    expect(opened.nextId).toBeGreaterThan(s.nextId);
    // Deterministic, and it survives a save.
    expect(unlockProvince(s, 'bayburt')).toEqual(opened);
    expect(loadGame(saveGame(opened))).toEqual(opened);
  });
  it('refuses an open province, missing reputation, missing cash and challenge games', () => {
    const s = richGame();
    expect(code(() => unlockProvince(s, 'istanbul'))).toBe('ALREADY_OWNED');
    expect(code(() => unlockProvince(s, 'atlantis'))).toBe('NOT_FOUND');
    expect(code(() => unlockProvince(s, 'ankara'))).toBe('TIER_REQUIREMENTS');
    expect(unlockProvince({ ...s, reputationBp: 6_000 }, 'ankara').provinces.unlocked).toContain(
      'ankara',
    );
    expect(code(() => unlockProvince({ ...s, cash: 1n }, 'bayburt'))).toBe('INSUFFICIENT_CASH');
    const challenge = newChallengeGame('2026-W51', 'A', DAY);
    expect(code(() => unlockProvince(challenge, 'bayburt'))).toBe('INVALID_INPUT');
    expect(code(() => grantProvince(challenge, 'small', 'bayburt'))).toBe('INVALID_INPUT');
    expect(code(() => grantRegion(challenge, 'karadeniz'))).toBe('INVALID_INPUT');
  });
  it('is an intent', () => {
    const intent = parseIntent({ type: 'unlockProvince', provinceId: 'bayburt' });
    expect(intent).toEqual({ type: 'unlockProvince', provinceId: 'bayburt' });
    const s = richGame();
    const applied = applyIntent(s, intent);
    const direct = unlockProvince(s, 'bayburt');
    expect(applied.provinces).toEqual(direct.provinces);
    expect(applied.plots).toEqual(direct.plots);
    expect(applied.cash).toBe(direct.cash);
    expect(code(() => parseIntent({ type: 'unlockProvince' }))).toBe('INVALID_INPUT');
  });
});

describe('opening provinces in the store', () => {
  it('grants a bought province of the bought size, with a purchase message', () => {
    const s = richGame();
    const id = provinceProductId('small');
    const granted = grantProduct(s, id, 'bayburt');
    expect(granted.cash).toBe(s.cash);
    expect(hasProvince(granted, 'bayburt')).toBe(true);
    expect(granted.inbox.slice(-2)).toMatchObject([
      { kind: 'province_opened', refId: 'bayburt', amount: null },
      { kind: 'purchase', detail: id },
    ]);
    expect(code(() => grantProduct(s, id, 'ankara'))).toBe('INVALID_INPUT');
    expect(code(() => grantProduct(s, id, 'atlantis'))).toBe('NOT_FOUND');
    expect(code(() => grantProduct(s, id))).toBe('NOT_FOUND');
    expect(code(() => grantProduct(granted, id, 'bayburt'))).toBe('ALREADY_OWNED');
    expect(hasProvince(grantProduct(s, provinceProductId('large'), 'ankara'), 'ankara')).toBe(true);
    expect(PROVINCE_PRICES.province.small).toBe(499n);
  });
  it('grants every closed province of a bought region, then refuses it', () => {
    const s = grantProvince(richGame(), 'small', 'bayburt');
    const id = regionProductId('karadeniz');
    const region = grantProduct(s, id);
    const karadeniz = regionProvinces('karadeniz').map((p) => p.id);
    expect(region.provinces.unlocked).toEqual([
      'istanbul',
      'bayburt',
      ...karadeniz.filter((p) => p !== 'bayburt'),
    ]);
    const opened = region.inbox.filter((m) => m.kind === 'province_opened');
    expect(opened).toHaveLength(karadeniz.length);
    expect(region.inbox.at(-1)).toMatchObject({ kind: 'purchase', detail: id });
    expect(code(() => grantProduct(region, id))).toBe('ALREADY_OWNED');
  });
});

/** A save as schema 9 wrote it: five İstanbul districts with their old ids, no provinces. */
function legacySave(state: GameState): Record<string, unknown> {
  const legacy = new Map(LEGACY_DISTRICT_IDS.map((id) => [`istanbul-${id}`, id]));
  const json = JSON.parse(saveGame(state)) as Record<string, unknown>;
  const old = (id: unknown) => legacy.get(id as string);
  const keep = <T extends Record<string, unknown>>(record: Record<string, T>, field: string) =>
    Object.fromEntries(
      Object.entries(record)
        .filter(([, item]) => old(item[field]) !== undefined)
        .map(([id, item]) => [id, { ...item, [field]: old(item[field]) }]),
    );
  const districts: Record<string, unknown> = {};
  for (const [id, d] of Object.entries(json['districts'] as Record<string, object>)) {
    const name = old(id);
    if (name === undefined) continue;
    const rest: Record<string, unknown> = { ...d, id: name };
    delete rest['provinceId'];
    districts[name] = rest;
  }
  const policies: Record<string, unknown> = {};
  for (const [id, policy] of Object.entries(json['policies'] as Record<string, unknown>)) {
    const name = old(id);
    if (name !== undefined) policies[name] = policy;
  }
  const out: Record<string, unknown> = {
    ...json,
    schemaVersion: 9,
    districts,
    policies,
    decisions: (json['decisions'] as Record<string, unknown>[]).map((d) => ({
      ...d,
      districtId: old(d['districtId']),
    })),
  };
  for (const key of ['plots', 'projects', 'buildings', 'units', 'managers', 'contracts']) {
    out[key] = keep(json[key] as Record<string, Record<string, unknown>>, 'districtId');
  }
  delete out['provinces'];
  return out;
}

describe('schema v10', () => {
  it('renames v9 district ids, opens İstanbul and lists its other districts', () => {
    const base = richGame();
    const owned = plotIn(base, 'istanbul-kadikoy');
    const s = buyPlot(base, owned.id);
    const raw = legacySave(s);
    raw['decisions'] = [{ districtId: 'kadikoy', note: 'x' }, { districtId: null }];
    const migrated = migrateV9ToV10(raw);
    expect(migrated['provinces']).toEqual({ start: 'istanbul', unlocked: ['istanbul'] });
    const districts = migrated['districts'] as Record<string, Record<string, unknown>>;
    expect(Object.keys(districts).sort()).toEqual(
      provinceDistricts('istanbul')
        .map((d) => d.id)
        .sort(),
    );
    expect(districts['istanbul-kadikoy']).toMatchObject({
      id: 'istanbul-kadikoy',
      provinceId: 'istanbul',
    });
    expect(Object.keys(migrated['policies'] as object)).toHaveLength(39);
    expect(migrated['decisions']).toEqual([
      { districtId: 'istanbul-kadikoy', note: 'x' },
      { districtId: null },
    ]);
    const plots = migrated['plots'] as Record<string, Record<string, unknown>>;
    expect(plots[owned.id]!['districtId']).toBe('istanbul-kadikoy');
    expect(migrated['nextId']).toBeGreaterThan(raw['nextId'] as number);
    // The whole save loads, and the old plot is still the player's.
    const loaded = loadGame(JSON.stringify(raw));
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.plots[owned.id]!.owner).toBe('player');
    expect(loaded.plots[owned.id]!.districtId).toBe('istanbul-kadikoy');
    const added = Object.values(loaded.plots).filter((p) => p.districtId === 'istanbul-adalar');
    expect(added.length).toBe(findDistrict('istanbul-adalar')!.plots);
    expect(added.every((p) => p.listedAtMs === s.nowMs)).toBe(true);
    expect(loadGame(JSON.stringify(raw))).toEqual(loaded);
  });
  it('leaves a broken v9 save for the shape check to refuse', () => {
    expect(() => loadGame('{"schemaVersion":9}')).toThrow(GameError);
    expect(() => loadGame('{"schemaVersion":9,"challenge":{}}')).toThrow(GameError);
  });
  it('keeps a challenge game at its single district', () => {
    const challenge = newChallengeGame('2026-W51', 'A', DAY);
    const raw = legacySave(challenge);
    const loaded = loadGame(JSON.stringify(raw));
    expect(Object.keys(loaded.districts)).toEqual([CHALLENGE.districtId]);
    expect(Object.keys(loaded.plots)).toHaveLength(CHALLENGE.plots);
    expect(loaded.provinces).toEqual({ start: 'istanbul', unlocked: ['istanbul'] });
  });
});
