/**
 * Map of a country from real province boundaries. Provinces are coloured by status (start, opened,
 * closed) and can be tapped; with `focus` the map zooms into one province and shows its districts
 * as markers, with the company's plots and sites on them.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CountryMap } from '../assets/map/types';
import { districtPoints, provinceBox, type ProvinceStatus } from '../game/geo';

export interface MapDistrict {
  id: string;
  name: string;
  /** Plots the player owns in the district. */
  ownedPlots: number;
  /** Plots on the market in the district. */
  marketPlots: number;
  /** Active construction sites. */
  activeSites: number;
}

export interface ProvinceMapProps {
  map: CountryMap;
  /** Status of every province; missing ids count as closed. */
  status: Readonly<Record<string, ProvinceStatus>>;
  /** Accessible name of the map. */
  label: string;
  /** Display names of provinces (for labels and accessible names). */
  names: Readonly<Record<string, string>>;
  selectedProvince?: string | null;
  onSelectProvince?: (provinceId: string) => void;
  /** Zoom into this province and show its districts. */
  focus?: string | null;
  districts?: readonly MapDistrict[];
  selectedDistrict?: string | null;
  onSelectDistrict?: (districtId: string) => void;
}

/** Width in screen pixels assumed until the map has been measured (the Arsalar side column). */
const DEFAULT_WIDTH = 300;

/** The drawn width of an element in screen pixels, kept up to date as it resizes. */
function useWidth(ref: React.RefObject<Element | null>): number {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth(w);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

function onEnter(event: KeyboardEvent, action: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

export function ProvinceMap({
  map,
  status,
  label,
  names,
  selectedProvince = null,
  onSelectProvince,
  focus = null,
  districts = [],
  selectedDistrict = null,
  onSelectDistrict,
}: ProvinceMapProps) {
  const box = focus === null ? map.viewBox : provinceBox(map, focus);
  // Strokes follow the zoom so borders look the same at any scale.
  const scale = box.width / map.viewBox.width;
  const svg = useRef<SVGSVGElement>(null);
  /** Map units per screen pixel: markers and labels keep their size on screen at any zoom. */
  const px = box.width / useWidth(svg);
  const byId = new Map(districts.map((d) => [d.id, d]));
  // Busy and selected markers last, so they are drawn (and tapped) above their neighbours.
  const rank = (id: string) => {
    const d = byId.get(id);
    if (d === undefined) return 0;
    if (id === selectedDistrict) return 2;
    return d.ownedPlots > 0 || d.activeSites > 0 ? 1 : 0;
  };
  const points =
    focus === null ? [] : districtPoints(map, focus).sort((a, b) => rank(a.id) - rank(b.id));
  return (
    <svg
      ref={svg}
      className={`province-map${focus === null ? '' : ' zoomed'}`}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      role="group"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
      style={focus === null ? { aspectRatio: `${box.width} / ${box.height}` } : undefined}
    >
      <rect
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        className="map-sea"
        aria-hidden="true"
      />
      {focus === null &&
        map.insets.map(([x, y, width, height]) => (
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width={width}
            height={height}
            rx={8}
            strokeWidth={px}
            className="map-inset"
            aria-hidden="true"
          />
        ))}
      {map.outlines.map(([id, path, lx, ly]) => {
        const state = status[id] ?? 'locked';
        const selected = selectedProvince === id;
        const dimmed = focus !== null && focus !== id;
        return (
          <g
            key={id}
            className={`map-province ${state}${selected ? ' selected' : ''}${dimmed ? ' dimmed' : ''}${onSelectProvince ? ' clickable' : ''}`}
            role={onSelectProvince && !dimmed ? 'button' : undefined}
            tabIndex={onSelectProvince && !dimmed ? 0 : undefined}
            aria-label={onSelectProvince && !dimmed ? names[id] : undefined}
            aria-pressed={onSelectProvince && !dimmed ? selected : undefined}
            onClick={() => onSelectProvince?.(id)}
            onKeyDown={(event) => onEnter(event, () => onSelectProvince?.(id))}
            data-province={id}
          >
            <path d={path} strokeWidth={0.6 * scale} />
            {focus === null && state !== 'locked' && (
              <circle cx={lx} cy={ly} r={3 * px} strokeWidth={px} className="map-province-dot" />
            )}
          </g>
        );
      })}
      {points.map((p) => {
        const d = byId.get(p.id);
        if (d === undefined) return null;
        const selected = selectedDistrict === d.id;
        const busy = d.ownedPlots > 0 || d.activeSites > 0;
        const r = (busy || selected ? 6.5 : 5) * px;
        return (
          <g
            key={d.id}
            className={`map-district-dot${busy ? ' busy' : ''}${selected ? ' selected' : ''}`}
            role={onSelectDistrict ? 'button' : undefined}
            tabIndex={onSelectDistrict ? 0 : undefined}
            aria-label={d.name}
            aria-pressed={onSelectDistrict ? selected : undefined}
            onClick={() => onSelectDistrict?.(d.id)}
            onKeyDown={(event) => onEnter(event, () => onSelectDistrict?.(d.id))}
            transform={`translate(${p.x} ${p.y})`}
          >
            <circle r={r} strokeWidth={1.2 * px} />
            {d.activeSites > 0 && (
              <path
                d={`M${-r * 0.5} ${r * 0.5} V${-r * 0.6} H${r * 0.6}`}
                strokeWidth={1.2 * px}
                className="map-crane-mark"
              />
            )}
            {(selected || busy) && (
              <text y={-r - 3 * px} fontSize={13 * px} className="map-district-label">
                {d.name}
              </text>
            )}
          </g>
        );
      })}
      {focus === null &&
        map.outlines
          .filter(([id]) => selectedProvince === id || status[id] === 'start')
          .map(([id, , lx, ly]) => (
            <text
              key={`label-${id}`}
              x={lx}
              y={ly - 5 * px}
              fontSize={12 * px}
              strokeWidth={3 * px}
              className="map-province-label"
              aria-hidden="true"
            >
              {names[id]}
            </text>
          ))}
    </svg>
  );
}
