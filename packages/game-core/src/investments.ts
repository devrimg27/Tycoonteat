/**
 * Big investments: opening tiers and building facilities. A facility's cost is paid when
 * construction starts; it opens after its build time (advance.ts, 'facility' event) and earns its
 * monthly income from then on, settled with rent (accounts.ts).
 */
import {
  INVESTMENT_TIERS,
  constructionCostIndexBp,
  investmentBuildDays,
  investmentCost,
  investmentMonthlyIncome,
  investmentTier,
  isInvestmentKind,
  tierLicenceFee,
  tierMinReputationBp,
  type InvestmentKind,
} from '@tycoon/economy';
import { daysToMs } from './clock';
import { GameError } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import type { Facility, GameState, InboxMessage } from './types';

/** Facilities of `kind` the company has, built or being built. */
export function facilitiesOf(state: Pick<GameState, 'facilities'>, kind: InvestmentKind): number {
  let count = 0;
  for (const f of Object.values(state.facilities)) if (f.kind === kind) count += 1;
  return count;
}

/** Whether the company runs an open facility of `tier`. */
export function runsTier(state: Pick<GameState, 'facilities'>, tier: number): boolean {
  return Object.values(state.facilities).some(
    (f) => f.status === 'open' && investmentTier(f.kind) === tier,
  );
}

/** What the next facility of `kind` would cost and earn now. */
export function facilityQuote(
  state: GameState,
  kind: InvestmentKind,
): { cost: bigint; monthlyIncome: bigint; buildDays: number } {
  const owned = facilitiesOf(state, kind);
  return {
    cost: investmentCost(kind, owned, constructionCostIndexBp(state.market)),
    monthlyIncome: investmentMonthlyIncome(kind, owned),
    buildDays: investmentBuildDays(kind),
  };
}

/** What still stands between the company and opening the next tier. */
export interface TierCheck {
  tier: number;
  fee: bigint;
  minReputationBp: number;
  /** Runs an open facility of the tier below. */
  runsPrevious: boolean;
  reputationOk: boolean;
  cashOk: boolean;
}

/** The check for the next tier, or null once every tier is open. */
export function nextTierCheck(state: GameState): TierCheck | null {
  const tier = state.investmentTier + 1;
  if (tier > INVESTMENT_TIERS) return null;
  const fee = tierLicenceFee(tier);
  const minReputationBp = tierMinReputationBp(tier);
  return {
    tier,
    fee,
    minReputationBp,
    runsPrevious: runsTier(state, tier - 1),
    reputationOk: state.reputationBp >= minReputationBp,
    cashOk: state.cash >= fee,
  };
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  refId: string | null,
  amount: bigint,
  detail?: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = { id, atMs: state.nowMs, kind, refId, amount, read: false };
  if (detail !== undefined) sent.detail = detail;
  return { ...next, inbox: [...next.inbox, sent] };
}

/**
 * Opens the next investment tier: the company must run an open facility of the tier below, have
 * the tier's reputation, and pay its licence fee.
 */
export function openTier(state: GameState, tier: number): GameState {
  const check = nextTierCheck(state);
  if (check === null || tier !== check.tier) {
    throw new GameError('INVALID_INPUT', `tier ${tier} is not the next tier to open`);
  }
  if (!check.runsPrevious || !check.reputationOk) {
    throw new GameError(
      'TIER_REQUIREMENTS',
      `tier ${tier} needs an open tier ${tier - 1} facility and reputation ${check.minReputationBp}`,
    );
  }
  if (!check.cashOk) {
    throw new GameError('INSUFFICIENT_CASH', `the tier ${tier} licence costs ${check.fee}`);
  }
  const paid = withEntries(state, [{ flow: 'licences', amount: -check.fee }]);
  return message({ ...paid, investmentTier: tier }, 'tier_opened', null, check.fee, String(tier));
}

/** Starts building a facility of `kind`; its cost is paid now. */
export function buildFacility(state: GameState, kind: InvestmentKind): GameState {
  if (!isInvestmentKind(kind)) {
    throw new GameError('INVALID_INPUT', `unknown investment kind ${String(kind)}`);
  }
  if (investmentTier(kind) > state.investmentTier) {
    throw new GameError('TIER_LOCKED', `tier ${investmentTier(kind)} is not open yet`);
  }
  const quote = facilityQuote(state, kind);
  if (state.cash < quote.cost) {
    throw new GameError('INSUFFICIENT_CASH', `the facility costs ${quote.cost}`);
  }
  const { state: withId, id } = allocateId(state, 'f');
  const facility: Facility = {
    id,
    kind,
    ordinal: facilitiesOf(state, kind),
    cost: quote.cost,
    monthlyIncome: quote.monthlyIncome,
    startedAtMs: state.nowMs,
    opensAtMs: state.nowMs + daysToMs(state, quote.buildDays),
    status: 'building',
    collected: 0n,
  };
  const paid = withEntries(withId, [{ flow: 'facility_build', amount: -quote.cost, project: id }]);
  return message(
    { ...paid, facilities: { ...paid.facilities, [id]: facility } },
    'facility_started',
    id,
    quote.cost,
  );
}

/** What all facilities cost to build (their book value in the net worth). */
export function facilitiesValue(state: Pick<GameState, 'facilities'>): bigint {
  let total = 0n;
  for (const f of Object.values(state.facilities)) total += f.cost;
  return total;
}

/** Monthly income of the facilities already open. */
export function facilitiesMonthlyIncome(state: Pick<GameState, 'facilities'>): bigint {
  let total = 0n;
  for (const f of Object.values(state.facilities))
    if (f.status === 'open') total += f.monthlyIncome;
  return total;
}
