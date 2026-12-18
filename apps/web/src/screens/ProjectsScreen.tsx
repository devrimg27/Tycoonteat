import { formatTL } from '@tycoon/economy';
import type { GameState, Project, Unit } from '@tycoon/game-core';
import { BuildingArt } from '../components/BuildingArt';
import { Icon } from '../components/Icon';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';

type StatusCounts = Record<Unit['status'], number>;

const EMPTY_COUNTS: StatusCounts = { unsold: 0, listed: 0, sold: 0, rented: 0, landowner: 0 };

/** Order and colour of unit statuses in the stacked bar. */
export const STATUS_BAR: readonly { status: Unit['status']; color: string }[] = [
  { status: 'sold', color: '#2e9e6b' },
  { status: 'listed', color: '#ffc21a' },
  { status: 'rented', color: '#1f6fb2' },
  { status: 'landowner', color: '#7b5ea7' },
  { status: 'unsold', color: '#c9d1db' },
];

/** Unit status counts per project in one pass over the units. */
export function unitCountsByProject(state: GameState): Map<string, StatusCounts> {
  const counts = new Map<string, StatusCounts>();
  for (const unit of Object.values(state.units)) {
    let c = counts.get(unit.projectId);
    if (c === undefined) {
      c = { ...EMPTY_COUNTS };
      counts.set(unit.projectId, c);
    }
    c[unit.status]++;
  }
  return counts;
}

/** Construction progress in bp at the current clock. */
export function progressBp(state: GameState, project: Project): number {
  if (project.status === 'completed') return 10_000;
  const total = project.finishAtMs - project.startedAtMs;
  return Math.min(10_000, Math.floor(((state.nowMs - project.startedAtMs) * 10_000) / total));
}

/** Floors drawn for a project: about two units per floor, within the plot's floor limit. */
export function drawnFloors(state: GameState, project: Project): number {
  const limit = state.plots[project.plotId]?.spec.floorLimit ?? 1;
  return Math.max(1, Math.min(limit, Math.ceil(project.unitIds.length / 2)));
}

const STATUS_LABEL: Record<Unit['status'], string> = {
  sold: tr.projects.sold,
  listed: tr.projects.listed,
  rented: tr.projects.rented,
  landowner: tr.projects.landowner,
  unsold: tr.projects.unsold,
};

export function ProjectsScreen() {
  const { state } = useGame();
  const projects = Object.values(state.projects).reverse();
  const counts = unitCountsByProject(state);
  return (
    <section className="screen" aria-labelledby="projects-title">
      <div className="screen-head">
        <h1 id="projects-title">{tr.projects.title}</h1>
        <div className="legend">
          {STATUS_BAR.map((s) => (
            <span key={s.status}>
              <span className="dot" style={{ background: s.color }} />
              {STATUS_LABEL[s.status]}
            </span>
          ))}
        </div>
      </div>
      {projects.length === 0 ? (
        <div className="card empty-card">
          <BuildingArt floors={4} progressBp={2_500} color="#c9d1db" />
          <p className="empty">{tr.projects.empty}</p>
          <a className="button primary" href="#/arsalar">
            <Icon name="plots" size={16} /> {tr.nav.plots}
          </a>
        </div>
      ) : (
        <div className="card-grid project-grid">
          {projects.map((p) => {
            const c = counts.get(p.id) ?? EMPTY_COUNTS;
            const progress = progressBp(state, p);
            const total = p.unitIds.length;
            const color = districtColor(p.districtId);
            return (
              <article
                key={p.id}
                className="card project-card"
                style={{ '--accent': color } as React.CSSProperties}
              >
                <BuildingArt floors={drawnFloors(state, p)} progressBp={progress} color={color} />
                <div className="project-body">
                  <div className="card-title">
                    <h2>{state.districts[p.districtId]?.name}</h2>
                    <span
                      className={`tag ${p.status === 'completed' ? 'tag-green' : 'tag-yellow'}`}
                    >
                      {p.status === 'completed'
                        ? tr.projects.completed
                        : tr.projects.underConstruction}
                    </span>
                  </div>
                  <div
                    className="progress"
                    role="progressbar"
                    aria-valuenow={progress / 100}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div style={{ width: `${progress / 100}%` }} />
                  </div>
                  <p className="muted small">
                    {tr.projects.finish(Math.floor(p.finishAtMs / state.msPerGameDay) + 1)} ·{' '}
                    {tr.quality[p.quality]} · {tr.projects.subcontractor}{' '}
                    {tr.subcontractor[p.subcontractor]}
                  </p>
                  <div className="stacked" aria-hidden="true">
                    {STATUS_BAR.map((s) =>
                      c[s.status] > 0 ? (
                        <div
                          key={s.status}
                          style={{ width: `${(c[s.status] * 100) / total}%`, background: s.color }}
                        />
                      ) : null,
                    )}
                  </div>
                  <dl className="mini-stats">
                    <div>
                      <dt>{tr.projects.units}</dt>
                      <dd>{formatCount(total)}</dd>
                    </div>
                    <div>
                      <dt>{tr.projects.sold}</dt>
                      <dd>{formatCount(c.sold)}</dd>
                    </div>
                    <div>
                      <dt>{tr.projects.listed}</dt>
                      <dd>{formatCount(c.listed)}</dd>
                    </div>
                    <div>
                      <dt>{tr.projects.rented}</dt>
                      <dd>{formatCount(c.rented)}</dd>
                    </div>
                    <div>
                      <dt>{tr.projects.cost}</dt>
                      <dd>{formatTL(p.cost)}</dd>
                    </div>
                  </dl>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
