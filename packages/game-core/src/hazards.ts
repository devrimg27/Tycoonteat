/**
 * Crises and insurance.
 *
 * Crises come without warning from the company's own generator (hazards.rngState), so they never
 * shift the game's other rolls:
 * - earthquake: strikes one opened province (riskier ones more often). Each building there may be
 *   damaged; the company's own units (unsold or let) lose value. With DASK the damage is repaired
 *   at once and the policy pays it less the deductible; without it the damage stays, and the unit
 *   cannot be sold or let until repaired. Heavy damage and collapse send tenants away. Sites lose
 *   part of the work done and stop; şantiye all-risk pays that loss less the deductible.
 * - materials crisis: construction and big investments cost more for a while; sites under way pay
 *   the extra on the work still to do.
 * - interest-rate shock: new loans cost more and buyers and tenants are fewer for a while.
 *
 * Insurance: SGK is part of every construction cost and pays injured workers; DASK covers a
 * building's company-held units for a year; all-risk covers a site from purchase to completion.
 */
import {
  BP_ONE,
  INSURANCE,
  allRiskPremium,
  applyBp,
  createRng,
  daskPremium,
  insurancePayout,
  minMoney,
  pickQuakeProvince,
  rollCrisisDelayDays,
  rollCrisisKind,
  rollCycle,
  rollMagnitude,
  rollAccident,
  rollQuakeDamage,
  rollTimedCrisis,
  seismicRisk,
  siteQuakeLoss,
  type QuakeDamage,
  type Rng,
  type SiteEvent,
  type TimedCrisisKind,
  crisisWeights,
} from '@tycoon/economy';
import { settleLeases } from './accounts';
import { marketDistrictAt } from './development';
import { GameError, mustFind } from './errors';
import { allocateId } from './ids';
import { withEntries, type Entry } from './ledger';
import { unitValue, unitValueWith, workProgressBpAt } from './market';
import { crisisBp, moodAt } from './mood';
import type {
  ActiveCrisis,
  Building,
  District,
  DaskPolicy,
  GameState,
  Hazards,
  InboxMessage,
  Insurance,
  Project,
  ProjectSiteEvent,
  QuakeRecord,
  Unit,
  BuildingDamage,
} from './types';

/** Mixed into the game seed for the hazards' own generator. */
const HAZARD_SALT = 0x2f6b_1d35;
/** Earthquakes kept in the state for the player to look back on. */
export const HAZARDS_QUAKES_KEPT = 5;
/** DASK can be renewed in the last days of the year it covers. */
export const DASK_RENEW_DAYS = 30;

/** A new company's hazards: its property cycle and when its first crisis strikes. */
export function newHazards(seed: number, nowMs: number, msPerGameDay: number): Hazards {
  const rng = createRng((seed ^ HAZARD_SALT) >>> 0);
  const cycle = rollCycle(rng, Math.floor(nowMs / msPerGameDay));
  const first = rollCrisisDelayDays(rng, true);
  return {
    rngState: rng.state(),
    cycle,
    nextCrisisAtMs: nowMs + first * msPerGameDay,
    active: [],
    quakes: [],
  };
}

/** No policies and no damage. */
export function noInsurance(): Insurance {
  return { dask: {}, site: {}, damage: {} };
}

/** Construction or big-investment cost with a running materials crisis. */
export function crisisCost(state: GameState, cost: bigint): bigint {
  const bp = crisisBp(state.hazards, state.nowMs, 'costBp');
  return bp === 0 ? cost : applyBp(cost, BP_ONE + bp);
}

/** Extra interest (bp) a running interest-rate shock puts on new loans. */
export function crisisLoanRateBp(state: GameState): number {
  return crisisBp(state.hazards, state.nowMs, 'loanRateBp');
}

/** The crises running now. */
export function runningCrises(state: GameState): ActiveCrisis[] {
  return state.hazards.active.filter((c) => c.startMs <= state.nowMs && state.nowMs < c.untilMs);
}

/** Quake damage on a building not yet repaired, if any. */
export function buildingDamage(state: GameState, buildingId: string): BuildingDamage | null {
  return state.insurance.damage[buildingId] ?? null;
}

/** True when the unit stands in a building with quake damage not yet repaired. */
export function inDamagedBuilding(state: GameState, unit: Unit): boolean {
  const buildingId = state.projects[unit.projectId]?.buildingId ?? null;
  return buildingId !== null && state.insurance.damage[buildingId] !== undefined;
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  refId: string | null,
  amount: bigint | null,
  detail?: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = { id, atMs: state.nowMs, kind, refId, amount, read: false };
  if (detail !== undefined) sent.detail = detail;
  return { ...next, inbox: [...next.inbox, sent] };
}

// ---------------------------------------------------------------------------
// DASK
// ---------------------------------------------------------------------------

/** Units of a building the company holds (built, unsold or let). */
function heldUnits(state: GameState, building: Building): Unit[] {
  return building.unitIds
    .map((id) => state.units[id] as Unit)
    .filter((u) => u.built && (u.status === 'unsold' || u.status === 'rented'));
}

function provinceOf(state: GameState, districtId: string): string {
  return mustFind(state.districts, districtId, 'District').provinceId;
}

/** True when the building's DASK covers `atMs`. */
export function daskActive(state: GameState, buildingId: string, atMs: number): boolean {
  const policy = state.insurance.dask[buildingId];
  return policy !== undefined && policy.startMs <= atMs && atMs < policy.untilMs;
}

export interface DaskQuote {
  risk: ReturnType<typeof seismicRisk>;
  /** Value of the company-held units now. */
  value: bigint;
  premium: bigint;
  policy: DaskPolicy | null;
  /**
   * False while a policy runs with more than DASK_RENEW_DAYS left, when nothing is held, or where
   * there are no earthquakes.
   */
  canBuy: boolean;
}

/** What a year of DASK on a building would cost now. */
export function daskQuote(state: GameState, buildingId: string): DaskQuote {
  const building = mustFind(state.buildings, buildingId, 'Building');
  const risk = seismicRisk(provinceOf(state, building.districtId));
  const value = heldUnits(state, building).reduce(
    (sum, unit) => sum + unitValue(state, unit, false),
    0n,
  );
  const policy = state.insurance.dask[buildingId] ?? null;
  const renewable =
    policy === null || policy.untilMs - state.nowMs <= DASK_RENEW_DAYS * state.msPerGameDay;
  return {
    risk,
    value,
    premium: daskPremium(value, risk),
    policy,
    canBuy: renewable && value > 0n && risk !== 'none',
  };
}

/** Buys (or renews) a year of DASK on a building's company-held units. */
export function insureBuilding(state: GameState, buildingId: string): GameState {
  const quote = daskQuote(state, buildingId);
  if (quote.value === 0n) {
    throw new GameError('NOTHING_TO_INSURE', `building ${buildingId} has no units of the company`);
  }
  if (quote.risk === 'none') {
    throw new GameError('NOTHING_TO_INSURE', `no earthquakes strike building ${buildingId}`);
  }
  if (!quote.canBuy) {
    throw new GameError('ALREADY_INSURED', `building ${buildingId} is insured`);
  }
  if (state.cash < quote.premium) {
    throw new GameError('INSUFFICIENT_CASH', `DASK costs ${quote.premium}`);
  }
  const building = state.buildings[buildingId] as Building;
  const startMs = Math.max(state.nowMs, quote.policy?.untilMs ?? state.nowMs);
  const policy: DaskPolicy = {
    startMs,
    untilMs: startMs + INSURANCE.dask.termDays * state.msPerGameDay,
    premium: quote.premium,
    insuredValue: quote.value,
  };
  const paid = withEntries(state, [
    { flow: 'insurance', amount: -quote.premium, project: building.projectId },
  ]);
  return {
    ...paid,
    insurance: { ...paid.insurance, dask: { ...paid.insurance.dask, [buildingId]: policy } },
  };
}

// ---------------------------------------------------------------------------
// Şantiye all-risk
// ---------------------------------------------------------------------------

/** What all-risk on a project under construction costs (by the soil survey done before). */
export function siteQuote(state: GameState, projectId: string): bigint {
  const project = mustFind(state.projects, projectId, 'Project');
  const plot = mustFind(state.plots, project.plotId, 'Plot');
  const survey = plot.survey?.status === 'done' ? plot.survey.kind : null;
  return allRiskPremium(project.cost, survey);
}

/** Buys şantiye all-risk on a project under construction: it covers it until completion. */
export function insureSite(state: GameState, projectId: string): GameState {
  const project = mustFind(state.projects, projectId, 'Project');
  if (project.status !== 'under_construction') {
    throw new GameError('INVALID_INPUT', `project ${projectId} is not under construction`);
  }
  if (state.insurance.site[projectId] !== undefined) {
    throw new GameError('ALREADY_INSURED', `project ${projectId} is insured`);
  }
  const premium = siteQuote(state, projectId);
  if (state.cash < premium) {
    throw new GameError('INSUFFICIENT_CASH', `all-risk costs ${premium}`);
  }
  const paid = withEntries(state, [{ flow: 'insurance', amount: -premium, project: projectId }]);
  return {
    ...paid,
    insurance: {
      ...paid.insurance,
      site: { ...paid.insurance.site, [projectId]: { startMs: state.nowMs, premium, paid: 0n } },
    },
  };
}

/** Kinds of site event all-risk pays for (rebar prices are a market risk and are not covered). */
const COVERED_SITE_EVENTS: readonly ProjectSiteEvent['kind'][] = ['rock', 'boulder', 'walk_off'];

/**
 * What a project's all-risk pays for a site event that just happened (0 when not insured or not
 * covered), and the policy afterwards.
 */
export function siteClaim(
  insurance: Insurance,
  projectId: string,
  event: ProjectSiteEvent,
): { payout: bigint; insurance: Insurance } {
  const policy = insurance.site[projectId];
  if (
    policy === undefined ||
    policy.startMs > event.atMs ||
    !COVERED_SITE_EVENTS.includes(event.kind) ||
    event.extraCost === 0n
  ) {
    return { payout: 0n, insurance };
  }
  const payout = insurancePayout(event.extraCost, INSURANCE.allRisk.deductibleBp);
  return {
    payout,
    insurance: {
      ...insurance,
      site: { ...insurance.site, [projectId]: { ...policy, paid: policy.paid + payout } },
    },
  };
}

// ---------------------------------------------------------------------------
// Work accidents
// ---------------------------------------------------------------------------

/**
 * Rolls a work accident (from the hazards' generator) into a project's site events: the work stops
 * for an inspection; SGK pays the worker, so it costs the company time only.
 */
export function withAccident(
  hazards: Hazards,
  events: readonly SiteEvent[],
  plannedDays: number,
): { events: SiteEvent[]; hazards: Hazards } {
  const rng = createRng(hazards.rngState);
  const accident = rollAccident(rng, plannedDays);
  const next = { ...hazards, rngState: rng.state() };
  if (accident === null) return { events: [...events], hazards: next };
  const all = [
    ...events,
    {
      kind: 'accident' as const,
      workDay: accident.workDay,
      wallDay: 0,
      extraCost: 0n,
      delayDays: accident.delayDays,
    },
  ].sort((a, b) => a.workDay - b.workDay);
  let delayed = 0;
  return {
    events: all.map((event) => {
      const wallDay = event.workDay + delayed;
      delayed += event.delayDays;
      return { ...event, wallDay };
    }),
    hazards: next,
  };
}

// ---------------------------------------------------------------------------
// Repairs
// ---------------------------------------------------------------------------

/** Repairs a building's quake damage: its units can be sold or let again afterwards. */
export function repairDamage(state: GameState, buildingId: string): GameState {
  const building = mustFind(state.buildings, buildingId, 'Building');
  const damage = buildingDamage(state, buildingId);
  if (damage === null) {
    throw new GameError('NOT_DAMAGED', `building ${buildingId} has no quake damage`);
  }
  if (state.cash < damage.repairCost) {
    throw new GameError('INSUFFICIENT_CASH', `the repair costs ${damage.repairCost}`);
  }
  const paid = withEntries(state, [
    { flow: 'repairs', amount: -damage.repairCost, project: building.projectId },
  ]);
  const rest = Object.fromEntries(
    Object.entries(paid.insurance.damage).filter(([id]) => id !== buildingId),
  );
  return { ...paid, insurance: { ...paid.insurance, damage: rest } };
}

// ---------------------------------------------------------------------------
// Crises
// ---------------------------------------------------------------------------

/** Moves a project's finish and its hidden site events later and records the quake on it. */
function delayedProject(state: GameState, project: Project, loss: bigint, days: number): Project {
  const shift = days * state.msPerGameDay;
  const siteEvents = project.siteEvents.map((e) =>
    !e.revealed && e.atMs > state.nowMs ? { ...e, atMs: e.atMs + shift } : e,
  );
  siteEvents.push({
    kind: 'quake',
    atMs: state.nowMs,
    extraCost: loss,
    delayDays: days,
    revealed: true,
  });
  return { ...project, siteEvents, finishAtMs: project.finishAtMs + shift };
}

interface QuakeTally {
  entries: Entry[];
  damaged: number;
  loss: bigint;
  paid: bigint;
}

function quakeBuildings(
  state: GameState,
  rng: Rng,
  provinceId: string,
  magnitude: number,
  tally: QuakeTally,
): GameState {
  // Copied on the first change only: most quakes send no tenant away.
  let units = state.units;
  // Tenants sent away are paid up first (their rent up to the quake, with any Patron bonus).
  const leaving: Unit[] = [];
  let damage = state.insurance.damage;
  const mood = moodAt(state.hazards, state.nowMs, state.msPerGameDay);
  for (const building of Object.values(state.buildings)) {
    if (provinceOf(state, building.districtId) !== provinceId) continue;
    const project = state.projects[building.projectId] as Project;
    const hit = rollQuakeDamage(rng, magnitude, project.quality);
    if (hit.level === 'none') continue;
    const level: Exclude<QuakeDamage, 'none'> = hit.level;
    const district = marketDistrictAt(
      state.districts[building.districtId] as District,
      state.nowMs,
      state.msPerGameDay,
      mood,
    );
    // A building's units of one type share quality and buyer fit, so they share one price: the
    // held units are counted by type and priced once.
    const held: Record<string, { unit: Unit; count: number }> = {};
    const evict = level !== 'light';
    for (const id of building.unitIds) {
      const unit = state.units[id] as Unit;
      const status = unit.status;
      if ((status !== 'unsold' && status !== 'rented') || !unit.built) continue;
      const kind = held[unit.type];
      if (kind === undefined) held[unit.type] = { unit, count: 1 };
      else kind.count += 1;
      if (evict && status === 'rented') {
        if (units === state.units) units = { ...state.units };
        units[id] = { ...unit, status: 'unsold', lease: null };
        leaving.push(unit);
      }
    }
    let value = 0n;
    for (const { unit, count } of Object.values(held)) {
      value += unitValueWith(district, unit, 0) * BigInt(count);
    }
    if (value === 0n) continue;
    tally.damaged += 1;
    const before = damage[building.id]?.repairCost ?? 0n;
    const loss = minMoney(applyBp(value, hit.lossBp), value - minMoney(before, value));
    tally.loss += loss;
    if (daskActive(state, building.id, state.nowMs)) {
      const cover = (state.insurance.dask[building.id] as DaskPolicy).insuredValue;
      const payout = minMoney(insurancePayout(loss, INSURANCE.dask.deductibleBp), cover);
      tally.paid += payout;
      tally.entries.push({ flow: 'repairs', amount: -loss, project: project.id });
      if (payout > 0n) {
        tally.entries.push({ flow: 'insurance_payout', amount: payout, project: project.id });
      }
    } else if (loss > 0n) {
      if (damage === state.insurance.damage) damage = { ...damage };
      damage[building.id] = { level, repairCost: before + loss, atMs: state.nowMs };
    }
  }
  let premium = state.premium;
  if (leaving.length > 0) {
    const settled = settleLeases(leaving, premium, state.nowMs, state.msPerGameDay);
    premium = settled.premium;
    tally.entries.unshift(...settled.entries);
  }
  return { ...state, units, premium, insurance: { ...state.insurance, damage } };
}

function quakeSites(
  state: GameState,
  rng: Rng,
  provinceId: string,
  magnitude: number,
  tally: QuakeTally,
): GameState {
  let projects = state.projects;
  let insurance = state.insurance;
  for (const project of Object.values(state.projects)) {
    if (project.status !== 'under_construction') continue;
    if (provinceOf(state, project.districtId) !== provinceId) continue;
    const hit = rollQuakeDamage(rng, magnitude, project.quality);
    if (hit.level === 'none') continue;
    tally.damaged += 1;
    const progress = workProgressBpAt(project, state.nowMs, state.msPerGameDay);
    const { loss, delayDays } = siteQuakeLoss(rng, hit.level, applyBp(project.cost, progress));
    tally.loss += loss;
    tally.entries.push({ flow: 'site_events', amount: -loss, project: project.id });
    const policy = insurance.site[project.id];
    if (policy !== undefined && loss > 0n) {
      const payout = insurancePayout(loss, INSURANCE.allRisk.deductibleBp);
      tally.paid += payout;
      tally.entries.push({ flow: 'insurance_payout', amount: payout, project: project.id });
      insurance = {
        ...insurance,
        site: { ...insurance.site, [project.id]: { ...policy, paid: policy.paid + payout } },
      };
    }
    if (projects === state.projects) projects = { ...state.projects };
    projects[project.id] = delayedProject(state, project, loss, delayDays);
  }
  return { ...state, projects, insurance };
}

/**
 * Public work in the quake's province: hit sites lose part of the work done (the company bears
 * it) and are delayed. The due date stays, so a long delay makes the delivery late.
 */
function quakeContracts(
  state: GameState,
  rng: Rng,
  provinceId: string,
  magnitude: number,
  tally: QuakeTally,
): GameState {
  let contracts = state.contracts;
  for (const contract of Object.values(state.contracts)) {
    if (contract.status !== 'running') continue;
    if (provinceOf(state, contract.districtId) !== provinceId) continue;
    const hit = rollQuakeDamage(rng, magnitude, 'standard');
    if (hit.level === 'none') continue;
    tally.damaged += 1;
    // A running contract finishes after the quake, so the share done is below one.
    const span = contract.finishAtMs - contract.startedAtMs;
    const progress = Math.floor(((state.nowMs - contract.startedAtMs) * 10_000) / span);
    const { loss, delayDays } = siteQuakeLoss(rng, hit.level, applyBp(contract.cost, progress));
    tally.loss += loss;
    tally.entries.push({ flow: 'site_events', amount: -loss, project: contract.id });
    if (contracts === state.contracts) contracts = { ...state.contracts };
    contracts[contract.id] = {
      ...contract,
      finishAtMs: contract.finishAtMs + delayDays * state.msPerGameDay,
    };
  }
  return { ...state, contracts };
}

function earthquake(state: GameState, rng: Rng): GameState {
  const provinceId = pickQuakeProvince(rng, state.provinces.unlocked);
  const magnitude = rollMagnitude(rng);
  const tally: QuakeTally = { entries: [], damaged: 0, loss: 0n, paid: 0n };
  let next = quakeBuildings(state, rng, provinceId, magnitude, tally);
  next = quakeSites(next, rng, provinceId, magnitude, tally);
  next = quakeContracts(next, rng, provinceId, magnitude, tally);
  next = withEntries(next, tally.entries);
  const record: QuakeRecord = {
    atMs: state.nowMs,
    provinceId,
    magnitude,
    damaged: tally.damaged,
    loss: tally.loss,
    paid: tally.paid,
  };
  next = {
    ...next,
    hazards: {
      ...next.hazards,
      quakes: [...next.hazards.quakes, record].slice(-HAZARDS_QUAKES_KEPT),
    },
  };
  next = message(next, 'quake', null, tally.loss, `${provinceId}:${magnitude}:${tally.damaged}`);
  return tally.paid > 0n ? message(next, 'insurance_paid', null, tally.paid) : next;
}

function timedCrisis(state: GameState, rng: Rng, kind: TimedCrisisKind): GameState {
  const rolled = rollTimedCrisis(rng, kind);
  const crisis: ActiveCrisis = {
    kind,
    startMs: state.nowMs,
    untilMs: state.nowMs + rolled.days * state.msPerGameDay,
    costBp: rolled.costBp,
    loanRateBp: rolled.loanRateBp,
    demandCutBp: rolled.demandCutBp,
  };
  let next: GameState = {
    ...state,
    hazards: {
      ...state.hazards,
      active: [...state.hazards.active.filter((c) => c.untilMs > state.nowMs), crisis],
    },
  };
  if (kind === 'materials') {
    // Sites under way pay the extra on the work still to do.
    const entries: Entry[] = [];
    for (const project of Object.values(state.projects)) {
      if (project.status !== 'under_construction') continue;
      const progress = workProgressBpAt(project, state.nowMs, state.msPerGameDay);
      const left = applyBp(project.cost, BP_ONE - progress);
      const extra = applyBp(left, crisis.costBp);
      if (extra > 0n) entries.push({ flow: 'site_events', amount: -extra, project: project.id });
    }
    next = withEntries(next, entries);
  }
  const strength = kind === 'materials' ? crisis.costBp : crisis.loanRateBp;
  return message(next, 'crisis', null, null, `${kind}:${strength}:${rolled.days}`);
}

/**
 * The crisis due at `state.nowMs` strikes, and the next one is set. Called by advance() at the
 * crisis's time. Tenants a quake sends away are paid their rent up to it; other income accrues on.
 */
export function strikeCrisis(state: GameState): GameState {
  const rng = createRng(state.hazards.rngState);
  const kind = rollCrisisKind(rng, crisisWeights(state.country, state.provinces.unlocked));
  const next = kind === 'earthquake' ? earthquake(state, rng) : timedCrisis(state, rng, kind);
  const delay = rollCrisisDelayDays(rng, false);
  return {
    ...next,
    hazards: {
      ...next.hazards,
      rngState: rng.state(),
      nextCrisisAtMs: state.nowMs + delay * state.msPerGameDay,
    },
  };
}
