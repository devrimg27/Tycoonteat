import { keepTags } from '../src/city/CityLabels';
import { describe, expect, it } from 'vitest';
import {
  advance,
  buyPlot,
  newGame,
  startProject,
  type GameState,
  type Plot,
} from '@tycoon/game-core';
import {
  FLOOR_H,
  MAX_DRAWN_FLOORS,
  SLAB_H,
  TILE_H,
  TILE_W,
  HOUSE_H,
  NEIGHBOUR_VARIANTS,
  ROOF_H,
  cellAt,
  cellNoise,
  cityLayout,
  districtOthers,
  fillerAt,
  neighbourHeight,
  placeOthers,
  plotNeighbourAt,
  rivalFloors,
  defaultDistrict,
  depth,
  districtLots,
  drawnFloors,
  fitView,
  hasTree,
  hitsLot,
  initialView,
  MIN_START_SCALE,
  START_LIFT,
  isoPoint,
  lotAt,
  lotHeight,
  lotLook,
  phaseProgressBp,
  sceneBounds,
  toScreen,
  toWorld,
  zoomAt,
  type CityLot,
  type Neighbour,
} from '../src/city/scene';
import { EMPTY_MIX, defaultDesign } from '../src/game/projects';

/** A company owning two plots in one district: one empty, one with a project whose events are cleared. */
function company(): { s: GameState; site: Plot; empty: Plot } {
  let s = { ...newGame({ seed: 5, companyName: 'Şehir A.Ş.' }), cash: 10n ** 14n };
  const district = 'istanbul-uskudar';
  const [a, b] = Object.values(s.plots).filter((p) => p.districtId === district);
  s = buyPlot(s, a!.id);
  s = buyPlot(s, b!.id);
  s = startProject(s, {
    ...defaultDesign(s, s.plots[a!.id]!),
    mix: { ...EMPTY_MIX, '2+1': 8 },
  });
  const project = Object.values(s.projects)[0]!;
  s = { ...s, projects: { [project.id]: { ...project, siteEvents: [] } } };
  return { s, site: s.plots[a!.id]!, empty: s.plots[b!.id]! };
}

/** The state when the site has done `bp` of its planned work. */
function at(s: GameState, bp: number): GameState {
  const project = Object.values(s.projects)[0]!;
  const ms = Math.floor((project.durationDays * s.msPerGameDay * bp) / 10_000);
  return { ...s, nowMs: project.startedAtMs + ms };
}

describe('lot looks', () => {
  it('an owned plot without a project is an empty lot', () => {
    const { s, empty } = company();
    expect(lotLook(s, empty)).toEqual({
      stage: 'empty',
      crane: false,
      floors: 0,
      cladFloors: 0,
      frameFloors: 0,
      progressBp: 0,
      phase: null,
    });
  });

  it('a site goes foundation → frame → walls → finished, with a crane until completion', () => {
    const { s, site } = company();
    const floors = drawnFloors(Object.values(s.projects)[0]!, site);
    expect(floors).toBeGreaterThan(1);
    expect(lotLook(at(s, 1_000), site)).toMatchObject({
      stage: 'foundation',
      crane: true,
      phase: 'foundation',
      cladFloors: 0,
      frameFloors: 0,
    });
    expect(lotLook(at(s, 2_000), site)).toMatchObject({ stage: 'frame', frameFloors: 1 });
    expect(lotLook(at(s, 6_000), site)).toMatchObject({
      stage: 'frame',
      phase: 'finishing',
      cladFloors: 0,
      frameFloors: floors,
    });
    const half = lotLook(at(s, 7_500), site);
    expect(half.cladFloors + half.frameFloors).toBe(floors);
    expect(half.cladFloors).toBe(Math.floor(floors / 2));
    expect(lotLook(at(s, 9_500), site)).toMatchObject({
      stage: 'finished',
      crane: true,
      phase: 'landscaping',
      cladFloors: floors,
    });
    // Past the planned end but not yet completed by advance: still on site.
    expect(lotLook(at(s, 12_000), site)).toMatchObject({ stage: 'finished', crane: true });
    const project = Object.values(s.projects)[0]!;
    const done = advance(s, project.finishAtMs - s.nowMs + 1);
    expect(lotLook(done, done.plots[site.id]!)).toEqual({
      stage: 'finished',
      crane: false,
      floors,
      cladFloors: floors,
      frameFloors: 0,
      progressBp: 10_000,
      phase: null,
    });
  });

  it('floors come from the gross area over 40 % of the plot, capped by zoning and the drawing', () => {
    const { s, site } = company();
    const project = Object.values(s.projects)[0]!;
    const plot = (areaM2: number, floorLimit: number): Plot => ({
      ...site,
      spec: { ...site.spec, areaM2, floorLimit },
    });
    expect(drawnFloors({ ...project, grossM2: 1_000 }, plot(1_000, 30))).toBe(3);
    expect(drawnFloors({ ...project, grossM2: 1 }, plot(1_000, 30))).toBe(1);
    expect(drawnFloors({ ...project, grossM2: 100_000 }, plot(1_000, 30))).toBe(MAX_DRAWN_FLOORS);
    expect(drawnFloors({ ...project, grossM2: 100_000 }, plot(1_000, 5))).toBe(5);
    expect(drawnFloors({ ...project, grossM2: 10 }, plot(1, 5))).toBe(5);
  });

  it('phase progress is clamped to the phase', () => {
    expect(phaseProgressBp('structure', 2_000)).toBe(0);
    expect(phaseProgressBp('structure', 4_000)).toBe(5_000);
    expect(phaseProgressBp('structure', 9_000)).toBe(10_000);
    expect(phaseProgressBp('finishing', 1_000)).toBe(0);
  });
});

describe('district lots and layout', () => {
  it('places the player plots of a district in purchase order on the street grid', () => {
    const { s, site, empty } = company();
    const lots = districtLots(s, site.districtId);
    expect(lots.map((l) => l.plotId)).toEqual([site.id, empty.id]);
    expect(lots[0]).toMatchObject({
      projectId: Object.keys(s.projects)[0],
      buildingId: null,
      quality: 'standard',
      crane: true,
    });
    expect(lots[1]).toMatchObject({ stage: 'empty', projectId: null });
    expect(lots[0]!.number).toBeGreaterThan(0);
    expect(districtLots(s, 'nowhere')).toEqual([]);
    // Plots bought at the same moment fall back to their numbers.
    const same = {
      ...s,
      plots: {
        ...s.plots,
        [empty.id]: { ...empty, purchasedAtMs: null },
        [site.id]: { ...site, purchasedAtMs: null },
      },
    };
    expect(districtLots(same, site.districtId).map((l) => l.number)).toEqual(
      [site, empty].map((p) => Number(p.id.slice(1))).sort((x, y) => x - y),
    );
  });

  it('the default district is the one with the most plots', () => {
    const { s, site } = company();
    expect(defaultDistrict(s)).toBe(site.districtId);
    const fresh = newGame({ seed: 1, companyName: 'Boş' });
    // A new company looks at its starter plots' district (the most market plots).
    expect(defaultDistrict(fresh)).toBe('istanbul-esenyurt');
  });

  it('builds at least a 4×4 block grid with roads, lots from the centre out and a city around', () => {
    const empty = cityLayout(0);
    expect(empty.cols).toBe(13);
    expect(empty.rows).toBe(13);
    expect(empty.cells).toEqual([]);
    expect(empty.plotCells).toEqual([]);
    expect(empty.ground).toHaveLength(169);
    const one = cityLayout(1, 3);
    // The first lot sits in a middle block, the other plots of the district right after it.
    expect(one.cells[0]).toEqual({ gx: 4, gy: 4 });
    expect(one.plotCells).toEqual([
      { gx: 5, gy: 4 },
      { gx: 4, gy: 5 },
      { gx: 5, gy: 5 },
    ]);
    const kinds = new Map(one.ground.map((t) => [`${t.gx},${t.gy}`, t]));
    expect(kinds.get('0,0')!.kind).toBe('cross');
    expect(kinds.get('1,0')!.kind).toBe('x');
    expect(kinds.get('0,1')!.kind).toBe('y');
    expect(kinds.get('4,4')!.kind).toBe('lot');
    expect(kinds.get('5,5')!.kind).toBe('yard');
    for (const t of one.ground) {
      if (t.tree) expect(t.kind).toBe('grass');
      if (t.kind === 'grass') expect(t.tree).toBe(hasTree(t.gx, t.gy));
    }
    // The city fills every other cell: parks, car parks and its own buildings on yards.
    const fillerCells = new Set(one.filler.map((f) => `${f.gx},${f.gy}`));
    for (const t of one.ground) {
      const cell = `${t.gx},${t.gy}`;
      if (t.kind === 'yard') {
        expect(fillerCells.has(cell) || one.plotCells.some((c) => `${c.gx},${c.gy}` === cell)).toBe(
          true,
        );
      }
    }
    for (const kind of ['grass', 'parking', 'yard'] as const) {
      expect(one.ground.some((t) => t.kind === kind)).toBe(true);
    }
    expect(new Set(one.filler.map((f) => f.kind))).toEqual(new Set(['house', 'shop', 'apartment']));
    for (const f of one.filler) {
      expect(f.plotId).toBeNull();
      expect(f.variant).toBeGreaterThanOrEqual(0);
      expect(f.variant).toBeLessThan(NEIGHBOUR_VARIANTS);
      expect(f.floors).toBeGreaterThan(0);
    }
    // The same cell is always filled the same way.
    expect(cityLayout(1, 3).filler).toEqual(one.filler);
    const many = cityLayout(200, 24);
    expect(many.cols).toBe(8 * 3 + 1);
    expect(many.rows).toBe(7 * 3 + 1);
    expect(new Set([...many.cells, ...many.plotCells].map((c) => `${c.gx},${c.gy}`)).size).toBe(
      224,
    );
    for (const c of many.cells) {
      expect(c.gx % 3).not.toBe(0);
      expect(c.gy % 3).not.toBe(0);
    }
  });

  it('places the district plots that are not the player’s: rivals first, then plots for sale', () => {
    const { s, site } = company();
    const district = site.districtId;
    const plots = Object.values(s.plots).filter(
      (p) => p.districtId === district && p.owner === 'market',
    );
    const [r1, r2, r3] = plots;
    const rivals = {
      ...s,
      plots: {
        ...s.plots,
        [r1!.id]: { ...r1!, owner: 'rival' as const, rival: { rivalId: 'npc-lodos', atMs: 0 } },
        [r2!.id]: { ...r2!, owner: 'rival' as const, rival: { rivalId: 'npc-sedir', atMs: 0 } },
        [r3!.id]: { ...r3!, owner: 'rival' as const, rival: { rivalId: 'npc-lodos', atMs: 0 } },
      },
    };
    const others = districtOthers(rivals, district);
    expect(others.slice(0, 3).map((o) => o.kind)).toEqual(['rival', 'rival', 'rival']);
    // One colour per rival holding.
    expect(others.slice(0, 3).map((o) => o.variant)).toEqual([0, 1, 0]);
    expect(others[0]!.rivalId).toBe('npc-lodos');
    expect(others[0]!.floors).toBe(rivalFloors(r1!));
    expect(others.slice(3).every((o) => o.kind === 'forSale' && o.floors === 0)).toBe(true);
    expect(others).toHaveLength(plots.length);
    // A rival plot without a buyer record still draws.
    const unknown = {
      ...rivals,
      plots: { ...rivals.plots, [r1!.id]: { ...rivals.plots[r1!.id]!, rival: null } },
    };
    expect(districtOthers(unknown, district)[0]!.rivalId).toBeNull();
    const layout = cityLayout(2, others.length);
    const placed = placeOthers(others, layout);
    expect(placed.map((n) => ({ gx: n.gx, gy: n.gy }))).toEqual(layout.plotCells);
    expect(rivalFloors({ id: 'p1', spec: { ...r1!.spec, floorLimit: 30 } })).toBe(6);
    expect(rivalFloors({ id: 'p7', spec: { ...r1!.spec, floorLimit: 4 } })).toBe(4);
    expect(rivalFloors({ id: 'p7', spec: { ...r1!.spec, floorLimit: 1 } })).toBe(3);
  });

  it('gives every neighbour a height and hits only plots', () => {
    const at = (kind: Neighbour['kind'], floors: number, plotId: string | null): Neighbour => ({
      gx: 2,
      gy: 2,
      kind,
      floors,
      variant: 0,
      plotId,
      rivalId: null,
    });
    expect(neighbourHeight(at('forSale', 0, 'p1'))).toBe(0);
    expect(neighbourHeight(at('house', 2, null))).toBe(HOUSE_H);
    expect(neighbourHeight(at('shop', 2, null))).toBe(2 * FLOOR_H);
    expect(neighbourHeight(at('apartment', 5, null))).toBe(5 * FLOOR_H + ROOF_H);
    expect(neighbourHeight(at('rival', 5, 'p2'))).toBe(5 * FLOOR_H + ROOF_H);
    const c = isoPoint(2, 2);
    const tower = at('rival', 8, 'p2');
    const city = at('apartment', 8, null);
    expect(plotNeighbourAt([city, tower], c.x, c.y - 100)).toBe(tower);
    expect(plotNeighbourAt([city], c.x, c.y)).toBeNull();
    // The front plot wins over one behind it.
    const front = { ...at('forSale', 0, 'p3'), gx: 3, gy: 3 };
    const p = isoPoint(3, 3);
    expect(plotNeighbourAt([tower, front], p.x, p.y)).toBe(front);
    expect(plotNeighbourAt([front, tower], p.x, p.y)).toBe(front);
    expect(plotNeighbourAt([tower], c.x + 500, c.y)).toBeNull();
  });

  it('spreads cell noise over [0, 1) and fills edges lower', () => {
    const values = Array.from({ length: 400 }, (_, i) => cellNoise(i % 20, Math.floor(i / 20), 2));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.9);
    for (let gy = 0; gy < 13; gy++) {
      for (let gx = 0; gx < 13; gx++) {
        const f = fillerAt(gx, gy, 13, 13);
        if (typeof f === 'string' || f.kind !== 'apartment') continue;
        const edge = Math.min(gx, gy, 12 - gx, 12 - gy) <= 1;
        expect(f.floors).toBeLessThanOrEqual(edge ? 5 : 9);
      }
    }
  });
});

describe('projection, camera and hit-testing', () => {
  it('projects grid cells to the isometric diamond and back', () => {
    expect(isoPoint(0, 0)).toEqual({ x: 0, y: 0 });
    expect(isoPoint(1, 0)).toEqual({ x: TILE_W / 2, y: TILE_H / 2 });
    expect(isoPoint(0, 1)).toEqual({ x: -TILE_W / 2, y: TILE_H / 2 });
    for (const [gx, gy] of [
      [3, 7],
      [10, 2],
      [0, 0],
    ] as const) {
      const p = isoPoint(gx, gy);
      expect(cellAt(p.x + 10, p.y - 5)).toEqual({ gx, gy });
    }
    expect(depth(2, 3)).toBe(5);
  });

  it('fits the ground into the viewport and converts between screen and world', () => {
    const layout = cityLayout(4);
    const b = sceneBounds(layout);
    expect(b.minX).toBe(-(layout.rows - 1) * (TILE_W / 2) - TILE_W / 2);
    expect(b.maxY).toBe((layout.cols + layout.rows - 2) * (TILE_H / 2) + TILE_H / 2);
    const view = fitView(b, 800, 400);
    const tl = toScreen(view, b.minX, b.minY);
    const br = toScreen(view, b.maxX, b.maxY);
    expect(tl.x).toBeGreaterThanOrEqual(11.99);
    expect(tl.y).toBeGreaterThanOrEqual(11.99);
    expect(br.x).toBeLessThanOrEqual(788.01);
    expect(br.y).toBeLessThanOrEqual(388.01);
    expect(Math.abs((tl.x + br.x) / 2 - 400)).toBeLessThan(0.01);
    const w = toWorld(view, 123, 45);
    const back = toScreen(view, w.x, w.y);
    expect(back.x).toBeCloseTo(123);
    expect(back.y).toBeCloseTo(45);
  });

  it('starts at the fitted view when it is readable, otherwise zoomed in on the lots', () => {
    const small = cityLayout(1);
    // A huge viewport fits the whole grid at a readable zoom.
    expect(initialView(small, [], 4_000, 3_000)).toEqual(fitView(sceneBounds(small), 4_000, 3_000));
    const big = cityLayout(200);
    const lots = [
      { gx: 1, gy: 1 },
      { gx: 3, gy: 5 },
    ];
    const view = initialView(big, lots, 800, 400);
    expect(view.scale).toBe(MIN_START_SCALE);
    const centre = isoPoint(2, 3);
    const onScreen = toScreen(view, centre.x, centre.y);
    expect(onScreen.x).toBeCloseTo(400);
    expect(onScreen.y).toBeCloseTo(200 + START_LIFT * MIN_START_SCALE);
    const none = initialView(big, [], 800, 400);
    const mid = isoPoint((big.cols - 1) / 2, (big.rows - 1) / 2);
    expect(toScreen(none, mid.x, mid.y).x).toBeCloseTo(400);
  });

  it('zooms around a point and clamps the scale', () => {
    const view = { scale: 1, x: 0, y: 0 };
    const zoomed = zoomAt(view, 2, 100, 50, 0.1, 3);
    expect(zoomed.scale).toBe(2);
    expect(toWorld(zoomed, 100, 50)).toEqual(toWorld(view, 100, 50));
    expect(zoomAt(view, 10, 0, 0, 0.1, 3).scale).toBe(3);
    expect(zoomAt(view, 0.01, 0, 0, 0.1, 3).scale).toBe(0.1);
  });

  it('hits the ground diamond and the building body, preferring the front lot', () => {
    const lot = (gx: number, gy: number, stage: CityLot['stage'], floors: number): CityLot => ({
      plotId: `p${gx}${gy}`,
      number: 1,
      gx,
      gy,
      stage,
      crane: false,
      floors,
      cladFloors: stage === 'finished' ? floors : 0,
      frameFloors: stage === 'frame' ? floors : 0,
      projectId: null,
      buildingId: null,
      quality: null,
      progressBp: 0,
      phase: null,
      earning: false,
    });
    const back = lot(1, 1, 'finished', 10);
    const front = lot(2, 2, 'empty', 0);
    expect(lotHeight(back)).toBe(10 * FLOOR_H);
    expect(lotHeight(lot(0, 0, 'frame', 3))).toBe(3 * FLOOR_H);
    expect(lotHeight(lot(0, 0, 'foundation', 3))).toBe(SLAB_H);
    expect(lotHeight(front)).toBe(0);
    const c = isoPoint(1, 1);
    expect(hitsLot(back, c.x, c.y)).toBe(true);
    // High up on the tower, well above its tile.
    expect(hitsLot(back, c.x, c.y - 150)).toBe(true);
    expect(hitsLot(back, c.x, c.y - 300)).toBe(false);
    expect(hitsLot(back, c.x + 60, c.y - 100)).toBe(false);
    const f = isoPoint(2, 2);
    expect(hitsLot(front, f.x, f.y - 40)).toBe(false);
    expect(lotAt([back, front], f.x, f.y)).toBe(front);
    expect(lotAt([front, back], f.x, f.y)).toBe(front);
    expect(lotAt([back, front], c.x, c.y - 150)).toBe(back);
    expect(lotAt([back, front], 5_000, 5_000)).toBeNull();
    // A tower in front hides the lot behind it.
    const tower = lot(2, 2, 'finished', 10);
    expect(lotAt([back, tower], f.x, f.y - 80)).toBe(tower);
  });
});

describe('keepTags', () => {
  const tag = (x: number, y: number, priority = 0) => ({ x, y, w: 40, h: 20, priority });

  it('keeps tags that do not touch and drops the later of two that cover each other', () => {
    expect(keepTags([tag(0, 0), tag(100, 0), tag(10, 5)])).toEqual([true, true, false]);
  });

  it('lets the more important tag win whatever the order', () => {
    expect(keepTags([tag(0, 0), tag(10, 5, 3)])).toEqual([false, true]);
  });

  it('keeps tags stacked with room between them, and nothing from nothing', () => {
    expect(keepTags([tag(0, 0), tag(0, 30)])).toEqual([true, true]);
    expect(keepTags([])).toEqual([]);
  });
});
