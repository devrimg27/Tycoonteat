/**
 * State trust and direct state work.
 *
 * The state trusts a company with a good name that delivers public work on time and does not
 * cheat. Every so often it looks at the company: when trust is high enough it offers big, long
 * work directly, without a tender, at a fixed profit. The company accepts (paying the cost up
 * front, as for a tender) or declines. A quake can push a contract past its due date: late work is
 * fined and costs trust, unless extra crews win the days back (rushContract). Offers use their own
 * generator (stateWork.rngState), so they never shift the game's other rolls.
 */
import {
  STATE_WORK,
  constructionCostIndexBp,
  createRng,
  lateFee,
  orderBonus,
  orderLateFee,
  rollStateGapDays,
  rollStateOffer,
  rushCost,
  stateLevel,
  stateTrust,
  tenderEstimate,
} from '@tycoon/economy';
import { awardContract } from './contracts';
import { GameError, mustFind } from './errors';
import { withEntries } from './ledger';
import { isBanned } from './sanctionsState';
import { ownCostIndexBp } from './trading';
import type { Contract, GameState, StateOffer, StateWork } from './types';

/** Mixed into the game seed for the state's own generator. */
const STATE_SALT = 0x2b17_c0de;

/** A new company's record: nothing delivered yet, the state's first look some months away. */
export function newStateWork(seed: number, nowMs: number, msPerGameDay: number): StateWork {
  const rng = createRng((seed ^ STATE_SALT) >>> 0);
  const gap = rollStateGapDays(rng);
  return {
    rngState: rng.state(),
    onTime: 0,
    late: 0,
    offer: null,
    offers: 0,
    nextOfferAtMs: nowMs + gap * msPerGameDay,
  };
}

type TrustView = Pick<GameState, 'reputationBp' | 'stateWork' | 'sanctions'>;

/** The state's trust in the company, 0-100. */
export function trustOf(state: TrustView): number {
  return stateTrust({
    reputationBp: state.reputationBp,
    onTime: state.stateWork.onTime,
    late: state.stateWork.late,
    offences: state.sanctions.offences,
  });
}

/** What the state offers at the company's trust (0 nothing, 1 big work, 2 its biggest work). */
export function trustLevel(state: TrustView): 0 | 1 | 2 {
  return stateLevel(trustOf(state));
}

/** The open offer, if it has not run out at `nowMs`. */
export function openStateOffer(state: Pick<GameState, 'stateWork' | 'nowMs'>): StateOffer | null {
  const offer = state.stateWork.offer;
  return offer !== null && state.nowMs < offer.expiresAtMs ? offer : null;
}

type LookView = Pick<
  GameState,
  | 'reputationBp'
  | 'stateWork'
  | 'sanctions'
  | 'districts'
  | 'market'
  | 'facilities'
  | 'msPerGameDay'
>;

/**
 * The state looks at the company at `atMs`: a trusted company that is not banned gets an offer
 * (replacing one left unanswered), and the next look is set. Returns the new record and the offer
 * made, if any.
 */
export function stateLooks(
  state: LookView,
  atMs: number,
): { stateWork: StateWork; offer: StateOffer | null } {
  const rng = createRng(state.stateWork.rngState);
  const level = trustLevel(state);
  const banned = isBanned({ sanctions: state.sanctions, nowMs: atMs });
  // Districts in a stable order, so the same roll picks the same district.
  const districts = Object.keys(state.districts).sort();
  let offer: StateOffer | null = null;
  let offers = state.stateWork.offers;
  if (level > 0 && !banned && districts.length > 0) {
    const spec = rollStateOffer(
      rng,
      level as 1 | 2,
      districts.length,
      constructionCostIndexBp(state.market),
    );
    offers += 1;
    offer = {
      id: `state:${offers}`,
      kind: spec.kind,
      districtId: districts[spec.districtIndex] as string,
      m2: spec.m2,
      durationDays: spec.durationDays,
      // The state prices at the market; the company builds with its own materials.
      cost: tenderEstimate(spec.m2, ownCostIndexBp(state)),
      price: spec.price,
      marginBp: spec.marginBp,
      atMs,
      expiresAtMs: atMs + STATE_WORK.answerDays * state.msPerGameDay,
    };
  }
  const gap = rollStateGapDays(rng);
  return {
    stateWork: {
      ...state.stateWork,
      rngState: rng.state(),
      offer: offer ?? state.stateWork.offer,
      offers,
      nextOfferAtMs: atMs + gap * state.msPerGameDay,
    },
    offer,
  };
}

function waitingOffer(state: GameState): StateOffer {
  const offer = openStateOffer(state);
  if (offer === null) throw new GameError('NO_STATE_OFFER', 'the state has no offer open');
  return offer;
}

/**
 * The company takes the state's offer: a contract at the state's fixed price, its cost paid now.
 * It fails like a tender award (banned, short of cash).
 */
export function acceptStateOffer(state: GameState): GameState {
  const offer = waitingOffer(state);
  const next = awardContract(state, {
    tenderId: offer.id,
    kind: offer.kind,
    districtId: offer.districtId,
    m2: offer.m2,
    durationDays: offer.durationDays,
    bid: offer.price,
    cost: offer.cost,
  });
  return { ...next, stateWork: { ...next.stateWork, offer: null } };
}

/** The company turns the offer down; trust is not affected. */
export function declineStateOffer(state: GameState): GameState {
  waitingOffer(state);
  return { ...state, stateWork: { ...state.stateWork, offer: null } };
}

/** Whole game days a contract would be delivered after its due date (0 when on time). */
export function contractDelayDays(
  contract: Pick<Contract, 'finishAtMs' | 'dueAtMs'>,
  msPerGameDay: number,
): number {
  return Math.max(0, Math.ceil((contract.finishAtMs - contract.dueAtMs) / msPerGameDay));
}

/** What winning back a running contract's delay costs now (0 when it is on time). */
export function rushQuote(state: GameState, contractId: string): bigint {
  const contract = mustFind(state.contracts, contractId, 'Contract');
  if (contract.status !== 'running') return 0n;
  return rushCost(contract.cost, contractDelayDays(contract, state.msPerGameDay));
}

/**
 * Extra crews win back a running contract's delay: it is done by its due date (or now, if that has
 * passed). Fails with NOT_LATE for work on time, INSUFFICIENT_CASH when cash is short.
 */
export function rushContract(state: GameState, contractId: string): GameState {
  const contract = mustFind(state.contracts, contractId, 'Contract');
  const cost = rushQuote(state, contractId);
  if (cost === 0n) throw new GameError('NOT_LATE', `contract ${contractId} is not late`);
  if (state.cash < cost) throw new GameError('INSUFFICIENT_CASH', `rushing costs ${cost}`);
  const paid = withEntries(state, [{ flow: 'contract_cost', amount: -cost, project: contractId }]);
  return {
    ...paid,
    contracts: {
      ...paid.contracts,
      [contractId]: { ...contract, finishAtMs: Math.max(contract.dueAtMs, state.nowMs) },
    },
  };
}

/**
 * A contract's delivery: what is paid in, the late fee kept back and how many days late. A private
 * client also pays a bonus for work on time.
 */
export function deliveryOf(
  contract: Contract,
  msPerGameDay: number,
): { paid: bigint; fee: bigint; lateDays: number } {
  const lateDays = contractDelayDays(contract, msPerGameDay);
  if (contract.client === null) {
    const fee = lateFee(contract.bid, lateDays);
    return { paid: contract.bid - fee, fee, lateDays };
  }
  const fee = orderLateFee(contract.bid, lateDays);
  const bonus = lateDays === 0 ? orderBonus(contract.bid) : 0n;
  return { paid: contract.bid - fee + bonus, fee, lateDays };
}
