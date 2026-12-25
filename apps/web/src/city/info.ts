/** Text and links of the card shown for a tapped lot in the city view. */
import { RIVALS } from '@tycoon/economy';
import type { District, GameState, Plot, Unit } from '@tycoon/game-core';
import { projectHash } from '../game/projects';
import { tr } from '../i18n/tr';
import type { CityLot, Neighbour } from './scene';
import { formatMoney } from '../game/money';

export interface LotInfo {
  title: string;
  district: string;
  /** Empty lot, site with its phase, or finished building. */
  stage: string;
  /** Shown as a progress bar while the site is active. */
  progressBp: number | null;
  floors: number;
  quality: string | null;
  /** Unit counts by status, for a started project. */
  units: { status: Unit['status']; count: number }[];
  href: string;
  action: string;
}

const UNIT_ORDER: readonly Unit['status'][] = ['sold', 'listed', 'rented', 'unsold', 'landowner'];

/** Stage of a lot in words: empty, site with its phase, or finished. */
export function lotStageText(lot: Pick<CityLot, 'stage' | 'phase'>): string {
  if (lot.phase !== null) return `${tr.projects.underConstruction} · ${tr.phases[lot.phase]}`;
  return lot.stage === 'empty' ? tr.city.emptyLot : tr.projects.completed;
}

export function lotInfo(state: GameState, lot: CityLot): LotInfo {
  const plot = state.plots[lot.plotId] as Plot;
  const district = (state.districts[plot.districtId] as District).name;
  const project = lot.projectId === null ? undefined : state.projects[lot.projectId];
  const base = { title: tr.plots.number(lot.number), district, floors: lot.floors };
  if (project === undefined) {
    return {
      ...base,
      stage: lotStageText(lot),
      progressBp: null,
      quality: null,
      units: [],
      href: projectHash.design(lot.plotId),
      action: tr.city.design,
    };
  }
  const counts = new Map<Unit['status'], number>();
  for (const id of project.unitIds) {
    const status = (state.units[id] as Unit).status;
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return {
    ...base,
    stage: lotStageText(lot),
    progressBp: lot.phase === null ? null : lot.progressBp,
    quality: tr.quality[project.quality],
    units: UNIT_ORDER.filter((s) => counts.has(s)).map((status) => ({
      status,
      count: counts.get(status) as number,
    })),
    href: projectHash.detail(project.id),
    action: tr.city.openProject,
  };
}

/** Accessible name of a lot button in the list that mirrors the canvas. */
export function lotLabel(lot: CityLot): string {
  return `${tr.plots.number(lot.number)} · ${lotStageText(lot)}`;
}

/** What the drawing of a lot depends on; the scene is rebuilt only when this changes. */
export function lotSignature(lot: CityLot): string {
  return [
    lot.plotId,
    lot.gx,
    lot.gy,
    lot.stage,
    lot.crane ? 1 : 0,
    lot.cladFloors,
    lot.frameFloors,
    lot.quality ?? '',
    lot.phase ?? '',
    lot.earning ? 1 : 0,
  ].join(',');
}

/** Card of a tapped rival building or plot for sale. */
export function neighbourInfo(state: GameState, n: Neighbour): LotInfo {
  const plot = state.plots[n.plotId as string] as Plot;
  const district = (state.districts[plot.districtId] as District).name;
  const number = tr.plots.number(Number(plot.id.slice(1)));
  const empty = { progressBp: null, quality: null, units: [] };
  if (n.kind === 'rival') {
    const rival = RIVALS.find((r) => r.id === n.rivalId)?.name ?? tr.city.rivalUnknown;
    return {
      ...empty,
      title: rival,
      district,
      floors: n.floors,
      stage: tr.city.rivalBuilding(number),
      href: '#/zenginler',
      action: tr.city.openRich,
    };
  }
  const ask = plot.seller?.negotiator.currentAsk ?? plot.askingPrice;
  return {
    ...empty,
    title: number,
    district,
    floors: 0,
    stage: tr.city.forSale(formatMoney(ask)),
    href: '#/arsalar',
    action: tr.plots.negotiate,
  };
}
