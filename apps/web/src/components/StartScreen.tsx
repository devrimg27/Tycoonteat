/**
 * The first screen of a brand-new player: the company's name and the province it starts in,
 * picked on the map of Turkey or from the list.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { DEFAULT_PROVINCE_ID, PROVINCES, findProvince } from '@tycoon/game-core';
import type { StartChoice } from '../game/GameContext';
import { formatCount } from '../game/format';
import { byTurkishName } from '../game/geo';
import { tr } from '../i18n/tr';
import { ProvinceMap } from './ProvinceMap';
import { TURKEY } from '../game/maps';

const NAMES: Record<string, string> = Object.fromEntries(PROVINCES.map((p) => [p.id, p.name]));
const SORTED = [...PROVINCES].sort(byTurkishName);

export function StartScreen({ onStart }: { onStart: (choice: StartChoice) => void }) {
  const [name, setName] = useState(tr.defaultCompanyName);
  const [provinceId, setProvinceId] = useState(DEFAULT_PROVINCE_ID);
  const [sent, setSent] = useState(false);
  const province = findProvince(provinceId);
  const status = useMemo(() => ({ [provinceId]: 'start' as const }), [provinceId]);
  const companyName = name.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (companyName === '' || sent) return;
    setSent(true);
    onStart({ companyName, provinceId });
  };
  return (
    <main className="start-screen">
      <form className="card start-card" onSubmit={submit} aria-labelledby="start-title">
        <div className="start-side">
          <h1 id="start-title">{tr.geo.startTitle}</h1>
          <p className="muted small">{tr.geo.startIntro}</p>
          <label className="field">
            <span>{tr.geo.companyName}</span>
            <input
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              autoComplete="organization"
            />
          </label>
          <label className="field">
            <span>{tr.geo.startProvince}</span>
            <select value={provinceId} onChange={(e) => setProvinceId(e.target.value)}>
              {SORTED.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {province !== null && (
            <dl className="rows start-facts" data-testid="start-province">
              <div>
                <dt>{tr.geo.population}</dt>
                <dd>{formatCount(province.population)}</dd>
              </div>
              <div>
                <dt>{tr.geo.districts}</dt>
                <dd>
                  {province.districtIds.length} · {tr.geo.sizes[province.size]}
                </dd>
              </div>
            </dl>
          )}
          <p className="muted small">{tr.geo.bigCityHint}</p>
          <button type="submit" className="primary" disabled={companyName === '' || sent}>
            {sent ? tr.geo.starting : tr.geo.startButton}
          </button>
        </div>
        <div className="start-map">
          <ProvinceMap
            map={TURKEY}
            status={status}
            names={NAMES}
            label={tr.plots.mapLabel(tr.world.countries.tr)}
            selectedProvince={provinceId}
            onSelectProvince={setProvinceId}
          />
        </div>
      </form>
    </main>
  );
}
