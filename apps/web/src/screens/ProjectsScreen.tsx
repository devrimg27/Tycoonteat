import { formatTL } from '@tycoon/economy';
import type { GameState, Project, Unit } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';

type StatusCounts = Record<Unit['status'], number>;

/** Unit status counts per project in one pass over the units. */
export function unitCountsByProject(state: GameState): Map<string, StatusCounts> {
  const counts = new Map<string, StatusCounts>();
  for (const unit of Object.values(state.units)) {
    let c = counts.get(unit.projectId);
    if (c === undefined) {
      c = { unsold: 0, listed: 0, sold: 0, rented: 0 };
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

export function ProjectsScreen() {
  const { state } = useGame();
  const projects = Object.values(state.projects).reverse();
  const counts = unitCountsByProject(state);
  return (
    <section className="screen" aria-labelledby="projects-title">
      <div className="screen-head">
        <h1 id="projects-title">{tr.projects.title}</h1>
      </div>
      {projects.length === 0 ? (
        <p className="empty">{tr.projects.empty}</p>
      ) : (
        <div className="card-grid">
          {projects.map((p) => {
            const c = counts.get(p.id) as StatusCounts;
            const progress = progressBp(state, p);
            return (
              <article key={p.id} className="card project-card">
                <div className="card-title">
                  <h2>{state.districts[p.districtId]?.name}</h2>
                  <span className={`tag ${p.status === 'completed' ? 'tag-blue' : 'tag-yellow'}`}>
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
                <dl className="mini-stats">
                  <div>
                    <dt>{tr.projects.units}</dt>
                    <dd>{formatCount(p.unitIds.length)}</dd>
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
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
