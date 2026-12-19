/** View helpers for the sales panel of a project and the bank card. */
import {
  BP_ONE,
  LOANS,
  UNIT_TYPES,
  applyBp,
  loanInterest,
  originationFee,
  reputationDemandBp,
  type UnitType,
} from '@tycoon/economy';
import {
  listingDays,
  marketDistrictAt,
  referencePrice,
  unitsOnSale,
  type GameState,
  type Project,
} from '@tycoon/game-core';

export interface TypeQuote {
  type: UnitType;
  /** Units of this type still to sell. */
  left: number;
  premiumBp: number;
  /** Price the next listing of this type would fetch (presale discount included). */
  price: bigint;
  /** Game days it would take to sell. */
  days: number;
}

/** Quote for listing the next unsold unit of each unit type the project has. */
export function typeQuotes(state: GameState, project: Project): TypeQuote[] {
  const raw = state.districts[project.districtId];
  if (raw === undefined) return [];
  const district = marketDistrictAt(raw, state.nowMs, state.msPerGameDay);
  const quotes: TypeQuote[] = [];
  for (const type of UNIT_TYPES) {
    if (project.mix[type] === 0) continue;
    const unsold = project.unitIds
      .map((id) => state.units[id])
      .filter((u) => u !== undefined && u.type === type && u.status === 'unsold');
    const premiumBp = project.pricing[type];
    const next = unsold[0];
    if (next === undefined) {
      quotes.push({ type, left: 0, premiumBp, price: 0n, days: 0 });
      continue;
    }
    const input = {
      nowMs: state.nowMs,
      msPerGameDay: state.msPerGameDay,
      reputationBp: state.reputationBp,
      district,
      project,
      unit: next,
      listed: unitsOnSale(state, next),
      askingPremiumBp: premiumBp,
      disclose: false,
    };
    quotes.push({
      type,
      left: unsold.length,
      premiumBp,
      price: referencePrice(input),
      days: listingDays(input),
    });
  }
  return quotes;
}

/** Ask for a share (bp) of the buyer's bid. */
export function askForBp(bid: bigint, bp: number): bigint {
  return applyBp(bid, bp);
}

/** Whole game days from now until `atMs` (0 if past). */
export function daysFromNow(state: GameState, atMs: number): number {
  return Math.max(0, Math.ceil((atMs - state.nowMs) / state.msPerGameDay));
}

/** Reputation's sale speed multiplier as text: 1,15. */
export function speedFactorText(reputationBp: number): string {
  return (reputationDemandBp(reputationBp) / BP_ONE).toFixed(2).replace('.', ',');
}

/** Annual rate in bp as text: 2.500 -> "25", 2.450 -> "24,5". */
export function rateText(rateBp: number): string {
  const value = rateBp / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

export interface LoanQuote {
  principal: bigint;
  fee: bigint;
  interest: bigint;
  dueTotal: bigint;
}

/** What a loan of `principal` for `months` costs at `rateBp`. */
export function loanQuote(principal: bigint, rateBp: number, months: number): LoanQuote {
  const interest = loanInterest(principal, rateBp, months * 30);
  return { principal, fee: originationFee(principal), interest, dueTotal: principal + interest };
}

/** Loan amount for a slider position (0..steps) between the bank minimum and what is available. */
export function loanAmountAt(available: bigint, position: number, steps: number): bigint {
  if (available <= LOANS.minPrincipal) return LOANS.minPrincipal;
  const span = available - LOANS.minPrincipal;
  const raw = LOANS.minPrincipal + (span * BigInt(position)) / BigInt(steps);
  // Round down to whole ₺10,000 so amounts read cleanly, never above what is available.
  const rounded = (raw / 1_000_000n) * 1_000_000n;
  return rounded < LOANS.minPrincipal ? LOANS.minPrincipal : rounded;
}
