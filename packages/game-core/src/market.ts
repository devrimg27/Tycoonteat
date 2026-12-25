/** Market queries and sale terms derived from state, used by reducers, advance() and the UI. */
import {
  BP_ONE,
  DEMAND,
  applyBp,
  defectCompensation,
  disclosedPrice,
  fittedUnitPrice,
  listingMonthlyDemand,
  negotiatedProceeds,
  saleProceeds,
  timeToSellDays,
  workDaysDone,
  workProgressBp,
  type SaleProceeds,
  countryOfPlace,
} from '@tycoon/economy';
import { marketDistrict } from './development';
import type { District, GameState, Payment, Project, Sale, Unit } from './types';

/** Units of the same type currently listed for sale in the same district (excluding `exceptId`). */
export function unitsOnSale(state: Pick<GameState, 'units'>, unit: Unit): number {
  let count = 0;
  for (const other of Object.values(state.units)) {
    if (
      other.id !== unit.id &&
      other.status === 'listed' &&
      other.districtId === unit.districtId &&
      other.type === unit.type
    ) {
      count++;
    }
  }
  return count;
}

/** Market value of a unit with `listed` competing listings of its type in its district. */
export function unitValueWith(district: District, unit: Unit, listed: number): bigint {
  return fittedUnitPrice(district.demand, unit.type, unit.quality, unit.fitPriceBp, listed);
}

/** Current market value of a unit, with or without the saturation from competing listings. */
export function unitValue(state: GameState, unit: Unit, withSaturation: boolean): bigint {
  const district = marketDistrict(state, unit.districtId);
  return unitValueWith(district, unit, withSaturation ? unitsOnSale(state, unit) : 0);
}

/** Total delay (days) of the project's site events revealed so far. */
export function revealedDelayDays(project: Project): number {
  let days = 0;
  for (const event of project.siteEvents) {
    if (event.revealed) {
      days += event.delayDays;
    }
  }
  return days;
}

/** Finish the player expects: the planned finish plus the delays revealed so far. */
export function expectedFinishAtMs(project: Project, msPerGameDay: number): number {
  return (
    project.plannedFinishAtMs +
    revealedDelayDays(project) * msPerGameDay -
    (project.pace?.shiftMs ?? 0)
  );
}

/**
 * Work progress (bp) the player sees at `nowMs`: elapsed time minus the delays revealed so far, over
 * the planned work. After an overtime push the rest runs linearly from the progress at the push to
 * the finish the player now expects.
 */
export function workProgressBpAt(project: Project, nowMs: number, msPerGameDay: number): number {
  if (project.status === 'completed') return BP_ONE;
  const pace = project.pace;
  if (pace === null) {
    const delays = project.siteEvents
      .filter((e) => e.revealed)
      .map((e) => ({
        wallDay: (e.atMs - project.startedAtMs) / msPerGameDay,
        delayDays: e.delayDays,
      }));
    const elapsed = (nowMs - project.startedAtMs) / msPerGameDay;
    return workProgressBp(workDaysDone(elapsed, delays), project.durationDays);
  }
  const span = expectedFinishAtMs(project, msPerGameDay) - pace.atMs;
  if (span <= 0) return BP_ONE;
  const done = Math.max(0, Math.min(span, nowMs - pace.atMs));
  return pace.progressBp + Math.floor(((BP_ONE - pace.progressBp) * done) / span);
}

export interface ListingInput {
  nowMs: number;
  msPerGameDay: number;
  reputationBp: number;
  district: District;
  project: Project;
  unit: Unit;
  /** Units of the same type already listed in the district. */
  listed: number;
  askingPremiumBp: number;
  /** Sell with a found defect disclosed (discounted price, no complaint later). */
  disclose: boolean;
}

/** Days until the unit is delivered as the player sees it now; null for a finished unit. */
export function daysToDelivery(
  unit: Unit,
  project: Project,
  nowMs: number,
  msPerGameDay: number,
): number | null {
  return unit.built
    ? null
    : Math.max(0, Math.ceil((expectedFinishAtMs(project, msPerGameDay) - nowMs) / msPerGameDay));
}

interface SaleTerms {
  unit: Unit;
  project: Project;
  nowMs: number;
  msPerGameDay: number;
  closesAtMs: number;
  proceeds: SaleProceeds;
  channel: Sale['channel'];
  disclose: boolean;
}

/**
 * A sale from its proceeds and closing time: payments at closing and (for a presale) at handover;
 * an undisclosed, unrepaired defect schedules a buyer complaint after handover.
 */
function buildSale(terms: SaleTerms): Sale {
  const { unit, project, proceeds, closesAtMs, msPerGameDay } = terms;
  const handoverAtMs = Math.max(closesAtMs, project.finishAtMs);
  const payments: Payment[] = [{ atMs: closesAtMs, amount: proceeds.netAtSigning, paid: false }];
  if (proceeds.atDelivery > 0n) {
    payments.push({ atMs: handoverAtMs, amount: proceeds.atDelivery, paid: false });
  }
  const defect = unit.defect;
  const complaint =
    defect !== null && defect.resolution === 'none' && !terms.disclose
      ? {
          atMs: handoverAtMs + defect.complaintDelayDays * msPerGameDay,
          amount: defectCompensation(proceeds.price, defect.compensationBp),
          done: false,
        }
      : null;
  return {
    kind: unit.built ? 'completion' : 'presale',
    channel: terms.channel,
    listedAtMs: terms.nowMs,
    closesAtMs,
    price: proceeds.price,
    vat: proceeds.vat,
    titleDeedFee: proceeds.titleDeedFee,
    commission: proceeds.commission,
    disclosed: terms.disclose,
    complaint,
    payments,
  };
}

/** Asking price of a listing before any presale discount. */
export function listingAskPrice(input: ListingInput): bigint {
  const price = applyBp(
    unitValueWith(input.district, input.unit, input.listed),
    BP_ONE + input.askingPremiumBp,
  );
  return input.disclose ? disclosedPrice(price) : price;
}

/** Game days a listing takes to sell (reputation and an open sales office speed it up). */
export function listingDays(input: ListingInput): number {
  return timeToSellDays({
    monthlyDemand: listingMonthlyDemand(
      input.district.demand[input.unit.type].monthlyDemand,
      input.unit.fitDemandBp,
      input.reputationBp,
      input.project.salesOffice !== null,
    ),
    unitsOnSale: input.listed,
    askingPremiumBp: input.askingPremiumBp,
  });
}

/**
 * Sale terms of a unit listed now. A built unit is sold on completion terms; a unit under
 * construction is presold at a discount for the expected time to delivery. An undisclosed,
 * unrepaired defect schedules a buyer complaint after handover.
 */
export function listingSale(input: ListingInput): Sale {
  const { unit, project, nowMs, msPerGameDay } = input;
  const proceeds = saleProceeds(
    listingAskPrice(input),
    unit.netM2,
    daysToDelivery(unit, project, nowMs, msPerGameDay),
    countryOfPlace(unit.districtId),
  );
  return buildSale({
    unit,
    project,
    nowMs,
    msPerGameDay,
    closesAtMs: nowMs + listingDays(input) * msPerGameDay,
    proceeds,
    channel: 'broker',
    disclose: input.disclose,
  });
}

/**
 * Sale agreed with a walk-in buyer at the sales office: no queue, only the paperwork time to the
 * title deed appointment. A unit being built is presold at the agreed price (no extra discount).
 */
export function officeSale(
  unit: Unit,
  project: Project,
  price: bigint,
  nowMs: number,
  msPerGameDay: number,
): Sale {
  return buildSale({
    unit,
    project,
    nowMs,
    msPerGameDay,
    closesAtMs: nowMs + DEMAND.minDaysToSell * msPerGameDay,
    proceeds: negotiatedProceeds(price, unit.netM2, !unit.built, countryOfPlace(unit.districtId)),
    channel: 'office',
    disclose: false,
  });
}

/** Price a broker listing would fetch now: the reference a walk-in buyer starts from. */
export function referencePrice(input: ListingInput): bigint {
  return saleProceeds(
    listingAskPrice(input),
    input.unit.netM2,
    daysToDelivery(input.unit, input.project, input.nowMs, input.msPerGameDay),
  ).price;
}
