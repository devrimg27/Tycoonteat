import { describe, expect, it } from 'vitest';
import {
  advance,
  buyPlot,
  collectIncome,
  pendingIncome,
  rentUnit,
  sellUnit,
  startProject,
  type GameState,
  type Plot,
  type SubcontractorTier,
} from '../src/index';
import { richGame } from './helpers';

const REAL_DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * A company with 5,000 units: a quarter rented, the rest listed or still under construction, with
 * seeded site events, hidden defects and one project that lists its units on completion.
 */
function largeCompany(): GameState {
  // No crisis while the company is set up; they strike all through the measured window.
  const game = richGame(42);
  let s: GameState = {
    ...game,
    hazards: { ...game.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
  };
  const template = Object.values(s.plots)[0]!;
  const tiers: SubcontractorTier[] = ['premium', 'standard', 'cheap', 'standard'];
  // Eight large plots, 625 one-bedroom units each.
  for (let i = 0; i < 8; i++) {
    const id = `big${i}`;
    const plot: Plot = {
      ...template,
      id,
      spec: {
        areaM2: 20_000,
        emsalBp: 25_000,
        floorLimit: 20,
        metroDistanceM: 300,
        isCorner: false,
      },
    };
    s = { ...s, plots: { ...s.plots, [id]: plot } };
    s = buyPlot(s, id);
    s = startProject(s, {
      plotId: id,
      mix: { '1+1': 625, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: tiers[i % 4]!,
      amenities: [],
      targetBuyer: 'family',
      // The last project lists its units by itself when it is finished, inside the window.
      saleMode: i === 7 ? 'completion' : 'hold',
    });
  }
  const projects = Object.values(s.projects);
  // Finish the premium projects (fastest, site delays included), then rent their units.
  const finishAt = Math.max(
    ...projects.filter((p) => p.subcontractor === 'premium').map((p) => p.finishAtMs),
  );
  s = advance(s, finishAt - s.nowMs);
  for (const p of projects) {
    if (s.projects[p.id]!.status === 'completed') {
      for (const id of p.unitIds) s = rentUnit(s, id);
    }
  }
  // Presell a share of the remaining units so sales close and payments land during the window.
  for (const p of projects) {
    if (s.projects[p.id]!.status !== 'completed') {
      for (const id of p.unitIds.slice(0, 300)) s = sellUnit(s, id);
    }
  }
  return { ...s, hazards: { ...s.hazards, nextCrisisAtMs: s.nowMs + 30 * 60_000 } };
}

// The package's test script runs this file on its own and without coverage: instrumentation and
// other test files running beside it would measure the machine, not advance().
describe('benchmark', () => {
  it('advance over 30 real days for a 5,000-unit company finishes under 50 ms', () => {
    const s = largeCompany();
    const units = Object.values(s.units);
    expect(units).toHaveLength(5_000);
    expect(units.filter((u) => u.status === 'rented').length).toBe(1_250);
    expect(units.filter((u) => u.status === 'listed').length).toBeGreaterThan(500);

    const elapsed = 30 * REAL_DAY_MS;
    advance(s, elapsed); // warm-up (JIT)
    const runs: number[] = [];
    let result = s;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      result = advance(s, elapsed);
      runs.push(performance.now() - t0);
    }
    const median = runs.sort((a, b) => a - b)[2]!;
    console.log(
      `advance(30 real days, 5,000 units): median ${median.toFixed(2)} ms, runs ${runs.map((r) => r.toFixed(2)).join(', ')}`,
    );
    expect(median).toBeLessThan(50);

    // Everything due in the window really happened.
    expect(Object.values(result.projects).every((p) => p.status === 'completed')).toBe(true);
    expect(Object.values(result.units).filter((u) => u.status === 'sold').length).toBeGreaterThan(
      500,
    );
    // Rent was earned; earthquakes over the decades end leases, so some may stand empty by now.
    expect(pendingIncome(result) + (result.ledger.total.rent ?? 0n)).toBeGreaterThan(0n);
    expect(result.hazards.quakes.length).toBeGreaterThan(0);
    const t1 = performance.now();
    collectIncome(result);
    console.log(`collectIncome(5,000 units): ${(performance.now() - t1).toFixed(2)} ms`);
  }, 120_000);
});
