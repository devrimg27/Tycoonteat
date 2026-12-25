/**
 * One project: phase stepper, timeline with revealed delays, site events, and its units with the
 * actions the player can take on them (sell, rent, repair or disclose a defect).
 */
import { useState } from 'react';
import {
  BP_ONE,
  HOME_COUNTRY,
  SPEED_UP,
  goldSpeedUpCost,
  type SiteEventKind,
} from '@tycoon/economy';
import {
  goldSpeedUpMaxDays,
  buildingDamage,
  buyersWaiting,
  canSpeedUp,
  inDamagedBuilding,
  siteQuote,
  expectedFinishAtMs,
  hasOpenDefect,
  idNumber,
  rentQuote,
  repairCost,
  speedUpQuote,
  unitValue,
  type GameState,
  type Project,
  type Unit,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import {
  dayNumber,
  extraCosts,
  phaseSteps,
  projectHash,
  revealedEvents,
  workProgress,
} from '../game/projects';
import { tr } from '../i18n/tr';
import { SCREEN_META } from '../screens/routes';
import { BuildingArt } from './BuildingArt';
import { Icon, type IconName } from './Icon';
import { SalesPanel } from './SalesPanel';
import { formatMoney } from '../game/money';

/** A site event in words; SGK is Türkiye's own name for the workers' insurance. */
export function siteEventText(state: Pick<GameState, 'country'>, kind: SiteEventKind): string {
  if (kind === 'accident' && state.country !== HOME_COUNTRY) return tr.detail.accidentAbroad;
  return tr.siteEvents[kind];
}

const EVENT_ICON: Record<SiteEventKind, IconName> = {
  rebar_jump: 'cash',
  rain: 'rain',
  rock: 'soil',
  boulder: 'soil',
  walk_off: 'alert',
  accident: 'wrench',
  quake: 'alert',
};

export const STATUS_TEXT: Record<Unit['status'], string> = {
  unsold: tr.projects.unsold,
  listed: tr.projects.listed,
  sold: tr.projects.sold,
  rented: tr.projects.rented,
  landowner: tr.projects.landowner,
};

/** Unit rows shown per page of the units table. */
export const UNITS_PER_PAGE = 40;

/** Page count for a number of rows (at least one page). */
export function pageCount(rows: number): number {
  return Math.max(1, Math.ceil(rows / UNITS_PER_PAGE));
}

/** Units of a project that can be listed in bulk: unsold and without an open defect. */
export function bulkSellable(state: GameState, project: Project): string[] {
  // A building with quake damage sells and lets nothing until it is repaired.
  if (project.buildingId !== null && buildingDamage(state, project.buildingId) !== null) return [];
  return project.unitIds.filter((id) => {
    const unit = state.units[id];
    return unit !== undefined && unit.status === 'unsold' && !hasOpenDefect(unit);
  });
}

/** Finished units of a project that can be rented in bulk. */
export function bulkRentable(state: GameState, project: Project): string[] {
  return bulkSellable(state, project).filter((id) => state.units[id]?.built === true);
}

function defectText(unit: Unit): string {
  const defect = unit.defect;
  if (defect === null || !defect.found) return '';
  if (defect.resolution === 'repaired') return tr.detail.repaired;
  if (defect.resolution === 'disclosed') return tr.detail.disclosed;
  return tr.detail.defect;
}

/** Rent levels offered against the market rent, in bp. */
export const RENT_LEVELS = [-2_000, -1_000, 0, 1_000, 2_000, 3_000, 5_000] as const;

/** Let units of a project (whose rent can be changed). */
export function letUnits(state: GameState, project: Project): string[] {
  return project.unitIds.filter((id) => state.units[id]?.status === 'rented');
}

/** What a let unit shows: the search for a tenant, or its rent and occupancy. */
export function leaseText(state: GameState, unit: Unit): string {
  const lease = unit.lease;
  if (lease === null) return '';
  if (lease.startMs > state.nowMs) {
    return tr.detail.searching(Math.ceil((lease.startMs - state.nowMs) / state.msPerGameDay));
  }
  return tr.detail.rentedAt(formatMoney(lease.askedRent), Math.floor(lease.occupancyBp / 100));
}

/** The rent bar of a project's units: a rent level, an example quote and a bulk update. */
function RentBar({
  state,
  project,
  premiumBp,
  onPremium,
}: {
  state: GameState;
  project: Project;
  premiumBp: number;
  onPremium: (bp: number) => void;
}) {
  const { act } = useGame();
  const leased = letUnits(state, project);
  const sampleId = bulkRentable(state, project)[0] ?? leased[0];
  const sample = sampleId === undefined ? undefined : state.units[sampleId];
  const quote = sample === undefined ? null : rentQuote(state, sample, premiumBp);
  return (
    <div className="rent-bar" title={tr.detail.rentHint}>
      <label>
        <span>{tr.detail.rentLevel}</span>
        <select
          data-testid="rent-level"
          value={premiumBp}
          onChange={(e) => onPremium(Number(e.target.value))}
        >
          {RENT_LEVELS.map((bp) => (
            <option key={bp} value={bp}>
              {tr.detail.rentLevels(bp)}
            </option>
          ))}
        </select>
      </label>
      {quote !== null && (
        <span className="small muted" data-testid="rent-preview">
          {tr.detail.rentPreview(
            formatMoney(quote.askedRent),
            Math.floor(quote.occupancyBp / 100),
            quote.vacancyDays,
          )}
        </span>
      )}
      <button
        type="button"
        className="ghost"
        data-testid="rent-update"
        disabled={leased.length === 0}
        onClick={() => act({ type: 'setRent', unitIds: leased, premiumBp })}
      >
        {tr.detail.rentUpdate(leased.length)}
      </button>
    </div>
  );
}

function UnitRow({
  state,
  unit,
  canTalk,
  rentPremiumBp,
}: {
  state: GameState;
  unit: Unit;
  /** A buyer waits at the office and nobody is talking yet. */
  canTalk: boolean;
  /** Rent level the rent button lets at. */
  rentPremiumBp: number;
}) {
  const { act } = useGame();
  const open = hasOpenDefect(unit);
  const sale = unit.sale;
  const amount =
    sale?.price ?? (unit.status === 'landowner' ? null : unitValue(state, unit, false));
  const flag = defectText(unit);
  const damaged = inDamagedBuilding(state, unit);
  return (
    <tr data-testid={`unit-${unit.id}`}>
      <td>#{idNumber(unit.id)}</td>
      <td>{tr.unitType[unit.type]}</td>
      <td>
        {STATUS_TEXT[unit.status]}
        {unit.status === 'listed' && sale !== null && (
          <span className="muted small">
            {' '}
            · {tr.detail.closes(dayNumber(state, sale.closesAtMs))}
          </span>
        )}
        {unit.status === 'rented' && (
          <span className="muted small lease-text">{leaseText(state, unit)}</span>
        )}
        {sale?.channel === 'office' && (
          <span className="tag tag-blue">{tr.sales.channelOffice}</span>
        )}
        {sale?.complaint?.done === true && (
          <span className="tag tag-red">{tr.detail.complaintDone}</span>
        )}
      </td>
      <td className="num">{amount === null ? '—' : formatMoney(amount)}</td>
      <td>
        {flag !== '' && <span className={`tag ${open ? 'tag-red' : 'tag-blue'}`}>{flag}</span>}
      </td>
      <td>
        <div className="unit-actions">
          {unit.status === 'unsold' && damaged && (
            <span className="tag tag-red">{tr.detail.damaged}</span>
          )}
          {unit.status === 'unsold' && !open && !damaged && (
            <>
              {canTalk && (
                <button
                  type="button"
                  className="talk"
                  aria-label={tr.sales.talkTo(`#${idNumber(unit.id)}`)}
                  onClick={() =>
                    act({ type: 'startBuyerTalk', projectId: unit.projectId, unitId: unit.id })
                  }
                >
                  <Icon name="handshake" size={14} />
                  {tr.sales.talk}
                </button>
              )}
              <button
                type="button"
                className="ghost"
                onClick={() => act({ type: 'sellUnits', unitIds: [unit.id], disclose: false })}
              >
                {tr.detail.sell}
              </button>
              {unit.built && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() =>
                    act({ type: 'rentUnits', unitIds: [unit.id], premiumBp: rentPremiumBp })
                  }
                >
                  {tr.detail.rent}
                </button>
              )}
            </>
          )}
          {unit.status === 'unsold' && open && !damaged && (
            <>
              <button
                type="button"
                className="ghost"
                onClick={() => act({ type: 'repairDefect', unitId: unit.id })}
              >
                <Icon name="wrench" size={14} />
                {tr.detail.repair(formatMoney(repairCost(state, unit)))}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => act({ type: 'sellUnits', unitIds: [unit.id], disclose: true })}
              >
                {tr.detail.sellDisclosed}
              </button>
              <button
                type="button"
                className="ghost warn"
                onClick={() => act({ type: 'sellUnits', unitIds: [unit.id], disclose: false })}
              >
                {tr.detail.sellHidden}
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

function Timeline({ state, project }: { state: GameState; project: Project }) {
  const expected = expectedFinishAtMs(project, state.msPerGameDay);
  // Days against the plan: revealed delays minus what overtime won back.
  const delay = Math.ceil((expected - project.plannedFinishAtMs) / state.msPerGameDay);
  const completed = project.status === 'completed';
  return (
    <dl className="rows">
      <div>
        <dt>
          <Icon name="day" size={14} />
          {tr.detail.planned}
        </dt>
        <dd>{tr.inbox.day(dayNumber(state, project.plannedFinishAtMs))}</dd>
      </div>
      <div>
        <dt>
          <Icon name="crane" size={14} />
          {completed ? tr.detail.delivered : tr.detail.expected}
        </dt>
        <dd className={delay > 0 ? 'bad' : 'good'}>
          {tr.inbox.day(dayNumber(state, expectedFinishAtMs(project, state.msPerGameDay)))} ·{' '}
          {delay > 0
            ? tr.detail.delay(delay)
            : delay < 0
              ? tr.detail.early(-delay)
              : tr.detail.onTime}
        </dd>
      </div>
      <div>
        <dt>
          <Icon name="cash" size={14} />
          {tr.detail.totalCost}
        </dt>
        <dd>
          {formatMoney(project.cost + extraCosts(project))}
          {extraCosts(project) > 0n && (
            <span className="muted small">
              {' '}
              ({tr.detail.extra} {formatMoney(extraCosts(project))})
            </span>
          )}
        </dd>
      </div>
      <div>
        <dt>
          <Icon name="people" size={14} />
          {tr.detail.buyer}
        </dt>
        <dd>
          {tr.buyers[project.targetBuyer]} · {tr.saleModes[project.saleMode]}
        </dd>
      </div>
      <div>
        <dt>
          <Icon name="building" size={14} />
          {tr.projects.quality}
        </dt>
        <dd>
          {tr.quality[project.quality]} · {tr.projects.subcontractor}{' '}
          {tr.subcontractor[project.subcontractor]}
        </dd>
      </div>
    </dl>
  );
}

/** Şantiye all-risk of a site under construction: buy it, or what it has paid. */
function SiteInsurance({ state, project }: { state: GameState; project: Project }) {
  const { act } = useGame();
  if (project.status !== 'under_construction') return null;
  const policy = state.insurance.site[project.id];
  if (policy !== undefined) {
    return (
      <p className="small good" data-testid="site-insured">
        <Icon name="heart" size={13} /> {tr.risk.site.insured(formatMoney(policy.paid))}
      </p>
    );
  }
  const premium = siteQuote(state, project.id);
  return (
    <div className="speed-up">
      <button
        type="button"
        className="ghost"
        disabled={state.cash < premium}
        onClick={() => act({ type: 'insureSite', projectId: project.id })}
        data-testid="site-insure"
      >
        <Icon name="heart" size={14} />
        {tr.risk.site.buy(formatMoney(premium))}
      </button>
      <p className="muted small">{tr.detail.siteInsuranceHint}</p>
    </div>
  );
}

/** Quake damage on the finished building: nothing sells or lets until it is repaired. */
function DamageNotice({ state, project }: { state: GameState; project: Project }) {
  const { act } = useGame();
  const damage = project.buildingId === null ? null : buildingDamage(state, project.buildingId);
  if (damage === null || project.buildingId === null) return null;
  const buildingId = project.buildingId;
  return (
    <div className="damage-notice" data-testid="damage-notice">
      <p className="small warn">
        <Icon name="alert" size={14} /> {tr.detail.damageNotice(tr.risk.dask.damaged[damage.level])}
      </p>
      <button
        type="button"
        className="primary"
        disabled={state.cash < damage.repairCost}
        onClick={() => act({ type: 'repairDamage', buildingId })}
        data-testid="damage-repair"
      >
        {tr.risk.dask.repair(formatMoney(damage.repairCost))}
      </button>
    </div>
  );
}

/** Overtime button of a site under construction, and who started the project. */
function SpeedUp({ state, project }: { state: GameState; project: Project }) {
  const { act } = useGame();
  const manager = project.managerId === null ? undefined : state.managers[project.managerId];
  const can = canSpeedUp(state, project);
  return (
    <div className="speed-up">
      {project.managerId !== null && (
        <p className="muted small">
          <Icon name="people" size={13} /> {tr.detail.manager(manager?.name ?? '—')}
        </p>
      )}
      {project.speedUps > 0 && <p className="small good">{tr.detail.spedUp(project.speedUps)}</p>}
      {can && (
        <>
          <button
            type="button"
            className="ghost"
            onClick={() => act({ type: 'speedUpProject', projectId: project.id })}
          >
            <Icon name="crane" size={14} />
            {tr.detail.speedUp(formatMoney(speedUpQuote(state, project)))}
          </button>
          <p className="muted small">
            {tr.detail.speedUpHint(SPEED_UP.maxPerProject - project.speedUps)}
          </p>
        </>
      )}
    </div>
  );
}

/** Day steps offered for a gold speed-up (only those shorter than what is left). */
export const GOLD_STEPS = [1, 3, 7, 15, 30] as const;

/** Pulls the finish closer for gold: one gold per game day. */
function GoldSpeedUp({ state, project }: { state: GameState; project: Project }) {
  const { act } = useGame();
  const max = goldSpeedUpMaxDays(state, project);
  const steps: number[] = GOLD_STEPS.filter((d) => d <= max);
  const [days, setDays] = useState<number>(GOLD_STEPS[0]);
  const first = steps[0];
  if (first === undefined) return null;
  const chosen = steps.includes(days) ? days : first;
  const cost = goldSpeedUpCost(chosen);
  const enough = state.premium.gold >= cost;
  return (
    <div className="gold-speed-up" data-testid="gold-speed-up">
      <p className="small">
        <span className="gold-coin" aria-hidden="true" /> {tr.store.speedUp}
        <span className="muted"> · {tr.store.speedUpMax(max)}</span>
      </p>
      <div className="chips">
        {steps.map((d) => (
          <button
            key={d}
            type="button"
            className={`chip${d === chosen ? ' active' : ''}`}
            aria-pressed={d === chosen}
            onClick={() => setDays(d)}
          >
            {d}
          </button>
        ))}
      </div>
      {enough ? (
        <button
          type="button"
          className="ghost"
          onClick={() => act({ type: 'goldSpeedUp', projectId: project.id, days: chosen })}
          data-testid="gold-speed-up-button"
        >
          {tr.store.speedUpText(chosen, cost)}
        </button>
      ) : (
        <a className="button ghost" href={SCREEN_META.store.hash}>
          {tr.errors.INSUFFICIENT_GOLD} · {tr.store.title}
        </a>
      )}
    </div>
  );
}

export function ProjectDetail({ projectId }: { projectId: string }) {
  const { state, act } = useGame();
  const [page, setPage] = useState(0);
  const [rentPremium, setRentPremium] = useState(0);
  const project = state.projects[projectId];
  if (project === undefined) {
    return (
      <>
        <div className="screen-head">
          <h1 id="projects-title">{tr.projects.title}</h1>
          <a className="button ghost" href={projectHash.list}>
            {tr.detail.back}
          </a>
        </div>
        <p className="empty">{tr.projects.empty}</p>
      </>
    );
  }
  const color = districtColor(project.districtId);
  const progress = workProgress(state, project);
  const steps = phaseSteps(state, project);
  const events = revealedEvents(project);
  const units = project.unitIds.map((id) => state.units[id]).filter((u) => u !== undefined);
  const sellable = bulkSellable(state, project);
  const rentable = bulkRentable(state, project);
  const anyOpenDefect = units.some(hasOpenDefect);
  const pages = pageCount(units.length);
  const current = Math.min(page, pages - 1);
  const shown = units.slice(current * UNITS_PER_PAGE, (current + 1) * UNITS_PER_PAGE);
  const canTalk = project.salesOffice?.talk === null && buyersWaiting(state, project) > 0;
  const floors = Math.max(
    1,
    Math.min(state.plots[project.plotId]?.spec.floorLimit ?? 1, Math.ceil(units.length / 2)),
  );
  return (
    <>
      <div className="screen-head">
        <h1 id="projects-title">
          {state.districts[project.districtId]?.name} · {tr.plots.number(idNumber(project.plotId))}
        </h1>
        <a className="button ghost" href={projectHash.list}>
          {tr.detail.back}
        </a>
      </div>
      <div className="detail-layout">
        <div className="detail-side">
          <article
            className="card project-summary"
            style={{ '--accent': color } as React.CSSProperties}
          >
            <div className="summary-head">
              <BuildingArt
                floors={floors}
                progressBp={progress}
                color={color}
                width={92}
                height={74}
              />
              <div className="summary-title">
                <span
                  className={`tag ${project.status === 'completed' ? 'tag-green' : 'tag-yellow'}`}
                >
                  {project.status === 'completed'
                    ? tr.projects.completed
                    : tr.projects.underConstruction}
                </span>
                <strong className="big-number">%{Math.floor(progress / 100)}</strong>
                <div
                  className="progress"
                  role="progressbar"
                  aria-valuenow={progress / 100}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div style={{ width: `${(progress * 100) / BP_ONE}%` }} />
                </div>
              </div>
            </div>
            <ol className="phases" aria-label={tr.detail.phases}>
              {steps.map((step) => (
                <li key={step.phase} className={step.status} data-testid={`phase-${step.phase}`}>
                  <span className="phase-dot" />
                  {tr.phases[step.phase]}
                </li>
              ))}
            </ol>
            <Timeline state={state} project={project} />
            <SpeedUp state={state} project={project} />
            <GoldSpeedUp state={state} project={project} />
            <SiteInsurance state={state} project={project} />
          </article>
          <article className="card">
            <h2>{tr.detail.events}</h2>
            {events.length === 0 ? (
              <p className="muted small">{tr.detail.noEvents}</p>
            ) : (
              <ul className="events">
                {events.map((event) => (
                  <li key={`${event.kind}-${event.atMs}`} data-testid={`event-${event.kind}`}>
                    <span className="event-icon">
                      <Icon name={EVENT_ICON[event.kind]} size={15} />
                    </span>
                    <div>
                      <span>{siteEventText(state, event.kind)}</span>
                      <span className="muted small">
                        {tr.inbox.day(dayNumber(state, event.atMs))}
                        {event.extraCost > 0n && ` · +${formatMoney(event.extraCost)}`}
                        {event.delayDays > 0 && ` · ${tr.detail.delay(event.delayDays)}`}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </div>
        <div className="detail-main">
          <SalesPanel project={project} />
          <article className="card units-card">
            <div className="card-title">
              <h2>
                {tr.detail.units} ({units.length})
              </h2>
              <div className="bulk">
                <button
                  type="button"
                  className="ghost"
                  disabled={sellable.length === 0}
                  onClick={() => act({ type: 'sellUnits', unitIds: sellable, disclose: false })}
                >
                  {tr.detail.sellAll}
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={rentable.length === 0}
                  onClick={() =>
                    act({ type: 'rentUnits', unitIds: rentable, premiumBp: rentPremium })
                  }
                >
                  {tr.detail.rentAll}
                </button>
              </div>
            </div>
            <DamageNotice state={state} project={project} />
            {project.status === 'completed' && (
              <RentBar
                state={state}
                project={project}
                premiumBp={rentPremium}
                onPremium={setRentPremium}
              />
            )}
            {anyOpenDefect && (
              <p className="small defect-note">
                <Icon name="alert" size={14} /> {tr.detail.defectNote}
              </p>
            )}
            <div className="table-wrap">
              <table className="table units-table">
                <thead>
                  <tr>
                    <th>{tr.detail.unit}</th>
                    <th>{tr.detail.type}</th>
                    <th>{tr.detail.status}</th>
                    <th className="num">{tr.detail.price}</th>
                    <th>{tr.detail.defect}</th>
                    <th>{tr.detail.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((unit) => (
                    <UnitRow
                      key={unit.id}
                      state={state}
                      unit={unit}
                      canTalk={canTalk}
                      rentPremiumBp={rentPremium}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="pager">
                <button
                  type="button"
                  className="ghost"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  ‹ {tr.detail.prev}
                </button>
                <span className="small muted">
                  {tr.detail.pageOf(
                    current * UNITS_PER_PAGE + 1,
                    current * UNITS_PER_PAGE + shown.length,
                    units.length,
                  )}
                </span>
                <button
                  type="button"
                  className="ghost"
                  disabled={current === pages - 1}
                  onClick={() => setPage(current + 1)}
                >
                  {tr.detail.next} ›
                </button>
              </div>
            )}
          </article>
        </div>
      </div>
    </>
  );
}
