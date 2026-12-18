/**
 * Plot (arsa) pricing. Land value follows what can actually be built on it.
 */
import { BP_ONE, PLOT, TITLE_PRICE_FACTOR_BP, type TITLE_STATUSES } from './economy.config';
import { applyBps, type Kurus } from './money';
import { assertInt, assertNonNegativeMoney } from './validate';

export type TitleStatus = (typeof TITLE_STATUSES)[number];

export interface PlotSpec {
  /** Plot area in m². */
  areaM2: number;
  /** Zoning ratio (emsal / KAKS) in bp: 15_000 = 1.50. */
  emsalBp: number;
  /** Maximum number of floors allowed by the zoning plan. */
  floorLimit: number;
  /** Walking distance to the nearest metro station in metres. */
  metroDistanceM: number;
  /** Corner plot with two street fronts. */
  isCorner: boolean;
}

function assertPlot(plot: PlotSpec): void {
  assertInt(plot.areaM2, 'areaM2');
  assertInt(plot.emsalBp, 'emsalBp');
  assertInt(plot.floorLimit, 'floorLimit');
  assertInt(plot.metroDistanceM, 'metroDistanceM');
}

/**
 * Emsal that can actually be used: the zoning emsal, capped by what fits under the floor limit
 * with the maximum ground coverage (TAKS).
 */
export function effectiveEmsalBp(plot: PlotSpec): number {
  assertPlot(plot);
  const floorCapBp = PLOT.maxFootprintBp * plot.floorLimit;
  return Math.min(plot.emsalBp, floorCapBp);
}

/** Gross buildable m² (rounded down): area × effective emsal. */
export function buildableAreaM2(plot: PlotSpec): number {
  return Math.floor((plot.areaM2 * effectiveEmsalBp(plot)) / BP_ONE);
}

/** Price factor from buildability: bare land share + the rest scaled by effective / reference emsal. */
export function emsalFactorBp(plot: PlotSpec): number {
  const buildShare = BP_ONE - PLOT.landOnlyShareBp;
  return (
    PLOT.landOnlyShareBp + Math.floor((buildShare * effectiveEmsalBp(plot)) / PLOT.referenceEmsalBp)
  );
}

/** Metro bonus factor: maximum at the station, falling linearly to 1.0x at the bonus radius. */
export function metroFactorBp(metroDistanceM: number): number {
  assertInt(metroDistanceM, 'metroDistanceM');
  const remaining = Math.max(0, PLOT.metroBonusRadiusM - metroDistanceM);
  return BP_ONE + Math.floor((PLOT.metroMaxBonusBp * remaining) / PLOT.metroBonusRadiusM);
}

/** Corner bonus factor. */
export function cornerFactorBp(isCorner: boolean): number {
  return isCorner ? BP_ONE + PLOT.cornerBonusBp : BP_ONE;
}

/**
 * Asking price of a plot: area × district base price per m² × emsal factor × metro factor ×
 * corner factor, rounded once.
 */
export function plotPrice(plot: PlotSpec, districtBasePricePerM2: Kurus): Kurus {
  assertNonNegativeMoney(districtBasePricePerM2, 'districtBasePricePerM2');
  return applyBps(BigInt(plot.areaM2) * districtBasePricePerM2, [
    emsalFactorBp(plot),
    metroFactorBp(plot.metroDistanceM),
    cornerFactorBp(plot.isCorner),
  ]);
}

/** Price factor of a title deed status. */
export function titleFactorBp(status: TitleStatus): number {
  return TITLE_PRICE_FACTOR_BP[status];
}

/** Opening asking price of a plot: plotPrice adjusted for its title deed status. */
export function plotAskingPrice(
  plot: PlotSpec,
  districtBasePricePerM2: Kurus,
  title: TitleStatus,
): Kurus {
  assertNonNegativeMoney(districtBasePricePerM2, 'districtBasePricePerM2');
  return applyBps(BigInt(plot.areaM2) * districtBasePricePerM2, [
    emsalFactorBp(plot),
    metroFactorBp(plot.metroDistanceM),
    cornerFactorBp(plot.isCorner),
    titleFactorBp(title),
  ]);
}
