import {
  allowedDistricts,
  buildFacility,
  newGame,
  openLedger,
  type GameState,
  type Plot,
} from '../src/index';
import type { InvestmentKind } from '@tycoon/economy';

/** A new game with plenty of cash so tests are not limited by money. */
export function richGame(seed = 1, msPerGameDay = 60_000): GameState {
  const state = newGame({ seed, companyName: 'Test İnşaat', msPerGameDay });
  return { ...state, cash: 10n ** 15n, ledger: openLedger(10n ** 15n) };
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
 * mechanism (sales, payments, rent) in isolation. The finish moves back to the planned finish,
 * and no rival is after a market plot.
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
  return { ...noRivals(state), projects, units };
}

/**
 * Takes rival interest off every market plot and puts off rivals' attempts to hire away managers,
 * so no rival moves during a test.
 */
export function noRivals(state: GameState): GameState {
  const plots = Object.fromEntries(
    Object.values(state.plots).map((p) => [p.id, { ...p, rival: null }]),
  );
  return {
    ...state,
    plots,
    rivalry: { ...state.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
  };
}

/**
 * The game with a flat property cycle and no crisis ever: for tests that measure something else
 * against fixed prices.
 */
export function flatMarket(state: GameState): GameState {
  const cycle = { ...state.hazards.cycle, priceAmpBp: 0, demandAmpBp: 0 };
  return {
    ...state,
    hazards: { ...state.hazards, cycle, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
  };
}

/** Starts a facility of `kind` in the first opened district its location rule allows. */
export function build(state: GameState, kind: InvestmentKind): GameState {
  const districtId = allowedDistricts(state, kind)[0];
  if (districtId === undefined) throw new Error(`no district allows ${kind}`);
  return buildFacility(state, kind, districtId);
}
