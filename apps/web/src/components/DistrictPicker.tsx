/**
 * Picks one district of the company's open provinces: shortcuts (chips) for the districts the
 * company works in, and a list of every open district, grouped by province.
 */
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { featuredDistricts, gameDistricts, openProvinces } from '../game/geo';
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
}

export function DistrictPicker({
  value,
  onChange,
  label,
  allowAll = false,
  provinceId = null,
  className = '',
}: DistrictPickerProps) {
  const { state } = useGame();
  const featured = featuredDistricts(state, value).filter(
    (id) => provinceId === null || state.districts[id]?.provinceId === provinceId,
  );
  const provinces = openProvinces(state).filter((p) => provinceId === null || p.id === provinceId);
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
        {provinces.map((p) => (
          <optgroup key={p.id} label={p.name}>
            {gameDistricts(state, p.id)
              .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
              .map((d) => (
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
