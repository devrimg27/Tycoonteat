import { gameDay, type GameState } from '@tycoon/game-core';
import skyline from '../assets/placeholder/skyline.svg';
import office from '../assets/placeholder/container-office.svg';
import { useGame } from '../game/GameContext';
import { formatCount } from '../game/format';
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

export function CityScreen() {
  const { state } = useGame();
  return (
    <section className="screen" aria-labelledby="city-title">
      <div className="hero">
        <img className="hero-art" src={skyline} alt="" />
        <div className="hero-text">
          <h1 id="city-title">{tr.city.title}</h1>
          <p>
            {tr.city.subtitle} · {tr.top.day} {formatCount(gameDay(state) + 1)}
          </p>
        </div>
        <figure className="office">
          <img src={office} alt="" width={84} height={45} />
          <figcaption>{tr.city.office}</figcaption>
        </figure>
      </div>
      <div className="card-grid">
        {districtSummaries(state).map((d) => (
          <article key={d.id} className="card district-card">
            <h2>{d.name}</h2>
            <dl className="mini-stats">
              <div>
                <dt>{tr.city.plots}</dt>
                <dd>{formatCount(d.plots)}</dd>
              </div>
              <div>
                <dt>{tr.city.activeSites}</dt>
                <dd>{formatCount(d.activeSites)}</dd>
              </div>
              <div>
                <dt>{tr.city.buildings}</dt>
                <dd>{formatCount(d.buildings)}</dd>
              </div>
              <div>
                <dt>{tr.city.units}</dt>
                <dd>{formatCount(d.units)}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
}
