/**
 * Applies elapsed time analytically. Nothing is simulated day by day: every pending event
 * (survey result, construction finish, sale closing, scheduled payment) has a fixed time stored
 * in the state, and advance() applies exactly those that fall inside the window, in time order.
 * Rent is a rate: it accrues from each lease's start and is computed on collection.
 *
 * Because events are fixed in advance and applied in a total order, splitting a window never
 * changes the result: advance(s, a + b) equals advance(advance(s, a), b).
 */
import { assertElapsed } from './clock';
import { idNumber } from './ids';
import type {
  Building,
  GameState,
  InboxMessage,
  Payment,
  Plot,
  Project,
  Sale,
  Unit,
} from './types';

/** Event kinds in the order they apply when they share the same instant. */
const RANK = { survey: 0, construction: 1, saleClose: 2, payment: 3 } as const;

interface PendingEvent {
  atMs: number;
  rank: number;
  entity: number;
  index: number;
  apply: (world: World) => void;
}

/** Mutable working copy used only inside advance(); the input state is never mutated. */
interface World {
  cash: bigint;
  nextId: number;
  plots: Record<string, Plot>;
  projects: Record<string, Project>;
  buildings: Record<string, Building>;
  units: Record<string, Unit>;
  inbox: InboxMessage[];
}

function newId(world: World, prefix: string): string {
  const id = `${prefix}${world.nextId}`;
  world.nextId += 1;
  return id;
}

function notify(
  world: World,
  atMs: number,
  kind: InboxMessage['kind'],
  refId: string,
  amount: bigint | null,
): void {
  world.inbox.push({ id: newId(world, 'm'), atMs, kind, refId, amount, read: false });
}

/** Total order of events: time, then kind, then entity id, then payment index. */
export function compareEvents(a: PendingEvent, b: PendingEvent): number {
  return a.atMs - b.atMs || a.rank - b.rank || a.entity - b.entity || a.index - b.index;
}

/** Collects every event due at or before `targetMs`. */
export function dueEvents(state: GameState, targetMs: number): PendingEvent[] {
  const events: PendingEvent[] = [];
  for (const plot of Object.values(state.plots)) {
    const survey = plot.survey;
    if (survey?.status === 'pending' && survey.completesAtMs <= targetMs) {
      events.push({
        atMs: survey.completesAtMs,
        rank: RANK.survey,
        entity: idNumber(plot.id),
        index: 0,
        apply: (world) => {
          const current = world.plots[plot.id] as Plot;
          world.plots[plot.id] = {
            ...current,
            survey: { ...survey, status: 'done', reported: survey.pendingResult },
          };
          notify(world, survey.completesAtMs, 'survey_done', plot.id, null);
        },
      });
    }
  }
  for (const project of Object.values(state.projects)) {
    if (project.status === 'under_construction' && project.finishAtMs <= targetMs) {
      events.push({
        atMs: project.finishAtMs,
        rank: RANK.construction,
        entity: idNumber(project.id),
        index: 0,
        apply: (world) => completeProject(world, project),
      });
    }
  }
  for (const unit of Object.values(state.units)) {
    const sale = unit.sale;
    if (sale === null) {
      continue;
    }
    if (unit.status === 'listed' && sale.closesAtMs <= targetMs) {
      events.push({
        atMs: sale.closesAtMs,
        rank: RANK.saleClose,
        entity: idNumber(unit.id),
        index: 0,
        apply: (world) => {
          world.units[unit.id] = { ...(world.units[unit.id] as Unit), status: 'sold' };
          notify(world, sale.closesAtMs, 'unit_sold', unit.id, sale.price);
        },
      });
    }
    sale.payments.forEach((payment, index) => {
      if (!payment.paid && payment.atMs <= targetMs) {
        events.push({
          atMs: payment.atMs,
          rank: RANK.payment,
          entity: idNumber(unit.id),
          index,
          apply: (world) => payUnit(world, unit.id, index),
        });
      }
    });
  }
  return events.sort(compareEvents);
}

function completeProject(world: World, project: Project): void {
  const buildingId = newId(world, 'b');
  world.buildings[buildingId] = {
    id: buildingId,
    projectId: project.id,
    plotId: project.plotId,
    districtId: project.districtId,
    completedAtMs: project.finishAtMs,
    unitIds: [...project.unitIds],
  };
  world.projects[project.id] = { ...project, status: 'completed', buildingId };
  for (const unitId of project.unitIds) {
    world.units[unitId] = { ...(world.units[unitId] as Unit), built: true };
  }
  notify(world, project.finishAtMs, 'construction_done', project.id, null);
}

function payUnit(world: World, unitId: string, index: number): void {
  const unit = world.units[unitId] as Unit;
  const sale = unit.sale as Sale;
  const payment = sale.payments[index] as Payment;
  world.cash += payment.amount;
  const payments = sale.payments.map((p, i) => (i === index ? { ...p, paid: true } : p));
  world.units[unitId] = { ...unit, sale: { ...sale, payments } };
}

/** Advances the game clock by `elapsedMs`, applying every event that falls in the window. */
export function advance(state: GameState, elapsedMs: number): GameState {
  assertElapsed(elapsedMs);
  const targetMs = state.nowMs + elapsedMs;
  const events = dueEvents(state, targetMs);
  if (events.length === 0) {
    return { ...state, nowMs: targetMs };
  }
  const world: World = {
    cash: state.cash,
    nextId: state.nextId,
    plots: { ...state.plots },
    projects: { ...state.projects },
    buildings: { ...state.buildings },
    units: { ...state.units },
    inbox: [...state.inbox],
  };
  for (const event of events) {
    event.apply(world);
  }
  return { ...state, ...world, nowMs: targetMs };
}
