/**
 * PixiJS renderer of the city scene. It draws what scene.ts computes (ground tiles, lots, sites,
 * buildings, cranes) from one sprite atlas, owns the camera (drag to pan, wheel / pinch / buttons
 * to zoom) and reports taps as world points. Nothing here decides game state.
 */
import { Application, Assets, Container, Sprite, type Spritesheet, type Texture } from 'pixi.js';
import type { Quality } from '@tycoon/economy';
import {
  FLOOR_H,
  TILE_H,
  depth,
  fitView,
  initialView,
  isoPoint,
  sceneBounds,
  toWorld,
  zoomAt,
  type CityLayout,
  type CityLot,
  type View,
} from './scene';

/** Atlas files (see docs/ART.md); replacing them swaps the art. */
export const ATLAS_URL = `${import.meta.env.BASE_URL}art/city/atlas.json`;

/** Wall colour multiplier per project quality. */
const QUALITY_TINT: Record<Quality, number> = {
  economy: 0xf0dcc0,
  standard: 0xffffff,
  premium: 0xdce8f4,
  luxury: 0xf5e3b0,
};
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
  private readonly objects = new Container({ isRenderGroup: true });
  private readonly sky = new Container({ isRenderGroup: true });
  private readonly select: Sprite;
  private readonly cranes = new Map<string, Crane>();
  private readonly placed = new Map<string, PlacedLot>();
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
  private readonly detach: () => void;

  private constructor(app: Application, sheet: Spritesheet, events: EngineEvents) {
    this.app = app;
    this.sheet = sheet;
    this.events = events;
    this.select = this.sprite('tile-select');
    this.select.visible = false;
    this.world.addChild(this.ground, this.marks, this.objects, this.sky);
    this.marks.addChild(this.select);
    app.stage.addChild(this.world);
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
      const sheet = await Assets.load<Spritesheet>(ATLAS_URL);
      return new CityEngine(app, sheet, events);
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
  setScene(lots: readonly CityLot[], layout: CityLayout, reset: boolean): void {
    const sameGrid =
      !reset &&
      layout.cols === this.layout.cols &&
      layout.rows === this.layout.rows &&
      lots.length === this.placed.size &&
      lots.every((l) => this.placed.get(l.plotId)?.cell === `${l.gx},${l.gy}`);
    this.lots = lots;
    this.layout = layout;
    if (sameGrid) this.updateLots(lots);
    else this.rebuild(lots, layout);
    this.fitScale = this.fitted().scale;
    if (reset) this.start();
    this.requestRender();
  }

  private updateLots(lots: readonly CityLot[]): void {
    for (const lot of lots) {
      const entry = this.placed.get(lot.plotId) as PlacedLot;
      const look = lotLook(lot);
      if (entry.look === look) continue;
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

  private rebuild(lots: readonly CityLot[], layout: CityLayout): void {
    for (const layer of [this.ground, this.objects, this.sky]) {
      for (const child of layer.removeChildren()) child.destroy({ children: true });
    }
    this.cranes.clear();
    this.placed.clear();
    const lotByCell = new Map(lots.map((l) => [`${l.gx},${l.gy}`, l]));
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
            : `tile-road-${tile.kind}`;
      const sprite = this.sprite(name, p.x, p.y);
      this.ground.addChild(sprite);
      if (tile.kind === 'lot') grounds.set(cell, sprite);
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
    items.sort((a, b) => a.d - b.d || a.x - b.x);
    for (const item of items) this.objects.addChild(item.node);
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

  /** Highlights a lot (or nothing). */
  setSelected(plotId: string | null): void {
    const lot = this.lots.find((l) => l.plotId === plotId);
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
    this.events.onView(view);
    this.requestRender();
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

  private loop(t: number): void {
    this.frame = 0;
    if (this.cranes.size > 0) {
      const step = Math.floor(t / CRANE_STEP_MS);
      if (step !== this.craneStep) {
        this.craneStep = step;
        const at = step * CRANE_STEP_MS * CRANE_SPEED;
        for (const crane of this.cranes.values()) crane.jib.scale.x = Math.cos(at + crane.phase);
        this.dirty = true;
      }
    }
    if (this.dirty) {
      this.dirty = false;
      this.app.render();
    }
    if (this.cranes.size > 0) this.schedule();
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
