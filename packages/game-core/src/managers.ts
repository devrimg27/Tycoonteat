/**
 * Managers: the recruiter's candidates, hiring, firing and assigning managers to districts, the
 * district policies they work within, experience and salary demands, and the decision log with its
 * daily inbox digest.
 */
import { withEntries } from './ledger';
import {
  MANAGERS,
  QUALITY_LEVELS,
  SALE_MODES,
  SUBCONTRACTOR_TIERS,
  createRng,
  levelForXp,
  raisedSalary,
  randomInt,
  rollCandidate,
  severancePay,
  type ManagerRole,
} from '@tycoon/economy';
import { restartSalary } from './accounts';
import { GameError, mustFind } from './errors';
import { DEFAULT_CASH_RESERVE, OWNER_FIRST_NAMES, OWNER_LAST_NAMES } from './game.config';
import { allocateId } from './ids';
import type {
  DecisionKind,
  DistrictPolicy,
  GameState,
  InboxMessage,
  Manager,
  ManagerCandidate,
  ManagerDecision,
} from './types';

/** Decision kinds in the order the daily digest lists them. */
export const DECISION_KINDS: readonly DecisionKind[] = [
  'start_project',
  'speed_up',
  'repair',
  'disclose',
];

/** Policy of a district the player has not changed: everything allowed except overtime. */
export function defaultPolicy(): DistrictPolicy {
  return {
    qualities: [...QUALITY_LEVELS],
    subcontractors: [...SUBCONTRACTOR_TIERS],
    saleModes: [...SALE_MODES],
    autoBuild: true,
    speedUp: false,
    disclose: true,
    cashReserve: DEFAULT_CASH_RESERVE,
  };
}

/** The district's policy (the default when none is stored). */
export function policyOf(state: Pick<GameState, 'policies'>, districtId: string): DistrictPolicy {
  return state.policies[districtId] ?? defaultPolicy();
}

/** The manager of a role working in a district, if any. */
export function managerIn(
  managers: Record<string, Manager>,
  districtId: string,
  role: ManagerRole,
): Manager | null {
  for (const manager of Object.values(managers)) {
    if (manager.districtId === districtId && manager.role === role) return manager;
  }
  return null;
}

/** Runs a recruiter search: pays the fee and replaces the candidate list. */
export function searchCandidates(state: GameState): GameState {
  if (state.cash < MANAGERS.recruiterFee) {
    throw new GameError('INSUFFICIENT_CASH', 'Not enough cash for the recruiter');
  }
  const rng = createRng(state.rngState);
  let next: GameState = withEntries(state, [
    { flow: 'recruiting', amount: -MANAGERS.recruiterFee },
  ]);
  const candidates: ManagerCandidate[] = [];
  for (let i = 0; i < MANAGERS.candidatesPerSearch; i++) {
    const roll = rollCandidate(rng);
    const first = OWNER_FIRST_NAMES[randomInt(rng, OWNER_FIRST_NAMES.length)] as string;
    const last = OWNER_LAST_NAMES[randomInt(rng, OWNER_LAST_NAMES.length)] as string;
    const alloc = allocateId(next, 'c');
    next = alloc.state;
    candidates.push({ id: alloc.id, name: `${first} ${last}`, ...roll });
  }
  return { ...next, rngState: rng.state(), candidates };
}

function assertDistrict(state: GameState, districtId: string | null): void {
  if (districtId !== null) mustFind(state.districts, districtId, 'District');
}

function assertFree(
  state: GameState,
  districtId: string | null,
  role: ManagerRole,
  exceptId: string,
): void {
  if (districtId === null) return;
  const holder = managerIn(state.managers, districtId, role);
  if (holder !== null && holder.id !== exceptId) {
    throw new GameError('POSITION_TAKEN', `District ${districtId} already has a ${role}`);
  }
}

/** Hires a candidate at their salary demand, optionally straight into a district. */
export function hireManager(
  state: GameState,
  candidateId: string,
  districtId: string | null,
): GameState {
  const candidate = state.candidates.find((c) => c.id === candidateId);
  if (candidate === undefined) {
    throw new GameError('NOT_FOUND', `Candidate ${candidateId} not found`);
  }
  assertDistrict(state, districtId);
  assertFree(state, districtId, candidate.role, candidate.id);
  const manager: Manager = {
    ...candidate,
    xp: MANAGERS.levelXp[candidate.level - 1] as number,
    hiredAtMs: state.nowMs,
    districtId,
    payrollSinceMs: state.nowMs,
    payrollPaid: 0n,
    waiting: null,
    waitCash: null,
  };
  return {
    ...state,
    candidates: state.candidates.filter((c) => c.id !== candidateId),
    managers: { ...state.managers, [manager.id]: manager },
  };
}

/** Lets a manager go: salary owed up to now plus severance. */
export function fireManager(state: GameState, managerId: string): GameState {
  const manager = mustFind(state.managers, managerId, 'Manager');
  const { entries } = restartSalary(manager, state.nowMs, state.msPerGameDay);
  const managers = Object.fromEntries(
    Object.entries(state.managers).filter(([id]) => id !== managerId),
  );
  return {
    ...withEntries(state, [
      ...entries,
      { flow: 'recruiting', amount: -severancePay(manager.monthlySalary) },
    ]),
    managers,
  };
}

/** Moves a manager to a district (null = unassigned). The new district's position must be free. */
export function assignManager(
  state: GameState,
  managerId: string,
  districtId: string | null,
): GameState {
  const manager = mustFind(state.managers, managerId, 'Manager');
  assertDistrict(state, districtId);
  assertFree(state, districtId, manager.role, manager.id);
  return {
    ...state,
    managers: {
      ...state.managers,
      [managerId]: { ...manager, districtId, waiting: null, waitCash: null },
    },
  };
}

function validPolicy(policy: DistrictPolicy): boolean {
  const subset = <T>(values: readonly T[], all: readonly T[]) =>
    values.length > 0 &&
    values.every((v) => all.includes(v)) &&
    new Set(values).size === values.length;
  return (
    subset(policy.qualities, QUALITY_LEVELS) &&
    subset(policy.subcontractors, SUBCONTRACTOR_TIERS) &&
    subset(policy.saleModes, SALE_MODES) &&
    policy.cashReserve >= 0n
  );
}

/** Every general manager tries again after a policy change. */
function clearWaiting(managers: Record<string, Manager>): Record<string, Manager> {
  const next: Record<string, Manager> = {};
  for (const manager of Object.values(managers)) {
    next[manager.id] = { ...manager, waiting: null, waitCash: null };
  }
  return next;
}

function copyPolicy(policy: DistrictPolicy): DistrictPolicy {
  return {
    ...policy,
    qualities: [...policy.qualities],
    subcontractors: [...policy.subcontractors],
    saleModes: [...policy.saleModes],
  };
}

/** Sets the manager policy of one district. */
export function setPolicy(state: GameState, districtId: string, policy: DistrictPolicy): GameState {
  mustFind(state.districts, districtId, 'District');
  if (!validPolicy(policy)) {
    throw new GameError('INVALID_INPUT', 'Policy needs at least one valid option of each kind');
  }
  return {
    ...state,
    policies: { ...state.policies, [districtId]: copyPolicy(policy) },
    managers: clearWaiting(state.managers),
  };
}

/** Applies one policy to every district. */
export function setPolicyForAll(state: GameState, policy: DistrictPolicy): GameState {
  if (!validPolicy(policy)) {
    throw new GameError('INVALID_INPUT', 'Policy needs at least one valid option of each kind');
  }
  const policies: Record<string, DistrictPolicy> = {};
  for (const id of Object.keys(state.districts)) policies[id] = copyPolicy(policy);
  return { ...state, policies, managers: clearWaiting(state.managers) };
}

/** True when a decision broke the district policy it was taken under. */
export function violatesPolicy(decision: ManagerDecision, policy: DistrictPolicy): boolean {
  if (decision.amount > 0n && decision.cashAfter < policy.cashReserve) return true;
  switch (decision.kind) {
    case 'start_project': {
      const design = decision.design;
      return (
        !policy.autoBuild ||
        design === null ||
        !policy.qualities.includes(design.quality) ||
        !policy.subcontractors.includes(design.subcontractor) ||
        !policy.saleModes.includes(design.saleMode)
      );
    }
    case 'speed_up':
      return !policy.speedUp;
    case 'disclose':
      return !policy.disclose;
    case 'repair':
      return false;
  }
}

/** Counts per decision kind in a digest's detail ("start_project=2,speed_up=0,..."). */
export function digestCounts(detail: string | undefined): Record<DecisionKind, number> {
  const counts = Object.fromEntries(DECISION_KINDS.map((k) => [k, 0])) as Record<
    DecisionKind,
    number
  >;
  for (const part of (detail ?? '').split(',')) {
    const [kind, count] = part.split('=');
    if (DECISION_KINDS.includes(kind as DecisionKind)) {
      counts[kind as DecisionKind] = Number(count);
    }
  }
  return counts;
}

function digestDetail(counts: Record<DecisionKind, number>): string {
  return DECISION_KINDS.map((k) => `${k}=${counts[k]}`).join(',');
}

/**
 * Logs a manager decision. The inbox gets one digest per game day: the day's first decision opens
 * it and later ones update its counts and total spend, so busy managers never flood the inbox.
 */
export function recordDecision(state: GameState, decision: ManagerDecision): GameState {
  const log = [...state.decisions, decision];
  const decisions = log.length > MANAGERS.logLimit ? log.slice(-MANAGERS.logLimit) : log;
  const day = Math.floor(decision.atMs / state.msPerGameDay);
  let index = -1;
  for (let i = state.inbox.length - 1; i >= 0; i--) {
    const message = state.inbox[i] as InboxMessage;
    if (Math.floor(message.atMs / state.msPerGameDay) < day) break;
    if (message.kind === 'manager_report') {
      index = i;
      break;
    }
  }
  if (index >= 0) {
    const old = state.inbox[index] as InboxMessage;
    const counts = digestCounts(old.detail);
    counts[decision.kind] += 1;
    const updated: InboxMessage = {
      ...old,
      detail: digestDetail(counts),
      // A digest always carries the day's spend.
      amount: (old.amount as bigint) + decision.amount,
      read: false,
    };
    const inbox = [...state.inbox];
    inbox[index] = updated;
    return { ...state, decisions, inbox };
  }
  const counts = digestCounts(undefined);
  counts[decision.kind] = 1;
  const alloc = allocateId(state, 'm');
  const message: InboxMessage = {
    id: alloc.id,
    atMs: decision.atMs,
    kind: 'manager_report',
    refId: decision.districtId,
    detail: digestDetail(counts),
    amount: decision.amount,
    read: false,
  };
  return { ...alloc.state, decisions, inbox: [...state.inbox, message] };
}

/**
 * One more project of experience at `atMs`. On a level up the manager's salary demand rises (the
 * salary earned so far is paid at the old rate) and the inbox says so.
 */
export function gainExperience(state: GameState, managerId: string, atMs: number): GameState {
  const manager = state.managers[managerId] as Manager;
  const xp = manager.xp + 1;
  const level = levelForXp(xp);
  if (level === manager.level) {
    return { ...state, managers: { ...state.managers, [managerId]: { ...manager, xp } } };
  }
  const settled = restartSalary(manager, atMs, state.msPerGameDay);
  const promoted: Manager = {
    ...settled.manager,
    xp,
    level,
    monthlySalary: raisedSalary(manager.monthlySalary, manager.level, level),
  };
  const alloc = allocateId(state, 'm');
  const message: InboxMessage = {
    id: alloc.id,
    atMs,
    kind: 'manager_level',
    refId: managerId,
    detail: String(level),
    amount: promoted.monthlySalary,
    read: false,
  };
  return {
    ...withEntries(alloc.state, settled.entries),
    managers: { ...state.managers, [managerId]: promoted },
    inbox: [...state.inbox, message],
  };
}
