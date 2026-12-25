/** Net worth and the rich list. */
import { BP_ONE, loanInterest, luxuriesValue } from '@tycoon/economy';
import { marketDistrict } from './development';
import { unitValueWith } from './market';
import { receivables } from './selectors';
import { contractsInProgress } from './contracts';
import { facilitiesValue } from './investments';
import { sharesValue } from './stocks';
import { dayNumber, wasteStockValue } from './wasteCentre';
import { holdingsValue, toUsdCents } from './trading';
import type { District, GameState, Loan } from './types';

/** What a loan costs to clear at `nowMs`: principal plus interest for the whole days it ran. */
export function loanDebt(loan: Loan, nowMs: number, msPerGameDay: number): bigint {
  const days = Math.max(0, Math.floor((nowMs - loan.takenAtMs) / msPerGameDay));
  return loan.principal + loanInterest(loan.principal, loan.rateBp, days);
}

/** Principal plus accrued interest of every open loan. */
export function outstandingDebt(state: GameState): bigint {
  let total = 0n;
  for (const loan of state.loans) {
    total += loanDebt(loan, state.nowMs, state.msPerGameDay);
  }
  return total;
}

/** Breakdown of the company's net worth in kuruş. */
export interface NetWorth {
  cash: bigint;
  /** Unpaid sale payments (presales and closings still to be paid). */
  receivables: bigint;
  /** Owned plots without a completed building, at their market asking price. */
  land: bigint;
  /** Construction cost already spent, for the share of units not yet sold or listed. */
  construction: bigint;
  /** Finished units that are unsold or rented, at market value without saturation. */
  units: bigint;
  /** FX, gold and materials held, at the quoted market prices. */
  holdings: bigint;
  /** Shares of listed companies at the quoted stock prices. */
  shares: bigint;
  /** Cost spent on public tender contracts still being built. */
  contracts: bigint;
  /** Big investments (built or being built) at what they cost to build. */
  facilities: bigint;
  /** The recycling centre at what it cost, and its yard at today's prices. */
  waste: bigint;
  /** Luxury goods at what they cost. */
  luxuries: bigint;
  /** Bank loans with the interest accrued so far. */
  debt: bigint;
  total: bigint;
}

/**
 * Net worth: cash + receivables + land + work in progress + finished stock + market holdings +
 * shares + tender work in progress + facilities + waste business + luxury goods − debt. A listed or sold unit
 * is counted only through its payments, never twice.
 */
export function netWorth(state: GameState): NetWorth {
  let land = 0n;
  let construction = 0n;
  let units = 0n;
  for (const plot of Object.values(state.plots)) {
    const completed =
      plot.projectId !== null && state.projects[plot.projectId]?.status === 'completed';
    if (plot.owner === 'player' && !completed) {
      // Under a floor-for-land deal only the company's share of the land is its own.
      land += (plot.askingPrice * BigInt(BP_ONE - plot.landShareBp)) / BigInt(BP_ONE);
    }
  }
  for (const project of Object.values(state.projects)) {
    if (project.status === 'under_construction') {
      const open = project.unitIds.filter((id) => state.units[id]?.status === 'unsold').length;
      construction += (project.cost * BigInt(open)) / BigInt(project.unitIds.length);
    }
  }
  // Each district's market is worked out once, and units alike in it (same type, quality and
  // buyer fit) share one price, so a large company is not priced unit by unit.
  const markets = new Map<string, District>();
  const prices = new Map<string, bigint>();
  for (const unit of Object.values(state.units)) {
    if (unit.built && (unit.status === 'unsold' || unit.status === 'rented')) {
      const key = `${unit.districtId}|${unit.type}|${unit.quality}|${unit.fitPriceBp}`;
      let price = prices.get(key);
      if (price === undefined) {
        let district = markets.get(unit.districtId);
        if (district === undefined) {
          district = marketDistrict(state, unit.districtId);
          markets.set(unit.districtId, district);
        }
        price = unitValueWith(district, unit, 0);
        prices.set(key, price);
      }
      units += price;
    }
  }
  // Quake damage not yet repaired takes its repair cost off the buildings' value.
  for (const damage of Object.values(state.insurance.damage)) units -= damage.repairCost;
  if (units < 0n) units = 0n;
  const owed = receivables(state);
  const debt = outstandingDebt(state);
  const held = holdingsValue(state);
  const stock = sharesValue(state);
  const work = contractsInProgress(state);
  const facilities = facilitiesValue(state);
  const centre = state.waste.centre;
  const waste =
    centre === null
      ? 0n
      : centre.value +
        wasteStockValue(centre, state.seed, dayNumber(state.nowMs, state.msPerGameDay));
  const luxuries = luxuriesValue(state.collections.luxuries);
  return {
    cash: state.cash,
    receivables: owed,
    land,
    construction,
    units,
    holdings: held,
    shares: stock,
    contracts: work,
    facilities,
    waste,
    luxuries,
    debt,
    total:
      state.cash +
      owed +
      land +
      construction +
      units +
      held +
      stock +
      work +
      facilities +
      waste +
      luxuries -
      debt,
  };
}

/** Net worth in US dollar cents at the shared market's dollar rate. */
export function netWorthUsdCents(state: GameState): bigint {
  return toUsdCents(state, netWorth(state).total);
}
