/**
 * Sales: asking prices per unit type, the sales office with its agents, and negotiation with
 * walk-in buyers (the Part 4 negotiation engine, buyer side). All maths comes from packages/economy.
 */
import { withEntries, type Entry } from './ledger';
import {
  OWNER_TRAITS,
  SALES_OFFICE,
  UNIT_TYPES,
  anchorAfterLead,
  boostCovers,
  boostedLeadIntervalMs,
  createBuyerNegotiator,
  createRng,
  leadIntervalMs,
  randomInt,
  reanchorLeads,
  respondToAsk,
  salesOfficeCost,
  waitingLeads,
  type UnitType,
} from '@tycoon/economy';
import { restartPayroll } from './accounts';
import { marketDistrict } from './development';
import { GameError, mustFind } from './errors';
import { OWNER_FIRST_NAMES, OWNER_LAST_NAMES, PRICING_RANGE_BP } from './game.config';
import { allocateId } from './ids';
import { officeSale, referencePrice, unitsOnSale } from './market';
import type { BuyerTalk, GameState, Premium, Project, SalesOffice, Unit } from './types';

/** Walk-in buyer interval of an office at `atMs`: faster while the Sales boost runs. */
export function officeLeadIntervalMs(
  agents: number,
  reputationBp: number,
  msPerGameDay: number,
  premium: Premium,
  atMs: number,
): number {
  const interval = leadIntervalMs(agents, reputationBp, msPerGameDay);
  return boostCovers(premium.boosts.sales, atMs) ? boostedLeadIntervalMs(interval) : interval;
}

/**
 * Every open office with its buyer interval recomputed at `atMs` (after a reputation change or
 * when the Sales boost starts or ends); buyers already waiting keep waiting.
 */
export function retimeLeads(
  world: Pick<GameState, 'projects' | 'reputationBp' | 'msPerGameDay' | 'premium'>,
  atMs: number,
): Record<string, Project> {
  const projects = { ...world.projects };
  for (const project of Object.values(world.projects)) {
    const office = project.salesOffice;
    if (office === null) continue;
    const interval = officeLeadIntervalMs(
      office.agents,
      world.reputationBp,
      world.msPerGameDay,
      world.premium,
      atMs,
    );
    projects[project.id] = {
      ...project,
      salesOffice: {
        ...office,
        leadIntervalMs: interval,
        leadsAnchorMs: reanchorLeads(office.leadsAnchorMs, atMs, office.leadIntervalMs, interval),
      },
    };
  }
  return projects;
}

function withProject(state: GameState, project: Project): GameState {
  return { ...state, projects: { ...state.projects, [project.id]: project } };
}

function openOffice(
  state: GameState,
  projectId: string,
): { project: Project; office: SalesOffice } {
  const project = mustFind(state.projects, projectId, 'Project');
  if (project.salesOffice === null) {
    throw new GameError('NO_OFFICE', `Project ${projectId} has no sales office`);
  }
  return { project, office: project.salesOffice };
}

/** Sets the asking premium (bp above or below market) for one unit type of a project. */
export function setPricing(
  state: GameState,
  projectId: string,
  type: UnitType,
  premiumBp: number,
): GameState {
  const project = mustFind(state.projects, projectId, 'Project');
  if (
    !UNIT_TYPES.includes(type) ||
    !Number.isSafeInteger(premiumBp) ||
    premiumBp < PRICING_RANGE_BP.min ||
    premiumBp > PRICING_RANGE_BP.max
  ) {
    throw new GameError('INVALID_INPUT', 'Asking premium out of range');
  }
  return withProject(state, { ...project, pricing: { ...project.pricing, [type]: premiumBp } });
}

/** True while the project still has units the company could sell (not yet listed). */
export function hasUnitsToSell(state: GameState, project: Project): boolean {
  return project.unitIds.some((id) => state.units[id]?.status === 'unsold');
}

/** Opens a sales office with a show flat and one agent; walk-in buyers start arriving. */
export function openSalesOffice(state: GameState, projectId: string): GameState {
  const project = mustFind(state.projects, projectId, 'Project');
  if (project.salesOffice !== null) {
    throw new GameError('OFFICE_OPEN', `Project ${projectId} already has a sales office`);
  }
  if (!hasUnitsToSell(state, project)) {
    throw new GameError('NOTHING_TO_SELL', `Project ${projectId} has no unit left to sell`);
  }
  const cost = salesOfficeCost(project.unitIds.length);
  if (state.cash < cost) {
    throw new GameError('INSUFFICIENT_CASH', 'Not enough cash for a sales office');
  }
  const office: SalesOffice = {
    openedAtMs: state.nowMs,
    agents: 1,
    leadIntervalMs: officeLeadIntervalMs(
      1,
      state.reputationBp,
      state.msPerGameDay,
      state.premium,
      state.nowMs,
    ),
    leadsAnchorMs: state.nowMs,
    payrollSinceMs: state.nowMs,
    payrollPaid: 0n,
    talk: null,
  };
  return withProject(
    withEntries(state, [{ flow: 'sales_office', amount: -cost, project: projectId }]),
    { ...project, salesOffice: office },
  );
}

/** Hires or lets go of agents (1..max). Payroll is settled first; waiting buyers keep waiting. */
export function setAgents(state: GameState, projectId: string, agents: number): GameState {
  const { project, office } = openOffice(state, projectId);
  if (!Number.isSafeInteger(agents) || agents < 1 || agents > SALES_OFFICE.maxAgents) {
    throw new GameError('INVALID_INPUT', `Agents must be 1..${SALES_OFFICE.maxAgents}`);
  }
  const settled = restartPayroll(office, state.nowMs, state.msPerGameDay, projectId);
  const interval = officeLeadIntervalMs(
    agents,
    state.reputationBp,
    state.msPerGameDay,
    state.premium,
    state.nowMs,
  );
  const next: SalesOffice = {
    ...settled.office,
    agents,
    leadIntervalMs: interval,
    leadsAnchorMs: reanchorLeads(
      office.leadsAnchorMs,
      state.nowMs,
      office.leadIntervalMs,
      interval,
    ),
  };
  return withProject(withEntries(state, settled.entries), { ...project, salesOffice: next });
}

/**
 * Closes a project's sales office: payroll is paid up to now and any conversation ends. Returns
 * the projects map and the payroll paid; used by the reducer and by advance().
 */
export function closedOffice(
  project: Project,
  nowMs: number,
  msPerGameDay: number,
): { project: Project; paid: bigint; entries: Entry[] } {
  const office = project.salesOffice as SalesOffice;
  const { paid, entries } = restartPayroll(office, nowMs, msPerGameDay, project.id);
  return { project: { ...project, salesOffice: null }, paid, entries };
}

/** Closes a project's sales office. */
export function closeSalesOffice(state: GameState, projectId: string): GameState {
  const { project } = openOffice(state, projectId);
  const closed = closedOffice(project, state.nowMs, state.msPerGameDay);
  return withProject(withEntries(state, closed.entries), closed.project);
}

/** Walk-in buyers waiting at a project's sales office now (0 without an office). */
export function buyersWaiting(state: GameState, project: Project): number {
  const office = project.salesOffice;
  if (office === null) {
    return 0;
  }
  return waitingLeads(office.leadsAnchorMs, state.nowMs, office.leadIntervalMs);
}

/** Clock time when the next walk-in buyer arrives (null without an office or when the room is full). */
export function nextBuyerAtMs(state: GameState, project: Project): number | null {
  const office = project.salesOffice;
  if (office === null || buyersWaiting(state, project) >= SALES_OFFICE.maxWaitingLeads) {
    return null;
  }
  const arrived = Math.max(
    0,
    Math.floor((state.nowMs - office.leadsAnchorMs) / office.leadIntervalMs),
  );
  return office.leadsAnchorMs + (arrived + 1) * office.leadIntervalMs;
}

/** Price a broker listing of the unit would fetch now, with the project's asking premium. */
export function unitReferencePrice(state: GameState, unit: Unit): bigint {
  const project = mustFind(state.projects, unit.projectId, 'Project');
  return referencePrice({
    nowMs: state.nowMs,
    msPerGameDay: state.msPerGameDay,
    reputationBp: state.reputationBp,
    district: marketDistrict(state, unit.districtId),
    project,
    unit,
    listed: unitsOnSale(state, unit),
    askingPremiumBp: 0,
    disclose: false,
  });
}

/**
 * Takes the next waiting buyer to a unit of the project. The buyer is rolled now with the seeded
 * RNG: a trait, a hidden highest price around what a listing would fetch (moved by reputation) and
 * an opening bid. A unit with a known, unresolved defect must be repaired or listed with disclosure.
 */
export function startBuyerTalk(state: GameState, projectId: string, unitId: string): GameState {
  const { project, office } = openOffice(state, projectId);
  if (office.talk !== null) {
    throw new GameError('TALK_IN_PROGRESS', 'A buyer is already in the office');
  }
  const unit = mustFind(state.units, unitId, 'Unit');
  if (unit.projectId !== projectId || unit.status !== 'unsold') {
    throw new GameError('UNIT_NOT_AVAILABLE', `Unit ${unitId} is not available`);
  }
  if (unit.defect !== null && unit.defect.found && unit.defect.resolution === 'none') {
    throw new GameError('OPEN_DEFECT', `Unit ${unitId} has a known defect`);
  }
  if (buyersWaiting(state, project) === 0) {
    throw new GameError('NO_BUYER_WAITING', 'No buyer is waiting');
  }
  const rng = createRng(state.rngState);
  const first = OWNER_FIRST_NAMES[randomInt(rng, OWNER_FIRST_NAMES.length)] as string;
  const last = OWNER_LAST_NAMES[randomInt(rng, OWNER_LAST_NAMES.length)] as string;
  const trait = OWNER_TRAITS[randomInt(rng, OWNER_TRAITS.length)] as (typeof OWNER_TRAITS)[number];
  const talk: BuyerTalk = {
    unitId,
    name: `${first} ${last}`,
    negotiator: createBuyerNegotiator(
      rng,
      unitReferencePrice(state, unit),
      trait,
      state.reputationBp,
    ),
    lastAsk: null,
    lastOutcome: null,
  };
  const next: SalesOffice = {
    ...office,
    leadsAnchorMs: anchorAfterLead(office.leadsAnchorMs, state.nowMs, office.leadIntervalMs),
    talk,
  };
  return withProject({ ...state, rngState: rng.state() }, { ...project, salesOffice: next });
}

/**
 * Names an asking price to the buyer in the office. The buyer accepts (the unit is sold to them;
 * the deed is signed after the paperwork days), counters with a higher bid, is insulted, or leaves.
 */
export function askBuyer(state: GameState, projectId: string, ask: bigint): GameState {
  const { project, office } = openOffice(state, projectId);
  const talk = office.talk;
  if (talk === null) {
    throw new GameError('NO_TALK', 'No buyer is in the office');
  }
  if (ask <= 0n) {
    throw new GameError('INVALID_INPUT', 'Ask must be positive');
  }
  const { negotiator, outcome } = respondToAsk(talk.negotiator, ask);
  if (outcome.kind === 'refused') {
    return withProject(state, { ...project, salesOffice: { ...office, talk: null } });
  }
  if (outcome.kind !== 'accepted') {
    const answered: BuyerTalk = { ...talk, negotiator, lastAsk: ask, lastOutcome: outcome };
    return withProject(state, { ...project, salesOffice: { ...office, talk: answered } });
  }
  const unit = state.units[talk.unitId] as Unit;
  const sale = officeSale(unit, project, outcome.price, state.nowMs, state.msPerGameDay);
  const sold: GameState = {
    ...state,
    units: { ...state.units, [unit.id]: { ...unit, status: 'listed', sale } },
  };
  return afterUnitCommitted(
    withProject(sold, { ...project, salesOffice: { ...office, talk: null } }),
    unit,
  );
}

/** The buyer leaves without a deal. */
export function endBuyerTalk(state: GameState, projectId: string): GameState {
  const { project, office } = openOffice(state, projectId);
  if (office.talk === null) {
    throw new GameError('NO_TALK', 'No buyer is in the office');
  }
  return withProject(state, { ...project, salesOffice: { ...office, talk: null } });
}

/**
 * After a unit of a project was listed, sold or rented: a conversation about it ends, and once the
 * project has nothing left to sell its office closes (payroll paid up to now).
 */
export function afterUnitCommitted(state: GameState, unit: Unit): GameState {
  const project = state.projects[unit.projectId] as Project;
  const office = project.salesOffice;
  if (office === null) {
    return state;
  }
  if (hasUnitsToSell(state, project)) {
    if (office.talk?.unitId !== unit.id) {
      return state;
    }
    return withProject(state, { ...project, salesOffice: { ...office, talk: null } });
  }
  const closed = closedOffice(project, state.nowMs, state.msPerGameDay);
  const alloc = allocateId(
    withEntries(state, [{ flow: 'agents', amount: -closed.paid, project: project.id }]),
    'm',
  );
  return withProject(
    {
      ...alloc.state,
      inbox: [
        ...state.inbox,
        {
          id: alloc.id,
          atMs: state.nowMs,
          kind: 'office_closed',
          refId: project.id,
          amount: null,
          read: false,
        },
      ],
    },
    closed.project,
  );
}
