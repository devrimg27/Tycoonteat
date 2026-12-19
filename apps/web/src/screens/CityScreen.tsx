import { Suspense, lazy, memo, useMemo, useState } from 'react';
import { findProvince, gameDay, type GameState } from '@tycoon/game-core';
import office from '../assets/placeholder/container-office.svg';
import { lotInfo, lotLabel, lotSignature, neighbourInfo, type LotInfo } from '../city/info';
import {
  cityLayout,
  defaultDistrict,
  districtLots,
  districtOthers,
  placeOthers,
  type CityLot,
} from '../city/scene';
import { Icon, type IconName } from '../components/Icon';
import { KIND_ICON } from '../components/InboxPanel';
import { STATUS_TEXT } from '../components/ProjectDetail';
import { messageText } from '../game/messages';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { featuredDistricts } from '../game/geo';
import { DistrictPicker } from '../components/DistrictPicker';
import { formatCount, formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';

const CityView = lazy(() => import('../city/CityView'));

interface DistrictSummary {
  id: string;
  name: string;
  plots: number;
  activeSites: number;
  buildings: number;
  units: number;
}

/** Per-district counts of the player's plots, sites, buildings and units. */
export function districtSummaries(state: GameState): DistrictSummary[] {
  const byId = new Map<string, DistrictSummary>(
    Object.values(state.districts).map((d) => [
      d.id,
      { id: d.id, name: d.name, plots: 0, activeSites: 0, buildings: 0, units: 0 },
    ]),
  );
  for (const plot of Object.values(state.plots)) {
    if (plot.owner === 'player') (byId.get(plot.districtId) as DistrictSummary).plots++;
  }
  for (const project of Object.values(state.projects)) {
    if (project.status === 'under_construction')
      (byId.get(project.districtId) as DistrictSummary).activeSites++;
  }
  for (const building of Object.values(state.buildings)) {
    (byId.get(building.districtId) as DistrictSummary).buildings++;
  }
  for (const unit of Object.values(state.units)) {
    (byId.get(unit.districtId) as DistrictSummary).units++;
  }
  return [...byId.values()];
}

/** First-steps checklist, ticked from the real game state. */
export function firstSteps(state: GameState): { label: string; done: boolean }[] {
  const plots = Object.values(state.plots);
  return [
    { label: tr.city.stepPlot, done: plots.some((p) => p.owner === 'player') },
    { label: tr.city.stepSurvey, done: plots.some((p) => p.survey !== null) },
    { label: tr.city.stepBuild, done: Object.keys(state.projects).length > 0 },
    {
      label: tr.city.stepSell,
      done: Object.values(state.units).some(
        (u) => u.status !== 'unsold' && u.status !== 'landowner',
      ),
    },
  ];
}

const DISTRICT_STATS: readonly { key: keyof DistrictSummary; icon: IconName; label: string }[] = [
  { key: 'plots', icon: 'plots', label: tr.city.plots },
  { key: 'activeSites', icon: 'crane', label: tr.city.activeSites },
  { key: 'buildings', icon: 'floors', label: tr.city.buildings },
  { key: 'units', icon: 'key', label: tr.city.units },
];

/** Card for the tapped lot or plot, over the city view. */
function LotCard({ info, onClose }: { info: LotInfo; onClose: () => void }) {
  return (
    <article className="lot-card" data-testid="lot-card" aria-label={info.title}>
      <header>
        <div>
          <h2>{info.title}</h2>
          <p className="muted small">
            {info.district}
            {info.floors > 0 && ` · ${tr.city.floors(info.floors)}`}
            {info.quality !== null && ` · ${info.quality}`}
          </p>
        </div>
        <button
          type="button"
          className="ghost icon-button"
          aria-label={tr.city.close}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <p className="lot-stage" data-testid="lot-stage">
        {info.stage}
      </p>
      {info.progressBp !== null && (
        <div className="lot-progress">
          <div
            className="meter"
            role="progressbar"
            aria-label={tr.projects.progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(info.progressBp / 100)}
          >
            <div style={{ width: `${info.progressBp / 100}%` }} />
          </div>
          <span className="small">{formatPercentBp(info.progressBp)}</span>
        </div>
      )}
      {info.units.length > 0 && (
        <ul className="lot-units">
          {info.units.map((u) => (
            <li key={u.status}>
              <strong>{formatCount(u.count)}</strong> {STATUS_TEXT[u.status]}
            </li>
          ))}
        </ul>
      )}
      <a className="button primary small" href={info.href}>
        {info.action}
      </a>
    </article>
  );
}

/** Buttons that mirror the canvas for keyboards and screen readers. */
const LotList = memo(function LotList({
  lots,
  onSelect,
}: {
  lots: readonly CityLot[];
  onSelect: (plotId: string) => void;
}) {
  return (
    <ul className="sr-only" aria-label={tr.city.lots}>
      {lots.map((lot) => (
        <li key={lot.plotId}>
          <button type="button" onClick={() => onSelect(lot.plotId)}>
            {lotLabel(lot)}
          </button>
        </li>
      ))}
    </ul>
  );
});

export function CityScreen() {
  const { state } = useGame();
  const [districtId, setDistrictId] = useState(() => defaultDistrict(state));
  const [selected, setSelected] = useState<string | null>(null);
  const fresh = districtLots(state, districtId);
  // The scene changes only when a drawing changes (a floor, a phase), not on every clock tick.
  const key = fresh.map(lotSignature).join(';');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lots = useMemo(() => fresh, [key]);
  // Rival buildings and plots for sale change only when plots change hands or come on the market.
  const others = useMemo(
    () => districtOthers(state, districtId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.plots, districtId],
  );
  const othersKey = others.map((o) => `${o.kind}:${o.plotId ?? ''}:${o.floors}`).join(';');
  const layout = useMemo(
    () => cityLayout(lots.length, others.length),
    [lots.length, others.length],
  );
  const neighbours = useMemo(
    () => placeOthers(others, layout),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [othersKey, layout],
  );
  // The card shows live progress, so it reads the lot computed this render.
  const selectedLot = fresh.find((l) => l.plotId === selected) ?? null;
  const selectedOther =
    selectedLot === null ? (neighbours.find((n) => n.plotId === selected) ?? null) : null;
  const selectedInfo =
    selectedLot !== null
      ? lotInfo(state, selectedLot)
      : selectedOther !== null
        ? neighbourInfo(state, selectedOther)
        : null;
  const districtName = state.districts[districtId]?.name ?? '';
  // Counts change with plots, projects, buildings and units, not with the clock.
  const summaries = useMemo(
    () => districtSummaries(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.districts, state.plots, state.projects, state.buildings, state.units],
  );
  const plotCounts = useMemo(
    () => Object.fromEntries(summaries.map((d) => [d.id, d.plots])),
    [summaries],
  );
  // District cards for the districts the company works in (and the one on screen).
  const shown = new Set(featuredDistricts(state, districtId));
  const steps = useMemo(
    () => firstSteps(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.plots, state.projects, state.units],
  );
  const doneCount = steps.filter((s) => s.done).length;
  const recent = state.inbox.slice(-4).reverse();
  return (
    <section className="screen" aria-labelledby="city-title">
      <div className="screen-head">
        <h1 id="city-title">{tr.city.title}</h1>
        <p className="muted">
          {tr.city.subtitle(findProvince(state.districts[districtId]?.provinceId)?.name ?? '')} ·{' '}
          {tr.top.day} {formatCount(gameDay(state) + 1)}
        </p>
      </div>
      <div className="city-top">
        <div className="card city-card">
          <DistrictPicker
            value={districtId}
            label={tr.city.districts}
            counts={plotCounts}
            onChange={(id) => {
              if (id === null) return;
              setDistrictId(id);
              setSelected(null);
            }}
          />
          <div className="city-stage">
            <Suspense fallback={<p className="city-status">{tr.city.loading}</p>}>
              <CityView
                lots={lots}
                layout={layout}
                neighbours={neighbours}
                selected={selected}
                onSelect={setSelected}
                label={tr.city.viewLabel(districtName)}
                sceneId={districtId}
              />
            </Suspense>
            {lots.length === 0 ? (
              <div className="city-empty">
                <p>{tr.city.noPlots}</p>
                <a className="button primary small" href="#/arsalar">
                  <Icon name="plots" size={14} /> {tr.city.openPlots}
                </a>
              </div>
            ) : (
              selectedInfo === null && <p className="city-hint muted small">{tr.city.hint}</p>
            )}
            {selectedInfo !== null && (
              <LotCard info={selectedInfo} onClose={() => setSelected(null)} />
            )}
          </div>
          <LotList lots={lots} onSelect={setSelected} />
        </div>
        <div className="card steps-card">
          <div className="steps-head">
            <figure className="office">
              <img src={office} alt="" width={72} height={39} />
              <figcaption>{tr.city.office}</figcaption>
            </figure>
            <div>
              <h2>{tr.city.steps}</h2>
              <div className="meter">
                <div style={{ width: `${(doneCount * 100) / steps.length}%` }} />
              </div>
            </div>
          </div>
          <ol className="steps">
            {steps.map((s) => (
              <li key={s.label} className={s.done ? 'done' : undefined}>
                <span className="check" aria-hidden="true">
                  {s.done ? '✓' : ''}
                </span>
                {s.label}
              </li>
            ))}
          </ol>
          <a className="button primary" href="#/arsalar">
            <Icon name="plots" size={16} /> {tr.city.openPlots}
          </a>
        </div>
      </div>
      <div className="card-grid districts">
        {summaries
          .filter((d) => shown.has(d.id))
          .map((d) => (
            <article
              key={d.id}
              className="card district-card"
              style={{ '--accent': districtColor(d.id) } as React.CSSProperties}
            >
              <h2>
                <span className="dot" />
                {d.name}
              </h2>
              <dl className="icon-stats">
                {DISTRICT_STATS.map((s) => (
                  <div key={s.key}>
                    <dt>
                      <Icon name={s.icon} size={13} />
                      {s.label}
                    </dt>
                    <dd>{formatCount(d[s.key] as number)}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
      </div>
      <article className="card recent-card">
        <h2>{tr.city.recent}</h2>
        <ul className="recent">
          {recent.map((m) => (
            <li key={m.id}>
              <span className="inbox-icon">
                <Icon name={KIND_ICON[m.kind]} size={15} />
              </span>
              <span className="inbox-day">
                {tr.inbox.day(Math.floor(m.atMs / state.msPerGameDay) + 1)}
              </span>
              <span className="recent-text">{messageText(state, m)}</span>
            </li>
          ))}
        </ul>
      </article>
    </section>
  );
}
