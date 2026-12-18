/**
 * Pure model of the isometric city view: which of the player's plots stand where, what each one
 * shows (empty lot, foundation, frame, finished building, crane), the projection from grid to
 * screen, the fitted camera and hit-testing. The PixiJS renderer (CityView) only draws this.
 */
import { BP_ONE, PHASE_SHARE_BP, phaseAt, type Phase, type Quality } from '@tycoon/economy';
import { idNumber, type GameState, type Plot, type Project } from '@tycoon/game-core';
import { workProgress } from '../game/projects';

/** Ground tile size in pixels (2:1 isometric diamond). */
export const TILE_W = 128;
export const TILE_H = 64;
/** Half size of a building footprint diamond. */
export const FOOT_HW = 48;
export const FOOT_HH = 24;
/** Height of one floor sprite. */
export const FLOOR_H = 22;
/** Height of the foundation slab. */
export const SLAB_H = 6;
/** Most floors drawn for one building (taller buildings are capped visually). */
export const MAX_DRAWN_FLOORS = 14;
/** Share of the plot a building covers, used only to pick how many floors to draw. */
export const DRAWN_COVERAGE_BP = 4_000;
/** Lots per side of a city block, and the block stride in tiles (lots plus one road). */
const BLOCK_SIDE = 2;
const STRIDE = BLOCK_SIDE + 1;
/** Smallest grid of blocks, so a company with one plot still sits in a street grid. */
const MIN_BLOCKS = 3;
/** Room above the ground for buildings in the back row when fitting the camera. */
export const SKY_MARGIN = 140;

export type LotStage = 'empty' | 'foundation' | 'frame' | 'finished';

export interface CityLot {
  plotId: string;
  /** Plot number shown to the player ("Arsa #n"). */
  number: number;
  gx: number;
  gy: number;
  stage: LotStage;
  /** A crane stands on every active site. */
  crane: boolean;
  /** Floors of the finished building. */
  floors: number;
  /** Floors with walls and windows, from the ground up. */
  cladFloors: number;
  /** Bare concrete frame floors above the clad ones. */
  frameFloors: number;
  projectId: string | null;
  buildingId: string | null;
  /** Quality of the project, which picks the building's colour. */
  quality: Quality | null;
  /** Work progress in bp (0 for an empty lot, 10,000 when finished). */
  progressBp: number;
  phase: Phase | null;
}

export type RoadKind = 'x' | 'y' | 'cross';

export interface GroundTile {
  gx: number;
  gy: number;
  kind: 'grass' | 'lot' | RoadKind;
  tree: boolean;
}

export interface CityLayout {
  cols: number;
  rows: number;
  /** Grid cell of each lot, in the order the lots were given. */
  cells: { gx: number; gy: number }[];
  ground: GroundTile[];
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface View {
  scale: number;
  x: number;
  y: number;
}

/** Floors drawn for a project: its gross area over the covered part of the plot. */
export function drawnFloors(project: Project, plot: Plot): number {
  const footprint = Math.max(1, Math.floor((plot.spec.areaM2 * DRAWN_COVERAGE_BP) / BP_ONE));
  const floors = Math.ceil(project.grossM2 / footprint);
  return Math.max(1, Math.min(floors, plot.spec.floorLimit, MAX_DRAWN_FLOORS));
}

/** Progress in bp through one phase, given the overall work progress. */
export function phaseProgressBp(phase: Phase, progressBp: number): number {
  let start = 0;
  for (const p of Object.keys(PHASE_SHARE_BP) as Phase[]) {
    if (p === phase) break;
    start += PHASE_SHARE_BP[p];
  }
  const within = Math.floor(((progressBp - start) * BP_ONE) / PHASE_SHARE_BP[phase]);
  return Math.max(0, Math.min(BP_ONE, within));
}

/** What a plot shows in the city: an empty lot, a site in some phase, or a building. */
export function lotLook(
  state: GameState,
  plot: Plot,
): Pick<
  CityLot,
  'stage' | 'crane' | 'floors' | 'cladFloors' | 'frameFloors' | 'progressBp' | 'phase'
> {
  const project = plot.projectId === null ? undefined : state.projects[plot.projectId];
  if (project === undefined) {
    return {
      stage: 'empty',
      crane: false,
      floors: 0,
      cladFloors: 0,
      frameFloors: 0,
      progressBp: 0,
      phase: null,
    };
  }
  const floors = drawnFloors(project, plot);
  if (project.status === 'completed') {
    return {
      stage: 'finished',
      crane: false,
      floors,
      cladFloors: floors,
      frameFloors: 0,
      progressBp: BP_ONE,
      phase: null,
    };
  }
  const progressBp = Math.min(workProgress(state, project), BP_ONE - 1);
  const phase = phaseAt(progressBp);
  const within = phaseProgressBp(phase, progressBp);
  const base = { crane: true, floors, progressBp, phase };
  switch (phase) {
    case 'foundation':
      return { ...base, stage: 'foundation', cladFloors: 0, frameFloors: 0 };
    case 'structure': {
      const frame = Math.max(1, Math.ceil((floors * within) / BP_ONE));
      return { ...base, stage: 'frame', cladFloors: 0, frameFloors: frame };
    }
    case 'finishing': {
      const clad = Math.floor((floors * within) / BP_ONE);
      return { ...base, stage: 'frame', cladFloors: clad, frameFloors: floors - clad };
    }
    case 'landscaping':
      return { ...base, stage: 'finished', cladFloors: floors, frameFloors: 0 };
  }
}

/** The player's plots in a district, in purchase order, placed on the district's street grid. */
export function districtLots(state: GameState, districtId: string): CityLot[] {
  const plots = Object.values(state.plots)
    .filter((p) => p.owner === 'player' && p.districtId === districtId)
    .sort(
      (a, b) => (a.purchasedAtMs ?? 0) - (b.purchasedAtMs ?? 0) || idNumber(a.id) - idNumber(b.id),
    );
  const { cells } = cityLayout(plots.length);
  return plots.map((plot, i) => {
    const cell = cells[i] as { gx: number; gy: number };
    const project = plot.projectId === null ? undefined : state.projects[plot.projectId];
    return {
      plotId: plot.id,
      number: idNumber(plot.id),
      gx: cell.gx,
      gy: cell.gy,
      projectId: project?.id ?? null,
      buildingId: project?.buildingId ?? null,
      quality: project?.quality ?? null,
      ...lotLook(state, plot),
    };
  });
}

/** District shown first: the one with the most player plots (the first district on a tie). */
export function defaultDistrict(state: GameState): string {
  const ids = Object.keys(state.districts);
  let best = ids[0] as string;
  let bestCount = -1;
  for (const id of ids) {
    const count = Object.values(state.plots).filter(
      (p) => p.owner === 'player' && p.districtId === id,
    ).length;
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  }
  return best;
}

/** Deterministic decoration: whether a grass tile gets a tree. */
export function hasTree(gx: number, gy: number): boolean {
  return ((gx * 73_856_093) ^ (gy * 19_349_663)) % 3 === 0;
}

/**
 * Street grid for `count` lots: blocks of 2×2 lots with roads between them, at least 3×3
 * blocks. Blocks closest to the centre are filled first so the company grows from the middle.
 */
export function cityLayout(count: number): CityLayout {
  const blocks = Math.ceil(count / (BLOCK_SIDE * BLOCK_SIDE));
  const blockCols = Math.max(MIN_BLOCKS, Math.ceil(Math.sqrt(blocks)));
  const blockRows = Math.max(MIN_BLOCKS, Math.ceil(blocks / blockCols));
  const cols = blockCols * STRIDE + 1;
  const rows = blockRows * STRIDE + 1;
  const centre = { x: (blockCols - 1) / 2, y: (blockRows - 1) / 2 };
  const order = Array.from({ length: blockCols * blockRows }, (_, i) => ({
    bx: i % blockCols,
    by: Math.floor(i / blockCols),
    i,
  })).sort((a, b) => {
    const da = (a.bx - centre.x) ** 2 + (a.by - centre.y) ** 2;
    const db = (b.bx - centre.x) ** 2 + (b.by - centre.y) ** 2;
    return da - db || a.i - b.i;
  });
  const cells = Array.from({ length: count }, (_, i) => {
    const block = order[Math.floor(i / (BLOCK_SIDE * BLOCK_SIDE))] as { bx: number; by: number };
    const k = i % (BLOCK_SIDE * BLOCK_SIDE);
    return {
      gx: block.bx * STRIDE + 1 + (k % BLOCK_SIDE),
      gy: block.by * STRIDE + 1 + Math.floor(k / BLOCK_SIDE),
    };
  });
  const taken = new Set(cells.map((c) => `${c.gx},${c.gy}`));
  const ground: GroundTile[] = [];
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const roadX = gy % STRIDE === 0;
      const roadY = gx % STRIDE === 0;
      if (roadX || roadY) {
        ground.push({ gx, gy, kind: roadX && roadY ? 'cross' : roadX ? 'x' : 'y', tree: false });
      } else if (taken.has(`${gx},${gy}`)) {
        ground.push({ gx, gy, kind: 'lot', tree: false });
      } else {
        ground.push({ gx, gy, kind: 'grass', tree: hasTree(gx, gy) });
      }
    }
  }
  return { cols, rows, cells, ground };
}

/** Screen position (world pixels) of a tile's centre. */
export function isoPoint(gx: number, gy: number): { x: number; y: number } {
  return { x: ((gx - gy) * TILE_W) / 2, y: ((gx + gy) * TILE_H) / 2 };
}

/** Grid cell under a world point. */
export function cellAt(x: number, y: number): { gx: number; gy: number } {
  const a = x / (TILE_W / 2);
  const b = y / (TILE_H / 2);
  // "+ 0" turns -0 into 0.
  return { gx: Math.round((a + b) / 2) + 0, gy: Math.round((b - a) / 2) + 0 };
}

/** World bounds of the ground plus room above it for the buildings in the back. */
export function sceneBounds(layout: Pick<CityLayout, 'cols' | 'rows'>): Bounds {
  const left = isoPoint(0, layout.rows - 1).x - TILE_W / 2;
  const right = isoPoint(layout.cols - 1, 0).x + TILE_W / 2;
  const top = isoPoint(0, 0).y - TILE_H / 2 - SKY_MARGIN;
  const bottom = isoPoint(layout.cols - 1, layout.rows - 1).y + TILE_H / 2;
  return { minX: left, minY: top, maxX: right, maxY: bottom };
}

/** Camera that fits the bounds into a viewport with some padding, centred. */
export function fitView(bounds: Bounds, width: number, height: number, padding = 12): View {
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const scale = Math.min((width - 2 * padding) / w, (height - 2 * padding) / h);
  return {
    scale,
    x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
    y: height / 2 - ((bounds.minY + bounds.maxY) / 2) * scale,
  };
}

/** Smallest zoom of the first view, so a small company is not drawn as a speck. */
export const MIN_START_SCALE = 0.7;
/** The first view aims this far (world pixels) above the lots, so cranes and towers fit. */
export const START_LIFT = 90;

/**
 * First camera for a district: the whole grid if it fits at a readable zoom, otherwise zoomed to
 * MIN_START_SCALE and centred on the player's lots (the grid centre when there are none).
 */
export function initialView(
  layout: Pick<CityLayout, 'cols' | 'rows'>,
  lots: readonly Pick<CityLot, 'gx' | 'gy'>[],
  width: number,
  height: number,
): View {
  const fit = fitView(sceneBounds(layout), width, height);
  if (fit.scale >= MIN_START_SCALE) return fit;
  const centre =
    lots.length === 0
      ? isoPoint((layout.cols - 1) / 2, (layout.rows - 1) / 2)
      : isoPoint(
          lots.reduce((sum, l) => sum + l.gx, 0) / lots.length,
          lots.reduce((sum, l) => sum + l.gy, 0) / lots.length,
        );
  const lift = START_LIFT;
  return {
    scale: MIN_START_SCALE,
    x: width / 2 - centre.x * MIN_START_SCALE,
    y: height / 2 - (centre.y - lift) * MIN_START_SCALE,
  };
}

/** Viewport point of a world point. */
export function toScreen(view: View, x: number, y: number): { x: number; y: number } {
  return { x: view.x + x * view.scale, y: view.y + y * view.scale };
}

/** World point under a viewport point. */
export function toWorld(view: View, x: number, y: number): { x: number; y: number } {
  return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
}

/** Camera zoomed by `factor` around a viewport point, within [minScale, maxScale]. */
export function zoomAt(
  view: View,
  factor: number,
  px: number,
  py: number,
  minScale: number,
  maxScale: number,
): View {
  const scale = Math.max(minScale, Math.min(maxScale, view.scale * factor));
  const world = toWorld(view, px, py);
  return { scale, x: px - world.x * scale, y: py - world.y * scale };
}

/** Height in pixels of what stands on a lot. */
export function lotHeight(lot: CityLot): number {
  switch (lot.stage) {
    case 'empty':
      return 0;
    case 'foundation':
      return SLAB_H;
    case 'frame':
    case 'finished':
      return (lot.cladFloors + lot.frameFloors) * FLOOR_H;
  }
}

/** Draw order: back to front (larger gx + gy is closer to the viewer). */
export function depth(gx: number, gy: number): number {
  return gx + gy;
}

function insideConvex(
  points: readonly (readonly [number, number])[],
  x: number,
  y: number,
): boolean {
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i] as readonly [number, number];
    const [bx, by] = points[(i + 1) % points.length] as readonly [number, number];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross !== 0) {
      if (sign !== 0 && Math.sign(cross) !== sign) return false;
      sign = Math.sign(cross);
    }
  }
  return true;
}

/** Whether a world point falls on a lot: its ground diamond or the building standing on it. */
export function hitsLot(lot: CityLot, x: number, y: number): boolean {
  const c = isoPoint(lot.gx, lot.gy);
  const dx = x - c.x;
  const dy = y - c.y;
  const tile: [number, number][] = [
    [-TILE_W / 2, 0],
    [0, -TILE_H / 2],
    [TILE_W / 2, 0],
    [0, TILE_H / 2],
  ];
  if (insideConvex(tile, dx, dy)) return true;
  const h = lotHeight(lot);
  if (h === 0) return false;
  const body: [number, number][] = [
    [-FOOT_HW, 0],
    [-FOOT_HW, -h],
    [0, -FOOT_HH - h],
    [FOOT_HW, -h],
    [FOOT_HW, 0],
    [0, FOOT_HH],
  ];
  return insideConvex(body, dx, dy);
}

/** The front-most lot under a world point, or null. */
export function lotAt(lots: readonly CityLot[], x: number, y: number): CityLot | null {
  let best: CityLot | null = null;
  for (const lot of lots) {
    if (hitsLot(lot, x, y) && (best === null || depth(lot.gx, lot.gy) > depth(best.gx, best.gy))) {
      best = lot;
    }
  }
  return best;
}
