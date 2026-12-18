import { newGame, type GameState, type Plot } from '../src/index';

/** A new game with plenty of cash so tests are not limited by money. */
export function richGame(seed = 1, msPerGameDay = 60_000): GameState {
  const state = newGame({ seed, companyName: 'Test İnşaat', msPerGameDay });
  return { ...state, cash: 10n ** 15n };
}

/** First market plot of a district. */
export function plotIn(state: GameState, districtId: string): Plot {
  const plot = Object.values(state.plots).find(
    (p) => p.districtId === districtId && p.owner === 'market',
  );
  if (!plot) throw new Error(`no plot in ${districtId}`);
  return plot;
}

/** The largest market plot by buildable potential. */
export function bigPlot(state: GameState): Plot {
  return Object.values(state.plots).reduce((best, p) =>
    p.spec.areaM2 * p.spec.emsalBp > best.spec.areaM2 * best.spec.emsalBp ? p : best,
  );
}

export const DAY = 60_000;

/**
 * Removes the seeded site events and hidden defects of every project, so a test can check one
 * mechanism (sales, payments, rent) in isolation. The finish moves back to the planned finish.
 */
export function calm(state: GameState): GameState {
  const projects = Object.fromEntries(
    Object.values(state.projects).map((p) => [
      p.id,
      { ...p, siteEvents: [], finishAtMs: p.plannedFinishAtMs },
    ]),
  );
  const units = Object.fromEntries(
    Object.values(state.units).map((u) => [u.id, { ...u, defect: null }]),
  );
  return { ...state, projects, units };
}
