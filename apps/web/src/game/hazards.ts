/**
 * View models of the Risk ve sigorta tab: the company's property cycle, the crises running now,
 * the last earthquakes, DASK per building and şantiye all-risk per site. Every figure comes from
 * the game state through packages/economy and game-core; buying and repairing are intents.
 */
import { cyclePhase, daysToNextPhase, type CyclePhase, type SeismicRisk } from '@tycoon/economy';
import {
  buildingDamage,
  daskQuote,
  findProvince,
  idNumber,
  moodAt,
  runningCrises,
  siteQuote,
  type ActiveCrisis,
  type BuildingDamage,
  type DaskQuote,
  type GameState,
  type QuakeRecord,
} from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { formatPercentBp } from './format';

export interface CycleView {
  phase: CyclePhase;
  daysToNext: number;
  /** Sale and land prices against the long-run level, e.g. "+%6,5". */
  price: string;
  /** Monthly demand against the long-run level. */
  demand: string;
}

function signed(bp: number): string {
  const diff = bp - 10_000;
  return diff === 0 ? '%0' : `${diff > 0 ? '+' : '−'}${formatPercentBp(Math.abs(diff))}`;
}

/** Where the company's property cycle stands today. */
export function cycleView(state: GameState): CycleView {
  const day = Math.floor(state.nowMs / state.msPerGameDay);
  const cycle = state.hazards.cycle;
  const mood = moodAt(state.hazards, state.nowMs, state.msPerGameDay);
  return {
    phase: cyclePhase(cycle, day),
    daysToNext: daysToNextPhase(cycle, day),
    price: signed(mood.priceBp),
    demand: signed(mood.demandBp),
  };
}

export interface CrisisRow {
  kind: ActiveCrisis['kind'];
  text: string;
  daysLeft: number;
}

/** The crises running now, each with what it does and how long it lasts. */
export function crisisRows(state: GameState): CrisisRow[] {
  return runningCrises(state).map((c) => ({
    kind: c.kind,
    text:
      c.kind === 'materials'
        ? tr.risk.crisis.materials(formatPercentBp(c.costBp))
        : tr.risk.crisis.rates(formatPercentBp(c.loanRateBp), formatPercentBp(c.demandCutBp)),
    daysLeft: Math.ceil((c.untilMs - state.nowMs) / state.msPerGameDay),
  }));
}

/** The earthquakes kept in the state, newest first. */
export function quakeRows(state: GameState): (QuakeRecord & { province: string; size: string })[] {
  return [...state.hazards.quakes].reverse().map((q) => ({
    ...q,
    province: findProvince(q.provinceId)?.name ?? q.provinceId,
    size: (q.magnitude / 10).toLocaleString('tr-TR', { minimumFractionDigits: 1 }),
  }));
}

export interface BuildingRow {
  id: string;
  name: string;
  risk: SeismicRisk;
  quote: DaskQuote;
  /** Days of DASK left, or null when the building has none running. */
  daysLeft: number | null;
  damage: BuildingDamage | null;
}

/** Finished buildings with company-held units or damage, for DASK and repairs. */
export function buildingRows(state: GameState): BuildingRow[] {
  return Object.values(state.buildings)
    .map((b) => {
      const quote = daskQuote(state, b.id);
      const policy = quote.policy;
      const running = policy !== null && policy.untilMs > state.nowMs;
      return {
        id: b.id,
        name: `${state.districts[b.districtId]?.name ?? ''} · ${tr.plots.number(idNumber(b.plotId))}`,
        risk: quote.risk,
        quote,
        daysLeft: running ? Math.ceil((policy.untilMs - state.nowMs) / state.msPerGameDay) : null,
        damage: buildingDamage(state, b.id),
      };
    })
    .filter((row) => row.quote.value > 0n || row.damage !== null || row.daysLeft !== null);
}

export interface SiteRow {
  id: string;
  name: string;
  premium: bigint;
  insured: boolean;
  paid: bigint;
}

/** Projects under construction, for şantiye all-risk. */
export function siteRows(state: GameState): SiteRow[] {
  return Object.values(state.projects)
    .filter((p) => p.status === 'under_construction')
    .map((p) => {
      const policy = state.insurance.site[p.id];
      return {
        id: p.id,
        name: `${state.districts[p.districtId]?.name ?? ''} · ${tr.plots.number(idNumber(p.plotId))}`,
        premium: siteQuote(state, p.id),
        insured: policy !== undefined,
        paid: policy?.paid ?? 0n,
      };
    });
}
