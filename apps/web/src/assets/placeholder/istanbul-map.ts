/**
 * Placeholder map of Istanbul: simplified, hand-drawn shapes in a 640×260 drawing. Real art
 * replaces this file by exporting the same names. Shapes are illustrative, not geographic data.
 */
export const MAP_VIEWBOX = { width: 640, height: 260 } as const;

/** The part of the drawing the map shows: the five districts with a strip of sea. */
export const MAP_CROP = { x: 14, y: 40, width: 540, height: 196 } as const;

/** European (west) and Asian (east) shores; the Bosphorus and the Marmara are the gaps. */
export const LAND_PATHS = [
  'M0 0 H322 C318 40 332 70 318 100 C306 130 326 160 316 196 C300 222 260 232 200 236 C140 242 80 232 0 240 Z',
  'M640 0 H352 C356 40 342 70 356 100 C368 130 350 160 360 196 C372 220 400 232 470 230 C540 228 600 240 640 234 Z',
] as const;

/** Bridges over the Bosphorus as [x1, y1, x2, y2]. */
export const BRIDGES = [
  [316, 84, 360, 80],
  [312, 150, 358, 146],
] as const;

/** Decorative metro line drawn across the map. */
export const METRO_PATH = 'M60 190 C140 170 220 150 300 128 M370 120 C420 140 470 150 560 140';

export interface DistrictShape {
  path: string;
  /** Label anchor. */
  label: readonly [number, number];
  /** Accent colour used for the district everywhere in the UI. */
  color: string;
  /** Where the player's plot pins are drawn (pin tips), in order. */
  pins: readonly (readonly [number, number])[];
  /** Base of the crane drawn while the district has an active site. */
  crane: readonly [number, number];
}

export const DISTRICT_SHAPES: Readonly<Record<string, DistrictShape>> = {
  esenyurt: {
    path: 'M30 112 L120 98 L156 146 L134 204 L52 214 L24 170 Z',
    label: [88, 156],
    color: '#7b5ea7',
    pins: [
      [64, 204],
      [96, 206],
      [124, 196],
      [52, 136],
      [132, 140],
      [80, 122],
    ],
    crane: [146, 176],
  },
  besiktas: {
    path: 'M244 62 L314 52 C312 84 322 108 312 132 L258 142 L236 100 Z',
    label: [278, 98],
    color: '#d9542b',
    pins: [
      [256, 136],
      [282, 138],
      [302, 128],
      [262, 74],
      [296, 70],
      [246, 112],
    ],
    crane: [248, 132],
  },
  uskudar: {
    path: 'M362 56 L430 62 L440 126 L372 146 C358 122 366 98 358 70 Z',
    label: [400, 98],
    color: '#1f6fb2',
    pins: [
      [380, 138],
      [406, 134],
      [430, 124],
      [384, 74],
      [420, 76],
      [372, 112],
    ],
    crane: [436, 108],
  },
  kadikoy: {
    path: 'M372 152 L440 132 L452 196 C430 216 400 222 372 210 C362 190 366 172 372 152 Z',
    label: [410, 172],
    color: '#e0a800',
    pins: [
      [388, 214],
      [416, 216],
      [440, 204],
      [378, 196],
      [446, 182],
      [384, 160],
    ],
    crane: [368, 224],
  },
  atasehir: {
    path: 'M436 66 L522 78 L536 156 L460 190 L446 130 Z',
    label: [488, 124],
    color: '#2e9e6b',
    pins: [
      [470, 176],
      [498, 166],
      [522, 152],
      [460, 102],
      [508, 98],
      [452, 140],
    ],
    crane: [530, 116],
  },
};

/** Fallback colour for a district without a shape. */
export const DEFAULT_DISTRICT_COLOR = '#566170';
