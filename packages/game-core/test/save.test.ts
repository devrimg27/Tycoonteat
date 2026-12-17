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
  loadGame,
  migrate,
  saveGame,
  type Migration,
} from '../src/index';
import { stateArb } from './arbitraries';
import { richGame } from './helpers';

describe('bigint encoding', () => {
  it('round-trips bigints and leaves other values alone', () => {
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
  it('round-trips random reachable states exactly', () => {
    fc.assert(
      fc.property(stateArb, (state) => {
        expect(loadGame(saveGame(state))).toEqual(state);
      }),
      { numRuns: 100 },
    );
  });
  it('a loaded game continues identically', () => {
    const s = richGame(3);
    expect(advance(loadGame(saveGame(s)), 1e9)).toEqual(advance(s, 1e9));
  });
  it('stores the schema version and no raw bigints', () => {
    const json = saveGame(richGame());
    expect(JSON.parse(json).schemaVersion).toBe(SCHEMA_VERSION);
    expect(json).toContain('"cash":{"$bigint":"1000000000000000"}');
  });
  it('rejects invalid JSON, non-objects and corrupt saves', () => {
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
  });
  it('assertStateShape accepts a real state', () => {
    expect(() => assertStateShape(richGame() as unknown as Record<string, unknown>)).not.toThrow();
  });
});

describe('migration hook', () => {
  it('has no migrations at schema version 1', () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(MIGRATIONS).toEqual({});
    const raw = { schemaVersion: 1, a: 1 };
    expect(migrate(raw)).toBe(raw);
  });
  it('runs registered migrations in order up to the target version', () => {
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
  it('loadGame applies the injected migrations', () => {
    const current = JSON.parse(saveGame(richGame()));
    const v0Like = { ...current, schemaVersion: 1 };
    const migrations: Record<number, Migration> = {};
    expect(loadGame(JSON.stringify(v0Like), migrations).cash).toBe(10n ** 15n);
  });
  it('rejects missing, invalid, newer and unmigratable versions', () => {
    expect(() => migrate({})).toThrow(GameError);
    expect(() => migrate({ schemaVersion: 0 })).toThrow(/schemaVersion/);
    expect(() => migrate({ schemaVersion: 1.5 })).toThrow(/schemaVersion/);
    expect(() => migrate({ schemaVersion: 2 })).toThrow(/newer/);
    expect(() => migrate({ schemaVersion: 1 }, {}, 2)).toThrow(
      /No migration from schema version 1/,
    );
  });
});
