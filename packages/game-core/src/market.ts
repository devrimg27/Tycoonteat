/** Market queries and sale terms derived from state, used by reducers, advance() and the UI. */
import {
  BP_ONE,
  applyBp,
  defectCompensation,
  disclosedPrice,
  fittedMonthlyDemand,
  fittedUnitPrice,
  saleProceeds,
  timeToSellDays,
} from '@tycoon/economy';
import { mustFind } from './errors';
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
  const district = mustFind(state.districts, unit.districtId, 'District');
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
  return project.plannedFinishAtMs + revealedDelayDays(project) * msPerGameDay;
}

export interface ListingInput {
  nowMs: number;
  msPerGameDay: number;
  district: District;
  project: Project;
  unit: Unit;
  /** Units of the same type already listed in the district. */
  listed: number;
  askingPremiumBp: number;
  /** Sell with a found defect disclosed (discounted price, no complaint later). */
  disclose: boolean;
}

/**
 * Sale terms of a unit listed now. A built unit is sold on completion terms; a unit under
 * construction is presold at a discount for the expected time to delivery. An undisclosed,
 * unrepaired defect schedules a buyer complaint after handover.
 */
export function listingSale(input: ListingInput): Sale {
  const { unit, project, nowMs, msPerGameDay } = input;
  let askPrice = applyBp(
    unitValueWith(input.district, unit, input.listed),
    BP_ONE + input.askingPremiumBp,
  );
  if (input.disclose) {
    askPrice = disclosedPrice(askPrice);
  }
  const daysToDelivery = unit.built
    ? null
    : Math.max(0, Math.ceil((expectedFinishAtMs(project, msPerGameDay) - nowMs) / msPerGameDay));
  const proceeds = saleProceeds(askPrice, unit.netM2, daysToDelivery);
  const days = timeToSellDays({
    monthlyDemand: fittedMonthlyDemand(
      input.district.demand[unit.type].monthlyDemand,
      unit.fitDemandBp,
    ),
    unitsOnSale: input.listed,
    askingPremiumBp: input.askingPremiumBp,
  });
  const closesAtMs = nowMs + days * msPerGameDay;
  const handoverAtMs = Math.max(closesAtMs, project.finishAtMs);
  const payments: Payment[] = [{ atMs: closesAtMs, amount: proceeds.netAtSigning, paid: false }];
  if (proceeds.atDelivery > 0n) {
    payments.push({ atMs: handoverAtMs, amount: proceeds.atDelivery, paid: false });
  }
  const defect = unit.defect;
  const complaint =
    defect !== null && defect.resolution === 'none' && !input.disclose
      ? {
          atMs: handoverAtMs + defect.complaintDelayDays * msPerGameDay,
          amount: defectCompensation(proceeds.price, defect.compensationBp),
          done: false,
        }
      : null;
  return {
    kind: unit.built ? 'completion' : 'presale',
    listedAtMs: nowMs,
    closesAtMs,
    price: proceeds.price,
    vat: proceeds.vat,
    titleDeedFee: proceeds.titleDeedFee,
    commission: proceeds.commission,
    disclosed: input.disclose,
    complaint,
    payments,
  };
}
