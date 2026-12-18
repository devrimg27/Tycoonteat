/**
 * What managers decide and the player's bulk actions. A general manager starts projects on the idle
 * plots of their district; a site chief pays overtime on delayed sites and deals with the defects
 * the completion inspection finds. Every decision stays inside the district policy and follows the
 * manager's trait and level, and is logged (see recordDecision).
 *
 * Decisions happen only at fixed moments: right after a player action (runManagers), and inside
 * advance() when a site event is revealed, a building is finished or a payment comes in. Offline
 * time is therefore never simulated day by day, and splitting a window still gives the same result.
 */
import {
  MANAGERS,
  MANAGER_PREFERENCES,
  TARGET_BUYER_PROFILES,
  UNIT_TYPES,
  applyBp,
  buildableAreaM2,
  buyersConsidered,
  maxPatternUnits,
  patternMix,
  type Amenity,
  type ProjectPreview,
  type Quality,
  type SaleMode,
  type TargetBuyer,
} from '@tycoon/economy';
import { gainExperience, managerIn, policyOf, recordDecision } from './managers';
import {
  hasOpenDefect,
  previewProject,
  projectCost,
  repairCost,
  repairDefect,
  sellUnit,
  startProject,
  type StartProjectInput,
} from './reducers';
import { canSpeedUp, speedUpProject, speedUpQuote } from './speedUp';
import type {
  DistrictPolicy,
  GameState,
  Manager,
  Plot,
  Project,
  SubcontractorTier,
  Unit,
} from './types';

function firstAllowed<T>(preferences: readonly T[], allowed: readonly T[]): T {
  // Preferences list every option and a valid policy allows at least one.
  return preferences.find((option) => allowed.includes(option)) as T;
}

/** Plots of a district the company owns with nothing built on them, in id order. */
export function idlePlots(state: GameState, districtId: string): Plot[] {
  return Object.values(state.plots)
    .filter((p) => p.districtId === districtId && p.owner === 'player' && p.projectId === null)
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

export type ManagerPlan =
  | { kind: 'start'; input: StartProjectInput; cost: bigint }
  | { kind: 'wait_cash'; waitCash: bigint }
  | { kind: 'no_profit' };

function better(trait: Manager['trait'], a: ProjectPreview, b: ProjectPreview): boolean {
  switch (trait) {
    case 'salesperson':
      return (
        a.sellOutDays < b.sellOutDays || (a.sellOutDays === b.sellOutDays && a.profit > b.profit)
      );
    case 'saver':
      // Highest return on the money put in.
      return a.profit * b.cost > b.profit * a.cost;
    case 'risk_taker':
      return a.profit > b.profit;
  }
}

/** Cash a manager wants available for a project: its cost plus a saver's safety buffer. */
function cashNeeded(manager: Manager, cost: bigint): bigint {
  return manager.trait === 'saver' ? cost + applyBp(cost, MANAGERS.saverCashBufferBp) : cost;
}

/**
 * The project a general manager would start on a plot now. Quality, subcontractor and sale mode are
 * the trait's first choices the policy allows; the manager compares as many buyer groups as their
 * level allows, fills the plot with that group's unit pattern and keeps the best by their trait.
 * Without enough cash above the reserve the project is scaled down; if no profitable size is
 * affordable the manager waits for the cash of the full project.
 */
export function planProject(state: GameState, manager: Manager, plot: Plot): ManagerPlan {
  const policy = policyOf(state, plot.districtId);
  const prefs = MANAGER_PREFERENCES[manager.trait];
  const quality: Quality = firstAllowed(prefs.quality, policy.qualities);
  const subcontractor: SubcontractorTier = firstAllowed(prefs.subcontractor, policy.subcontractors);
  const saleMode: SaleMode = firstAllowed(prefs.saleMode, policy.saleModes);
  const buildable = buildableAreaM2(plot.spec);
  const design = (buyer: TargetBuyer, units: number): StartProjectInput => ({
    plotId: plot.id,
    mix: patternMix(buyer, units),
    quality,
    subcontractor,
    amenities: prefs.amenities
      ? [...(TARGET_BUYER_PROFILES[buyer].wantedAmenities as readonly Amenity[])]
      : [],
    targetBuyer: buyer,
    saleMode,
  });
  let best: { buyer: TargetBuyer; units: number; preview: ProjectPreview } | null = null;
  for (const buyer of prefs.buyers.slice(0, buyersConsidered(manager.level))) {
    const units = maxPatternUnits(buyer, buildable);
    if (units === 0) continue;
    const preview = previewProject(state, design(buyer, units));
    if (preview.profit > 0n && (best === null || better(manager.trait, preview, best.preview))) {
      best = { buyer, units, preview };
    }
  }
  if (best === null) return { kind: 'no_profit' };
  const budget = state.cash - policy.cashReserve;
  const fits = (units: number) =>
    cashNeeded(manager, projectCost(state, design(best.buyer, units))) <= budget;
  let units = best.units;
  if (!fits(units)) {
    // Cost grows with the unit count: find the largest affordable size.
    let low = 0;
    let high = units - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (fits(mid)) low = mid;
      else high = mid - 1;
    }
    units = low;
  }
  const waitCash = policy.cashReserve + cashNeeded(manager, best.preview.cost);
  if (units === 0) return { kind: 'wait_cash', waitCash };
  const input = design(best.buyer, units);
  if (units < best.units && previewProject(state, input).profit <= 0n) {
    return { kind: 'wait_cash', waitCash };
  }
  return { kind: 'start', input, cost: projectCost(state, input) };
}

function withManager(state: GameState, manager: Manager): GameState {
  return { ...state, managers: { ...state.managers, [manager.id]: manager } };
}

/** A general manager starts a project: logged, priced by trait, one more project of experience. */
function startManagedProject(
  state: GameState,
  manager: Manager,
  input: StartProjectInput,
): GameState {
  let next = startProject(state, input);
  const projectId = (next.plots[input.plotId] as Plot).projectId as string;
  const project = next.projects[projectId] as Project;
  const premium = manager.trait === 'salesperson' ? MANAGERS.salespersonPremiumBp : 0;
  const pricing = Object.fromEntries(UNIT_TYPES.map((t) => [t, premium])) as Project['pricing'];
  next = {
    ...next,
    projects: { ...next.projects, [projectId]: { ...project, managerId: manager.id, pricing } },
  };
  next = recordDecision(next, {
    atMs: state.nowMs,
    managerId: manager.id,
    districtId: project.districtId,
    kind: 'start_project',
    refId: projectId,
    amount: project.cost,
    cashAfter: next.cash,
    design: {
      quality: input.quality,
      subcontractor: input.subcontractor,
      saleMode: input.saleMode,
    },
  });
  return gainExperience(next, manager.id, state.nowMs);
}

/** One general manager works through the idle plots of their district. */
function runGeneralManager(state: GameState, managerId: string): GameState {
  let next = state;
  const manager = next.managers[managerId] as Manager;
  const districtId = manager.districtId as string;
  const policy = policyOf(next, districtId);
  let waiting: Pick<Manager, 'waiting' | 'waitCash'> = { waiting: null, waitCash: null };
  if (policy.autoBuild) {
    for (const plot of idlePlots(next, districtId)) {
      const plan = planProject(next, next.managers[managerId] as Manager, plot);
      if (plan.kind === 'no_profit') {
        waiting = { waiting: 'no_profit', waitCash: null };
        break;
      }
      if (plan.kind === 'wait_cash') {
        waiting = { waiting: 'cash', waitCash: plan.waitCash };
        break;
      }
      next = startManagedProject(next, next.managers[managerId] as Manager, plan.input);
    }
  }
  return withManager(next, { ...(next.managers[managerId] as Manager), ...waiting });
}

function generalManagers(state: GameState): Manager[] {
  return Object.values(state.managers)
    .filter((m) => m.role === 'general_manager' && m.districtId !== null)
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

/**
 * Lets the general managers act right after a player action: each one tries the idle plots of their
 * district unless they are still waiting for more cash than the company has.
 */
export function runManagers(state: GameState): GameState {
  let next = state;
  for (const manager of generalManagers(state)) {
    const current = next.managers[manager.id] as Manager;
    if (current.waiting === 'cash' && next.cash < (current.waitCash as bigint)) continue;
    if (current.waiting === null && idlePlots(next, current.districtId as string).length === 0)
      continue;
    next = runGeneralManager(next, manager.id);
  }
  return next;
}

/** Lowest cash a general manager waits for, or null when none waits for cash. */
export function lowestWaitCash(managers: Record<string, Manager>): bigint | null {
  let lowest: bigint | null = null;
  for (const m of Object.values(managers)) {
    if (m.role === 'general_manager' && m.districtId !== null && m.waiting === 'cash') {
      const wait = m.waitCash as bigint;
      if (lowest === null || wait < lowest) lowest = wait;
    }
  }
  return lowest;
}

/** After cash came in: general managers who waited for this much cash try again. */
export function managersOnCash(state: GameState): GameState {
  let next = state;
  for (const manager of generalManagers(state)) {
    const current = next.managers[manager.id] as Manager;
    if (current.waiting === 'cash' && next.cash >= (current.waitCash as bigint)) {
      next = runGeneralManager(next, manager.id);
    }
  }
  return next;
}

function chiefFor(
  state: GameState,
  project: Project,
): { chief: Manager; policy: DistrictPolicy } | null {
  const chief = managerIn(state.managers, project.districtId, 'site_chief');
  return chief === null ? null : { chief, policy: policyOf(state, project.districtId) };
}

function presold(state: GameState, project: Project): boolean {
  return project.unitIds.some((id) => {
    const status = (state.units[id] as Unit).status;
    return status === 'listed' || status === 'sold';
  });
}

/**
 * A site event delayed a site: a risk-taking chief pays overtime; a salesperson does so when buyers
 * are already waiting for their flats; a saver never does. Only with the policy's consent and cash
 * above the reserve.
 */
export function chiefOnDelay(state: GameState, projectId: string): GameState {
  const project = state.projects[projectId] as Project;
  const found = chiefFor(state, project);
  if (found === null || !found.policy.speedUp || !canSpeedUp(state, project)) return state;
  const { chief, policy } = found;
  const wants =
    chief.trait === 'risk_taker' || (chief.trait === 'salesperson' && presold(state, project));
  if (!wants) return state;
  const cost = speedUpQuote(state, project);
  if (state.cash - cost < policy.cashReserve) return state;
  const next = speedUpProject(state, projectId);
  return recordDecision(next, {
    atMs: state.nowMs,
    managerId: chief.id,
    districtId: project.districtId,
    kind: 'speed_up',
    refId: projectId,
    amount: cost,
    cashAfter: next.cash,
    design: null,
  });
}

/**
 * A building was finished in a chief's district: the chief deals with the defects the inspection
 * found on unsold units. A saver lists such a unit at a disclosed discount when the policy allows it
 * and the project sells on completion; otherwise the chief repairs it if the cash above the reserve
 * covers it (and lists it when the project sells on completion). The chief gains experience.
 */
export function chiefOnCompletion(state: GameState, projectId: string): GameState {
  const project = state.projects[projectId] as Project;
  const found = chiefFor(state, project);
  if (found === null) return state;
  const { chief, policy } = found;
  let next = state;
  for (const unitId of project.unitIds) {
    const unit = next.units[unitId] as Unit;
    if (unit.status !== 'unsold' || !hasOpenDefect(unit)) continue;
    const sells = project.saleMode === 'completion';
    if (chief.trait === 'saver' && policy.disclose && sells) {
      next = sellUnit(next, unitId, undefined, true);
      next = recordDecision(next, {
        atMs: state.nowMs,
        managerId: chief.id,
        districtId: project.districtId,
        kind: 'disclose',
        refId: unitId,
        amount: 0n,
        cashAfter: next.cash,
        design: null,
      });
      continue;
    }
    const cost = repairCost(next, unit);
    if (next.cash - cost < policy.cashReserve) continue;
    next = repairDefect(next, unitId);
    if (sells) next = sellUnit(next, unitId);
    next = recordDecision(next, {
      atMs: state.nowMs,
      managerId: chief.id,
      districtId: project.districtId,
      kind: 'repair',
      refId: unitId,
      amount: cost,
      cashAfter: next.cash,
      design: null,
    });
  }
  return gainExperience(next, chief.id, state.nowMs);
}

/** Choices the player applies to every plot of a bulk build. */
export interface BulkTemplate {
  quality: Quality;
  subcontractor: SubcontractorTier;
  amenities: Amenity[];
  targetBuyer: TargetBuyer;
  saleMode: SaleMode;
}

/** One plot of a bulk build: the project it gets, or null when nothing fits or the cash ran out. */
export interface BulkPlanItem {
  plotId: string;
  input: StartProjectInput | null;
  cost: bigint;
}

/**
 * Plans a bulk build: each plot (in the given order) gets the template with the buyer group's unit
 * pattern filling its buildable area, scaled down to the cash left after the plots before it.
 */
export function planBulkBuild(
  state: GameState,
  plotIds: readonly string[],
  template: BulkTemplate,
): BulkPlanItem[] {
  let cash = state.cash;
  return plotIds.map((plotId) => {
    const plot = state.plots[plotId];
    if (plot?.owner !== 'player' || plot.projectId !== null)
      return { plotId, input: null, cost: 0n };
    const design = (units: number): StartProjectInput => ({
      plotId,
      mix: patternMix(template.targetBuyer, units),
      quality: template.quality,
      subcontractor: template.subcontractor,
      amenities: [...template.amenities],
      targetBuyer: template.targetBuyer,
      saleMode: template.saleMode,
    });
    let low = 0;
    let high = maxPatternUnits(template.targetBuyer, buildableAreaM2(plot.spec));
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (projectCost(state, design(mid)) <= cash) low = mid;
      else high = mid - 1;
    }
    if (low === 0) return { plotId, input: null, cost: 0n };
    const input = design(low);
    const cost = projectCost(state, input);
    cash -= cost;
    return { plotId, input, cost };
  });
}

/** Starts the project of every planned plot; returns the state and how many were started. */
export function bulkBuild(
  state: GameState,
  plotIds: readonly string[],
  template: BulkTemplate,
): { state: GameState; count: number } {
  let next = state;
  let count = 0;
  for (const item of planBulkBuild(state, plotIds, template)) {
    if (item.input !== null) {
      next = startProject(next, item.input);
      count += 1;
    }
  }
  return { state: next, count };
}
