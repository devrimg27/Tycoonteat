import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  advance,
  applyPatch,
  emptyPatch,
  makePatch,
  partHash,
  partsBase,
  saveGame,
  stateParts,
  type GameState,
  type InboxMessage,
} from '../src/index';
import { stateArb } from './arbitraries';
import { DAY, richGame } from './helpers';

function patchBetween(a: GameState, b: GameState) {
  return makePatch(partsBase(stateParts(a)), stateParts(b));
}

function roundTrip(a: GameState, b: GameState): GameState {
  return applyPatch(a, patchBetween(a, b));
}

function message(id: string, atMs = 1): InboxMessage {
  return { id, atMs, kind: 'welcome', refId: null, amount: null, read: false };
}

describe('state parts', () => {
  it('cuts entities, list elements and the ledger into parts', () => {
    const s = richGame();
    const parts = stateParts(s);
    const plot = Object.keys(s.plots)[0]!;
    expect(parts.leaves.has(`plots/${plot}`)).toBe(true);
    expect(parts.leaves.has('cash')).toBe(true);
    expect(parts.leaves.has('ledger/openingCash')).toBe(true);
    expect(parts.shapes.get('plots')).toEqual({ kind: 'object', keys: Object.keys(s.plots) });
    expect(parts.shapes.get('inbox')).toEqual({ kind: 'list', ids: s.inbox.map((m) => m.id) });
    expect(parts.leaves.has(`inbox/#${s.inbox[0]!.id}`)).toBe(true);
    // An empty list is a leaf.
    expect(parts.leaves.get('loans')).toBe('[]');
  });

  it('hashes equal text equally and different text differently', () => {
    expect(partHash('abc')).toBe(partHash('abc'));
    expect(partHash('abc')).not.toBe(partHash('abd'));
    expect(partHash('')).toMatch(/^[0-9a-z]+$/);
  });
});

describe('patches', () => {
  it('turn any state into any other state exactly', async () => {
    await fc.assert(
      fc.property(stateArb, stateArb, (a, b) => {
        expect(saveGame(roundTrip(a, b))).toBe(saveGame(b));
      }),
      { numRuns: 100 },
    );
  });

  it('send only what changed as time passes, and nothing when nothing did', async () => {
    await fc.assert(
      fc.property(stateArb, fc.integer({ min: 1, max: 40 }), (a, days) => {
        const b = advance(a, days * a.msPerGameDay);
        const patch = patchBetween(a, b);
        expect(saveGame(applyPatch(a, patch))).toBe(saveGame(b));
        expect(emptyPatch(patchBetween(b, b))).toBe(true);
      }),
      { numRuns: 25 },
    );
    const a = richGame();
    const b = advance(a, DAY);
    const patch = patchBetween(a, b);
    expect(Object.keys(patch.set)).toContain('nowMs');
    expect(Object.keys(patch.set).length).toBeLessThan(stateParts(b).leaves.size / 2);
  });

  it('keep unchanged objects, so screens see only what changed', () => {
    const a = richGame();
    const plot = Object.keys(a.plots)[0]!;
    const b = { ...a, cash: a.cash + 1n };
    const next = roundTrip(a, b);
    expect(next.cash).toBe(b.cash);
    expect(next.plots).toBe(a.plots);
    expect(next.plots[plot]).toBe(a.plots[plot]);
    // The input state is not changed.
    expect(a.cash).toBe(b.cash - 1n);
  });

  it('send list growth as appended ids, drops from the front, and reorders in full', () => {
    const a = { ...richGame(), inbox: [message('m1'), message('m2'), message('m3')] };
    const appended = { ...a, inbox: [...a.inbox, message('m4')] };
    expect(patchBetween(a, appended).lists['inbox']).toEqual({ drop: 0, append: ['m4'] });
    expect(Object.keys(patchBetween(a, appended).set)).toEqual(['inbox/#m4']);
    expect(saveGame(roundTrip(a, appended))).toBe(saveGame(appended));
    const rolled = { ...a, inbox: [message('m2'), message('m3'), message('m5')] };
    expect(patchBetween(a, rolled).lists['inbox']).toEqual({ drop: 1, append: ['m5'] });
    expect(saveGame(roundTrip(a, rolled))).toBe(saveGame(rolled));
    const reordered = { ...a, inbox: [message('m2'), message('m1')] };
    expect(patchBetween(a, reordered).lists['inbox']).toEqual({ ids: ['m2', 'm1'] });
    expect(saveGame(roundTrip(a, reordered))).toBe(saveGame(reordered));
    const fresh = { ...a, inbox: [message('x1')] };
    expect(patchBetween(a, fresh).lists['inbox']).toEqual({ ids: ['x1'] });
    expect(saveGame(roundTrip(a, fresh))).toBe(saveGame(fresh));
    // One element changed in place: only that element, no id change.
    const read = { ...a, inbox: a.inbox.map((m) => (m.id === 'm2' ? { ...m, read: true } : m)) };
    const patch = patchBetween(a, read);
    expect(patch.lists).toEqual({});
    expect(Object.keys(patch.set)).toEqual(['inbox/#m2']);
    expect(saveGame(roundTrip(a, read))).toBe(saveGame(read));
  });

  it('handle lists that empty out or start, and containers that come and go', () => {
    const a = { ...richGame(), inbox: [message('m1')] };
    const emptied = { ...a, inbox: [] };
    expect(saveGame(roundTrip(a, emptied))).toBe(saveGame(emptied));
    expect(saveGame(roundTrip(emptied, a))).toBe(saveGame(a));
    const plots = Object.keys(a.plots);
    const fewer = { ...a, plots: Object.fromEntries(Object.entries(a.plots).slice(1)) };
    const patch = patchBetween(a, fewer);
    expect(patch.remove).toEqual([`plots/${plots[0]!}`]);
    expect(saveGame(roundTrip(a, fewer))).toBe(saveGame(fewer));
    // The plot comes back first, so the key order is sent; appending needs no order.
    expect(patchBetween(fewer, a).order).toEqual({ plots });
    expect(saveGame(roundTrip(fewer, a))).toBe(saveGame(a));
    const later = { ...fewer, plots: { ...fewer.plots, [plots[0]!]: a.plots[plots[0]!]! } };
    expect(patchBetween(fewer, later).order).toEqual({});
    expect(saveGame(roundTrip(fewer, later))).toBe(saveGame(later));
    // An emptied object stays an object: its entries go one by one.
    const noPlots = { ...a, plots: {} };
    expect(patchBetween(a, noPlots).remove).toEqual(plots.map((id) => `plots/${id}`).sort());
    expect(saveGame(roundTrip(a, noPlots))).toBe(saveGame(noPlots));
    expect(saveGame(roundTrip(noPlots, a))).toBe(saveGame(a));
    // A field that changes between an object and a plain value.
    const asLeaf = { ...a, challenge: null };
    const asObject = { ...a, challenge: { week: '2026-W51', endsAtMs: 5 } };
    expect(saveGame(roundTrip(asLeaf, asObject))).toBe(saveGame(asObject));
    expect(saveGame(roundTrip(asObject, asLeaf))).toBe(saveGame(asLeaf));
    // Kind changes in the middle of the state keep the key order.
    const odd = { ...a, company: null, inbox: { x: 1 } } as unknown as GameState;
    expect(Object.keys(patchBetween(a, odd).order)).toEqual(['']);
    expect(saveGame(roundTrip(a, odd))).toBe(saveGame(odd));
    expect(saveGame(roundTrip(odd, a))).toBe(saveGame(a));
    // Deeper ledger parts: a project's books.
    const books = { ...a, ledger: { ...a.ledger, projects: { pr1: a.ledger.total } } };
    expect(Object.keys(patchBetween(a, books).set)).toContain('ledger/projects/pr1');
    expect(patchBetween(a, books).objects).toEqual([]);
    expect(saveGame(roundTrip(a, books))).toBe(saveGame(books));
  });
});
