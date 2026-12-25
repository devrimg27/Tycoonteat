import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  GameError,
  MIGRATIONS,
  SCHEMA_VERSION,
  advance,
  assertStateShape,
  decodeBigints,
  encodeBigints,
  buyPlot,
  loadGame,
  restoreGame,
  makeOffer,
  migrate,
  saveGame,
  type Migration,
} from '../src/index';
import { stateArb } from './arbitraries';
import { plotIn, richGame } from './helpers';

describe('bigint encoding', () => {
  it('round-trips bigints and leaves other values alone', async () => {
    expect(encodeBigints('', 5n)).toEqual({ $bigint: '5' });
    expect(encodeBigints('', 5)).toBe(5);
    expect(decodeBigints('', { $bigint: '-12' })).toBe(-12n);
    expect(decodeBigints('', { $bigint: '1', other: 1 })).toEqual({ $bigint: '1', other: 1 });
    expect(decodeBigints('', { $bigint: 3 })).toEqual({ $bigint: 3 });
    expect(decodeBigints('', [1])).toEqual([1]);
    expect(decodeBigints('', null)).toBeNull();
    expect(decodeBigints('', 'x')).toBe('x');
  });
});

describe('saveGame / loadGame', () => {
  it('round-trips random reachable states exactly', async () => {
    await fc.assert(
      fc.property(stateArb, (state) => {
        expect(loadGame(saveGame(state))).toEqual(state);
      }),
      { numRuns: 100 },
    );
  });
  it('a loaded game continues identically', async () => {
    const s = richGame(3);
    expect(advance(loadGame(saveGame(s)), 1e9)).toEqual(advance(s, 1e9));
  });
  it('stores the schema version and no raw bigints', async () => {
    const json = saveGame(richGame());
    expect(JSON.parse(json).schemaVersion).toBe(SCHEMA_VERSION);
    expect(json).toContain('"cash":{"$bigint":"1000000000000000"}');
  });
  it('rejects invalid JSON, non-objects and corrupt saves', async () => {
    expect(() => loadGame('{nope')).toThrow(/not valid JSON/);
    expect(() => loadGame('[1]')).toThrow(/not a JSON object/);
    expect(() => loadGame('null')).toThrow(/not a JSON object/);
    expect(() => loadGame('"x"')).toThrow(/not a JSON object/);
    const raw = JSON.parse(saveGame(richGame()));
    expect(() => loadGame(JSON.stringify({ ...raw, nowMs: 'soon' }))).toThrow(/nowMs/);
    expect(() => loadGame(JSON.stringify({ ...raw, plots: [] }))).toThrow(/plots/);
    expect(() => loadGame(JSON.stringify({ ...raw, units: null }))).toThrow(/units/);
    expect(() => loadGame(JSON.stringify({ ...raw, cash: 5 }))).toThrow(/cash/);
    expect(() => loadGame(JSON.stringify({ ...raw, inbox: {} }))).toThrow(/inbox/);
    expect(() => loadGame(JSON.stringify({ ...raw, country: 'xx' }))).toThrow(/country/);
  });
  it('assertStateShape accepts a real state', async () => {
    expect(() => assertStateShape(richGame() as unknown as Record<string, unknown>)).not.toThrow();
  });
});

describe('migration hook', () => {
  it('is at schema version 21 and returns a current save unchanged', async () => {
    expect(SCHEMA_VERSION).toBe(21);
    expect(Object.keys(MIGRATIONS)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
      '20',
    ]);
    const raw = { schemaVersion: 21, a: 1 };
    expect(migrate(raw)).toBe(raw);
  });
  it('migrates a version 1 save: clean titles, no land share, deterministic sellers', async () => {
    const current = JSON.parse(
      saveGame(buyPlot(richGame(), plotIn(richGame(), 'istanbul-kadikoy').id)),
    );
    const v1Plots: Record<string, Record<string, unknown>> = {};
    for (const [id, plot] of Object.entries(current.plots as Record<string, object>)) {
      const rest: Record<string, unknown> = { ...plot };
      delete rest['seller'];
      delete rest['titleStatus'];
      delete rest['landShareBp'];
      v1Plots[id] = rest;
    }
    const v1 = JSON.stringify({ ...current, schemaVersion: 1, plots: v1Plots });
    const a = loadGame(v1);
    const b = loadGame(v1);
    expect(a.schemaVersion).toBe(21);
    expect(saveGame(a)).toBe(saveGame(b));
    for (const plot of Object.values(a.plots)) {
      expect(plot.titleStatus).toBe('clean');
      expect(plot.landShareBp).toBe(0);
      if (plot.owner === 'market') {
        expect(plot.seller!.negotiator.currentAsk).toBe(plot.askingPrice);
      } else {
        expect(plot.seller).toBeNull();
      }
    }
    // The migrated game is playable: negotiation works on migrated sellers.
    const market = Object.values(a.plots).find((p) => p.owner === 'market')!;
    expect(makeOffer(a, market.id, market.askingPrice).plots[market.id]!.owner).toBe('player');
  });
  it('runs registered migrations in order up to the target version', async () => {
    const calls: number[] = [];
    const migrations: Record<number, Migration> = {
      1: (r) => (calls.push(1), { ...r, renamed: r['old'] }),
      2: (r) => (calls.push(2), { ...r, added: true }),
    };
    expect(migrate({ schemaVersion: 1, old: 'x' }, migrations, 3)).toEqual({
      schemaVersion: 3,
      old: 'x',
      renamed: 'x',
      added: true,
    });
    expect(calls).toEqual([1, 2]);
  });
  it('loadGame applies the injected migrations', async () => {
    const current = JSON.parse(saveGame(richGame()));
    const v1Like = { ...current, schemaVersion: 20 };
    const migrations: Record<number, Migration> = { 20: (r) => ({ ...r, injected: true }) };
    const loaded = loadGame(JSON.stringify(v1Like), migrations) as unknown as Record<
      string,
      unknown
    >;
    expect(loaded['injected']).toBe(true);
    expect(loaded['cash']).toBe(10n ** 15n);
  });
  it('rejects missing, invalid, newer and unmigratable versions', async () => {
    expect(() => migrate({})).toThrow(GameError);
    expect(() => migrate({ schemaVersion: 0 })).toThrow(/schemaVersion/);
    expect(() => migrate({ schemaVersion: 1.5 })).toThrow(/schemaVersion/);
    expect(() => migrate({ schemaVersion: 22 })).toThrow(/newer/);
    expect(() => migrate({ schemaVersion: 1 }, {}, 2)).toThrow(
      /No migration from schema version 1/,
    );
  });
});

describe('restoreGame', () => {
  it('restores a save embedded in a larger JSON document', () => {
    const s = richGame(5);
    const doc = `{"version":3,"state":${saveGame(s)}}`;
    const parsed = JSON.parse(doc, decodeBigints) as { state: unknown };
    expect(restoreGame(parsed.state)).toEqual(s);
    expect(() => restoreGame([])).toThrow(GameError);
    expect(() => restoreGame(null)).toThrow(GameError);
  });
});
