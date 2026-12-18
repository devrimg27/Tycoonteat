/**
 * Illustrated Istanbul map: the five playable districts as clickable shapes over the two shores,
 * with the player's plots as pins and a crane over every district with an active site.
 */
import type { KeyboardEvent } from 'react';
import {
  BRIDGES,
  DISTRICT_SHAPES,
  LAND_PATHS,
  MAP_CROP,
  MAP_VIEWBOX,
  METRO_PATH,
} from '../assets/placeholder/istanbul-map';

export interface MapDistrict {
  id: string;
  name: string;
  /** Plots the player owns in the district (drawn as pins). */
  ownedPlots: number;
  /** Plots on the market in the district. */
  marketPlots: number;
  /** Active construction sites (a crane is drawn when > 0). */
  activeSites: number;
}

export interface IstanbulMapProps {
  districts: readonly MapDistrict[];
  selected?: string | null;
  onSelect?: (districtId: string) => void;
  /** Accessible name of the map. */
  label: string;
  /** Short caption under each district name, e.g. "6 satılık". */
  caption?: (district: MapDistrict) => string;
}

/** Decorative wave marks on the water. */
const WAVES = [
  [40, 250],
  [150, 246],
  [260, 244],
  [470, 244],
  [560, 250],
  [330, 30],
  [338, 120],
] as const;

/** Tree dots on the shores. */
const TREES = [
  [200, 40],
  [214, 52],
  [190, 180],
  [560, 40],
  [576, 54],
  [590, 180],
  [604, 170],
  [180, 120],
] as const;

export function IstanbulMap({
  districts,
  selected = null,
  onSelect,
  label,
  caption,
}: IstanbulMapProps) {
  const select = (id: string) => onSelect?.(id);
  const onKey = (event: KeyboardEvent, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(id);
    }
  };
  return (
    <svg
      className="city-map"
      viewBox={`${MAP_CROP.x} ${MAP_CROP.y} ${MAP_CROP.width} ${MAP_CROP.height}`}
      role="group"
      aria-label={label}
    >
      <defs>
        <linearGradient id="map-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6fb6e6" />
          <stop offset="1" stopColor="#2f86c6" />
        </linearGradient>
      </defs>
      <rect width={MAP_VIEWBOX.width} height={MAP_VIEWBOX.height} fill="url(#map-water)" />
      <g className="map-waves">
        {WAVES.map(([x, y]) => (
          <path key={`${x}-${y}`} d={`M${x} ${y} q6 -5 12 0 t12 0`} />
        ))}
      </g>
      <g className="map-boat">
        <path d="M330 200 l14 0 l-3 5 l-8 0 z" fill="#fff" />
        <path d="M336 200 v-8 l6 6 z" fill="#ffc21a" />
      </g>
      {LAND_PATHS.map((d) => (
        <path key={d} d={d} className="map-land" />
      ))}
      {TREES.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={5} className="map-tree" />
      ))}
      <path d={METRO_PATH} className="map-metro" />
      {BRIDGES.map(([x1, y1, x2, y2]) => (
        <line key={`${x1}-${y1}`} x1={x1} y1={y1} x2={x2} y2={y2} className="map-bridge" />
      ))}
      {districts.map((d) => {
        const shape = DISTRICT_SHAPES[d.id];
        if (shape === undefined) return null;
        const isSelected = selected === d.id;
        return (
          <g
            key={d.id}
            className={`map-district${isSelected ? ' selected' : ''}${onSelect ? ' clickable' : ''}`}
            style={{ color: shape.color }}
            role={onSelect ? 'button' : undefined}
            tabIndex={onSelect ? 0 : undefined}
            aria-label={d.name}
            aria-pressed={onSelect ? isSelected : undefined}
            onClick={() => select(d.id)}
            onKeyDown={(event) => onKey(event, d.id)}
          >
            <path d={shape.path} className="map-district-shape" />
            {shape.pins.slice(0, Math.min(d.ownedPlots, shape.pins.length)).map(([x, y]) => (
              <g key={`${x}-${y}`} className="map-pin" transform={`translate(${x} ${y})`}>
                <path d="M0 0 c-6 -8 -8 -11 -8 -15 a8 8 0 0 1 16 0 c0 4 -2 7 -8 15z" />
                <circle cy={-15} r={3.2} fill="#fff" />
              </g>
            ))}
            {d.activeSites > 0 && (
              <g
                className="map-crane"
                transform={`translate(${shape.crane[0]} ${shape.crane[1]}) scale(0.75) translate(0 -34)`}
              >
                <path d="M0 34 V0 M-6 2 H26 M20 2 v10" />
                <rect x={16} y={12} width={8} height={5} />
              </g>
            )}
            <text x={shape.label[0]} y={shape.label[1]} className="map-label">
              {d.name}
            </text>
            {caption && (
              <text x={shape.label[0]} y={shape.label[1] + 17} className="map-caption">
                {caption(d)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
