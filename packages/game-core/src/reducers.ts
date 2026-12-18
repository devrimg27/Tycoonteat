/**
 * Pure reducers for player actions. Each returns a new state and never mutates its input.
 * They throw GameError when the action is not allowed.
 */
import {
  BP_ONE,
  BASE_CONSTRUCTION_COST_PER_M2,
  GROSS_TO_NET_BP,
  SUBCONTRACTOR_PROFILES,
  UNIT_TYPES,
  applyBp,
  buildableAreaM2,
  completionSale,
  constructionCost,
  constructionDurationDays,
  createRng,
  monthlyRent,
  presale,
  rentForDays,
  rentYieldBp,
  residentialVatRateBp,
  runSurvey,
  soilFoundationAdjustment,
  surveyCost,
  surveyDurationDays,
  timeToSellDays,
  landownerUnits,
  titleDeedFee,
  unitNetM2,
  vatFromGross,
  type Amenity,
  type Quality,
  type SurveyKind,
} from '@tycoon/economy';
import { daysToMs, daysUntil } from './clock';
import { GameError, mustFind } from './errors';
import { allocateId } from './ids';
import { unitValue, unitsOnSale } from './market';
import { currentSeller, isRefusing } from './sellers';
import type {
  GameState,
  InboxMessage,
  Payment,
  Plot,
  Project,
  Seller,
  SubcontractorTier,
  Unit,
  UnitMix,
} from './types';

function spend(state: GameState, amount: bigint, what: string): GameState {
  if (state.cash < amount) {
    throw new GameError('INSUFFICIENT_CASH', `Not enough cash for ${what}`);
  }
  return { ...state, cash: state.cash - amount };
}

/** Market plot with its seller as seen now (refusal window applied); throws unless for sale. */
export function marketPlot(state: GameState, plotId: string): { plot: Plot; seller: Seller } {
  const plot = mustFind(state.plots, plotId, 'Plot');
  if (plot.owner !== 'market' || plot.seller === null) {
    throw new GameError('NOT_FOR_SALE', `Plot ${plotId} is not for sale`);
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
  const fee = landShareBp > 0 ? 0n : titleDeedFee(price).buyer;
  const total = price + fee;
  const paid = spend(state, total, 'plot');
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

/**
 * Commissions a soil survey on any plot (owned or on the market). The result is rolled now with
 * the state's seeded RNG and revealed when the survey completes.
 */
export function commissionSurvey(state: GameState, plotId: string, kind: SurveyKind): GameState {
  const plot = mustFind(state.plots, plotId, 'Plot');
  if (plot.survey?.status === 'pending') {
    throw new GameError('SURVEY_PENDING', `Plot ${plotId} already has a survey in progress`);
  }
  const paid = spend(state, surveyCost(kind, plot.spec.areaM2), 'survey');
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
}

/** Gross m² a unit mix needs (net area × gross-to-net ratio, rounded up). */
export function mixGrossM2(mix: UnitMix): number {
  const net = UNIT_TYPES.reduce((sum, type) => sum + mix[type] * unitNetM2(type), 0);
  return Math.ceil((net * GROSS_TO_NET_BP) / BP_ONE);
}

/** Cost of a project: construction cost plus the foundation adjustment for the known soil. */
export function projectCost(state: GameState, input: StartProjectInput): bigint {
  const plot = mustFind(state.plots, input.plotId, 'Plot');
  const costInput = {
    grossM2: mixGrossM2(input.mix),
    baseCostPerM2: BASE_CONSTRUCTION_COST_PER_M2,
    quality: input.quality,
    subcontractor: SUBCONTRACTOR_PROFILES[input.subcontractor],
    amenities: input.amenities,
  };
  // Until a survey is done the company plans for firm soil.
  const knownSoil = plot.survey?.reported ?? 'firm';
  const building = constructionCost({ ...costInput, amenities: [] });
  return constructionCost(costInput) + soilFoundationAdjustment(building, knownSoil);
}

/** Starts construction on an owned plot. The full cost is paid up front. */
export function startProject(state: GameState, input: StartProjectInput): GameState {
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
  const grossM2 = mixGrossM2(input.mix);
  if (grossM2 > buildableAreaM2(plot.spec)) {
    throw new GameError('MIX_TOO_LARGE', 'Unit mix exceeds the buildable area of the plot');
  }
  const cost = projectCost(state, input);
  let next = spend(state, cost, 'construction');
  const durationDays = constructionDurationDays({
    grossM2,
    quality: input.quality,
    subcontractor: SUBCONTRACTOR_PROFILES[input.subcontractor],
  });
  const projectAlloc = allocateId(next, 'pr');
  next = projectAlloc.state;
  const projectId = projectAlloc.id;
  const units: Record<string, Unit> = { ...next.units };
  const unitIds: string[] = [];
  for (const type of UNIT_TYPES) {
    const toLandowner = landownerUnits(input.mix[type], plot.landShareBp);
    for (let i = 0; i < input.mix[type]; i++) {
      const alloc = allocateId(next, 'u');
      next = alloc.state;
      unitIds.push(alloc.id);
      units[alloc.id] = {
        id: alloc.id,
        projectId,
        districtId: plot.districtId,
        type,
        netM2: unitNetM2(type),
        quality: input.quality,
        built: false,
        // The first units of each type go to the former land owner under a floor-for-land deal.
        status: i < toLandowner ? 'landowner' : 'unsold',
        sale: null,
        lease: null,
      };
    }
  }
  const project: Project = {
    id: projectId,
    plotId: plot.id,
    districtId: plot.districtId,
    mix: { ...input.mix },
    quality: input.quality,
    subcontractor: input.subcontractor,
    amenities: [...new Set(input.amenities)],
    grossM2,
    cost,
    durationDays,
    startedAtMs: state.nowMs,
    finishAtMs: state.nowMs + daysToMs(state, durationDays),
    status: 'under_construction',
    unitIds,
    buildingId: null,
  };
  return {
    ...next,
    units,
    projects: { ...next.projects, [projectId]: project },
    plots: { ...next.plots, [plot.id]: { ...plot, projectId } },
  };
}

/**
 * Lists a unit for sale. A built unit is sold on completion terms (all cash at closing);
 * a unit under construction is presold (discount, down payment at closing, rest at delivery).
 * Price, taxes and the closing time are fixed now from packages/economy.
 */
export function sellUnit(state: GameState, unitId: string, askingPremiumBp = 0): GameState {
  const unit = mustFind(state.units, unitId, 'Unit');
  if (unit.status !== 'unsold') {
    throw new GameError('UNIT_NOT_AVAILABLE', `Unit ${unitId} is not available for sale`);
  }
  if (!Number.isSafeInteger(askingPremiumBp) || askingPremiumBp < -BP_ONE + 1) {
    throw new GameError('INVALID_INPUT', 'askingPremiumBp must be an integer above -10,000');
  }
  const project = mustFind(state.projects, unit.projectId, 'Project');
  const district = mustFind(state.districts, unit.districtId, 'District');
  const askPrice = applyBp(unitValue(state, unit, true), BP_ONE + askingPremiumBp);
  const terms = unit.built
    ? completionSale(askPrice)
    : presale(askPrice, daysUntil(state, project.finishAtMs));
  const vat = vatFromGross(terms.price, residentialVatRateBp(unit.netM2));
  const deed = titleDeedFee(terms.price).seller;
  const tts = timeToSellDays({
    monthlyDemand: district.demand[unit.type].monthlyDemand,
    unitsOnSale: unitsOnSale(state, unit),
    askingPremiumBp,
  });
  const closesAtMs = state.nowMs + daysToMs(state, tts);
  const payments: Payment[] = [
    { atMs: closesAtMs, amount: terms.cashAtSigning - vat - deed - terms.commission, paid: false },
  ];
  if (terms.cashAtDelivery > 0n) {
    payments.push({
      atMs: Math.max(closesAtMs, project.finishAtMs),
      amount: terms.cashAtDelivery,
      paid: false,
    });
  }
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        status: 'listed',
        sale: {
          kind: unit.built ? 'completion' : 'presale',
          listedAtMs: state.nowMs,
          closesAtMs,
          price: terms.price,
          vat,
          titleDeedFee: deed,
          commission: terms.commission,
          payments,
        },
      },
    },
  };
}

/** Rents out a finished, unsold unit at the default yield of its type on its market value. */
export function rentUnit(state: GameState, unitId: string): GameState {
  const unit = mustFind(state.units, unitId, 'Unit');
  if (!unit.built) {
    throw new GameError('UNIT_NOT_BUILT', `Unit ${unitId} is not finished yet`);
  }
  if (unit.status !== 'unsold') {
    throw new GameError('UNIT_NOT_AVAILABLE', `Unit ${unitId} is not available to rent`);
  }
  const rent = monthlyRent(unitValue(state, unit, false), rentYieldBp(unit.type));
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        status: 'rented',
        lease: { startMs: state.nowMs, monthlyRent: rent, collected: 0n },
      },
    },
  };
}

/** Rent earned by a lease up to `nowMs` but not yet collected (whole game days only). */
export function accruedRent(state: GameState, unit: Unit): bigint {
  if (unit.lease === null) {
    return 0n;
  }
  const days = Math.floor((state.nowMs - unit.lease.startMs) / state.msPerGameDay);
  return rentForDays(unit.lease.monthlyRent, days) - unit.lease.collected;
}

/**
 * Moves all accrued rent to cash. Computed analytically from each lease's start, so collecting
 * often or rarely yields exactly the same total.
 */
export function collectIncome(state: GameState): GameState {
  let total = 0n;
  const units: Record<string, Unit> = { ...state.units };
  for (const unit of Object.values(state.units)) {
    const due = accruedRent(state, unit);
    if (due > 0n && unit.lease !== null) {
      total += due;
      units[unit.id] = { ...unit, lease: { ...unit.lease, collected: unit.lease.collected + due } };
    }
  }
  if (total === 0n) {
    return state;
  }
  const alloc = allocateId(state, 'm');
  const message: InboxMessage = {
    id: alloc.id,
    atMs: state.nowMs,
    kind: 'rent_collected',
    refId: null,
    amount: total,
    read: false,
  };
  return { ...alloc.state, cash: state.cash + total, units, inbox: [...state.inbox, message] };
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
