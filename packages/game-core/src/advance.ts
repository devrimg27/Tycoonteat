/**
 * Applies elapsed time analytically. Nothing is simulated day by day: every pending event
 * (survey result, site event, construction finish, sale closing, payment, buyer complaint, loan
 * maturity, facility opening, protest step, seal lifted, neighbourhood project finished) has a fixed time stored in the state, and advance() applies exactly
 * those that fall inside the window in a total order. Applying an event may schedule new ones (a
 * finished building lists its units in completion-sale mode); they join the same time-ordered
 * queue. Rent, facility income and payroll are rates: they accrue from a start time and are
 * settled on collection, when an office closes, before a loan falls due (the bank sees the cash
 * the company really has) and when a Patron boost ends (its bonus covers exactly its window).
 *
 * Because every event time is fixed when the event is scheduled and events apply in a total order,
 * splitting a window never changes the result: advance(s, a + b) equals advance(advance(s, a), b).
 */
import {
  brandSaleBonus,
  BOOST_KINDS,
  DESK,
  LANDMARKS,
  collectionBonus,
  BP_ONE,
  IMPROVEMENT_KINDS,
  PROTESTS,
  buildingPoints,
  developedLandPrice,
  facilityPoints,
  banDays,
  cheatFine,
  clampReputation,
  courtCompensation,
  detectionChanceBp,
  legalFee,
  rollBp,
  siteWaste,
  deliveryReputationDeltaBp,
  reputationAfterComplaint,
  reputationAfterDelivery,
  createRng,
  type MilestoneKind,
  type UnitType,
} from '@tycoon/economy';
import { settle, settleWaste } from './accounts';
import {
  districtLevel as districtLevelAt,
  improvementsDue,
  levelRoseAt,
  marketDistrictAt,
  withDevSource,
} from './development';
import type { DistrictSeed } from './game.config';
import { findDistrict } from './geo/provinces';
import { LedgerWriter, cashOf, trimLedger } from './ledger';
import { generatePlot, rivalInterestFor } from './newGame';
import { chiefOnCompletion, chiefOnDelay, lowestWaitCash, managersOnCash } from './automation';
import { loanDueAtMaturity } from './bank';
import { withMilestone } from './milestones';
import { closedOffice, retimeLeads } from './office';
import { saleBonus } from './premium';
import { resumed } from './protests';
import { unitCostBasis } from './statements';
import { assertElapsed } from './clock';
import { adCashOf, calendarBoundaries, refreshCalendar, type AdCash } from './seasons';
import { idNumber } from './ids';
import { listingSale } from './market';
import {
  armDefaults,
  armRefounds,
  armSells,
  armsDefaultDue,
  endAuction,
  poachAttempt,
  poachEnds,
  rivalBids,
  rivalryDue,
  settleArms,
  type RivalDue,
} from './rivalryEvents';
import { siteClaim, strikeCrisis } from './hazards';
import { countBuild } from './collections';
import { deskSource, orderComes, type DeskSource } from './desk';
import { deliveryOf, stateLooks } from './stateWork';
import { moodAt } from './mood';
import { isSideGame } from './sideGame';
import type {
  Building,
  Complaint,
  Contract,
  CreditHistory,
  Facility,
  Loan,
  Manager,
  ManagerDecision,
  Milestone,
  District,
  GameState,
  InboxMessage,
  Payment,
  Plot,
  Premium,
  Project,
  ProjectSiteEvent,
  Protest,
  Sale,
  Sanctions,
  Survey,
  Unit,
  WasteCentre,
} from './types';
import { dayNumber, nextWasteDay, wasteDayComes, withWaste } from './wasteCentre';
import { wasteDensity } from './waste';

/** Event kinds in the order they apply when they share the same instant. */
const RANK = {
  survey: 0,
  siteEvent: 1,
  construction: 2,
  saleClose: 3,
  payment: 4,
  complaint: 5,
  loanDue: 6,
  contract: 7,
  rivalBuy: 8,
  facility: 9,
  boostEnd: 10,
  protest: 11,
  unseal: 12,
  improvement: 13,
  calendar: 14,
  research: 15,
  crisis: 16,
  auctionEnd: 17,
  armSale: 18,
  armDefault: 19,
  armRefound: 20,
  poach: 21,
  poachEnd: 22,
  stateLook: 23,
  deskOrder: 24,
  setback: 25,
  waste: 26,
} as const;

type EventKind = keyof typeof RANK;

export interface PendingEvent {
  kind: EventKind;
  atMs: number;
  rank: number;
  /** Id of the plot, project, unit or loan the event belongs to. */
  id: string;
  entity: number;
  /** Site event or payment index; 0 otherwise. */
  index: number;
}

/** Mutable working copy used only inside advance(); the input state is never mutated. */
interface World {
  /** The input state, for the fields advance() never changes. */
  base: GameState;
  cash: bigint;
  rngState: number;
  managers: Record<string, Manager>;
  decisions: ManagerDecision[];
  /** Lowest cash a general manager waits for (see lowestWaitCash); null if none waits. */
  waitCash: bigint | null;
  nextId: number;
  reputationBp: number;
  msPerGameDay: number;
  districts: Record<string, District>;
  plots: Record<string, Plot>;
  projects: Record<string, Project>;
  buildings: Record<string, Building>;
  units: Record<string, Unit>;
  inbox: InboxMessage[];
  loans: Loan[];
  credit: CreditHistory;
  milestones: Record<MilestoneKind, Milestone | null>;
  /** Listed units per district and type, built on first use and kept up to date. */
  listed: Map<string, number> | null;
  ledger: LedgerWriter;
  contracts: Record<string, Contract>;
  facilities: Record<string, Facility>;
  sanctions: Sanctions;
  premium: Premium;
  /** Task counters (copied on creation; advance() changes them in place). */
  stats: GameState['stats'];
  research: GameState['research'];
  hazards: GameState['hazards'];
  insurance: GameState['insurance'];
  rivalry: GameState['rivalry'];
  stateWork: GameState['stateWork'];
  desk: GameState['desk'];
  collections: GameState['collections'];
  /** The game seed: waste prices follow from it. */
  seed: number;
  waste: GameState['waste'];
  /** What desk orders are drawn from, made when the first one comes. */
  deskSource: DeskSource | null;
  tasks: GameState['tasks'];
  season: GameState['season'];
  cosmetics: GameState['cosmetics'];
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

/** A rival's purchase of a plot still for sale, if it falls in the window. */
function rivalEvent(plot: Plot, targetMs: number, out: PendingEvent[]): void {
  if (
    plot.owner === 'market' &&
    plot.auction === null &&
    plot.rival !== null &&
    plot.rival.atMs <= targetMs
  ) {
    out.push(event('rivalBuy', plot.rival.atMs, plot.id));
  }
}

/** A facility's opening, protest step and end of seal, if they fall in the window. */
function facilityEvents(facility: Facility, targetMs: number, out: PendingEvent[]): void {
  if (
    facility.status === 'building' &&
    facility.haltedAtMs === null &&
    facility.opensAtMs <= targetMs
  ) {
    out.push(event('facility', facility.opensAtMs, facility.id));
  }
  const protest = facility.protest;
  if (protest !== null && protest.stage !== 'closed' && protest.dueAtMs <= targetMs) {
    out.push(event('protest', protest.dueAtMs, facility.id));
  }
  if (facility.status === 'sealed' && (facility.sealedUntilMs as number) <= targetMs) {
    out.push(event('unseal', facility.sealedUntilMs as number, facility.id));
  }
}

/** A stable number for an id without digits (a district), as an event tie-breaker (FNV-1a). */
export function stableNumber(id: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 16_777_619) >>> 0;
  }
  return hash;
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
  for (const loan of state.loans) {
    if (loan.dueAtMs <= targetMs) {
      events.push(event('loanDue', loan.dueAtMs, loan.id));
    }
  }
  for (const contract of Object.values(state.contracts)) {
    if (contract.status === 'running' && contract.finishAtMs <= targetMs) {
      events.push(event('contract', contract.finishAtMs, contract.id));
    }
    if (contract.setback !== null && contract.setback.atMs <= targetMs) {
      events.push(event('setback', contract.setback.atMs, contract.id));
    }
  }
  for (const plot of Object.values(state.plots)) {
    rivalEvent(plot, targetMs, events);
  }
  for (const facility of Object.values(state.facilities)) {
    facilityEvents(facility, targetMs, events);
  }
  for (const due of improvementsDue(state.districts, state.nowMs, targetMs)) {
    events.push({
      kind: 'improvement',
      atMs: due.atMs,
      rank: RANK.improvement,
      id: due.districtId,
      entity: stableNumber(due.districtId),
      index: IMPROVEMENT_KINDS.indexOf(due.kind),
    });
  }
  const research = state.research.active;
  if (research !== null && research.finishAtMs <= targetMs) {
    events.push(event('research', research.finishAtMs, 'research'));
  }
  if (state.hazards.nextCrisisAtMs <= targetMs) {
    events.push(event('crisis', state.hazards.nextCrisisAtMs, 'crisis'));
  }
  for (const due of rivalryDue(state, targetMs)) events.push(rivalEventOf(due));
  if (state.stateWork.nextOfferAtMs <= targetMs) {
    events.push(stateLookEvent(state.stateWork.nextOfferAtMs));
  }
  if (state.desk.nextOrderAtMs <= targetMs) events.push(deskEvent(state.desk.nextOrderAtMs));
  const { centre } = state.waste;
  if (centre !== null) wasteEvents(centre, state.msPerGameDay, targetMs, events);
  BOOST_KINDS.forEach((kind, index) => {
    const until = state.premium.boosts[kind]?.untilMs ?? null;
    if (until !== null && until > state.nowMs && until <= targetMs) {
      events.push(event('boostEnd', until, `boost${index}`));
    }
  });
  return events.sort(compareEvents);
}

/** A rival move's event; rivals and the poaching attempt have no digits, so they hash. */
function rivalEventOf(due: RivalDue): PendingEvent {
  const byPlot = due.kind === 'auctionEnd' || due.kind === 'armSale';
  return {
    kind: due.kind,
    atMs: due.atMs,
    rank: RANK[due.kind],
    id: due.id,
    entity: byPlot ? idNumber(due.id) : stableNumber(due.id),
    index: 0,
  };
}

/** The state's next look at the company. */
function stateLookEvent(atMs: number): PendingEvent {
  return { kind: 'stateLook', atMs, rank: RANK.stateLook, id: 'state', entity: 0, index: 0 };
}

/** The next order at the contract desk. */
function deskEvent(atMs: number): PendingEvent {
  return { kind: 'deskOrder', atMs, rank: RANK.deskOrder, id: 'desk', entity: 0, index: 0 };
}

/** The next day something is due at the recycling centre, if it falls in the window. */
function wasteEvents(
  centre: WasteCentre,
  msPerGameDay: number,
  targetMs: number,
  out: PendingEvent[],
): void {
  const atMs = nextWasteDay(centre) * msPerGameDay;
  if (atMs <= targetMs) out.push(event('waste', atMs, 'waste0'));
}

/** Queues the events a rival move set going that fall in the window. */
function queueRivalDue(due: readonly RivalDue[], queue: EventQueue, targetMs: number): void {
  for (const item of due) if (item.atMs <= targetMs) queue.push(rivalEventOf(item));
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
  refId: string | null,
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

/** The world as a game state at `atMs`, so manager decisions can run the ordinary reducers. */
function snapshot(world: World, atMs: number): GameState {
  return {
    ...world.base,
    cash: world.cash,
    nextId: world.nextId,
    rngState: world.rngState,
    reputationBp: world.reputationBp,
    plots: world.plots,
    projects: world.projects,
    buildings: world.buildings,
    units: world.units,
    inbox: world.inbox,
    loans: world.loans,
    credit: world.credit,
    milestones: world.milestones,
    managers: world.managers,
    decisions: world.decisions,
    ledger: world.ledger.result(),
    contracts: world.contracts,
    facilities: world.facilities,
    sanctions: world.sanctions,
    premium: world.premium,
    research: world.research,
    hazards: world.hazards,
    insurance: world.insurance,
    rivalry: world.rivalry,
    stateWork: world.stateWork,
    desk: world.desk,
    collections: world.collections,
    waste: world.waste,
    districts: world.districts,
    nowMs: atMs,
  };
}

/** Takes over a state returned by a reducer. Reducers copy what they change, so the world owns it. */
function load(world: World, state: GameState): void {
  world.cash = state.cash;
  world.nextId = state.nextId;
  world.rngState = state.rngState;
  world.reputationBp = state.reputationBp;
  world.plots = state.plots === world.plots ? state.plots : { ...state.plots };
  world.projects = state.projects === world.projects ? state.projects : { ...state.projects };
  // No manager decision adds buildings: world.buildings stays the world's own.
  world.units = state.units === world.units ? state.units : { ...state.units };
  world.inbox = state.inbox === world.inbox ? state.inbox : [...state.inbox];
  world.loans = state.loans;
  world.credit = state.credit;
  world.milestones = state.milestones;
  world.managers = state.managers;
  world.decisions = state.decisions;
  world.waitCash = lowestWaitCash(state.managers);
  world.listed = null;
  world.ledger = new LedgerWriter(state.ledger, world.msPerGameDay);
  world.premium = state.premium;
  world.hazards = state.hazards;
  world.insurance = state.insurance;
  world.waste = state.waste;
}

/** Queues the site events and the finish of a project under construction that fall in the window. */
function queueSite(project: Project, targetMs: number, queue: EventQueue): void {
  if (project.status !== 'under_construction') return;
  project.siteEvents.forEach((site, index) => {
    if (!site.revealed && site.atMs <= targetMs) {
      queue.push(event('siteEvent', site.atMs, project.id, index));
    }
  });
  if (project.finishAtMs <= targetMs) {
    queue.push(event('construction', project.finishAtMs, project.id));
  }
}

/** Queues the sale events (in the window) of units that were listed by a manager decision. */
function queueNewSales(
  world: World,
  before: Record<string, Unit>,
  targetMs: number,
  queue: EventQueue,
) {
  for (const unit of Object.values(world.units)) {
    if (unit.sale !== null && before[unit.id]?.sale !== unit.sale) {
      const generated: PendingEvent[] = [];
      saleEvents(unit, unit.sale, targetMs, generated);
      for (const item of generated) queue.push(item);
    }
  }
}

/** Runs a manager decision at `atMs` and queues whatever it scheduled inside the window. */
function decide(
  world: World,
  atMs: number,
  targetMs: number,
  queue: EventQueue,
  decision: (state: GameState) => GameState,
): void {
  const state = snapshot(world, atMs);
  const next = decision(state);
  if (next === state) return;
  const unitsBefore = world.units;
  const projectsBefore = world.projects;
  load(world, next);
  for (const project of Object.values(world.projects)) {
    if (projectsBefore[project.id] !== project) queueSite(project, targetMs, queue);
  }
  queueNewSales(world, unitsBefore, targetMs, queue);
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

function revealSiteEvent(
  world: World,
  due: PendingEvent,
  queue: EventQueue,
  targetMs: number,
): void {
  const projectId = due.id;
  const index = due.index;
  const project = world.projects[projectId] as Project;
  const site = project.siteEvents[index] as ProjectSiteEvent;
  // Overtime moves events: a queued copy whose time no longer matches is stale.
  if (project.status !== 'under_construction' || site.revealed || site.atMs !== due.atMs) return;
  world.cash -= site.extraCost;
  world.ledger.add(site.atMs, { flow: 'site_events', amount: -site.extraCost, project: projectId });
  const siteEvents = project.siteEvents.map((e, i) => (i === index ? { ...e, revealed: true } : e));
  world.projects[projectId] = { ...project, siteEvents };
  notify(world, site.atMs, 'site_event', projectId, site.extraCost, site.kind);
  // Şantiye all-risk pays physical losses less its deductible.
  const claim = siteClaim(world.insurance, projectId, site);
  if (claim.payout > 0n) {
    world.cash += claim.payout;
    world.insurance = claim.insurance;
    world.ledger.add(site.atMs, {
      flow: 'insurance_payout',
      amount: claim.payout,
      project: projectId,
    });
    notify(world, site.atMs, 'insurance_paid', projectId, claim.payout);
  }
  if (site.delayDays > 0) {
    decide(world, site.atMs, targetMs, queue, (state) => chiefOnDelay(state, projectId));
  }
}

function completeProject(world: World, due: PendingEvent, queue: EventQueue, targetMs: number) {
  const projectId = due.id;
  const project = world.projects[projectId] as Project;
  if (project.status !== 'under_construction' || project.finishAtMs !== due.atMs) return;
  finishProject(world, project, queue, targetMs);
  decide(world, project.finishAtMs, targetMs, queue, (state) =>
    chiefOnCompletion(state, projectId),
  );
}

function finishProject(world: World, project: Project, queue: EventQueue, targetMs: number) {
  const projectId = project.id;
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
  world.stats.projects_finished += 1;
  finishedWork(world, project.districtId, project.finishAtMs);
  const m2 = project.unitIds.reduce((sum, id) => sum + (world.units[id] as Unit).netM2, 0);
  siteWasteComes(world, m2, project.finishAtMs);
  addDevSource(
    world,
    project.districtId,
    `b:${buildingId}`,
    project.finishAtMs,
    buildingPoints(project.quality),
  );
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
  world.milestones = withMilestone(world.milestones, 'first_building', project.finishAtMs);
  // Delivery moves reputation: quality, and on time or late against the promised date.
  const lateDays = Math.ceil(
    Math.max(0, project.finishAtMs - project.plannedFinishAtMs) / world.msPerGameDay,
  );
  const delta = deliveryReputationDeltaBp(project.quality, lateDays);
  setReputation(
    world,
    reputationAfterDelivery(world.reputationBp, project.quality, lateDays),
    project.finishAtMs,
  );
  notify(world, project.finishAtMs, 'reputation', projectId, null, String(delta));
  if (project.saleMode !== 'completion') {
    return;
  }
  // Completion-sale mode: list every unsold unit without an open defect, in unit order.
  const district = marketDistrictAt(
    world.districts[project.districtId] as District,
    project.finishAtMs,
    world.msPerGameDay,
    moodAt(world.hazards, project.finishAtMs, world.msPerGameDay),
  );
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
      reputationBp: world.reputationBp,
      district,
      project: world.projects[projectId] as Project,
      unit,
      listed,
      askingPremiumBp: completed.pricing[unit.type],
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
  closeOfficeIfDone(world, projectId, project.finishAtMs);
}

/** Closes a project's sales office once nothing is left to sell (payroll paid up to `atMs`). */
function closeOfficeIfDone(world: World, projectId: string, atMs: number): void {
  const project = world.projects[projectId] as Project;
  if (project.salesOffice === null) {
    return;
  }
  if (project.unitIds.some((id) => (world.units[id] as Unit).status === 'unsold')) {
    return;
  }
  const closed = closedOffice(project, atMs, world.msPerGameDay);
  world.cash -= closed.paid;
  for (const entry of closed.entries) world.ledger.add(atMs, entry);
  world.projects[projectId] = closed.project;
  notify(world, atMs, 'office_closed', projectId, null);
}

/**
 * Sets the reputation at `atMs`. Walk-in buyers arrive faster or slower from then on: every
 * office's arrival interval is recomputed and the buyers already waiting keep waiting.
 */
function setReputation(world: World, reputationBp: number, atMs: number): void {
  world.reputationBp = reputationBp;
  world.projects = retimeLeads(world, atMs);
}

/** Income settled up to `atMs` (rent, facility income, Patron bonus, payroll) moves into cash. */
function settleWorld(world: World, atMs: number): void {
  const settled = settle(world, atMs, world.msPerGameDay);
  world.units = settled.units;
  world.projects = settled.projects;
  world.managers = settled.managers;
  world.facilities = settled.facilities;
  world.premium = settled.premium;
  world.waste = settled.waste;
  world.cash += settled.rent + settled.bonus + settled.wasteNet - settled.payroll;
  for (const entry of settled.entries) world.ledger.add(atMs, entry);
}

/**
 * A boost ends. Patron: income is settled at its end, so its bonus covers exactly its window.
 * Sales: buyer intervals go back to normal from here on.
 */
function endBoost(world: World, due: PendingEvent): void {
  const kind = BOOST_KINDS[due.entity] as (typeof BOOST_KINDS)[number];
  if (kind === 'patron') settleWorld(world, due.atMs);
  if (kind === 'sales') {
    const premium = { ...world.premium, boosts: { ...world.premium.boosts, sales: null } };
    world.projects = retimeLeads({ ...world, premium }, due.atMs);
  }
  notify(world, due.atMs, 'boost_ended', due.id, null, kind);
}

/**
 * A loan falls due: rent and payroll are settled up to now, then the bank collects principal and
 * interest. If the cash does not cover it the payment counts as late (the balance goes negative).
 */
function loanDue(world: World, loanId: string): void {
  const loan = world.loans.find((l) => l.id === loanId) as Loan;
  settleWorld(world, loan.dueAtMs);
  const due = loanDueAtMaturity(loan);
  const late = world.cash < due;
  world.cash -= due;
  world.ledger.add(loan.dueAtMs, { flow: 'loan_repay', amount: -loan.principal });
  world.ledger.add(loan.dueAtMs, { flow: 'interest', amount: loan.principal - due });
  world.loans = world.loans.filter((l) => l.id !== loanId);
  world.credit = late
    ? { ...world.credit, latePayments: world.credit.latePayments + 1 }
    : { ...world.credit, repaidLoans: world.credit.repaidLoans + 1 };
  notify(world, loan.dueAtMs, late ? 'loan_late' : 'loan_repaid', loanId, due);
}

/** A unit's land and building cost, from the books as they stand now (only with a boost running). */
function unitCost(world: World, unit: Unit): bigint {
  if (!BOOST_KINDS.some((kind) => world.premium.boosts[kind] !== null)) return 0n;
  return unitCostBasis(snapshot(world, world.base.nowMs), unit);
}

function closeSale(world: World, unitId: string): void {
  const unit = world.units[unitId] as Unit;
  const sale = unit.sale as Sale;
  world.units[unitId] = { ...unit, status: 'sold' };
  world.stats.units_sold += 1;
  const project = world.projects[unit.projectId] as Project;
  const bonus = saleBonus(world.premium, unitCost(world, unit), sale.price, sale.closesAtMs);
  if (bonus > 0n) {
    world.cash += bonus;
    world.ledger.add(sale.closesAtMs, { flow: 'boost_bonus', amount: bonus, project: project.id });
  }
  // Pazarlama and the holding's stars: a share of the price on top, once the sale closes.
  const brand = brandSaleBonus(
    sale.price,
    world.research.levels,
    world.base.holding.stars,
    collectionBonus(world.collections.sets).sale,
  );
  if (brand > 0n) {
    world.cash += brand;
    world.ledger.add(sale.closesAtMs, { flow: 'brand_bonus', amount: brand, project: project.id });
  }
  if (world.listed !== null) {
    const key = listedKey(unit.districtId, unit.type);
    world.listed.set(key, (world.listed.get(key) as number) - 1);
  }
  notify(world, sale.closesAtMs, 'unit_sold', unitId, sale.price);
}

function payUnit(world: World, due: PendingEvent, queue: EventQueue, targetMs: number): void {
  const unit = world.units[due.id] as Unit;
  const sale = unit.sale as Sale;
  const payment = sale.payments[due.index] as Payment;
  world.cash += payment.amount;
  world.ledger.add(payment.atMs, {
    flow: 'unit_sales',
    amount: payment.amount,
    project: unit.projectId,
  });
  const payments = sale.payments.map((p, i) => (i === due.index ? { ...p, paid: true } : p));
  world.units[due.id] = { ...unit, sale: { ...sale, payments } };
  // General managers waiting for cash try again once the company has what they wait for.
  if (world.waitCash !== null && world.cash >= world.waitCash) {
    decide(world, payment.atMs, targetMs, queue, managersOnCash);
  }
}

function fileComplaint(world: World, unitId: string): void {
  const unit = world.units[unitId] as Unit;
  const sale = unit.sale as Sale;
  const complaint = sale.complaint as Complaint;
  world.cash -= complaint.amount;
  world.ledger.add(complaint.atMs, {
    flow: 'compensation',
    amount: -complaint.amount,
    project: unit.projectId,
  });
  setReputation(world, reputationAfterComplaint(world.reputationBp), complaint.atMs);
  world.units[unitId] = { ...unit, sale: { ...sale, complaint: { ...complaint, done: true } } };
  notify(world, complaint.atMs, 'complaint', unitId, complaint.amount);
}

/** Finished work counts for its region; a landmark card it earns is reported. */
function finishedWork(world: World, districtId: string, atMs: number): void {
  const { collections, card } = countBuild(world.collections, districtId);
  world.collections = collections;
  if (card !== null && !isSideGame(world.base)) {
    notify(world, atMs, 'card_earned', null, null, LANDMARKS[card.region][card.index]);
  }
}

/** A facility opens: its income has accrued from this instant (see accounts.ts). */
function openFacility(world: World, due: PendingEvent): void {
  const facility = world.facilities[due.id] as Facility;
  // A halt or a seal moved the opening: a queued copy whose time no longer matches is stale.
  if (
    facility.status !== 'building' ||
    facility.haltedAtMs !== null ||
    facility.opensAtMs !== due.atMs
  ) {
    return;
  }
  setFacility(world, { ...facility, status: 'open', sealedUntilMs: null });
  finishedWork(world, facility.districtId, facility.opensAtMs);
  notify(world, facility.opensAtMs, 'facility_opened', facility.id, facility.monthlyIncome);
  addDevSource(
    world,
    facility.districtId,
    `f:${facility.id}`,
    facility.opensAtMs,
    facilityPoints(facility.kind),
  );
}

/**
 * Adds a development source to a district (none for zero points) and tells the player when the
 * district's level rises with it.
 */
function addDevSource(world: World, districtId: string, ref: string, atMs: number, points: number) {
  const district = world.districts[districtId];
  if (district === undefined || points === 0) return;
  const next = withDevSource(district, { ref, atMs, points });
  world.districts = { ...world.districts, [districtId]: next };
  levelNews(world, next, atMs);
}

function levelNews(world: World, district: District, atMs: number): void {
  if (levelRoseAt(district, atMs)) {
    const level = districtLevelAt(district, atMs);
    notify(world, atMs, 'district_level', district.id, null, String(level));
  }
}

/** The running research is done: its level counts from its finish time on. */
function researchDone(world: World): void {
  const active = world.research.active as NonNullable<GameState['research']['active']>;
  world.research = {
    levels: { ...world.research.levels, [active.id]: active.level },
    active: null,
  };
  notify(world, active.finishAtMs, 'research_done', null, null, `${active.id}:${active.level}`);
}

/** A neighbourhood project finished: it already counts from its time; tell the player. */
function finishImprovement(world: World, due: PendingEvent): void {
  const district = world.districts[due.id] as District;
  notify(world, due.atMs, 'improvement_done', district.id, null, IMPROVEMENT_KINDS[due.index]);
  levelNews(world, district, due.atMs);
}

function setFacility(world: World, facility: Facility): void {
  world.facilities = { ...world.facilities, [facility.id]: facility };
}

/** Queues whatever the facility now has due inside the window. */
function queueFacility(world: World, facilityId: string, targetMs: number, queue: EventQueue) {
  const generated: PendingEvent[] = [];
  facilityEvents(world.facilities[facilityId] as Facility, targetMs, generated);
  for (const item of generated) queue.push(item);
}

/** Draws a chance (bp) from the game's random sequence. */
function roll(world: World, bp: number): boolean {
  const rng = createRng(world.rngState);
  const hit = rollBp(rng, bp);
  world.rngState = rng.state();
  return hit;
}

function pay(world: World, atMs: number, flow: 'protests' | 'fines', amount: bigint, id: string) {
  world.cash -= amount;
  world.ledger.add(atMs, { flow, amount: -amount, project: id });
}

/** The next step of a protest: it starts, goes to court, gets its verdict or its inspection. */
function protestStep(world: World, due: PendingEvent, queue: EventQueue, targetMs: number): void {
  const facility = world.facilities[due.id] as Facility;
  const protest = facility.protest as Protest;
  // An answer moved the step: a queued copy whose time no longer matches is stale.
  if (protest.stage === 'closed' || protest.dueAtMs !== due.atMs) return;
  const atMs = due.atMs;
  const day = world.msPerGameDay;
  switch (protest.stage) {
    case 'pending':
      // The protest starts: the build halts until the company answers.
      setFacility(world, {
        ...facility,
        haltedAtMs: atMs,
        protest: { ...protest, stage: 'open', dueAtMs: atMs + PROTESTS.answerDays * day },
      });
      notify(
        world,
        atMs,
        'protest_started',
        facility.id,
        protest.settlement,
        protest.villagers ? 'villagers' : 'residents',
      );
      break;
    case 'open': {
      // No answer in time: the case goes to court on its own.
      const fee = legalFee(facility.cost);
      pay(world, atMs, 'protests', fee, facility.id);
      setFacility(world, {
        ...facility,
        protest: {
          ...protest,
          stage: 'court',
          answer: 'legal',
          dueAtMs: atMs + PROTESTS.courtDays * day,
        },
      });
      notify(world, atMs, 'protest_court', facility.id, fee, 'auto');
      break;
    }
    case 'court':
      verdict(world, facility, protest, atMs);
      break;
    case 'inspection':
      inspect(world, facility, protest, atMs);
      break;
  }
  queueFacility(world, facility.id, targetMs, queue);
}

/** The court rules; construction resumes either way. */
function verdict(world: World, facility: Facility, protest: Protest, atMs: number): void {
  const won = roll(world, PROTESTS.courtWinBp);
  let owed: bigint | null = null;
  if (!won) {
    owed = courtCompensation(protest.settlement);
    pay(world, atMs, 'protests', owed, facility.id);
  }
  setFacility(world, {
    ...resumed(facility, atMs),
    protest: { ...protest, stage: 'closed', outcome: won ? 'won' : 'lost' },
  });
  const delta = won ? PROTESTS.reputationWinBp : PROTESTS.reputationLossBp;
  setReputation(world, clampReputation(world.reputationBp + delta), atMs);
  notify(world, atMs, 'court_verdict', facility.id, owed, won ? 'won' : 'lost');
}

/**
 * The state inspects a site whose impact report was forged. Found: a fine, lost reputation, the
 * facility sealed (an open one stops earning, a building one opens later) and a ban that grows
 * with every offence.
 */
function inspect(world: World, facility: Facility, protest: Protest, atMs: number): void {
  const sanctions = world.sanctions;
  if (!roll(world, detectionChanceBp(sanctions.offences))) {
    setFacility(world, { ...facility, protest: { ...protest, stage: 'closed', outcome: 'clean' } });
    notify(world, atMs, 'inspection_clean', facility.id, null);
    return;
  }
  const fine = cheatFine(facility.cost);
  pay(world, atMs, 'fines', fine, facility.id);
  const offences = sanctions.offences + 1;
  const days = banDays(offences);
  world.sanctions = {
    offences,
    banUntilMs: Math.max(sanctions.banUntilMs, atMs + days * world.msPerGameDay),
    lastFine: fine,
    appealUsed: false,
    compensationUsed: false,
  };
  const sealMs = PROTESTS.sealDays * world.msPerGameDay;
  // An open facility's income is settled up to the seal; it earns nothing while sealed.
  if (facility.status === 'open') settleWorld(world, atMs);
  const current = world.facilities[facility.id] as Facility;
  setFacility(world, {
    ...current,
    status: current.status === 'open' ? 'sealed' : current.status,
    opensAtMs: current.opensAtMs + sealMs,
    sealedUntilMs: atMs + sealMs,
    protest: { ...protest, stage: 'closed', outcome: 'caught' },
  });
  setReputation(world, clampReputation(world.reputationBp + PROTESTS.reputationCaughtBp), atMs);
  notify(world, atMs, 'cheat_caught', facility.id, fine, String(days));
}

/** The seal of an open facility lifts: it earns again from now on. */
function unseal(world: World, due: PendingEvent): void {
  const facility = world.facilities[due.id] as Facility;
  setFacility(world, { ...facility, status: 'open', sealedUntilMs: null });
  notify(world, due.atMs, 'facility_unsealed', facility.id, facility.monthlyIncome);
}

/**
 * A contract is done: the bid is paid in, less a fee for each day late. Delivery on time or late
 * goes on the state's record; a private client's opinion moves the reputation instead. An event a
 * quake or a setback moved later is stale and skipped.
 */
function finishContract(world: World, due: PendingEvent): void {
  const contractId = due.id;
  const contract = world.contracts[contractId] as Contract;
  if (contract.status !== 'running' || contract.finishAtMs !== due.atMs) return;
  const { paid, fee, lateDays } = deliveryOf(contract, world.msPerGameDay);
  finishedWork(world, contract.districtId, due.atMs);
  siteWasteComes(world, Math.floor((contract.m2 * contract.shareBp) / BP_ONE), due.atMs);
  if (lateDays === 0) {
    world.collections = { ...world.collections, delivered: world.collections.delivered + 1 };
  }
  if (contract.client !== null) {
    const delta = lateDays > 0 ? DESK.lateReputationBp : DESK.onTimeReputationBp;
    setReputation(world, clampReputation(world.reputationBp + delta), due.atMs);
  } else if (lateDays > 0) {
    world.stateWork = { ...world.stateWork, late: world.stateWork.late + 1 };
  } else {
    world.stateWork = { ...world.stateWork, onTime: world.stateWork.onTime + 1 };
  }
  if (lateDays > 0) notify(world, due.atMs, 'contract_late', contractId, fee, String(lateDays));
  world.cash += paid;
  world.ledger.add(contract.finishAtMs, {
    flow: 'contract_income',
    amount: paid,
    project: contractId,
  });
  world.contracts = { ...world.contracts, [contractId]: { ...contract, status: 'completed' } };
  notify(world, contract.finishAtMs, 'contract_done', contractId, paid);
}

/** A private job's setback: the work finishes later, the due date stays. */
function contractSetback(
  world: World,
  due: PendingEvent,
  queue: EventQueue,
  targetMs: number,
): void {
  const contract = world.contracts[due.id] as Contract;
  const { days } = contract.setback as { days: number };
  const finishAtMs = contract.finishAtMs + days * world.msPerGameDay;
  world.contracts = { ...world.contracts, [due.id]: { ...contract, finishAtMs, setback: null } };
  notify(world, due.atMs, 'order_delayed', due.id, null, String(days));
  if (finishAtMs <= targetMs) queue.push(event('contract', finishAtMs, due.id));
}

/** A private client brings an order to the desk; the next one is queued. */
function deskOrder(world: World, atMs: number, queue: EventQueue, targetMs: number): void {
  // Districts open and prices move only between advances, so one source serves them all.
  world.deskSource ??= deskSource(world.base);
  world.desk = orderComes(world, world.deskSource, atMs);
  if (world.desk.nextOrderAtMs <= targetMs) queue.push(deskEvent(world.desk.nextOrderAtMs));
}

/** Settles the waste business up to `atMs`, on its own: nothing else is touched. */
function settleWasteAt(world: World, atMs: number): WasteCentre | null {
  const { waste, entries } = settleWaste(world, atMs, world.msPerGameDay);
  world.waste = waste;
  world.cash += cashOf(entries);
  for (const entry of entries) world.ledger.add(atMs, entry);
  return waste.centre;
}

/** The waste a finished site leaves goes to the company's own recycling centre, if it works. */
function siteWasteComes(world: World, m2: number, atMs: number): void {
  const centre = settleWasteAt(world, atMs);
  if (centre === null || centre.level === 0) return;
  world.waste = { ...world.waste, centre: withWaste(centre, siteWaste(m2)) };
}

/** A level is done, contracts end or inspectors visit the recycling centre (see wasteCentre.ts). */
function wasteDay(world: World, atMs: number, queue: EventQueue, targetMs: number): void {
  const settled = settleWasteAt(world, atMs) as WasteCentre;
  const next = wasteDayComes(settled, dayNumber(atMs, world.msPerGameDay), {
    density: wasteDensity(settled.districtId),
    reputationBp: world.reputationBp,
  });
  world.waste = { ...world.waste, centre: next.centre };
  world.cash += cashOf(next.entries);
  for (const entry of next.entries) world.ledger.add(atMs, entry);
  if (next.reputationBp !== world.reputationBp) setReputation(world, next.reputationBp, atMs);
  for (const n of next.news) notify(world, atMs, n.kind, n.refId, n.amount, n.detail);
  const generated: PendingEvent[] = [];
  wasteEvents(next.centre, world.msPerGameDay, targetMs, generated);
  for (const item of generated) queue.push(item);
}

/** The state looks at the company: it may make an offer; the next look is queued. */
function stateLook(world: World, atMs: number, queue: EventQueue, targetMs: number): void {
  const { stateWork, offer } = stateLooks(
    {
      reputationBp: world.reputationBp,
      stateWork: world.stateWork,
      sanctions: world.sanctions,
      districts: world.districts,
      market: world.base.market,
      facilities: world.facilities,
      country: world.base.country,
      msPerGameDay: world.msPerGameDay,
    },
    atMs,
  );
  world.stateWork = stateWork;
  if (offer !== null)
    notify(world, atMs, 'state_offer', offer.id, offer.price, `${offer.kind}:${offer.districtId}`);
  if (stateWork.nextOfferAtMs <= targetMs) queue.push(stateLookEvent(stateWork.nextOfferAtMs));
}

/**
 * A rival's interest in a plot comes due: it opens an open auction (see rivalryEvents.ts), or the
 * interest lapses if its company is bankrupt or cannot carry the plot.
 */
function rivalOpens(world: World, plotId: string, queue: EventQueue, targetMs: number): void {
  const plot = world.plots[plotId] as Plot;
  queueRivalDue(rivalBids(world, plotId, (plot.rival as { atMs: number }).atMs), queue, targetMs);
}

/** An auction ends; a plot a rival won is replaced on the market by a new one of its district. */
function auctionEnds(world: World, due: PendingEvent, queue: EventQueue, targetMs: number): void {
  const { due: next, relist } = endAuction(world, due.id, due.atMs);
  queueRivalDue(next, queue, targetMs);
  if (relist) listInPlaceOf(world, world.plots[due.id] as Plot, due.atMs, queue, targetMs);
}

/**
 * A new plot of the same district comes on the market in place of one a rival bought (with its own
 * rival interest, if any).
 */
function listInPlaceOf(
  world: World,
  plot: Plot,
  atMs: number,
  queue: EventQueue,
  targetMs: number,
): void {
  const seed = findDistrict(plot.districtId) as DistrictSeed;
  // Land of a developed district is listed dearer (see development.ts).
  const district = world.districts[plot.districtId] as District;
  const level = districtLevelAt(district, atMs);
  const priced = {
    ...seed,
    landBasePricePerM2: developedLandPrice(seed.landBasePricePerM2, level),
  };
  const rng = createRng(world.rngState);
  const id = newId(world, 'p');
  const fresh = generatePlot(rng, priced, id, atMs);
  world.rngState = rng.state();
  world.plots[id] = {
    ...fresh,
    rival: rivalInterestFor(world.base.seed, id, atMs, world.msPerGameDay, world.base.country),
  };
  const generated: PendingEvent[] = [];
  rivalEvent(world.plots[id] as Plot, targetMs, generated);
  for (const item of generated) queue.push(item);
}

/**
 * A crisis strikes (see hazards.ts) and applies to the world, sites it delayed are queued again, and the next crisis is queued if it falls in the window.
 */
function crisisStrikes(world: World, due: PendingEvent, queue: EventQueue, targetMs: number) {
  // The crisis sees an empty inbox and its messages are added to the world's (no copying). It pays
  // the rent of the tenants it sends away itself; everything else accrues on as before.
  // Rival companies pay interest at the old rates up to the strike.
  settleArms(world, due.atMs);
  const state: GameState = { ...stateOf(world, due.atMs), inbox: [] };
  const next = strikeCrisis(state);
  // Changed records are fresh copies made by the crisis, so the world can own them.
  world.units = next.units;
  world.premium = next.premium;
  world.cash = next.cash;
  world.ledger = new LedgerWriter(next.ledger, world.msPerGameDay);
  world.inbox.push(...next.inbox);
  world.nextId = next.nextId;
  world.hazards = next.hazards;
  world.insurance = next.insurance;
  if (next.contracts !== state.contracts) {
    world.contracts = next.contracts;
    for (const c of Object.values(world.contracts)) {
      if (state.contracts[c.id] !== c && c.finishAtMs <= targetMs) {
        queue.push(event('contract', c.finishAtMs, c.id));
      }
    }
  }
  if (next.projects !== state.projects) {
    world.projects = next.projects;
    for (const project of Object.values(world.projects)) {
      if (state.projects[project.id] !== project) queueSite(project, targetMs, queue);
    }
  }
  if (world.hazards.nextCrisisAtMs <= targetMs) {
    queue.push(event('crisis', world.hazards.nextCrisisAtMs, 'crisis'));
  }
  // A rate shock brings rival companies' default closer.
  queueRivalDue(armsDefaultDue(world), queue, targetMs);
}

/**
 * Advances the game clock by `elapsedMs`, applying every event that falls in the window. Tasks
 * close at the first calendar day that starts in the window and open again at the last one (see
 * seasons.ts): at most two calendar events, whatever the window's length.
 */
export function advance(state: GameState, elapsedMs: number): GameState {
  assertElapsed(elapsedMs);
  const targetMs = state.nowMs + elapsedMs;
  const events = dueEvents(state, targetMs);
  const cuts = calendarBoundaries(state, targetMs);
  cuts.forEach((atMs, index) => {
    events.push({ kind: 'calendar', atMs, rank: RANK.calendar, id: 'calendar', entity: 0, index });
  });
  events.sort(compareEvents);
  if (events.length === 0) {
    return {
      ...state,
      nowMs: targetMs,
      ledger: trimLedger(state.ledger, targetMs, state.msPerGameDay),
    };
  }
  const world: World = {
    base: state,
    cash: state.cash,
    rngState: state.rngState,
    managers: state.managers,
    decisions: state.decisions,
    waitCash: lowestWaitCash(state.managers),
    nextId: state.nextId,
    reputationBp: state.reputationBp,
    msPerGameDay: state.msPerGameDay,
    districts: state.districts,
    plots: { ...state.plots },
    projects: { ...state.projects },
    buildings: { ...state.buildings },
    units: { ...state.units },
    inbox: [...state.inbox],
    loans: state.loans,
    credit: state.credit,
    milestones: state.milestones,
    listed: null,
    ledger: new LedgerWriter(state.ledger, state.msPerGameDay),
    contracts: state.contracts,
    facilities: state.facilities,
    sanctions: state.sanctions,
    premium: state.premium,
    stats: { ...state.stats },
    research: state.research,
    hazards: state.hazards,
    insurance: state.insurance,
    rivalry: state.rivalry,
    stateWork: state.stateWork,
    desk: state.desk,
    deskSource: null,
    collections: state.collections,
    seed: state.seed,
    waste: state.waste,
    tasks: state.tasks,
    season: state.season,
    cosmetics: state.cosmetics,
  };
  const queue = new EventQueue(events);
  // A calendar day's rewards are priced once for the whole window (net worth walks every unit).
  let worth: AdCash | null = null;
  const adCash: AdCash = () => (worth ??= adCashOf(stateOf(world, world.base.nowMs)))();
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    switch (next.kind) {
      case 'survey':
        revealSurvey(world, next.id);
        break;
      case 'siteEvent':
        revealSiteEvent(world, next, queue, targetMs);
        break;
      case 'construction':
        completeProject(world, next, queue, targetMs);
        break;
      case 'saleClose':
        closeSale(world, next.id);
        break;
      case 'payment':
        payUnit(world, next, queue, targetMs);
        break;
      case 'complaint':
        fileComplaint(world, next.id);
        break;
      case 'loanDue':
        loanDue(world, next.id);
        break;
      case 'contract':
        finishContract(world, next);
        break;
      case 'setback':
        contractSetback(world, next, queue, targetMs);
        break;
      case 'deskOrder':
        deskOrder(world, next.atMs, queue, targetMs);
        break;
      case 'stateLook':
        stateLook(world, next.atMs, queue, targetMs);
        break;
      case 'rivalBuy':
        rivalOpens(world, next.id, queue, targetMs);
        break;
      case 'auctionEnd':
        auctionEnds(world, next, queue, targetMs);
        break;
      case 'armSale':
        queueRivalDue(armSells(world, next.id, next.atMs), queue, targetMs);
        break;
      case 'armDefault':
        queueRivalDue(armDefaults(world, next.id, next.atMs), queue, targetMs);
        break;
      case 'armRefound':
        armRefounds(world, next.id, next.atMs);
        break;
      case 'poach':
        queueRivalDue(poachAttempt(world, next.atMs), queue, targetMs);
        break;
      case 'poachEnd':
        poachEnds(world, next.atMs);
        world.waitCash = lowestWaitCash(world.managers);
        break;
      case 'facility':
        openFacility(world, next);
        break;
      case 'boostEnd':
        endBoost(world, next);
        break;
      case 'protest':
        protestStep(world, next, queue, targetMs);
        break;
      case 'unseal':
        unseal(world, next);
        break;
      case 'waste':
        wasteDay(world, next.atMs, queue, targetMs);
        break;
      case 'improvement':
        finishImprovement(world, next);
        break;
      case 'calendar':
        calendarDay(world, next, cuts.length - 1, adCash);
        break;
      case 'research':
        researchDone(world);
        break;
      case 'crisis':
        crisisStrikes(world, next, queue, targetMs);
        break;
    }
  }
  world.ledger.trim(targetMs);
  return stateOf(world, targetMs);
}

/** The state the working copy stands for at `nowMs`. */
function stateOf(world: World, nowMs: number): GameState {
  return {
    ...world.base,
    cash: world.cash,
    nextId: world.nextId,
    reputationBp: world.reputationBp,
    plots: world.plots,
    projects: world.projects,
    buildings: world.buildings,
    units: world.units,
    inbox: world.inbox,
    loans: world.loans,
    credit: world.credit,
    milestones: world.milestones,
    rngState: world.rngState,
    managers: world.managers,
    decisions: world.decisions,
    ledger: world.ledger.result(),
    contracts: world.contracts,
    facilities: world.facilities,
    sanctions: world.sanctions,
    premium: world.premium,
    districts: world.districts,
    stats: world.stats,
    research: world.research,
    hazards: world.hazards,
    insurance: world.insurance,
    rivalry: world.rivalry,
    stateWork: world.stateWork,
    desk: world.desk,
    collections: world.collections,
    waste: world.waste,
    tasks: world.tasks,
    season: world.season,
    cosmetics: world.cosmetics,
    nowMs,
  };
}

/**
 * A calendar day starts: tasks of ended periods are settled (paid into cash, gold and season XP),
 * and at the last day of the window the current ones are given.
 */
function calendarDay(world: World, due: PendingEvent, last: number, adCash: AdCash): void {
  const next = refreshCalendar(stateOf(world, due.atMs), due.index === last, adCash);
  world.cash = next.cash;
  world.ledger = new LedgerWriter(next.ledger, world.msPerGameDay);
  world.inbox = [...next.inbox];
  world.nextId = next.nextId;
  world.premium = next.premium;
  world.stats = { ...next.stats };
  world.tasks = next.tasks;
  world.season = next.season;
  world.cosmetics = next.cosmetics;
}
