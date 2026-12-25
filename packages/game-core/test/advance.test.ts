import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  advance,
  compareEvents,
  dueEvents,
  sellUnit,
  buyPlot,
  startProject,
  GameError,
} from '../src/index';
import { stateArb } from './arbitraries';
import { DAY, bigPlot, calm, richGame } from './helpers';

function projectState() {
  const base = richGame();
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

describe('advance', () => {
  it('moves the clock and does nothing else when no event is due', async () => {
    const fresh = richGame();
    const s = { ...fresh, desk: { ...fresh.desk, nextOrderAtMs: 6 * DAY } };
    const next = advance(s, 5 * DAY + 7);
    expect(next).toEqual({ ...s, nowMs: 5 * DAY + 7 });
    expect(advance(s, 0)).toEqual(s);
  });
  it('rejects invalid elapsed time', async () => {
    expect(() => advance(richGame(), -1)).toThrow(GameError);
  });
  it('flips a construction exactly at its finish time', async () => {
    const { s, project } = projectState();
    const before = advance(s, project.finishAtMs - 1);
    expect(before.projects[project.id]!.status).toBe('under_construction');
    const after = advance(before, 1);
    const finished = after.projects[project.id]!;
    expect(finished.status).toBe('completed');
    const building = after.buildings[finished.buildingId!]!;
    expect(building).toMatchObject({
      projectId: project.id,
      completedAtMs: project.finishAtMs,
      unitIds: project.unitIds,
    });
    for (const id of project.unitIds) expect(after.units[id]!.built).toBe(true);
    expect(after.inbox.at(-2)).toMatchObject({
      kind: 'construction_done',
      refId: project.id,
      atMs: project.finishAtMs,
    });
  });
  it('pays a presale in two parts: at closing and at delivery', async () => {
    const { s, project } = projectState();
    const unitId = project.unitIds[0]!;
    const listed = sellUnit(s, unitId);
    const [first, second] = listed.units[unitId]!.sale!.payments;
    const closed = advance(listed, first!.atMs);
    expect(closed.units[unitId]!.status).toBe('sold');
    expect(closed.cash).toBe(listed.cash + first!.amount);
    const delivered = advance(closed, second!.atMs - closed.nowMs);
    expect(delivered.cash).toBe(closed.cash + second!.amount);
    expect(delivered.units[unitId]!.sale!.payments.every((p) => p.paid)).toBe(true);
  });
  it('orders simultaneous events by kind, entity and index', async () => {
    const base = { kind: 'payment' as const, id: 'u3', atMs: 5, rank: 1, entity: 3, index: 0 };
    expect(compareEvents(base, { ...base, atMs: 6 })).toBeLessThan(0);
    expect(compareEvents(base, { ...base, rank: 0 })).toBeGreaterThan(0);
    expect(compareEvents(base, { ...base, entity: 4 })).toBeLessThan(0);
    expect(compareEvents(base, { ...base, index: 1 })).toBeLessThan(0);
    expect(compareEvents(base, { ...base })).toBe(0);
  });
  it('dueEvents only includes events inside the window', async () => {
    const { s, project } = projectState();
    const site = (toMs: number) => dueEvents(s, toMs).filter((e) => e.kind !== 'deskOrder');
    expect(site(project.finishAtMs - 1)).toHaveLength(0);
    expect(site(project.finishAtMs)).toHaveLength(1);
  });
  it('does not mutate its input', async () => {
    const { s, project } = projectState();
    const snapshot = structuredClone(s);
    advance(sellUnit(s, project.unitIds[0]!), 1_000 * DAY);
    expect(s).toEqual(snapshot);
  });
});

describe('property: advance(s, a + b) equals advance(advance(s, a), b)', () => {
  it('holds for random reachable states and random splits', async () => {
    await fc.assert(
      fc.property(stateArb, fc.nat(400 * DAY), fc.nat(400 * DAY), (state, a, b) => {
        expect(advance(state, a + b)).toEqual(advance(advance(state, a), b));
      }),
      { numRuns: 300 },
    );
  }, 20_000);
  it('holds when split into many pieces', async () => {
    await fc.assert(
      fc.property(
        stateArb,
        fc.array(fc.nat(30 * DAY), { minLength: 2, maxLength: 12 }),
        (state, parts) => {
          const total = parts.reduce((x, y) => x + y, 0);
          const stepped = parts.reduce((st, p) => advance(st, p), state);
          expect(stepped).toEqual(advance(state, total));
        },
      ),
      { numRuns: 100 },
    );
  });
});
