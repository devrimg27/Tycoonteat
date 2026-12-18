/**
 * Applies elapsed time analytically. Nothing is simulated day by day: every pending event
 * (survey result, site event, construction finish, sale closing, payment, buyer complaint) has a
 * fixed time stored in the state, and advance() applies exactly those that fall inside the window
 * in a total order. Applying an event may schedule new ones (a finished building lists its units
 * in completion-sale mode); they join the same time-ordered queue. Rent is a rate: it accrues from
 * each lease's start and is computed on collection.
 *
 * Because every event time is fixed when the event is scheduled and events apply in a total order,
 * splitting a window never changes the result: advance(s, a + b) equals advance(advance(s, a), b).
 */
import { reputationAfterComplaint, type UnitType } from '@tycoon/economy';
import { assertElapsed } from './clock';
import { idNumber } from './ids';
import { listingSale } from './market';
import type {
  Building,
  Complaint,
  District,
  GameState,
  InboxMessage,
  Payment,
  Plot,
  Project,
  ProjectSiteEvent,
  Sale,
  Survey,
  Unit,
} from './types';

/** Event kinds in the order they apply when they share the same instant. */
const RANK = {
  survey: 0,
  siteEvent: 1,
  construction: 2,
  saleClose: 3,
  payment: 4,
  complaint: 5,
} as const;

type EventKind = keyof typeof RANK;

export interface PendingEvent {
  kind: EventKind;
  atMs: number;
  rank: number;
  /** Id of the plot, project or unit the event belongs to. */
  id: string;
  entity: number;
  /** Site event or payment index; 0 otherwise. */
  index: number;
}

/** Mutable working copy used only inside advance(); the input state is never mutated. */
interface World {
  cash: bigint;
  nextId: number;
  reputationBp: number;
  msPerGameDay: number;
  districts: Record<string, District>;
  plots: Record<string, Plot>;
  projects: Record<string, Project>;
  buildings: Record<string, Building>;
  units: Record<string, Unit>;
  inbox: InboxMessage[];
  /** Listed units per district and type, built on first use and kept up to date. */
  listed: Map<string, number> | null;
}

function event(kind: EventKind, atMs: number, id: string, index = 0): PendingEvent {
  return { kind, atMs, rank: RANK[kind], id, entity: idNumber(id), index };
}

/** Total order of events: time, then kind, then entity id, then index. */
export function compareEvents(a: PendingEvent, b: PendingEvent): number {
  return a.atMs - b.atMs || a.rank - b.rank || a.entity - b.entity || a.index - b.index;
}

/** Events of one unit's sale that are due at or before `targetMs`. */
function saleEvents(unit: Unit, sale: Sale, targetMs: number, out: PendingEvent[]): void {
  if (unit.status === 'listed' && sale.closesAtMs <= targetMs) {
    out.push(event('saleClose', sale.closesAtMs, unit.id));
  }
  sale.payments.forEach((payment, index) => {
    if (!payment.paid && payment.atMs <= targetMs) {
      out.push(event('payment', payment.atMs, unit.id, index));
    }
  });
  if (sale.complaint !== null && !sale.complaint.done && sale.complaint.atMs <= targetMs) {
    out.push(event('complaint', sale.complaint.atMs, unit.id));
  }
}

/** Collects every event stored in the state that is due at or before `targetMs`, in order. */
export function dueEvents(state: GameState, targetMs: number): PendingEvent[] {
  const events: PendingEvent[] = [];
  for (const plot of Object.values(state.plots)) {
    const survey = plot.survey;
    if (survey?.status === 'pending' && survey.completesAtMs <= targetMs) {
      events.push(event('survey', survey.completesAtMs, plot.id));
    }
  }
  for (const project of Object.values(state.projects)) {
    if (project.status !== 'under_construction') {
      continue;
    }
    project.siteEvents.forEach((site, index) => {
      if (!site.revealed && site.atMs <= targetMs) {
        events.push(event('siteEvent', site.atMs, project.id, index));
      }
    });
    if (project.finishAtMs <= targetMs) {
      events.push(event('construction', project.finishAtMs, project.id));
    }
  }
  for (const unit of Object.values(state.units)) {
    if (unit.sale !== null) {
      saleEvents(unit, unit.sale, targetMs, events);
    }
  }
  return events.sort(compareEvents);
}

/** Minimal binary min-heap ordered by compareEvents. */
class EventQueue {
  private readonly items: PendingEvent[];

  constructor(sorted: PendingEvent[]) {
    // A sorted array is already a valid heap.
    this.items = sorted;
  }

  push(item: PendingEvent): void {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compareEvents(items[parent] as PendingEvent, item) <= 0) {
        break;
      }
      items[i] = items[parent] as PendingEvent;
      i = parent;
    }
    items[i] = item;
  }

  pop(): PendingEvent | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (top === undefined || last === undefined || items.length === 0) {
      return top;
    }
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      if (left >= items.length) {
        break;
      }
      const right = left + 1;
      const child =
        right < items.length &&
        compareEvents(items[right] as PendingEvent, items[left] as PendingEvent) < 0
          ? right
          : left;
      if (compareEvents(last, items[child] as PendingEvent) <= 0) {
        break;
      }
      items[i] = items[child] as PendingEvent;
      i = child;
    }
    items[i] = last;
    return top;
  }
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
  detail?: string,
): void {
  const message: InboxMessage = { id: newId(world, 'm'), atMs, kind, refId, amount, read: false };
  world.inbox.push(detail === undefined ? message : { ...message, detail });
}

function listedKey(districtId: string, type: UnitType): string {
  return `${districtId}|${type}`;
}

function listedCounts(world: World): Map<string, number> {
  if (world.listed === null) {
    const counts = new Map<string, number>();
    for (const unit of Object.values(world.units)) {
      if (unit.status === 'listed') {
        const key = listedKey(unit.districtId, unit.type);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    world.listed = counts;
  }
  return world.listed;
}

function revealSurvey(world: World, plotId: string): void {
  const plot = world.plots[plotId] as Plot;
  const survey = plot.survey as Survey;
  world.plots[plotId] = {
    ...plot,
    survey: { ...survey, status: 'done', reported: survey.pendingResult },
  };
  notify(world, survey.completesAtMs, 'survey_done', plotId, null);
}

function revealSiteEvent(world: World, projectId: string, index: number): void {
  const project = world.projects[projectId] as Project;
  const site = project.siteEvents[index] as ProjectSiteEvent;
  world.cash -= site.extraCost;
  const siteEvents = project.siteEvents.map((e, i) => (i === index ? { ...e, revealed: true } : e));
  world.projects[projectId] = { ...project, siteEvents };
  notify(world, site.atMs, 'site_event', projectId, site.extraCost, site.kind);
}

function completeProject(world: World, projectId: string, queue: EventQueue, targetMs: number) {
  const project = world.projects[projectId] as Project;
  const buildingId = newId(world, 'b');
  world.buildings[buildingId] = {
    id: buildingId,
    projectId,
    plotId: project.plotId,
    districtId: project.districtId,
    completedAtMs: project.finishAtMs,
    unitIds: [...project.unitIds],
  };
  const completed: Project = { ...project, status: 'completed', buildingId };
  world.projects[projectId] = completed;
  let defects = 0;
  for (const unitId of project.unitIds) {
    const unit = world.units[unitId] as Unit;
    // The completion inspection finds every hidden defect.
    const defect = unit.defect === null ? null : { ...unit.defect, found: true };
    defects += defect === null ? 0 : 1;
    world.units[unitId] = { ...unit, built: true, defect };
  }
  notify(world, project.finishAtMs, 'construction_done', projectId, null);
  if (defects > 0) {
    notify(world, project.finishAtMs, 'defects_found', projectId, null, String(defects));
  }
  if (project.saleMode !== 'completion') {
    return;
  }
  // Completion-sale mode: list every unsold unit without an open defect, in unit order.
  const district = world.districts[project.districtId] as District;
  const counts = listedCounts(world);
  for (const unitId of project.unitIds) {
    const unit = world.units[unitId] as Unit;
    if (unit.status !== 'unsold' || unit.defect !== null) {
      continue;
    }
    const key = listedKey(unit.districtId, unit.type);
    const listed = counts.get(key) ?? 0;
    const sale = listingSale({
      nowMs: project.finishAtMs,
      msPerGameDay: world.msPerGameDay,
      district,
      project: completed,
      unit,
      listed,
      askingPremiumBp: 0,
      disclose: false,
    });
    counts.set(key, listed + 1);
    const listedUnit: Unit = { ...unit, status: 'listed', sale };
    world.units[unitId] = listedUnit;
    const generated: PendingEvent[] = [];
    saleEvents(listedUnit, sale, targetMs, generated);
    for (const item of generated) {
      queue.push(item);
    }
  }
}

function closeSale(world: World, unitId: string): void {
  const unit = world.units[unitId] as Unit;
  const sale = unit.sale as Sale;
  world.units[unitId] = { ...unit, status: 'sold' };
  if (world.listed !== null) {
    const key = listedKey(unit.districtId, unit.type);
    world.listed.set(key, (world.listed.get(key) as number) - 1);
  }
  notify(world, sale.closesAtMs, 'unit_sold', unitId, sale.price);
}

function payUnit(world: World, unitId: string, index: number): void {
  const unit = world.units[unitId] as Unit;
  const sale = unit.sale as Sale;
  const payment = sale.payments[index] as Payment;
  world.cash += payment.amount;
  const payments = sale.payments.map((p, i) => (i === index ? { ...p, paid: true } : p));
  world.units[unitId] = { ...unit, sale: { ...sale, payments } };
}

function fileComplaint(world: World, unitId: string): void {
  const unit = world.units[unitId] as Unit;
  const sale = unit.sale as Sale;
  const complaint = sale.complaint as Complaint;
  world.cash -= complaint.amount;
  world.reputationBp = reputationAfterComplaint(world.reputationBp);
  world.units[unitId] = { ...unit, sale: { ...sale, complaint: { ...complaint, done: true } } };
  notify(world, complaint.atMs, 'complaint', unitId, complaint.amount);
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
    reputationBp: state.reputationBp,
    msPerGameDay: state.msPerGameDay,
    districts: state.districts,
    plots: { ...state.plots },
    projects: { ...state.projects },
    buildings: { ...state.buildings },
    units: { ...state.units },
    inbox: [...state.inbox],
    listed: null,
  };
  const queue = new EventQueue(events);
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    switch (next.kind) {
      case 'survey':
        revealSurvey(world, next.id);
        break;
      case 'siteEvent':
        revealSiteEvent(world, next.id, next.index);
        break;
      case 'construction':
        completeProject(world, next.id, queue, targetMs);
        break;
      case 'saleClose':
        closeSale(world, next.id);
        break;
      case 'payment':
        payUnit(world, next.id, next.index);
        break;
      case 'complaint':
        fileComplaint(world, next.id);
        break;
    }
  }
  return {
    ...state,
    cash: world.cash,
    nextId: world.nextId,
    reputationBp: world.reputationBp,
    plots: world.plots,
    projects: world.projects,
    buildings: world.buildings,
    units: world.units,
    inbox: world.inbox,
    nowMs: targetMs,
  };
}
