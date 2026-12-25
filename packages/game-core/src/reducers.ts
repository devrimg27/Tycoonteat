/**
 * Pure reducers for player actions. Each returns a new state and never mutates its input.
 * They throw GameError when the action is not allowed.
 */
import {
  BP_ONE,
  SALE_MODES,
  askedRent,
  leaseIncome,
  occupancyBp,
  vacancyDays,
  validRentPremium,
  SUBCONTRACTOR_PROFILES,
  TARGET_BUYERS,
  UNIT_TYPES,
  buildableAreaM2,
  chiefDefectChanceBp,
  supervisedSiteEvents,
  constructionDurationDays,
  createRng,
  defectChanceBp,
  defectRepairCost,
  landownerUnits,
  monthlyRent,
  projectCost as economyProjectCost,
  projectGrossM2,
  projectPreview,
  rentYieldBp,
  rollDefect,
  rollSiteEvents,
  runSurvey,
  surveyCost,
  surveyDurationDays,
  targetBuyerFit,
  titleDeedFee,
  totalDelayDays,
  unitNetM2,
  type Amenity,
  type ProjectPreview,
  type Quality,
  type SaleMode,
  type SoilType,
  type SurveyKind,
  type TargetBuyer,
  type UnitType,
  eventBuildCost,
  brandedRent,
  collectionBonus,
  researchedBuildCost,
  researchedDefectChance,
  researchedDuration,
  eventVacancyDays,
  applyBp,
  costLevelBp,
  countryBuildDays,
} from '@tycoon/economy';
import { daysToMs } from './clock';
import { collectIncome } from './accounts';
import { districtLevel, marketDistrict } from './development';
import { crisisCost, inDamagedBuilding, withAccident } from './hazards';
import { GameError, mustFind } from './errors';
import { allocateId } from './ids';
import { withEntries, type Flow } from './ledger';
import { listingSale, unitValue, unitsOnSale } from './market';
import { withMilestone } from './milestones';
import { countStat, currentEvent } from './seasons';
import { managerIn } from './managers';
import { afterUnitCommitted } from './office';
import { currentSeller, isRefusing } from './sellers';
import { baseCostPerM2 } from './trading';
import type {
  GameState,
  InboxMessage,
  Lease,
  Plot,
  Project,
  ProjectSiteEvent,
  Seller,
  SubcontractorTier,
  Unit,
  UnitDefect,
  UnitMix,
} from './types';
import { builderOnStart } from './premium';

function assertCash(state: GameState, amount: bigint, what: string): void {
  if (state.cash < amount) {
    throw new GameError('INSUFFICIENT_CASH', `Not enough cash for ${what}`);
  }
}

/** Pays `amount` (booked under `flow` for the plot or project) if the cash covers it. */
function spend(
  state: GameState,
  amount: bigint,
  flow: Flow,
  ref: { plot?: string; project?: string },
): GameState {
  assertCash(state, amount, flow);
  return withEntries(state, [{ flow, amount: -amount, ...ref }]);
}

/** Market plot with its seller as seen now (refusal window applied); throws unless for sale. */
export function marketPlot(state: GameState, plotId: string): { plot: Plot; seller: Seller } {
  const plot = mustFind(state.plots, plotId, 'Plot');
  if (plot.owner !== 'market' || plot.seller === null) {
    throw new GameError('NOT_FOR_SALE', `Plot ${plotId} is not for sale`);
  }
  if (plot.auction !== null) {
    throw new GameError('IN_AUCTION', `Plot ${plotId} is sold in an open auction`);
  }
  return { plot, seller: currentSeller(plot.seller, state.nowMs) };
}

/** Transfers a market plot to the player for `price` plus the buyer's title deed fee. */
export function transferPlot(
  state: GameState,
  plotId: string,
  price: bigint,
  landShareBp: number,
): GameState {
  const plot = mustFind(state.plots, plotId, 'Plot');
  const fee = landShareBp > 0 ? 0n : titleDeedFee(price, state.country).buyer;
  const total = price + fee;
  const paid = spend(state, total, 'land', { plot: plotId });
  const alloc = allocateId(paid, 'm');
  const message: InboxMessage = {
    id: alloc.id,
    atMs: state.nowMs,
    kind: 'plot_bought',
    refId: plotId,
    amount: total,
    read: false,
  };
  return {
    ...alloc.state,
    inbox: [...paid.inbox, message],
    plots: {
      ...paid.plots,
      [plotId]: {
        ...plot,
        owner: 'player',
        seller: null,
        landShareBp,
        purchasedAtMs: state.nowMs,
        purchasePrice: total,
      },
    },
    stats: { ...paid.stats, plots_bought: paid.stats.plots_bought + 1 },
  };
}

/** Buys a market plot at the owner's current ask plus the buyer's title deed fee. */
export function buyPlot(state: GameState, plotId: string): GameState {
  const { seller } = marketPlot(state, plotId);
  if (isRefusing(seller, state.nowMs)) {
    throw new GameError('OWNER_REFUSES', `The owner of ${plotId} refuses to talk`);
  }
  return transferPlot(state, plotId, seller.negotiator.currentAsk, 0);
}

/** What a soil survey of a plot costs, at the country's price level. */
export function surveyPrice(
  state: Pick<GameState, 'country'>,
  plot: Pick<Plot, 'spec'>,
  kind: SurveyKind,
): bigint {
  return applyBp(surveyCost(kind, plot.spec.areaM2), costLevelBp(state.country));
}

/**
 * Commissions a soil survey on any plot (owned or on the market). The result is rolled now with
 * the state's seeded RNG and revealed when the survey completes.
 */
export function commissionSurvey(state: GameState, plotId: string, kind: SurveyKind): GameState {
  const plot = mustFind(state.plots, plotId, 'Plot');
  if (plot.survey?.status === 'pending') {
    throw new GameError('SURVEY_PENDING', `Plot ${plotId} already has a survey in progress`);
  }
  const paid = spend(state, surveyPrice(state, plot, kind), 'survey', { plot: plotId });
  const rng = createRng(state.rngState);
  const result = runSurvey(rng, kind, plot.trueSoil);
  return {
    ...paid,
    rngState: rng.state(),
    plots: {
      ...paid.plots,
      [plotId]: {
        ...plot,
        survey: {
          kind,
          status: 'pending',
          commissionedAtMs: state.nowMs,
          completesAtMs: state.nowMs + daysToMs(state, surveyDurationDays(kind)),
          pendingResult: result.reported,
          reported: null,
        },
      },
    },
  };
}

export interface StartProjectInput {
  plotId: string;
  mix: UnitMix;
  quality: Quality;
  subcontractor: SubcontractorTier;
  amenities: Amenity[];
  targetBuyer: TargetBuyer;
  saleMode: SaleMode;
}

/** Gross m² a unit mix needs (net area × gross-to-net ratio, rounded up). */
export function mixGrossM2(mix: UnitMix): number {
  return projectGrossM2(mix);
}

/** Soil the company plans for on a plot: the survey result, or firm soil without one. */
export function plannedSoil(plot: Plot): SoilType {
  return plot.survey?.reported ?? 'firm';
}

function costInput(state: GameState, plot: Plot, input: StartProjectInput) {
  return {
    mix: input.mix,
    baseCostPerM2: crisisCost(
      state,
      researchedBuildCost(
        eventBuildCost(baseCostPerM2(state), currentEvent(state)),
        state.research.levels,
        collectionBonus(state.collections.sets).cost,
      ),
    ),
    quality: input.quality,
    subcontractor: SUBCONTRACTOR_PROFILES[input.subcontractor],
    amenities: input.amenities,
    plannedSoil: plannedSoil(plot),
    country: state.country,
  };
}

/** Cost of a project: construction cost plus the foundation adjustment for the known soil. */
export function projectCost(state: GameState, input: StartProjectInput): bigint {
  const plot = mustFind(state.plots, input.plotId, 'Plot');
  return economyProjectCost(costInput(state, plot, input)).total;
}

/** Units of each type listed for sale in a district. */
export function listedByType(state: GameState, districtId: string): Record<UnitType, number> {
  const counts: Record<UnitType, number> = { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 };
  for (const unit of Object.values(state.units)) {
    if (unit.status === 'listed' && unit.districtId === districtId) {
      counts[unit.type] += 1;
    }
  }
  return counts;
}

/**
 * Live preview of a project on a plot, from packages/economy with the plot's district demand,
 * the current listings, the land cost and any floor-for-land share.
 */
export function previewProject(state: GameState, input: StartProjectInput): ProjectPreview {
  const plot = mustFind(state.plots, input.plotId, 'Plot');
  const district = marketDistrict(state, plot.districtId);
  const preview = projectPreview({
    ...costInput(state, plot, input),
    landownerShareBp: plot.landShareBp,
    demand: district.demand,
    unitsOnSale: listedByType(state, plot.districtId),
    targetBuyer: input.targetBuyer,
    saleMode: input.saleMode,
    // A plot still on the market is previewed at its opening asking price.
    landCost: plot.purchasePrice ?? plot.askingPrice,
    reputationBp: state.reputationBp,
  });
  return {
    ...preview,
    durationDays: researchedDuration(preview.durationDays, state.research.levels),
  };
}

function validateProject(state: GameState, input: StartProjectInput): Plot {
  const plot = mustFind(state.plots, input.plotId, 'Plot');
  if (plot.owner !== 'player') {
    throw new GameError('NOT_OWNED', `Plot ${input.plotId} is not owned`);
  }
  if (plot.projectId !== null) {
    throw new GameError('PLOT_HAS_PROJECT', `Plot ${input.plotId} already has a project`);
  }
  const counts = UNIT_TYPES.map((type) => input.mix[type]);
  if (counts.some((n) => !Number.isSafeInteger(n) || n < 0) || counts.every((n) => n === 0)) {
    throw new GameError(
      'INVALID_MIX',
      'Unit mix needs non-negative integer counts and at least one unit',
    );
  }
  if (mixGrossM2(input.mix) > buildableAreaM2(plot.spec)) {
    throw new GameError('MIX_TOO_LARGE', 'Unit mix exceeds the buildable area of the plot');
  }
  if (!TARGET_BUYERS.includes(input.targetBuyer) || !SALE_MODES.includes(input.saleMode)) {
    throw new GameError('INVALID_INPUT', 'Unknown target buyer or sale mode');
  }
  return plot;
}

/**
 * Starts construction on an owned plot. The full planned cost is paid up front. Site events and
 * hidden defects are rolled now with the seeded RNG; they stay hidden until they happen. In
 * presale mode every unit the company owns is listed at once.
 */
export function startProject(state: GameState, input: StartProjectInput): GameState {
  const plot = validateProject(state, input);
  const district = marketDistrict(state, plot.districtId);
  const subcontractor = SUBCONTRACTOR_PROFILES[input.subcontractor];
  const cost = economyProjectCost(costInput(state, plot, input));
  assertCash(state, cost.total, 'construction');
  let next = state;
  const grossM2 = mixGrossM2(input.mix);
  const durationDays = researchedDuration(
    countryBuildDays(
      state.country,
      constructionDurationDays({ grossM2, quality: input.quality, subcontractor }),
    ),
    state.research.levels,
  );
  const rng = createRng(state.rngState);
  // A site chief in the district supervises the site: shorter delays and fewer hidden defects.
  const chief = managerIn(state.managers, plot.districtId, 'site_chief');
  const chiefLevel = chief === null ? null : chief.level;
  const supervised = supervisedSiteEvents(
    rollSiteEvents(rng, {
      plannedDays: durationDays,
      buildingCost: cost.building,
      totalCost: cost.total,
      plannedSoil: plannedSoil(plot),
      trueSoil: plot.trueSoil,
      survey: plot.survey?.status === 'done' ? plot.survey.kind : null,
      subcontractor,
    }),
    chiefLevel,
  );
  // A work accident comes from the hazards' own generator, so it never shifts the other rolls.
  const { events: rolled, hazards } = withAccident(state.hazards, supervised, durationDays);
  const siteEvents: ProjectSiteEvent[] = rolled.map((event) => ({
    kind: event.kind,
    atMs: state.nowMs + daysToMs(state, event.wallDay),
    extraCost: event.extraCost,
    delayDays: event.delayDays,
    revealed: false,
  }));
  const defectChance = researchedDefectChance(
    chiefDefectChanceBp(defectChanceBp(subcontractor, input.quality), chiefLevel),
    state.research.levels,
  );
  const projectAlloc = allocateId(next, 'pr');
  const projectId = projectAlloc.id;
  next = withEntries(projectAlloc.state, [
    { flow: 'construction', amount: -cost.total, project: projectId },
  ]);
  const units: Record<string, Unit> = { ...next.units };
  const unitIds: string[] = [];
  for (const type of UNIT_TYPES) {
    const toLandowner = landownerUnits(input.mix[type], plot.landShareBp);
    const fit = targetBuyerFit(input.targetBuyer, type, input.quality, input.amenities);
    for (let i = 0; i < input.mix[type]; i++) {
      const alloc = allocateId(next, 'u');
      next = alloc.state;
      unitIds.push(alloc.id);
      // The first units of each type go to the former land owner under a floor-for-land deal.
      const landowner = i < toLandowner;
      const defect = landowner ? null : rollDefect(rng, defectChance);
      units[alloc.id] = {
        id: alloc.id,
        projectId,
        districtId: plot.districtId,
        type,
        netM2: unitNetM2(type),
        quality: input.quality,
        fitPriceBp: fit.priceBp,
        fitDemandBp: fit.demandBp,
        built: false,
        defect: defect === null ? null : { ...defect, found: false, resolution: 'none' },
        status: landowner ? 'landowner' : 'unsold',
        sale: null,
        lease: null,
      };
    }
  }
  // A running Builder boost speeds the new site up from its first day.
  const project: Project = builderOnStart(state, {
    id: projectId,
    plotId: plot.id,
    districtId: plot.districtId,
    mix: { ...input.mix },
    quality: input.quality,
    subcontractor: input.subcontractor,
    amenities: [...new Set(input.amenities)],
    targetBuyer: input.targetBuyer,
    saleMode: input.saleMode,
    grossM2,
    cost: cost.total,
    durationDays,
    startedAtMs: state.nowMs,
    plannedFinishAtMs: state.nowMs + daysToMs(state, durationDays),
    finishAtMs: state.nowMs + daysToMs(state, durationDays + totalDelayDays(rolled)),
    siteEvents,
    status: 'under_construction',
    unitIds,
    buildingId: null,
    pricing: { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 },
    salesOffice: null,
    speedUps: 0,
    pace: null,
    managerId: null,
  });
  if (input.saleMode === 'presale') {
    const listed = listedByType(state, plot.districtId);
    for (const unitId of unitIds) {
      const unit = units[unitId] as Unit;
      if (unit.status === 'unsold') {
        const sale = listingSale({
          nowMs: state.nowMs,
          msPerGameDay: state.msPerGameDay,
          reputationBp: state.reputationBp,
          district,
          project,
          unit,
          listed: listed[unit.type],
          askingPremiumBp: 0,
          disclose: false,
        });
        listed[unit.type] += 1;
        units[unitId] = { ...unit, status: 'listed', sale };
      }
    }
  }
  const messageAlloc = allocateId(next, 'm');
  next = messageAlloc.state;
  const message: InboxMessage = {
    id: messageAlloc.id,
    atMs: state.nowMs,
    kind: 'construction_started',
    refId: projectId,
    amount: cost.total,
    read: false,
  };
  return {
    ...next,
    rngState: rng.state(),
    hazards,
    units,
    inbox: [...next.inbox, message],
    projects: { ...next.projects, [projectId]: project },
    plots: { ...next.plots, [plot.id]: { ...plot, projectId } },
    milestones: withMilestone(next.milestones, 'first_project', state.nowMs),
    stats: { ...next.stats, projects_started: next.stats.projects_started + 1 },
  };
}

function availableUnit(state: GameState, unitId: string): Unit {
  const unit = mustFind(state.units, unitId, 'Unit');
  if (unit.status !== 'unsold') {
    throw new GameError('UNIT_NOT_AVAILABLE', `Unit ${unitId} is not available`);
  }
  if (inDamagedBuilding(state, unit)) {
    throw new GameError('UNIT_DAMAGED', `Unit ${unitId} stands in a building to repair first`);
  }
  return unit;
}

/** True when the unit has a defect the inspection found and nobody has dealt with yet. */
export function hasOpenDefect(unit: Unit): boolean {
  return unit.defect !== null && unit.defect.found && unit.defect.resolution === 'none';
}

/**
 * Lists a unit for sale. A built unit is sold on completion terms (all cash at closing);
 * a unit under construction is presold (discount, down payment at closing, rest at delivery).
 * Price, taxes and the closing time are fixed now from packages/economy. Without an explicit
 * premium the project's asking premium for the unit type applies. With `disclose`, a found
 * defect is disclosed: the price drops and no complaint follows. Otherwise a hidden defect leads
 * to a buyer complaint after handover.
 */
export function sellUnit(
  state: GameState,
  unitId: string,
  askingPremiumBp?: number,
  disclose = false,
): GameState {
  const unit = availableUnit(state, unitId);
  const project = mustFind(state.projects, unit.projectId, 'Project');
  const premium = askingPremiumBp ?? project.pricing[unit.type];
  if (!Number.isSafeInteger(premium) || premium < -BP_ONE + 1) {
    throw new GameError('INVALID_INPUT', 'askingPremiumBp must be an integer above -10,000');
  }
  if (disclose && !hasOpenDefect(unit)) {
    throw new GameError('NO_DEFECT', `Unit ${unitId} has no known defect to disclose`);
  }
  const sale = listingSale({
    nowMs: state.nowMs,
    msPerGameDay: state.msPerGameDay,
    reputationBp: state.reputationBp,
    district: marketDistrict(state, unit.districtId),
    project,
    unit,
    listed: unitsOnSale(state, unit),
    askingPremiumBp: premium,
    disclose,
  });
  const defect: UnitDefect | null =
    disclose && unit.defect !== null ? { ...unit.defect, resolution: 'disclosed' } : unit.defect;
  return afterUnitCommitted(
    { ...state, units: { ...state.units, [unitId]: { ...unit, status: 'listed', defect, sale } } },
    unit,
  );
}

/** Cost of repairing a unit's found defect before it is sold. */
export function repairCost(state: GameState, unit: Unit): bigint {
  if (!hasOpenDefect(unit) || unit.defect === null) {
    throw new GameError('NO_DEFECT', `Unit ${unit.id} has no known defect to repair`);
  }
  return defectRepairCost(unitValue(state, unit, false), unit.defect.compensationBp);
}

/** Repairs a found defect on an unsold unit; no complaint can follow afterwards. */
export function repairDefect(state: GameState, unitId: string): GameState {
  const unit = availableUnit(state, unitId);
  const paid = spend(state, repairCost(state, unit), 'repairs', { project: unit.projectId });
  return {
    ...paid,
    units: {
      ...paid.units,
      [unitId]: { ...unit, defect: { ...(unit.defect as UnitDefect), resolution: 'repaired' } },
    },
  };
}

/** What letting a unit at a premium over the market rent would bring, now. */
export interface RentQuote {
  /** Rent of the unit's market value at its type's yield. */
  marketRent: bigint;
  askedRent: bigint;
  occupancyBp: number;
  /** What the lease earns a month on average. */
  income: bigint;
  /** Game days to find a tenant. */
  vacancyDays: number;
}

/** The terms of letting a finished unit at `premiumBp` against the market rent, now. */
export function rentQuote(state: GameState, unit: Unit, premiumBp: number): RentQuote {
  if (!validRentPremium(premiumBp)) {
    throw new GameError('INVALID_INPUT', `rent premium ${premiumBp} is out of range`);
  }
  const level = districtLevel(mustFind(state.districts, unit.districtId, 'District'), state.nowMs);
  const marketRent = brandedRent(
    monthlyRent(unitValue(state, unit, false), rentYieldBp(unit.type, state.country)),
    state.research.levels,
    state.holding.stars,
    collectionBonus(state.collections.sets).rent,
  );
  const asked = askedRent(marketRent, premiumBp);
  const occupancy = occupancyBp(premiumBp, level);
  return {
    marketRent,
    askedRent: asked,
    occupancyBp: occupancy,
    income: leaseIncome(asked, occupancy),
    vacancyDays: eventVacancyDays(vacancyDays(unit.type, premiumBp, level), currentEvent(state)),
  };
}

function leaseOf(quote: RentQuote, premiumBp: number, startMs: number): Lease {
  return {
    startMs,
    monthlyRent: quote.income,
    askedRent: quote.askedRent,
    premiumBp,
    occupancyBp: quote.occupancyBp,
    collected: 0n,
  };
}

/**
 * Lets a finished, unsold unit at `premiumBp` against its market rent. The rent starts once a
 * tenant is found; a dear rent searches longer and keeps the unit empty more of the time.
 */
export function rentUnit(state: GameState, unitId: string, premiumBp = 0): GameState {
  const unit = mustFind(state.units, unitId, 'Unit');
  if (!unit.built) {
    throw new GameError('UNIT_NOT_BUILT', `Unit ${unitId} is not finished yet`);
  }
  if (unit.status !== 'unsold') {
    throw new GameError('UNIT_NOT_AVAILABLE', `Unit ${unitId} is not available to rent`);
  }
  if (inDamagedBuilding(state, unit)) {
    throw new GameError('UNIT_DAMAGED', `Unit ${unitId} stands in a building to repair first`);
  }
  const quote = rentQuote(state, unit, premiumBp);
  const startMs = state.nowMs + quote.vacancyDays * state.msPerGameDay;
  const committed = afterUnitCommitted(
    {
      ...state,
      units: {
        ...state.units,
        [unitId]: { ...unit, status: 'rented', lease: leaseOf(quote, premiumBp, startMs) },
      },
    },
    unit,
  );
  return countStat(committed, 'units_rented');
}

/**
 * Sets a new rent on a let unit, against today's market rent. What the lease earned so far is
 * collected first. A lower or equal rent applies at once; a higher one makes the tenant leave, and
 * the rent starts when a new tenant is found.
 */
export function setRent(state: GameState, unitId: string, premiumBp: number): GameState {
  const unit = mustFind(state.units, unitId, 'Unit');
  if (unit.status !== 'rented' || unit.lease === null) {
    throw new GameError('UNIT_NOT_AVAILABLE', `Unit ${unitId} is not let`);
  }
  const quote = rentQuote(state, unit, premiumBp);
  const settled = collectIncome(state);
  const lease = (settled.units[unitId] as Unit).lease as Lease;
  let startMs: number;
  if (quote.askedRent > lease.askedRent) {
    startMs = state.nowMs + quote.vacancyDays * state.msPerGameDay;
  } else if (lease.startMs > state.nowMs) {
    startMs = lease.startMs;
  } else {
    // Restart at the last whole day: the part of a day already lived is kept, nothing is lost.
    const days = Math.floor((state.nowMs - lease.startMs) / state.msPerGameDay);
    startMs = lease.startMs + days * state.msPerGameDay;
  }
  return {
    ...settled,
    units: {
      ...settled.units,
      [unitId]: { ...unit, lease: leaseOf(quote, premiumBp, startMs) },
    },
  };
}

/** Marks an inbox message as read. */
export function markRead(state: GameState, messageId: string): GameState {
  if (!state.inbox.some((m) => m.id === messageId)) {
    throw new GameError('NOT_FOUND', `Message ${messageId} not found`);
  }
  return {
    ...state,
    inbox: state.inbox.map((m) => (m.id === messageId ? { ...m, read: true } : m)),
  };
}

/** Marks every inbox message as read. */
export function markAllRead(state: GameState): GameState {
  return { ...state, inbox: state.inbox.map((m) => (m.read ? m : { ...m, read: true })) };
}
