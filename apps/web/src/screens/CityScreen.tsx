import { gameDay, type GameState } from '@tycoon/game-core';
import office from '../assets/placeholder/container-office.svg';
import { Icon, type IconName } from '../components/Icon';
import { KIND_ICON } from '../components/InboxPanel';
import { IstanbulMap } from '../components/IstanbulMap';
import { messageText } from '../game/messages';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { formatCount } from '../game/format';
import { mapDistricts } from '../game/plots';
import { tr } from '../i18n/tr';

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

export function CityScreen() {
  const { state } = useGame();
  const steps = firstSteps(state);
  const doneCount = steps.filter((s) => s.done).length;
  const recent = state.inbox.slice(-4).reverse();
  return (
    <section className="screen" aria-labelledby="city-title">
      <div className="screen-head">
        <h1 id="city-title">{tr.city.title}</h1>
        <p className="muted">
          {tr.city.subtitle} · {tr.top.day} {formatCount(gameDay(state) + 1)}
        </p>
      </div>
      <div className="city-top">
        <div className="card map-card city-map-card">
          <IstanbulMap
            districts={mapDistricts(state)}
            label={tr.city.mapLabel}
            caption={(d) => tr.city.siteCount(d.activeSites)}
          />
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
        {districtSummaries(state).map((d) => (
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
