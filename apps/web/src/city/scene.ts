/**
 * Pure model of the isometric city view: which of the player's plots stand where, what each one
 * shows (empty lot, foundation, frame, finished building, crane), the projection from grid to
 * screen, the fitted camera and hit-testing. The PixiJS renderer (CityView) only draws this.
 */
import { BP_ONE, PHASE_SHARE_BP, phaseAt, type Phase, type Quality } from '@tycoon/economy';
import { idNumber, type GameState, type Plot, type Project } from '@tycoon/game-core';
import { featuredDistricts } from '../game/geo';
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
/** Smallest grid of blocks, so even a new company sits in a living neighbourhood. */
const MIN_BLOCKS = 4;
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
  /** The finished building has rented units, so it earns rent. */
  earning: boolean;
}

export type RoadKind = 'x' | 'y' | 'cross';

/**
 * Ground of a cell: a park (grass with trees), one of the player's lots, the yard of a
 * neighbouring building, a car park, or a road.
 */
export interface GroundTile {
  gx: number;
  gy: number;
  kind: 'grass' | 'lot' | 'yard' | 'parking' | RoadKind;
  tree: boolean;
}

/** What stands on a cell that is not the player's: other plots of the district and the city. */
export type NeighbourKind = 'rival' | 'forSale' | 'house' | 'apartment' | 'shop';

export interface Neighbour {
  gx: number;
  gy: number;
  kind: NeighbourKind;
  floors: number;
  /** Picks the facade colour (0 to NEIGHBOUR_VARIANTS - 1). */
  variant: number;
  /** The district plot behind a rival building or a for-sale lot (null for the city's own). */
  plotId: string | null;
  rivalId: string | null;
}

/** Facade colours a neighbouring building can have. */
export const NEIGHBOUR_VARIANTS = 6;

export interface CityLayout {
  cols: number;
  rows: number;
  /** Grid cell of each lot, in the order the lots were given. */
  cells: { gx: number; gy: number }[];
  /** Cells of the district's other plots (rival and for sale), after the lots. */
  plotCells: { gx: number; gy: number }[];
  /** The city's own buildings on cells that hold no plot. */
  filler: Neighbour[];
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
  // The same grid the screen draws: the other plots of the district widen it too.
  const { cells } = cityLayout(plots.length, districtOthers(state, districtId).length);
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
      earning:
        project?.status === 'completed' &&
        project.unitIds.some((id) => state.units[id]?.status === 'rented'),
      ...lotLook(state, plot),
    };
  });
}

/** District shown first: the one with the most player plots (the first district on a tie). */
export function defaultDistrict(state: GameState): string {
  const owned = new Map<string, number>();
  for (const p of Object.values(state.plots)) {
    if (p.owner === 'player') owned.set(p.districtId, (owned.get(p.districtId) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [id, count] of owned) {
    if (best === null || count > (owned.get(best) as number)) best = id;
  }
  // A new company looks at the district of its starter plots.
  return best ?? (featuredDistricts(state)[0] as string);
}

/** A stable pseudo-random number in [0, 1) for a cell and a salt. */
export function cellNoise(gx: number, gy: number, salt = 0): number {
  let h =
    Math.imul(gx + 101, 73_856_093) ^ Math.imul(gy + 7, 19_349_663) ^ Math.imul(salt, 83_492_791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** Deterministic decoration: whether a park tile gets trees. */
export function hasTree(gx: number, gy: number): boolean {
  return cellNoise(gx, gy, 1) < 0.75;
}

/**
 * What the city builds on a cell that holds no plot: parks, car parks, houses, apartment blocks
 * and shops, mixed so every block looks lived in. Cells near the edge are lower.
 */
export function fillerAt(
  gx: number,
  gy: number,
  cols: number,
  rows: number,
): Neighbour | 'park' | 'parking' {
  const r = cellNoise(gx, gy, 2);
  const variant = Math.floor(cellNoise(gx, gy, 3) * NEIGHBOUR_VARIANTS);
  const tall = cellNoise(gx, gy, 4);
  const edge = Math.min(gx, gy, cols - 1 - gx, rows - 1 - gy) <= 1;
  const base = { gx, gy, variant, plotId: null, rivalId: null };
  if (r < 0.2) return 'park';
  if (r < 0.26) return 'parking';
  if (r < 0.48) return { ...base, kind: 'house', floors: 2 };
  if (r < 0.6) return { ...base, kind: 'shop', floors: 1 + Math.floor(tall * 2) };
  return { ...base, kind: 'apartment', floors: (edge ? 3 : 4) + Math.floor(tall * (edge ? 3 : 6)) };
}

/**
 * Street grid for `count` lots and `others` further plots of the district: blocks of 2×2 cells
 * with roads between them, at least 4×4 blocks. Blocks closest to the centre are filled first, the
 * player's lots before the other plots, so the company grows from the middle; the city fills the
 * rest of the cells with its own buildings and parks.
 */
export function cityLayout(count: number, others = 0): CityLayout {
  const total = count + others;
  const blocks = Math.ceil(total / (BLOCK_SIDE * BLOCK_SIDE));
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
  const all = Array.from({ length: total }, (_, i) => {
    const block = order[Math.floor(i / (BLOCK_SIDE * BLOCK_SIDE))] as { bx: number; by: number };
    const k = i % (BLOCK_SIDE * BLOCK_SIDE);
    return {
      gx: block.bx * STRIDE + 1 + (k % BLOCK_SIDE),
      gy: block.by * STRIDE + 1 + Math.floor(k / BLOCK_SIDE),
    };
  });
  const cells = all.slice(0, count);
  const plotCells = all.slice(count);
  const lotCells = new Set(cells.map((c) => `${c.gx},${c.gy}`));
  const plotSet = new Set(plotCells.map((c) => `${c.gx},${c.gy}`));
  const ground: GroundTile[] = [];
  const filler: Neighbour[] = [];
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const roadX = gy % STRIDE === 0;
      const roadY = gx % STRIDE === 0;
      const cell = `${gx},${gy}`;
      if (roadX || roadY) {
        ground.push({ gx, gy, kind: roadX && roadY ? 'cross' : roadX ? 'x' : 'y', tree: false });
      } else if (lotCells.has(cell)) {
        ground.push({ gx, gy, kind: 'lot', tree: false });
      } else if (plotSet.has(cell)) {
        ground.push({ gx, gy, kind: 'yard', tree: false });
      } else {
        const fill = fillerAt(gx, gy, cols, rows);
        if (fill === 'park') ground.push({ gx, gy, kind: 'grass', tree: hasTree(gx, gy) });
        else if (fill === 'parking') ground.push({ gx, gy, kind: 'parking', tree: false });
        else {
          ground.push({ gx, gy, kind: 'yard', tree: false });
          filler.push(fill);
        }
      }
    }
  }
  return { cols, rows, cells, plotCells, filler, ground };
}

/** Floors of a rival's building: steady for the plot, 5 to 12. */
export function rivalFloors(plot: Pick<Plot, 'id' | 'spec'>): number {
  const n = idNumber(plot.id);
  return Math.max(3, Math.min(plot.spec.floorLimit, 5 + (n % 8)));
}

/**
 * The district's plots that are not the player's, in a stable order: rivals' plots (as their
 * buildings) and plots for sale (as fenced lots with a sign).
 */
export function districtOthers(
  state: GameState,
  districtId: string,
): Omit<Neighbour, 'gx' | 'gy'>[] {
  const rivalIndex = new Map<string, number>();
  return Object.values(state.plots)
    .filter((p) => p.districtId === districtId && p.owner !== 'player')
    .sort(
      (a, b) =>
        (a.owner === b.owner ? 0 : a.owner === 'rival' ? -1 : 1) || idNumber(a.id) - idNumber(b.id),
    )
    .map((plot) => {
      if (plot.owner === 'rival') {
        const rivalId = plot.rival?.rivalId ?? null;
        const key = rivalId ?? '';
        if (!rivalIndex.has(key)) rivalIndex.set(key, rivalIndex.size);
        return {
          kind: 'rival' as const,
          floors: rivalFloors(plot),
          variant: (rivalIndex.get(key) as number) % NEIGHBOUR_VARIANTS,
          plotId: plot.id,
          rivalId,
        };
      }
      return { kind: 'forSale' as const, floors: 0, variant: 0, plotId: plot.id, rivalId: null };
    });
}

/** The district's other plots placed on their cells. */
export function placeOthers(
  others: readonly Omit<Neighbour, 'gx' | 'gy'>[],
  layout: Pick<CityLayout, 'plotCells'>,
): Neighbour[] {
  return others.map((o, i) => ({ ...o, ...(layout.plotCells[i] as { gx: number; gy: number }) }));
}

/** Height in pixels of a neighbour (a house and a shop are drawn with their own sprites). */
export function neighbourHeight(n: Pick<Neighbour, 'kind' | 'floors'>): number {
  switch (n.kind) {
    case 'forSale':
      return 0;
    case 'house':
      return HOUSE_H;
    case 'shop':
      return n.floors * FLOOR_H;
    case 'apartment':
    case 'rival':
      return n.floors * FLOOR_H + ROOF_H;
  }
}

/** Height of a house sprite (two floors and a pitched roof). */
export const HOUSE_H = 58;
/** Height a roof adds above the last floor. */
export const ROOF_H = 10;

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
  return hitsCell(lot.gx, lot.gy, lotHeight(lot), x, y);
}

/** Whether a world point falls on a cell's ground diamond or a box `h` high standing on it. */
export function hitsCell(gx: number, gy: number, h: number, x: number, y: number): boolean {
  const c = isoPoint(gx, gy);
  const dx = x - c.x;
  const dy = y - c.y;
  const tile: [number, number][] = [
    [-TILE_W / 2, 0],
    [0, -TILE_H / 2],
    [TILE_W / 2, 0],
    [0, TILE_H / 2],
  ];
  if (insideConvex(tile, dx, dy)) return true;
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

/** The front-most rival building or for-sale lot under a world point, or null. */
export function plotNeighbourAt(
  neighbours: readonly Neighbour[],
  x: number,
  y: number,
): Neighbour | null {
  let best: Neighbour | null = null;
  for (const n of neighbours) {
    if (n.plotId === null) continue;
    if (
      hitsCell(n.gx, n.gy, neighbourHeight(n), x, y) &&
      (best === null || depth(n.gx, n.gy) > depth(best.gx, best.gy))
    ) {
      best = n;
    }
  }
  return best;
}
