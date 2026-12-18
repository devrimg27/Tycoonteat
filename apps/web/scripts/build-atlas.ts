/**
 * Builds the placeholder city sprite atlas: public/art/city/atlas.png and atlas.json (PixiJS
 * spritesheet format, drawn at 2x for sharp phones). Every sprite is simple vector art defined
 * below; real art replaces the two output files (same frame names and anchors, see docs/ART.md).
 *
 * Run from apps/web: node scripts/build-atlas.ts
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Logical scale of the atlas image: 2 atlas pixels per screen pixel. */
const SCALE = 2;
/** Gap between frames in logical pixels, so neighbours never bleed into each other. */
const GAP = 2;
const ATLAS_WIDTH = 512;

// Geometry shared with src/city/scene.ts (documented in docs/ART.md).
const TILE_HW = 64;
const TILE_HH = 32;
const FOOT_HW = 48;
const FOOT_HH = 24;
const FLOOR_H = 22;

interface SpriteDef {
  name: string;
  w: number;
  h: number;
  /** Anchor point in logical pixels from the frame's top-left corner. */
  ax: number;
  ay: number;
  /** SVG drawn with the anchor at (0, 0). */
  svg: string;
}

type Pt = readonly [number, number];

const poly = (pts: readonly Pt[], fill: string, extra = ''): string =>
  `<polygon points="${pts.map(([x, y]) => `${x},${y}`).join(' ')}" fill="${fill}" ${extra}/>`;

const diamond = (hw: number, hh: number, cy = 0): Pt[] => [
  [-hw, cy],
  [0, cy - hh],
  [hw, cy],
  [0, cy + hh],
];

/** Point on the left (u: 0 at the left corner, 1 at the front corner) or right face, v up. */
function onFace(side: 'left' | 'right', u: number, v: number, hw = FOOT_HW, hh = FOOT_HH): Pt {
  return side === 'left' ? [-hw + u * hw, u * hh - v] : [u * hw, hh - u * hh - v];
}

function faceQuad(
  side: 'left' | 'right',
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  fill: string,
  hw = FOOT_HW,
  hh = FOOT_HH,
): string {
  return poly(
    [
      onFace(side, u0, v0, hw, hh),
      onFace(side, u1, v0, hw, hh),
      onFace(side, u1, v1, hw, hh),
      onFace(side, u0, v1, hw, hh),
    ],
    fill,
  );
}

/** A box standing on the diamond (hw, hh) centred at (0, base), `h` pixels high. */
function box(
  hw: number,
  hh: number,
  h: number,
  colors: { left: string; right: string; top: string },
  base = 0,
): string {
  const b = base;
  return [
    poly(
      [
        [-hw, b],
        [0, b + hh],
        [0, b + hh - h],
        [-hw, b - h],
      ],
      colors.left,
    ),
    poly(
      [
        [0, b + hh],
        [hw, b],
        [hw, b - h],
        [0, b + hh - h],
      ],
      colors.right,
    ),
    poly(diamond(hw, hh, b - h), colors.top),
  ].join('');
}

const WALL = { left: '#f6f3ec', right: '#d9d3c7', top: '#ebe6dc' };
const GLASS = '#34506e';
const GLASS_LIT = '#5f86ad';

function tile(fill: string, edge: string, inner = ''): string {
  return poly(diamond(TILE_HW, TILE_HH), fill, `stroke="${edge}" stroke-width="1"`) + inner;
}

function dashes(from: Pt, to: Pt, color: string, width = 2): string {
  return `<line x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}" stroke="${color}" stroke-width="${width}" stroke-dasharray="7 6"/>`;
}

function line(from: Pt, to: Pt, color: string, width = 1): string {
  return `<line x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
}

const tileSprite = (name: string, svg: string): SpriteDef => ({
  name,
  w: TILE_HW * 2,
  h: TILE_HH * 2,
  ax: TILE_HW,
  ay: TILE_HH,
  svg,
});

const grassDots = [
  [-30, -4],
  [14, -14],
  [26, 8],
  [-8, 14],
  [-40, 4],
  [36, -2],
]
  .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="5" ry="2" fill="#9acb70"/>`)
  .join('');

const ASPHALT = '#5d6472';
const CURB = '#c3c6cc';
const ROAD_LINE = '#f4efe0';

function roadTile(axis: 'x' | 'y' | 'cross'): string {
  // The gx axis runs towards the bottom right, the gy axis towards the bottom left.
  const base = tile(ASPHALT, '#4d5361');
  if (axis === 'cross') {
    return base + `<ellipse cx="0" cy="0" rx="7" ry="3.5" fill="#4b515d" stroke="#717887"/>`;
  }
  const along: [Pt, Pt] =
    axis === 'x'
      ? [
          [-TILE_HW / 2, -TILE_HH / 2],
          [TILE_HW / 2, TILE_HH / 2],
        ]
      : [
          [TILE_HW / 2, -TILE_HH / 2],
          [-TILE_HW / 2, TILE_HH / 2],
        ];
  const curbs: [Pt, Pt][] =
    axis === 'x'
      ? [
          [
            [0, -TILE_HH],
            [TILE_HW, 0],
          ],
          [
            [-TILE_HW, 0],
            [0, TILE_HH],
          ],
        ]
      : [
          [
            [-TILE_HW, 0],
            [0, -TILE_HH],
          ],
          [
            [0, TILE_HH],
            [TILE_HW, 0],
          ],
        ];
  return (
    base +
    curbs.map(([a, b]) => line(a, b, CURB, 4)).join('') +
    dashes(along[0], along[1], ROAD_LINE)
  );
}

function fencePosts(): string {
  const inset = diamond(TILE_HW - 10, TILE_HH - 5);
  const posts = inset
    .map(([x, y]) => `<rect x="${x - 1.5}" y="${y - 7}" width="3" height="8" fill="#7a5a3a"/>`)
    .join('');
  return poly(inset, 'none', 'stroke="#8a6a46" stroke-width="1.5" stroke-dasharray="4 3"') + posts;
}

function windowsRow(v0: number, v1: number): string {
  return (['left', 'right'] as const)
    .map((side) =>
      (
        [
          [0.1, 0.36],
          [0.64, 0.9],
        ] as const
      )
        .map(
          ([u0, u1]) =>
            faceQuad(side, u0, u1, v0, v1, GLASS) +
            faceQuad(side, u0, u0 + 0.08, v0 + 2, v1 - 1, GLASS_LIT),
        )
        .join(''),
    )
    .join('');
}

const floorBox = (h = FLOOR_H): string => box(FOOT_HW, FOOT_HH, h, WALL);

function frameFloor(): string {
  const conc = { left: '#c3c6cb', right: '#a4a8af', top: '#d3d6da' };
  const col = (x: number, y: number): string =>
    `<rect x="${x - 2}" y="${y - FLOOR_H}" width="4" height="${FLOOR_H}" fill="#9097a0"/>`;
  const slab = box(FOOT_HW, FOOT_HH, 4, conc, -FLOOR_H + 4);
  const back = col(0, -FOOT_HH);
  const front = [col(-FOOT_HW + 2, 0), col(0, FOOT_HH - 1), col(FOOT_HW - 2, 0)].join('');
  const mid = [col(-FOOT_HW / 2, FOOT_HH / 2), col(FOOT_HW / 2, FOOT_HH / 2)].join('');
  const rebar = [-24, 0, 24]
    .map((x) =>
      line(
        [x, -FLOOR_H - 4 - Math.abs(x) / 4],
        [x, -FLOOR_H - 12 - Math.abs(x) / 4],
        '#8b5a3c',
        1.5,
      ),
    )
    .join('');
  return back + front + mid + slab + rebar;
}

function crate(x: number, y: number, color: string): string {
  return `<g transform="translate(${x} ${y})">${box(7, 3.5, 7, { left: color, right: '#9b7a50', top: '#e3c79a' })}</g>`;
}

const sprites: SpriteDef[] = [
  tileSprite('tile-grass', tile('#88bc5e', '#78a851', grassDots)),
  tileSprite('tile-road-x', roadTile('x')),
  tileSprite('tile-road-y', roadTile('y')),
  tileSprite('tile-road-cross', roadTile('cross')),
  tileSprite(
    'lot-empty',
    tile(
      '#cfab7c',
      '#b48f61',
      `<ellipse cx="-14" cy="4" rx="12" ry="4" fill="#bf9a69"/><ellipse cx="18" cy="-6" rx="9" ry="3" fill="#bf9a69"/>${fencePosts()}`,
    ),
  ),
  tileSprite(
    'lot-site',
    tile(
      '#b98d5c',
      '#9e7647',
      `${line([-40, 6], [30, -14], '#a57b4c', 3)}${line([-30, 12], [40, -8], '#a57b4c', 3)}${crate(-40, 2, '#c49a64')}${crate(-30, 8, '#c49a64')}`,
    ),
  ),
  tileSprite(
    'lot-plaza',
    tile(
      '#88bc5e',
      '#78a851',
      poly(diamond(TILE_HW - 8, TILE_HH - 4), '#d9d6cf') +
        poly(diamond(FOOT_HW + 4, FOOT_HH + 2), '#c9c5bc') +
        (
          [
            [-50, 0],
            [50, 0],
            [0, 26],
          ] as const
        )
          .map(([x, y]) => `<circle cx="${x}" cy="${y - 3}" r="4" fill="#5e9a43"/>`)
          .join(''),
    ),
  ),
  {
    name: 'site-foundation',
    w: 104,
    h: 66,
    ax: 52,
    ay: 30,
    svg:
      box(50, 25, 6, { left: '#c7c9cc', right: '#a9adb3', top: '#d9dbde' }) +
      [-30, -15, 0, 15, 30]
        .flatMap((x) => [-8, 8].map((dy) => [x, dy - Math.abs(x) / 2 + 2] as const))
        .map(([x, y]) => line([x, y - 6], [x, y - 20], '#8b5a3c', 1.5))
        .join(''),
  },
  {
    name: 'building-ground',
    w: FOOT_HW * 2,
    h: FLOOR_H + FOOT_HH * 2 + 2,
    ax: FOOT_HW,
    ay: FLOOR_H + FOOT_HH + 1,
    svg:
      floorBox() +
      faceQuad('left', 0.08, 0.56, 2, 16, GLASS) +
      faceQuad('left', 0.08, 0.16, 4, 15, GLASS_LIT) +
      faceQuad('left', 0.66, 0.86, 0, 15, '#6b4b33') +
      faceQuad('right', 0.1, 0.9, 2, 16, GLASS) +
      faceQuad('right', 0.1, 0.18, 4, 15, GLASS_LIT) +
      faceQuad('left', 0, 1, 17, 19, '#c4553a') +
      faceQuad('right', 0, 1, 17, 19, '#a8442d'),
  },
  {
    name: 'building-floor',
    w: FOOT_HW * 2,
    h: FLOOR_H + FOOT_HH * 2 + 2,
    ax: FOOT_HW,
    ay: FLOOR_H + FOOT_HH + 1,
    svg: floorBox() + windowsRow(6, 17),
  },
  {
    name: 'building-roof',
    w: FOOT_HW * 2,
    h: FOOT_HH * 2 + 18,
    ax: FOOT_HW,
    ay: FOOT_HH + 16,
    svg:
      poly(diamond(FOOT_HW, FOOT_HH), '#cfc9bd') +
      poly(diamond(FOOT_HW - 5, FOOT_HH - 2.5), '#e2ddd2') +
      `<g transform="translate(12 -4)">${box(9, 4.5, 10, { left: '#8d949c', right: '#727980', top: '#a7adb4' })}</g>` +
      `<g transform="translate(-16 2)">${box(6, 3, 5, { left: '#c9ccd0', right: '#aeb2b8', top: '#dfe1e4' })}</g>`,
  },
  {
    name: 'frame-floor',
    w: FOOT_HW * 2,
    h: FLOOR_H + FOOT_HH * 2 + 16,
    ax: FOOT_HW,
    ay: FLOOR_H + FOOT_HH + 15,
    svg: frameFloor(),
  },
  {
    name: 'crane-mast',
    w: 22,
    h: 222,
    ax: 11,
    ay: 220,
    svg:
      `<rect x="-5" y="-196" width="10" height="196" fill="none" stroke="#e0a400" stroke-width="2"/>` +
      Array.from({ length: 14 }, (_, i) =>
        line([-5, -i * 14], [5, -(i + 1) * 14], '#e0a400', 1.5),
      ).join('') +
      `<rect x="-8" y="-206" width="16" height="10" fill="#f2b705"/><rect x="-6" y="-204" width="6" height="5" fill="${GLASS_LIT}"/>` +
      poly(
        [
          [-4, -206],
          [0, -218],
          [4, -206],
        ],
        '#e0a400',
      ) +
      `<rect x="-9" y="-3" width="18" height="5" fill="#8d949c"/>`,
  },
  {
    name: 'crane-jib',
    w: 160,
    h: 56,
    ax: 44,
    ay: 8,
    svg:
      `<rect x="0" y="-3" width="112" height="6" fill="none" stroke="#f2b705" stroke-width="2"/>` +
      Array.from({ length: 8 }, (_, i) =>
        line([i * 14, 3], [i * 14 + 14, -3], '#e0a400', 1.2),
      ).join('') +
      `<rect x="-40" y="-2" width="40" height="5" fill="#e0a400"/><rect x="-40" y="2" width="14" height="10" fill="#8d949c"/>` +
      line([0, -8], [100, -2], '#7a7f86', 1) +
      line([0, -8], [-38, -1], '#7a7f86', 1) +
      `<rect x="78" y="3" width="8" height="4" fill="#5b6066"/>` +
      line([82, 7], [82, 40], '#3d4248', 1) +
      `<path d="M79 40 h6 v3 q-3 5 -6 0z" fill="#c4553a"/>`,
  },
  {
    name: 'tree',
    w: 30,
    h: 42,
    ax: 15,
    ay: 38,
    svg:
      `<ellipse cx="0" cy="0" rx="11" ry="4" fill="rgba(40,60,30,0.25)"/>` +
      `<rect x="-2" y="-12" width="4" height="12" fill="#7a5235"/>` +
      `<circle cx="0" cy="-22" r="12" fill="#4f8f3a"/><circle cx="-4" cy="-26" r="6" fill="#67a84c"/>`,
  },
  tileSprite(
    'tile-select',
    poly(
      diamond(TILE_HW - 3, TILE_HH - 1.5),
      'rgba(255,210,63,0.18)',
      'stroke="#ffd23f" stroke-width="4"',
    ),
  ),
];

/** Shelf packing in logical pixels. */
function pack(defs: SpriteDef[]): {
  placed: (SpriteDef & { x: number; y: number })[];
  height: number;
} {
  let x = GAP;
  let y = GAP;
  let rowH = 0;
  const placed = defs.map((d) => {
    if (x + d.w + GAP > ATLAS_WIDTH) {
      x = GAP;
      y += rowH + GAP;
      rowH = 0;
    }
    const at = { ...d, x, y };
    x += d.w + GAP;
    rowH = Math.max(rowH, d.h);
    return at;
  });
  return { placed, height: y + rowH + GAP };
}

async function main(): Promise<void> {
  const { placed, height } = pack([...sprites].sort((a, b) => b.h - a.h));
  const body = placed
    .map(
      (s) =>
        `<svg x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" viewBox="${-s.ax} ${-s.ay} ${s.w} ${s.h}" overflow="hidden">${s.svg}</svg>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ATLAS_WIDTH * SCALE}" height="${height * SCALE}" viewBox="0 0 ${ATLAS_WIDTH} ${height}">${body}</svg>`;
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'art', 'city');
  mkdirSync(out, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: ATLAS_WIDTH * SCALE, height: height * SCALE },
  });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page
    .locator('svg')
    .first()
    .screenshot({ path: join(out, 'atlas.png'), omitBackground: true });
  await browser.close();

  const frames = Object.fromEntries(
    placed.map((s) => [
      s.name,
      {
        frame: { x: s.x * SCALE, y: s.y * SCALE, w: s.w * SCALE, h: s.h * SCALE },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: s.w * SCALE, h: s.h * SCALE },
        sourceSize: { w: s.w * SCALE, h: s.h * SCALE },
        anchor: { x: s.ax / s.w, y: s.ay / s.h },
      },
    ]),
  );
  const json = {
    frames,
    meta: {
      app: 'scripts/build-atlas.ts',
      image: 'atlas.png',
      format: 'RGBA8888',
      size: { w: ATLAS_WIDTH * SCALE, h: height * SCALE },
      scale: String(SCALE),
    },
  };
  writeFileSync(join(out, 'atlas.json'), `${JSON.stringify(json, null, 2)}\n`);
  console.log(`atlas: ${placed.length} frames, ${ATLAS_WIDTH * SCALE}x${height * SCALE}`);
}

await main();
