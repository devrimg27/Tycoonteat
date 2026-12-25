import { useEffect, useState } from 'react';
import { idNumber, openOrders, type GameState, type Project, type Unit } from '@tycoon/game-core';
import { BuildingArt } from '../components/BuildingArt';
import { BulkActions } from '../components/BulkActions';
import { DeskPanel } from '../components/DeskPanel';
import { Icon } from '../components/Icon';
import { ProjectDesigner } from '../components/ProjectDesigner';
import { ProjectDetail } from '../components/ProjectDetail';
import { useGame } from '../game/GameContext';
import {
  currentPhase,
  dayNumber,
  extraCosts,
  projectHash,
  projectView,
  workProgress,
} from '../game/projects';
import { districtColor } from '../game/districts';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';
import { formatMoney } from '../game/money';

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

/** Location hash, kept in sync with navigation. */
function useHash(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return hash;
}

export function ProjectsScreen() {
  const view = projectView(useHash());
  return (
    <section className="screen" aria-labelledby="projects-title">
      {view.kind === 'design' ? (
        <ProjectDesigner plotId={view.plotId} />
      ) : view.kind === 'detail' ? (
        <ProjectDetail projectId={view.projectId} />
      ) : view.kind === 'desk' ? (
        <DeskScreen />
      ) : (
        <ProjectList />
      )}
    </section>
  );
}

/** Tabs of the projects list and the contract desk; the desk's shows how many orders wait. */
function ProjectTabs({ active }: { active: 'list' | 'desk' }) {
  const { state } = useGame();
  const waiting = openOrders(state).length;
  return (
    <nav className="chips tabs" aria-label={tr.projects.title}>
      {(['list', 'desk'] as const).map((id) => (
        <a
          key={id}
          href={projectHash[id]}
          className={`chip${active === id ? ' active' : ''}`}
          aria-current={active === id ? 'page' : undefined}
        >
          {tr.desk.tabs[id]}
          {id === 'desk' && waiting > 0 && ` (${waiting})`}
        </a>
      ))}
    </nav>
  );
}

function DeskScreen() {
  return (
    <>
      <div className="screen-head">
        <h1 id="projects-title">{tr.desk.title}</h1>
      </div>
      <ProjectTabs active="desk" />
      <DeskPanel />
    </>
  );
}

function ProjectList() {
  const { state } = useGame();
  const projects = Object.values(state.projects).reverse();
  const counts = unitCountsByProject(state);
  const ready = Object.values(state.plots).filter(
    (p) => p.owner === 'player' && p.projectId === null,
  );
  return (
    <>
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
      <ProjectTabs active="list" />
      {ready.length > 0 && (
        <div className="card ready-card">
          <span className="design-label">
            <Icon name="plots" size={14} />
            {tr.projects.readyPlots(ready.length)}
          </span>
          <div className="chips">
            {ready.map((p) => (
              <a key={p.id} className="button primary" href={projectHash.design(p.id)}>
                <Icon name="crane" size={14} />
                {tr.plots.design}: {tr.plots.number(idNumber(p.id))} ·{' '}
                {state.districts[p.districtId]?.name}
              </a>
            ))}
          </div>
        </div>
      )}
      {(ready.length > 1 || projects.some((p) => p.status === 'under_construction')) && (
        <BulkActions />
      )}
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
            const progress = workProgress(state, p);
            const phase = currentPhase(state, p);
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
                    {phase === null
                      ? tr.detail.finished(dayNumber(state, p.finishAtMs))
                      : `${tr.projects.phase}: ${tr.phases[phase]}`}{' '}
                    · {tr.buyers[p.targetBuyer]} · {tr.saleModes[p.saleMode]}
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
                      <dd>{formatMoney(p.cost + extraCosts(p))}</dd>
                    </div>
                  </dl>
                  <a className="link open-link" href={projectHash.detail(p.id)}>
                    {tr.projects.open} →
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
