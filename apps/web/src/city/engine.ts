/**
 * PixiJS renderer of the city scene. It draws what scene.ts computes (ground tiles, lots, sites,
 * buildings, cranes) from one sprite atlas, owns the camera (drag to pan, wheel / pinch / buttons
 * to zoom) and reports taps as world points. Nothing here decides game state.
 */
import {
  Application,
  Assets,
  Container,
  Sprite,
  Texture,
  TilingSprite,
  type Spritesheet,
} from 'pixi.js';
import backdropUrl from '../assets/city/backdrop.svg';
import type { Quality } from '@tycoon/economy';
import {
  FLOOR_H,
  TILE_H,
  cellNoise,
  depth,
  fitView,
  initialView,
  isoPoint,
  sceneBounds,
  toWorld,
  zoomAt,
  type CityLayout,
  type CityLot,
  type Neighbour,
  type View,
} from './scene';

/** Atlas files (see docs/ART.md); replacing them swaps the art. */
export const ATLAS_URL = `${import.meta.env.BASE_URL}art/city/atlas.json`;

/**
 * The sky over the Bosphorus behind the district (assets/city/backdrop.svg, 1600 x 420, shore at
 * the bottom). Its shore is pinned just below the district's far corner, it drifts at 60 % of the
 * camera (parallax) and stops shrinking below a zoom of 0.45. Drawn in the same WebGL frame as the
 * city, so panning costs one textured quad.
 */
const BACKDROP_H = 420;
const BACKDROP_MIN_SCALE = 0.45;
const BACKDROP_OVERLAP = 70;
const BACKDROP_PARALLAX = 0.6;
/** Sky colour above the backdrop art (its top colour). */
const SKY_TINT = 0xe9855a;
/** World y of the district's far corner. */
const HORIZON_Y = -TILE_H / 2;

/** Wall colour multiplier per project quality. */
const QUALITY_TINT: Record<Quality, number> = {
  economy: 0xf0dcc0,
  standard: 0xffffff,
  premium: 0xdce8f4,
  luxury: 0xf5e3b0,
};
/** Facade colours of the city's own buildings (multipliers on near-white walls). */
const FACADE_TINT: readonly number[] = [0xfff1dc, 0xffd2c2, 0xd4e9ff, 0xd6f3dc, 0xe6d9ff, 0xffe2a8];
/** Colours of rival holdings: their towers' flags and a light tint of the glass. */
const RIVAL_FLAG: readonly number[] = [0xe2412f, 0x2f7fe2, 0x2fae5c, 0x8e44ad, 0xf39c12, 0x16a085];
/** Car paint colours. */
const CAR_TINT: readonly number[] = [0xe2412f, 0x2f7fe2, 0xffffff, 0xf2c200, 0x3c3f44, 0x2fae5c];
/** Most moving cars in one district, so a large city stays smooth. */
const MAX_CARS = 36;
/** Car speed in grid cells per millisecond (and buses a little slower). */
const CAR_SPEED = 0.0011;
/** Distance of a lane from the road's centre line, in grid cells. */
const LANE = 0.17;
/** How often a site puffs dust and an earning building shows a coin (ms). */
const PUFF_EVERY_MS = 900;
const COIN_EVERY_MS = 2_600;
/**
 * Below this zoom cars and effects are a few pixels wide: they are neither drawn nor moved, which
 * keeps a large district smooth when the whole of it is on screen.
 */
const DETAIL_SCALE = 0.4;
/** Most effect sprites alive at once. */
const MAX_EFFECTS = 60;
/** Pixels the pointer may move before a press becomes a drag instead of a tap. */
const DRAG_THRESHOLD = 6;
/** Zoom limits relative to the fitted view, and absolute. */
const MIN_ZOOM_OF_FIT = 0.8;
const MAX_SCALE = 2.5;
/** Crane slewing speed in radians per millisecond. */
const CRANE_SPEED = 0.0005;
/** Cranes move in steps of this many milliseconds (30 per second): a slow slew looks the same. */
const CRANE_STEP_MS = 33;

interface Crane {
  jib: Sprite;
  phase: number;
}

interface Car {
  sprite: Sprite;
  axis: 'x' | 'y';
  /** The road's fixed coordinate (gy for an x road, gx for a y road). */
  line: number;
  /** Direction along the road (+1 or -1) and the lane side it implies. */
  dir: 1 | -1;
  start: number;
  speed: number;
  length: number;
}

/** A short-lived sprite: dust, a coin or a spark, moving and fading by itself. */
interface Effect {
  sprite: Sprite;
  born: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  grow: number;
}

interface PlacedLot {
  /** Grid cell "gx,gy". */
  cell: string;
  /** What the drawing depends on (see lotLook). */
  look: string;
  node: Container;
  ground: Sprite;
}

/** Key of everything a lot's drawing depends on. */
function lotLook(lot: CityLot): string {
  return `${lot.stage}|${lot.crane ? 1 : 0}|${lot.cladFloors}|${lot.frameFloors}|${lot.quality ?? ''}|${lot.number}`;
}

export interface EngineEvents {
  /** A tap (press and release without dragging) at a world point. */
  onTap: (x: number, y: number) => void;
  /** The camera changed. */
  onView: (view: View) => void;
}

export class CityEngine {
  readonly app: Application;
  private readonly sheet: Spritesheet;
  private readonly events: EngineEvents;
  private readonly world = new Container();
  // Separate render groups: the static city is uploaded to the GPU once and only redrawn, while
  // the slewing crane jibs (the only sprites that move every frame) sit in their own small group.
  private readonly ground = new Container({ isRenderGroup: true });
  private readonly marks = new Container();
  // Cars move every frame: their own small group, above the ground and below the buildings (a
  // building never stands on a road, so a car is only hidden by buildings behind it).
  private readonly traffic = new Container({ isRenderGroup: true });
  private readonly effects = new Container({ isRenderGroup: true });
  private readonly objects = new Container({ isRenderGroup: true });
  private readonly sky = new Container({ isRenderGroup: true });
  private readonly select: Sprite;
  private readonly cranes = new Map<string, Crane>();
  private readonly placed = new Map<string, PlacedLot>();
  private readonly cars: Car[] = [];
  private readonly live: Effect[] = [];
  private neighbours: readonly Neighbour[] = [];
  private lastPuff = 0;
  private lastCoin = 0;
  private now = 0;
  /** Cars, dust and coins move; off when the player asks the system for reduced motion. */
  private readonly motion =
    typeof window.matchMedia !== 'function' ||
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private lots: readonly CityLot[] = [];
  private layout: Pick<CityLayout, 'cols' | 'rows'> = { cols: 1, rows: 1 };
  private view: View = { scale: 1, x: 0, y: 0 };
  private fitScale = 1;
  private pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; dragged: boolean } | null = null;
  private pinch: number | null = null;
  private dirty = false;
  private frame = 0;
  private craneStep = -1;
  private destroyed = false;
  /** Cars and effects are drawn and moved (see DETAIL_SCALE). */
  private detail = true;
  private readonly detach: () => void;

  private readonly skyFill = new Sprite(Texture.WHITE);
  private readonly backdrop: TilingSprite;

  private constructor(
    app: Application,
    sheet: Spritesheet,
    backdrop: Texture,
    events: EngineEvents,
  ) {
    this.app = app;
    this.sheet = sheet;
    this.events = events;
    this.skyFill.tint = SKY_TINT;
    this.backdrop = new TilingSprite({ texture: backdrop, width: 1, height: BACKDROP_H });
    this.select = this.sprite('tile-select');
    this.select.visible = false;
    this.world.addChild(
      this.ground,
      this.marks,
      this.traffic,
      this.objects,
      this.sky,
      this.effects,
    );
    this.marks.addChild(this.select);
    app.stage.addChild(this.skyFill, this.backdrop, this.world);
    this.detach = this.listen(app.canvas);
  }

  /** Creates the renderer inside `host` and loads the atlas. */
  static async create(host: HTMLElement, events: EngineEvents): Promise<CityEngine> {
    const app = new Application();
    await app.init({
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
      backgroundAlpha: 0,
      antialias: false,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoStart: false,
      preference: 'webgl',
      // Input is handled on the canvas element (see listen); Pixi's own pointer events would
      // hit-test every sprite on each move.
      eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
    });
    app.stage.eventMode = 'none';
    app.stage.interactiveChildren = false;
    try {
      const [sheet, backdrop] = await Promise.all([
        Assets.load<Spritesheet>(ATLAS_URL),
        Assets.load<Texture>({ src: backdropUrl, data: { resolution: 2 } }),
      ]);
      return new CityEngine(app, sheet, backdrop, events);
    } catch (error) {
      app.destroy(true);
      throw error;
    }
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    this.detach();
    this.app.destroy(true, { children: true });
  }

  private texture(name: string): Texture {
    const texture = this.sheet.textures[name];
    if (texture === undefined) throw new Error(`Atlas frame missing: ${name}`);
    return texture;
  }

  private sprite(name: string, x = 0, y = 0): Sprite {
    const texture = this.texture(name);
    const s = new Sprite(texture);
    s.anchor.set(texture.defaultAnchor?.x ?? 0.5, texture.defaultAnchor?.y ?? 0.5);
    s.position.set(x, y);
    return s;
  }

  /** Ground sprite under a lot: fenced lot, building site or paved plaza. */
  private lotGround(lot: CityLot | undefined): string {
    if (lot === undefined || lot.stage === 'empty') return 'lot-empty';
    return lot.crane ? 'lot-site' : 'lot-plaza';
  }

  /**
   * Shows the lots of a district. When the same lots stand in the same cells, only the lots
   * whose drawing changed are rebuilt (a site gaining a floor redraws one lot, not the city).
   * `reset` moves the camera to the district's first view.
   */
  setScene(
    lots: readonly CityLot[],
    layout: CityLayout,
    neighbours: readonly Neighbour[],
    reset: boolean,
  ): void {
    const sameGrid =
      !reset &&
      neighbours === this.neighbours &&
      layout.cols === this.layout.cols &&
      layout.rows === this.layout.rows &&
      lots.length === this.placed.size &&
      lots.every((l) => this.placed.get(l.plotId)?.cell === `${l.gx},${l.gy}`);
    this.lots = lots;
    this.layout = layout;
    this.neighbours = neighbours;
    if (sameGrid) this.updateLots(lots);
    else this.rebuild(lots, layout, neighbours);
    this.fitScale = this.fitted().scale;
    if (reset) this.start();
    this.requestRender();
  }

  private updateLots(lots: readonly CityLot[]): void {
    for (const lot of lots) {
      const entry = this.placed.get(lot.plotId) as PlacedLot;
      const look = lotLook(lot);
      if (entry.look === look) continue;
      // A building that was just finished gets a burst of sparks and coins.
      if (lot.stage === 'finished' && !lot.crane && !entry.look.startsWith('finished|0')) {
        this.celebrate(lot);
      }
      const { node, crane } = this.lotNode(lot);
      const index = this.objects.getChildIndex(entry.node);
      this.objects.removeChildAt(index);
      this.objects.addChildAt(node, index);
      entry.node.destroy({ children: true });
      this.cranes.get(lot.plotId)?.jib.destroy();
      entry.ground.texture = this.texture(this.lotGround(lot));
      if (crane === null) this.cranes.delete(lot.plotId);
      else this.cranes.set(lot.plotId, crane);
      this.placed.set(lot.plotId, { ...entry, look, node });
    }
  }

  private rebuild(
    lots: readonly CityLot[],
    layout: CityLayout,
    neighbours: readonly Neighbour[],
  ): void {
    for (const layer of [this.ground, this.objects, this.sky, this.traffic, this.effects]) {
      for (const child of layer.removeChildren()) child.destroy({ children: true });
    }
    this.cranes.clear();
    this.placed.clear();
    this.cars.length = 0;
    this.live.length = 0;
    const lotByCell = new Map(lots.map((l) => [`${l.gx},${l.gy}`, l]));
    const forSale = new Set(
      neighbours.filter((n) => n.kind === 'forSale').map((n) => `${n.gx},${n.gy}`),
    );
    const grounds = new Map<string, Sprite>();
    const items: { d: number; x: number; node: Container }[] = [];
    for (const tile of layout.ground) {
      const p = isoPoint(tile.gx, tile.gy);
      const cell = `${tile.gx},${tile.gy}`;
      const name =
        tile.kind === 'grass'
          ? 'tile-grass'
          : tile.kind === 'lot'
            ? this.lotGround(lotByCell.get(cell))
            : tile.kind === 'yard'
              ? forSale.has(cell)
                ? 'lot-sale'
                : 'tile-yard'
              : tile.kind === 'parking'
                ? 'tile-parking'
                : `tile-road-${tile.kind}`;
      const sprite = this.sprite(name, p.x, p.y);
      this.ground.addChild(sprite);
      if (tile.kind === 'lot') grounds.set(cell, sprite);
      if (tile.kind === 'parking') {
        // Parked cars, steady for the cell.
        for (const [k, dx] of [
          [0, -20],
          [1, 20],
        ] as const) {
          if (cellNoise(tile.gx, tile.gy, 10 + k) < 0.3) continue;
          const parked = this.sprite('car-y', p.x + dx, p.y + dx / 2 - 6);
          parked.tint = CAR_TINT[
            Math.floor(cellNoise(tile.gx, tile.gy, 20 + k) * CAR_TINT.length)
          ] as number;
          this.ground.addChild(parked);
        }
      }
      if (tile.kind === 'grass' && !tile.tree) {
        items.push({
          d: depth(tile.gx, tile.gy),
          x: p.x,
          node: this.sprite('bush', p.x - 10, p.y + 4),
        });
        items.push({
          d: depth(tile.gx, tile.gy),
          x: p.x + 1,
          node: this.sprite('bush', p.x + 16, p.y - 4),
        });
      }
      if (tile.tree) {
        // Two trees per park tile, placed by the tile's position so the scene never changes.
        const shift = ((tile.gx * 7 + tile.gy * 13) % 5) * 4 - 8;
        const d = depth(tile.gx, tile.gy);
        items.push({ d, x: p.x, node: this.sprite('tree', p.x - 22 + shift, p.y + 2) });
        items.push({ d, x: p.x + 1, node: this.sprite('tree', p.x + 20, p.y + 10 - shift / 2) });
      }
    }
    for (const lot of lots) {
      const { node, crane } = this.lotNode(lot);
      const p = isoPoint(lot.gx, lot.gy);
      const cell = `${lot.gx},${lot.gy}`;
      items.push({ d: depth(lot.gx, lot.gy), x: p.x, node });
      if (crane !== null) this.cranes.set(lot.plotId, crane);
      this.placed.set(lot.plotId, {
        cell,
        look: lotLook(lot),
        node,
        ground: grounds.get(cell) as Sprite,
      });
    }
    for (const n of [...layout.filler, ...neighbours]) {
      const p = isoPoint(n.gx, n.gy);
      items.push({ d: depth(n.gx, n.gy), x: p.x, node: this.neighbourNode(n) });
    }
    items.sort((a, b) => a.d - b.d || a.x - b.x);
    for (const item of items) this.objects.addChild(item.node);
    if (this.motion) this.addCars(layout);
  }

  /** A building of the city or of a rival, or a for-sale sign. */
  private neighbourNode(n: Neighbour): Container {
    const node = new Container();
    const p = isoPoint(n.gx, n.gy);
    node.position.set(p.x, p.y);
    const tint = FACADE_TINT[n.variant % FACADE_TINT.length] as number;
    switch (n.kind) {
      case 'forSale':
        node.addChild(this.sprite('sale-sign', 18, 2));
        break;
      case 'house': {
        const body = this.sprite('house-body', 0, 2);
        body.tint = tint;
        node.addChild(body, this.sprite('house-roof', 0, 2 - 34));
        node.addChild(this.sprite('bush', -34, 8), this.sprite('bush', 30, 10));
        break;
      }
      case 'shop':
      case 'apartment': {
        for (let i = 0; i < n.floors; i++) {
          const name =
            i === 0
              ? n.kind === 'shop'
                ? 'shop-floor'
                : 'building-ground'
              : n.variant % 2 === 0
                ? 'balcony-floor'
                : 'building-floor';
          const floor = this.sprite(name, 0, -i * FLOOR_H);
          floor.tint = tint;
          node.addChild(floor);
        }
        const roof = this.sprite('building-roof', 0, -n.floors * FLOOR_H);
        roof.tint = tint;
        node.addChild(roof);
        break;
      }
      case 'rival': {
        for (let i = 0; i < n.floors; i++) {
          node.addChild(this.sprite(i === 0 ? 'building-ground' : 'glass-floor', 0, -i * FLOOR_H));
        }
        node.addChild(this.sprite('building-roof', 0, -n.floors * FLOOR_H));
        const flag = this.sprite('flag', -6, -n.floors * FLOOR_H - 6);
        flag.tint = RIVAL_FLAG[n.variant % RIVAL_FLAG.length] as number;
        node.addChild(flag);
        break;
      }
    }
    return node;
  }

  /** Cars and buses on the roads: a few per road, spaced and timed by the road's position. */
  private addCars(layout: Pick<CityLayout, 'cols' | 'rows'>): void {
    const roads: { axis: 'x' | 'y'; line: number; length: number }[] = [];
    for (let gy = 0; gy < layout.rows; gy += 3)
      roads.push({ axis: 'x', line: gy, length: layout.cols });
    for (let gx = 0; gx < layout.cols; gx += 3)
      roads.push({ axis: 'y', line: gx, length: layout.rows });
    const perRoad = Math.max(1, Math.min(3, Math.floor(MAX_CARS / roads.length)));
    for (const road of roads) {
      for (let k = 0; k < perRoad; k++) {
        const r = cellNoise(road.line, k, road.axis === 'x' ? 30 : 31);
        const isBus = r < 0.12;
        const dir: 1 | -1 = k % 2 === 0 ? 1 : -1;
        const sprite = this.sprite(`${isBus ? 'bus' : 'car'}-${road.axis}`);
        sprite.tint = isBus ? 0xf2c200 : (CAR_TINT[Math.floor(r * 97) % CAR_TINT.length] as number);
        this.traffic.addChild(sprite);
        this.cars.push({
          sprite,
          axis: road.axis,
          line: road.line,
          dir,
          start: r * road.length,
          speed: CAR_SPEED * (isBus ? 0.7 : 0.85 + cellNoise(road.line, k, 32) * 0.4),
          length: road.length,
        });
      }
    }
  }

  private moveCars(t: number): void {
    for (const car of this.cars) {
      const run = car.length - 1;
      const at = (((car.start + t * car.speed) % run) + run) % run;
      const along = car.dir === 1 ? at : run - at;
      // Drive on the right: the lane side follows the direction.
      const side = LANE * car.dir;
      const p =
        car.axis === 'x' ? isoPoint(along, car.line - side) : isoPoint(car.line + side, along);
      car.sprite.position.set(p.x, p.y);
      car.sprite.scale.x = 1;
    }
  }

  private spawn(name: string, x: number, y: number, v: Partial<Effect> = {}): void {
    if (this.live.length >= MAX_EFFECTS) return;
    const sprite = this.sprite(name, x, y);
    this.effects.addChild(sprite);
    this.live.push({
      sprite,
      born: this.now,
      life: 1_400,
      x,
      y,
      vx: 0,
      vy: -0.02,
      grow: 0,
      ...v,
    });
  }

  /** Sparks and coins over a building that was just finished. */
  private celebrate(lot: CityLot): void {
    if (!this.motion) return;
    const p = isoPoint(lot.gx, lot.gy);
    const top = p.y - lot.cladFloors * FLOOR_H - 20;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.spawn('spark', p.x, top, {
        vx: Math.cos(a) * 0.06,
        vy: Math.sin(a) * 0.05 - 0.03,
        life: 1_100,
      });
      const last = this.live[this.live.length - 1];
      if (last !== undefined) last.sprite.tint = RIVAL_FLAG[i % RIVAL_FLAG.length] as number;
    }
    for (let i = 0; i < 5; i++) {
      this.spawn('coin', p.x - 30 + i * 15, top + 10, { vy: -0.04 - i * 0.004, life: 1_600 });
    }
  }

  /** Dust over active sites and coins over buildings that earn rent, from time to time. */
  private ambient(t: number): void {
    if (t - this.lastPuff >= PUFF_EVERY_MS) {
      this.lastPuff = t;
      for (const lot of this.lots) {
        if (!lot.crane) continue;
        const p = isoPoint(lot.gx, lot.gy);
        const r = cellNoise(lot.gx, lot.gy, Math.floor(t / PUFF_EVERY_MS));
        this.spawn('puff', p.x - 24 + r * 48, p.y - 4 - r * 8, {
          vx: 0.006,
          vy: -0.012,
          grow: 0.0006,
          life: 1_800,
        });
      }
    }
    if (t - this.lastCoin >= COIN_EVERY_MS) {
      this.lastCoin = t;
      const earning = this.lots.filter((l) => l.earning);
      const lot = earning[Math.floor(t / COIN_EVERY_MS) % Math.max(1, earning.length)];
      if (lot !== undefined) {
        const p = isoPoint(lot.gx, lot.gy);
        this.spawn('coin', p.x, p.y - lot.cladFloors * FLOOR_H - 24, { vy: -0.03, life: 1_500 });
      }
    }
  }

  private animateEffects(t: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i] as Effect;
      const age = t - e.born;
      if (age >= e.life) {
        e.sprite.destroy();
        this.live.splice(i, 1);
        continue;
      }
      e.sprite.position.set(e.x + e.vx * age, e.y + e.vy * age);
      e.sprite.alpha = 1 - age / e.life;
      e.sprite.scale.set(1 + e.grow * age);
    }
  }

  /** Sprites standing on one lot (none on an empty lot), and its crane if any. */
  private lotNode(lot: CityLot): { node: Container; crane: Crane | null } {
    const node = new Container();
    const p = isoPoint(lot.gx, lot.gy);
    node.position.set(p.x, p.y);
    let crane: Crane | null = null;
    if (lot.crane) {
      // The crane stands at the back corner, behind the building.
      const mastY = -TILE_H / 2 + 10;
      node.addChild(this.sprite('crane-mast', 0, mastY));
      // Jibs are drawn above the whole city (see the sky layer), so a jib can pass in front of a
      // tall building standing in front of its crane.
      const jib = this.sprite('crane-jib', p.x, p.y + mastY - 200);
      this.sky.addChild(jib);
      crane = { jib, phase: lot.number * 1.7 };
    }
    if (lot.stage === 'empty') return { node, crane };
    if (lot.stage === 'foundation') {
      node.addChild(this.sprite('site-foundation'));
      return { node, crane };
    }
    const tint = QUALITY_TINT[lot.quality ?? 'standard'];
    for (let i = 0; i < lot.cladFloors; i++) {
      const floor = this.sprite(i === 0 ? 'building-ground' : 'building-floor', 0, -i * FLOOR_H);
      floor.tint = tint;
      node.addChild(floor);
    }
    for (let i = lot.cladFloors; i < lot.cladFloors + lot.frameFloors; i++) {
      node.addChild(this.sprite('frame-floor', 0, -i * FLOOR_H));
    }
    if (lot.stage === 'finished') {
      const roof = this.sprite('building-roof', 0, -lot.cladFloors * FLOOR_H);
      roof.tint = tint;
      node.addChild(roof);
    }
    return { node, crane };
  }

  /** Highlights a lot or another plot of the district (or nothing). */
  setSelected(plotId: string | null): void {
    const lot =
      this.lots.find((l) => l.plotId === plotId) ??
      (plotId === null ? undefined : this.neighbours.find((n) => n.plotId === plotId));
    this.select.visible = lot !== undefined;
    if (lot !== undefined) {
      const p = isoPoint(lot.gx, lot.gy);
      this.select.position.set(p.x, p.y);
    }
    this.requestRender();
  }

  private fitted(): View {
    const { width, height } = this.app.renderer.screen;
    return fitView(sceneBounds(this.layout), width, height);
  }

  /** Fits the whole district into the canvas. */
  fit(): void {
    this.setView(this.fitted());
  }

  /** The district's first view: readable zoom, centred on the player's lots. */
  start(): void {
    const { width, height } = this.app.renderer.screen;
    this.setView(initialView(this.layout, this.lots, width, height));
  }

  /** Zooms around the canvas centre. */
  zoom(factor: number): void {
    const { width, height } = this.app.renderer.screen;
    this.zoomAround(factor, width / 2, height / 2);
  }

  resize(width: number, height: number): void {
    this.app.renderer.resize(Math.max(1, width), Math.max(1, height));
    this.fitScale = this.fitted().scale;
    this.start();
  }

  private zoomAround(factor: number, x: number, y: number): void {
    this.setView(zoomAt(this.view, factor, x, y, this.fitScale * MIN_ZOOM_OF_FIT, MAX_SCALE));
  }

  private setView(view: View): void {
    this.view = view;
    this.world.scale.set(view.scale);
    this.world.position.set(view.x, view.y);
    this.detail = view.scale >= DETAIL_SCALE;
    this.traffic.visible = this.detail;
    this.effects.visible = this.detail;
    this.placeBackdrop(view);
    this.events.onView(view);
    this.requestRender();
  }

  private placeBackdrop(view: View): void {
    const width = this.app.renderer.screen.width;
    const k = Math.max(BACKDROP_MIN_SCALE, view.scale);
    const height = BACKDROP_H * k;
    const bottom = view.y + HORIZON_Y * view.scale + BACKDROP_OVERLAP * k;
    const top = bottom - height;
    this.backdrop.visible = bottom > 0;
    this.backdrop.position.set(0, top);
    this.backdrop.width = width;
    this.backdrop.height = height;
    this.backdrop.tileScale.set(k);
    this.backdrop.tilePosition.set(view.x * BACKDROP_PARALLAX, 0);
    this.skyFill.visible = top > 0;
    this.skyFill.position.set(0, 0);
    this.skyFill.width = width;
    this.skyFill.height = Math.max(0, top);
  }

  /**
   * Render on demand: one animation-frame loop that draws only when something changed (camera,
   * scene, selection) or the cranes moved a step. It stops when there is nothing to draw.
   */
  private requestRender(): void {
    this.dirty = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.frame !== 0 || this.destroyed) return;
    this.frame = requestAnimationFrame((t) => this.loop(t));
  }

  /** Whether anything moves by itself (so the loop keeps running). */
  private moving(): boolean {
    return this.cranes.size > 0 || this.cars.length > 0 || this.live.length > 0;
  }

  private loop(t: number): void {
    this.frame = 0;
    if (this.moving()) {
      const step = Math.floor(t / CRANE_STEP_MS);
      if (step !== this.craneStep) {
        this.craneStep = step;
        const at = step * CRANE_STEP_MS;
        this.now = at;
        for (const crane of this.cranes.values()) {
          crane.jib.scale.x = Math.cos(at * CRANE_SPEED + crane.phase);
        }
        if (this.motion && this.detail) {
          this.moveCars(at);
          this.ambient(at);
          this.animateEffects(at);
        }
        this.dirty = true;
      }
    }
    if (this.dirty) {
      this.dirty = false;
      this.app.render();
    }
    if (this.moving()) this.schedule();
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private listen(canvas: HTMLCanvasElement): () => void {
    const down = (e: PointerEvent): void => {
      canvas.setPointerCapture(e.pointerId);
      const p = this.local(e);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 1) this.press = { ...p, dragged: false };
      else {
        this.press = null;
        this.pinch = this.pinchDistance();
      }
    };
    const move = (e: PointerEvent): void => {
      const last = this.pointers.get(e.pointerId);
      if (last === undefined) return;
      const p = this.local(e);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size >= 2) {
        const distance = this.pinchDistance();
        if (this.pinch !== null && distance > 0) {
          const [a, b] = [...this.pointers.values()] as [
            { x: number; y: number },
            { x: number; y: number },
          ];
          this.zoomAround(distance / this.pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
        this.pinch = distance;
        return;
      }
      if (this.press === null) return;
      if (
        !this.press.dragged &&
        Math.hypot(p.x - this.press.x, p.y - this.press.y) < DRAG_THRESHOLD
      ) {
        return;
      }
      this.press.dragged = true;
      this.setView({ ...this.view, x: this.view.x + p.x - last.x, y: this.view.y + p.y - last.y });
    };
    const up = (e: PointerEvent): void => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size < 2) this.pinch = null;
      if (this.press !== null && !this.press.dragged && this.pointers.size === 0) {
        const p = this.local(e);
        const world = toWorld(this.view, p.x, p.y);
        this.events.onTap(world.x, world.y);
      }
      if (this.pointers.size === 0) this.press = null;
    };
    const cancel = (e: PointerEvent): void => {
      this.pointers.delete(e.pointerId);
      this.press = null;
      this.pinch = null;
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      const p = this.local(e);
      this.zoomAround(Math.pow(1.0015, -e.deltaY), p.x, p.y);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('wheel', wheel);
    };
  }

  private pinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a !== undefined && b !== undefined ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
