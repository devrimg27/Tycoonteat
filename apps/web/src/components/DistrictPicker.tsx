/**
 * Picks one district of the company's open provinces: shortcuts (chips) for the districts the
 * company works in, and a list of every open district, grouped by province.
 */
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { useMemo } from 'react';
import { byTurkishName, featuredDistricts, gameDistricts, openProvinces } from '../game/geo';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';

export interface DistrictPickerProps {
  value: string | null;
  onChange: (districtId: string | null) => void;
  /** Accessible name of the shortcuts. */
  label: string;
  /** Offer "Tümü" (null) as a choice. */
  allowAll?: boolean;
  /** Only districts of this province in the list. */
  provinceId?: string | null;
  className?: string;
  /** A number on a district's shortcut, e.g. the company's plots there; zero shows none. */
  counts?: Readonly<Record<string, number>>;
}

export function DistrictPicker({
  value,
  onChange,
  label,
  allowAll = false,
  provinceId = null,
  className = '',
  counts = {},
}: DistrictPickerProps) {
  const { state } = useGame();
  // Only plots, projects and opened provinces change these, not the clock.
  const featured = useMemo(
    () =>
      featuredDistricts(state, value).filter(
        (id) => provinceId === null || state.districts[id]?.provinceId === provinceId,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.plots, state.projects, state.districts, value, provinceId],
  );
  const groups = useMemo(
    () =>
      openProvinces(state)
        .filter((p) => provinceId === null || p.id === provinceId)
        .map((p) => ({ province: p, districts: gameDistricts(state, p.id).sort(byTurkishName) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.provinces, state.districts, provinceId],
  );
  return (
    <div className={`district-picker ${className}`}>
      <div className="chips city-tabs" role="radiogroup" aria-label={label}>
        {allowAll && (
          <button
            type="button"
            role="radio"
            aria-checked={value === null}
            className={`chip${value === null ? ' active' : ''}`}
            onClick={() => onChange(null)}
          >
            {tr.plots.all}
          </button>
        )}
        {featured.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === value}
            className={`chip${id === value ? ' active' : ''}`}
            style={{ '--accent': districtColor(id) } as React.CSSProperties}
            onClick={() => onChange(id)}
          >
            <span className="dot" style={{ background: districtColor(id) }} />
            {state.districts[id]?.name}
            {(counts[id] ?? 0) > 0 && (
              <span className="chip-count">{formatCount(counts[id] ?? 0)}</span>
            )}
          </button>
        ))}
      </div>
      <select
        className="district-select"
        aria-label={tr.plots.district}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      >
        {allowAll ? (
          <option value="">{tr.plots.all}</option>
        ) : (
          value === null && (
            <option value="" disabled>
              {tr.plots.otherDistricts}
            </option>
          )
        )}
        {groups.map(({ province, districts }) => (
          <optgroup key={province.id} label={province.name}>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
