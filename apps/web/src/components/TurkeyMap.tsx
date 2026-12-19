/**
 * Map of Turkey from real province boundaries. Provinces are coloured by status (start, opened,
 * closed) and can be tapped; with `focus` the map zooms into one province and shows its districts
 * as markers, with the company's plots and sites on them.
 */
import type { KeyboardEvent } from 'react';
import { PROVINCE_OUTLINES, TURKEY_VIEWBOX } from '../assets/map/turkey';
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

export interface TurkeyMapProps {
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

function onEnter(event: KeyboardEvent, action: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

export function TurkeyMap({
  status,
  label,
  names,
  selectedProvince = null,
  onSelectProvince,
  focus = null,
  districts = [],
  selectedDistrict = null,
  onSelectDistrict,
}: TurkeyMapProps) {
  const box = focus === null ? TURKEY_VIEWBOX : provinceBox(focus);
  // Marker and label sizes follow the zoom so they look the same at any scale.
  const scale = box.width / TURKEY_VIEWBOX.width;
  const byId = new Map(districts.map((d) => [d.id, d]));
  const points = focus === null ? [] : districtPoints(focus);
  return (
    <svg
      className={`turkey-map${focus === null ? '' : ' zoomed'}`}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      role="group"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
    >
      <rect
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        className="map-sea"
        aria-hidden="true"
      />
      {PROVINCE_OUTLINES.map(([id, path, lx, ly]) => {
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
              <circle cx={lx} cy={ly} r={3.2} className="map-province-dot" />
            )}
          </g>
        );
      })}
      {points.map((p) => {
        const d = byId.get(p.id);
        if (d === undefined) return null;
        const selected = selectedDistrict === d.id;
        const busy = d.ownedPlots > 0 || d.activeSites > 0;
        const r = (busy || selected ? 4.4 : 3.2) * scale;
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
            <circle r={r} strokeWidth={0.9 * scale} />
            {d.activeSites > 0 && (
              <path
                d={`M${-r * 0.5} ${r * 0.5} V${-r * 0.6} H${r * 0.6}`}
                strokeWidth={0.8 * scale}
                className="map-crane-mark"
              />
            )}
            {(selected || busy) && (
              <text y={-r - 2.2 * scale} fontSize={9 * scale} className="map-district-label">
                {d.name}
              </text>
            )}
          </g>
        );
      })}
      {focus === null &&
        PROVINCE_OUTLINES.filter(([id]) => selectedProvince === id || status[id] === 'start').map(
          ([id, , lx, ly]) => (
            <text
              key={`label-${id}`}
              x={lx}
              y={ly - 6}
              className="map-province-label"
              aria-hidden="true"
            >
              {names[id]}
            </text>
          ),
        )}
    </svg>
  );
}
