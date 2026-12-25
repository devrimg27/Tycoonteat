/**
 * Big investments: opening tiers and building facilities. A facility stands in a district of an
 * opened province that its kind's location rule allows. Its cost is paid when construction starts;
 * it opens after its build time (advance.ts, 'facility' event) and earns its monthly income from
 * then on, settled with rent (accounts.ts). Energy and heavy industry may meet a protest, rolled
 * when construction starts (protests.ts).
 */
import {
  BP_ONE,
  INVESTMENT_TIERS,
  bannedKind,
  createRng,
  density,
  protestChanceBp,
  protestStartDay,
  randomInt,
  rollBp,
  settlementCost,
  siteRefusal,
  villagers,
  type SiteRefusal,
  investmentBuildDays,
  investmentCost,
  investmentMonthlyIncome,
  investmentTier,
  isInvestmentKind,
  tierLicenceFee,
  tierMinReputationBp,
  type InvestmentKind,
  eventFacilityCost,
  researchedFacilityCost,
  starredIncome,
} from '@tycoon/economy';
import { daysToMs } from './clock';
import { crisisCost } from './hazards';
import { GameError } from './errors';
import { findDistrict, findProvince, type ProvinceInfo } from './geo/provinces';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { isBanned } from './sanctionsState';
import { currentEvent } from './seasons';
import { ownCostIndexBp } from './trading';
import type { DistrictSeed } from './game.config';
import type { Facility, GameState, InboxMessage, Protest } from './types';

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
    cost: crisisCost(
      state,
      researchedFacilityCost(
        eventFacilityCost(investmentCost(kind, owned, ownCostIndexBp(state)), currentEvent(state)),
        state.research.levels,
      ),
    ),
    monthlyIncome: starredIncome(
      investmentMonthlyIncome(kind, owned, state.country),
      state.holding.stars,
    ),
    buildDays: investmentBuildDays(kind, state.country),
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
  const fee = tierLicenceFee(tier, state.country);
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

/** What a district offers a facility of `kind`. */
export interface SiteCheck {
  /** The first location rule the district breaks, or null if the kind may be built there. */
  refusal: SiteRefusal | null;
  /** People per km². */
  density: number;
  /** Chance (bp) that the people around the site protest. */
  protestChanceBp: number;
  /** Villagers (else neighbourhood residents) would protest. */
  villagers: boolean;
}

/** Province and district data of an opened district, or null for a district not opened. */
function siteOf(
  state: GameState,
  districtId: string,
): { province: ProvinceInfo; district: DistrictSeed } | null {
  if (state.districts[districtId] === undefined) return null;
  const district = findDistrict(districtId) as DistrictSeed;
  return { province: findProvince(district.provinceId) as ProvinceInfo, district };
}

/** The location check of `kind` in an opened district (NOT_FOUND for any other district). */
export function siteCheck(state: GameState, kind: InvestmentKind, districtId: string): SiteCheck {
  const site = siteOf(state, districtId);
  if (site === null) throw new GameError('NOT_FOUND', `District ${districtId} not found`);
  const { province, district } = site;
  const perKm2 = density(district.population, district.areaKm2);
  return {
    refusal: siteRefusal(kind, {
      provinceId: province.id,
      provinceSize: province.size,
      population: district.population,
      areaKm2: district.areaKm2,
    }),
    density: perKm2,
    protestChanceBp: protestChanceBp(kind, perKm2),
    villagers: villagers(perKm2),
  };
}

/** Opened districts where `kind` may be built, in the order of the state's districts. */
export function allowedDistricts(state: GameState, kind: InvestmentKind): string[] {
  return Object.keys(state.districts).filter((id) => siteCheck(state, kind, id).refusal === null);
}

/** Whether a ban stops the company from starting a facility of `kind` now. */
export function kindBanned(state: GameState, kind: InvestmentKind): boolean {
  return bannedKind(kind) && isBanned(state);
}

/**
 * Starts building a facility of `kind` in `districtId`; its cost is paid now. A protest is rolled
 * now: if one comes, it starts between 15 % and 50 % of the build time.
 */
export function buildFacility(
  state: GameState,
  kind: InvestmentKind,
  districtId: string,
): GameState {
  if (!isInvestmentKind(kind)) {
    throw new GameError('INVALID_INPUT', `unknown investment kind ${String(kind)}`);
  }
  if (investmentTier(kind) > state.investmentTier) {
    throw new GameError('TIER_LOCKED', `tier ${investmentTier(kind)} is not open yet`);
  }
  if (kindBanned(state, kind)) {
    throw new GameError('CONTRACTING_BANNED', `the company may not start ${kind} while banned`);
  }
  const site = siteCheck(state, kind, districtId);
  if (site.refusal !== null) {
    throw new GameError(
      'SITE_NOT_ALLOWED',
      `${kind} may not be built in ${districtId} (${site.refusal})`,
    );
  }
  const quote = facilityQuote(state, kind);
  if (state.cash < quote.cost) {
    throw new GameError('INSUFFICIENT_CASH', `the facility costs ${quote.cost}`);
  }
  const { state: withId, id } = allocateId(state, 'f');
  const rng = createRng(withId.rngState);
  let protest: Protest | null = null;
  if (site.protestChanceBp > 0 && rollBp(rng, site.protestChanceBp)) {
    const atMs =
      state.nowMs + daysToMs(state, protestStartDay(quote.buildDays, randomInt(rng, BP_ONE + 1)));
    protest = {
      atMs,
      villagers: site.villagers,
      stage: 'pending',
      dueAtMs: atMs,
      settlement: settlementCost(quote.cost, site.density),
      answer: null,
      outcome: null,
    };
  }
  const facility: Facility = {
    id,
    kind,
    districtId,
    ordinal: facilitiesOf(state, kind),
    cost: quote.cost,
    monthlyIncome: quote.monthlyIncome,
    startedAtMs: state.nowMs,
    opensAtMs: state.nowMs + daysToMs(state, quote.buildDays),
    status: 'building',
    collected: 0n,
    haltedAtMs: null,
    sealedUntilMs: null,
    protest,
  };
  const paid = withEntries(withId, [{ flow: 'facility_build', amount: -quote.cost, project: id }]);
  return message(
    {
      ...paid,
      rngState: site.protestChanceBp > 0 ? rng.state() : paid.rngState,
      facilities: { ...paid.facilities, [id]: facility },
      stats: { ...paid.stats, facilities_started: paid.stats.facilities_started + 1 },
    },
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
