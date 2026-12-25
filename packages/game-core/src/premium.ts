/**
 * Gold, paid boosts and rewarded ads. Products and ad rewards are granted by the server only, after
 * it has verified the store receipt or the ad network's signed callback; no client intent grants
 * them. Gold speed-ups are ordinary intents.
 *
 * Boost effects:
 * - Patron: rent and facility income settled while it runs earn a bonus (BOOSTS.patronIncomeBp of
 *   the cumulative base, so it does not depend on how often income is settled; income is settled
 *   when Patron starts and, in advance(), when it ends). Units sold while it runs earn the same
 *   share of their margin over their land and building cost.
 * - Builder: sites work 1.1 × as fast while it runs: a site's remaining schedule is pulled closer
 *   by what that pace saves over the window, once when the window is bought and once when a site
 *   starts inside a window.
 * - Sales: walk-in buyers arrive 1.1 × as often while it runs (intervals are re-timed when it
 *   starts and ends) and units sold while it runs fetch BOOSTS.salesPriceBp more.
 * None of them touches shared-market prices, position limits or tenders, and challenge games
 * never get any.
 */
import {
  BOOST_KINDS,
  GOLD,
  ADS,
  adCashReward,
  adDay,
  adWeek,
  boostCovers,
  builderSavedMs,
  extendBoost,
  findProduct,
  goldSpeedUpCost,
  patronBonus,
  salesPriceBonus,
  type BoostKind,
} from '@tycoon/economy';
import { collectIncome } from './accounts';
import { grantWaste } from './waste';
import { grantCountry } from './countries';
import { GameError, mustFind } from './errors';
import { grantProvince, grantRegion } from './provinces';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { expectedFinishAtMs, workProgressBpAt } from './market';
import { retimeLeads } from './office';
import { grantSeasonPass } from './seasons';
import { netWorth } from './wealth';
export { emptyPremium } from './premiumState';
import type { GameState, InboxMessage, Premium, Project } from './types';

/** Whether boost `kind` runs at the instant `atMs`. */
export function boostActive(premium: Premium, kind: BoostKind, atMs: number): boolean {
  return boostCovers(premium.boosts[kind], atMs);
}

/** Boosts running now. */
export function activeBoosts(state: GameState): BoostKind[] {
  return BOOST_KINDS.filter((kind) => boostActive(state.premium, kind, state.nowMs));
}

/**
 * Whether income accrued up to `nowMs` (since the last settlement) was earned under Patron: it
 * started before `nowMs` and had not ended before it. Settling at both ends of every Patron
 * window makes this hold for the whole span settled.
 */
export function patronEarning(premium: Premium, nowMs: number): boolean {
  const window = premium.boosts.patron;
  return (
    window !== null &&
    window.sinceMs < nowMs &&
    (window.untilMs === null || nowMs <= window.untilMs)
  );
}

/**
 * Patron's share of `income` settled at `nowMs`: the premium with the new base, and the bonus
 * still to pay (0 when Patron did not run).
 */
export function patronOnIncome(
  premium: Premium,
  income: bigint,
  nowMs: number,
): { premium: Premium; bonus: bigint } {
  if (income <= 0n || !patronEarning(premium, nowMs)) return { premium, bonus: 0n };
  const base = premium.patronBase + income;
  const bonus = patronBonus(base) - premium.patronPaid;
  return {
    premium: { ...premium, patronBase: base, patronPaid: premium.patronPaid + bonus },
    bonus,
  };
}

/**
 * Extra a sale closing at `atMs` at `price` earns: Patron's share of its margin over the unit's
 * land and building cost, and the Sales share of its price.
 */
export function saleBonus(premium: Premium, unitCost: bigint, price: bigint, atMs: number): bigint {
  let bonus = 0n;
  if (boostActive(premium, 'patron', atMs)) {
    const margin = price - unitCost;
    if (margin > 0n) bonus += patronBonus(margin);
  }
  if (boostActive(premium, 'sales', atMs)) bonus += salesPriceBonus(price);
  return bonus;
}

/** A site's schedule from `nowMs` on, pulled `savedMs` closer (its rest runs proportionally faster). */
export function pullSchedule(
  project: Project,
  nowMs: number,
  savedMs: number,
  msPerGameDay: number,
): Project {
  const remaining = project.finishAtMs - nowMs;
  if (project.status !== 'under_construction' || remaining <= 0 || savedMs <= 0) return project;
  const keep = remaining - Math.min(savedMs, remaining - 1);
  const pull = (atMs: number) =>
    atMs <= nowMs ? atMs : nowMs + Math.ceil(((atMs - nowMs) * keep) / remaining);
  const expected = expectedFinishAtMs(project, msPerGameDay);
  return {
    ...project,
    pace: {
      atMs: nowMs,
      progressBp: workProgressBpAt(project, nowMs, msPerGameDay),
      shiftMs: (project.pace?.shiftMs ?? 0) + expected - pull(expected),
    },
    finishAtMs: pull(project.finishAtMs),
    siteEvents: project.siteEvents.map((e) => (e.revealed ? e : { ...e, atMs: pull(e.atMs) })),
  };
}

/**
 * A site that starts now under a running Builder boost: its schedule is pulled by what 1.1 × pace
 * saves over the rest of the window.
 */
export function builderOnStart(state: GameState, project: Project): Project {
  const window = state.premium.boosts.builder;
  if (window === null || !boostCovers(window, state.nowMs)) return project;
  const windowMs = window.untilMs === null ? null : window.untilMs - state.nowMs;
  const saved = builderSavedMs(project.finishAtMs - state.nowMs, windowMs);
  return pullSchedule(project, state.nowMs, saved, state.msPerGameDay);
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  amount: bigint | null,
  detail: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = { id, atMs: state.nowMs, kind, refId: null, amount, read: false };
  sent.detail = detail;
  return { ...next, inbox: [...next.inbox, sent] };
}

/** Starts or extends boost `kind` by `days` game days (null = permanent). */
function applyBoost(state: GameState, kind: BoostKind, days: number | null): GameState {
  // Income earned before the boost is settled first, so Patron only pays on what comes after.
  const settled = collectIncome(state);
  const now = settled.nowMs;
  const previous = settled.premium.boosts[kind];
  const window = extendBoost(previous, now, days, settled.msPerGameDay);
  const premium = { ...settled.premium, boosts: { ...settled.premium.boosts, [kind]: window } };
  let next: GameState = { ...settled, premium };
  if (kind === 'builder') {
    // Only the time the purchase adds is new: from the end of a running window (or now) on. A
    // Builder boost bought for good is never bought again (grantProduct refuses it).
    const addedFrom = boostCovers(previous, now) ? (previous?.untilMs ?? now) : now;
    const addedMs = window.untilMs === null ? null : window.untilMs - addedFrom;
    const projects = { ...next.projects };
    for (const project of Object.values(next.projects)) {
      const after = Math.max(0, project.finishAtMs - addedFrom);
      projects[project.id] = pullSchedule(
        project,
        now,
        builderSavedMs(after, addedMs),
        next.msPerGameDay,
      );
    }
    next = { ...next, projects };
  }
  if (kind === 'sales') {
    next = { ...next, projects: retimeLeads(next, now) };
  }
  return next;
}

/**
 * Grants a store product the server has verified. Throws for unknown products, and for products
 * that would change nothing (the starter pack again, a boost already running for good), so the
 * store can leave such a purchase unacknowledged and the player is refunded. A province bought by
 * size needs the `target` province, which must be of that size and still closed; a country needs
 * the `target` country, still closed.
 */
export function grantProduct(state: GameState, productId: string, target?: unknown): GameState {
  const product = findProduct(productId);
  if (product === null) {
    throw new GameError('INVALID_INPUT', `unknown product ${productId}`);
  }
  if (product.type === 'boost') {
    if (state.premium.boosts[product.boost]?.untilMs === null) {
      throw new GameError('ALREADY_OWNED', `${product.boost} is already running for good`);
    }
    return message(applyBoost(state, product.boost, product.days), 'purchase', null, product.id);
  }
  if (product.type === 'gold') {
    const premium = { ...state.premium, gold: state.premium.gold + product.gold };
    return message({ ...state, premium }, 'purchase', null, product.id);
  }
  if (product.type === 'province') {
    return message(grantProvince(state, product.size, target), 'purchase', null, product.id);
  }
  if (product.type === 'region') {
    return message(grantRegion(state, product.region), 'purchase', null, product.id);
  }
  if (product.type === 'country') return grantCountry(state, target);
  if (product.type === 'waste') return grantWaste(state);
  if (product.type === 'season_pass') return grantSeasonPass(state);
  if (state.premium.starterBought) {
    throw new GameError('ALREADY_OWNED', 'the starter pack can be bought once');
  }
  const boosted = applyBoost(state, 'patron', product.patronDays);
  const premium = {
    ...boosted.premium,
    gold: boosted.premium.gold + product.gold,
    starterBought: true,
  };
  return message({ ...boosted, premium }, 'purchase', null, product.id);
}

/** Ad counters as of the real instant `realMs` (a new day or week starts from zero). */
export function adCountersAt(premium: Premium, realMs: number): Premium['ads'] {
  const day = adDay(realMs);
  const week = adWeek(realMs);
  const ads = premium.ads;
  return {
    day,
    cash: ads.day === day ? ads.cash : 0,
    week,
    patron: ads.week === week ? ads.patron : 0,
    patronGiven: ads.week === week ? ads.patronGiven : false,
  };
}

/** Ads still available at the real instant `realMs`. */
export function adsLeft(premium: Premium, realMs: number): { cash: number; patron: number } {
  const ads = adCountersAt(premium, realMs);
  return {
    cash: ADS.cashPerDay - ads.cash,
    // No free Patron for a company that already has it for good: the ads would earn nothing.
    patron:
      ads.patronGiven || premium.boosts.patron?.untilMs === null
        ? 0
        : ADS.patronAdsPerWeek - ads.patron,
  };
}

/**
 * Grants a rewarded ad the ad network has confirmed, watched at the real instant `realMs`: cash by
 * net worth, or one step towards the week's free Patron (given at the last step).
 */
export function grantAd(state: GameState, kind: 'cash' | 'patron', realMs: number): GameState {
  const ads = adCountersAt(state.premium, realMs);
  const left = adsLeft(state.premium, realMs);
  if (kind === 'cash') {
    if (left.cash <= 0) throw new GameError('AD_LIMIT', 'no cash ads left today');
    const reward = adCashReward(netWorth(state).total);
    const paid = withEntries(state, [{ flow: 'ad_reward', amount: reward }]);
    const premium = { ...paid.premium, ads: { ...ads, cash: ads.cash + 1 } };
    return message({ ...paid, premium }, 'ad_reward', reward, 'cash');
  }
  if (left.patron <= 0) throw new GameError('AD_LIMIT', 'no Patron ads left this week');
  const watched = ads.patron + 1;
  if (watched < ADS.patronAdsPerWeek) {
    return { ...state, premium: { ...state.premium, ads: { ...ads, patron: watched } } };
  }
  const boosted = applyBoost(state, 'patron', ADS.patronDays);
  const premium = { ...boosted.premium, ads: { ...ads, patron: watched, patronGiven: true } };
  return message({ ...boosted, premium }, 'ad_reward', null, 'patron');
}

/** Pulls a site's finish `days` game days closer for gold. */
export function goldSpeedUp(state: GameState, projectId: string, days: number): GameState {
  const project = mustFind(state.projects, projectId, 'Project');
  const remaining = project.finishAtMs - state.nowMs;
  if (project.status !== 'under_construction' || remaining <= 0) {
    throw new GameError('NOT_UNDER_CONSTRUCTION', `Project ${projectId} is not being built`);
  }
  const savedMs = days * state.msPerGameDay;
  if (!Number.isSafeInteger(days) || days < 1 || savedMs >= remaining) {
    throw new GameError('INVALID_INPUT', `cannot pull project ${projectId} by ${days} days`);
  }
  const cost = goldSpeedUpCost(days);
  if (state.premium.gold < cost) {
    throw new GameError('INSUFFICIENT_GOLD', `speeding up by ${days} days costs ${cost} gold`);
  }
  return {
    ...state,
    premium: { ...state.premium, gold: state.premium.gold - cost },
    projects: {
      ...state.projects,
      [projectId]: pullSchedule(project, state.nowMs, savedMs, state.msPerGameDay),
    },
  };
}

/** Most game days a site can be pulled closer with gold now (0 if none). */
export function goldSpeedUpMaxDays(state: GameState, project: Project): number {
  if (project.status !== 'under_construction') return 0;
  const remaining = project.finishAtMs - state.nowMs;
  return Math.max(0, Math.ceil(remaining / state.msPerGameDay) - 1);
}

/** Gold earned for closing a milestone card. */
export function milestoneGold(state: GameState): GameState {
  return {
    ...state,
    premium: { ...state.premium, gold: state.premium.gold + GOLD.milestoneReward },
  };
}
