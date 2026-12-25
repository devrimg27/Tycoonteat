/**
 * The contract desk: private clients (a villa owner, a factory, a hotel) order building work at a
 * fixed price and with a due date. Accepting pays the cost now and starts a contract like a public
 * one (see contracts.ts); on-time delivery earns a bonus and reputation. A job may meet a setback
 * that delays it; extra crews can win the days back (rushContract). Orders use their own generator
 * (desk.rngState), so they never shift the game's other rolls.
 */
import {
  DESK,
  createRng,
  rollOrder,
  rollOrderGapDays,
  rollSetback,
  tenderEstimate,
  type CountryId,
} from '@tycoon/economy';
import { daysToMs } from './clock';
import { awardContract } from './contracts';
import { GameError } from './errors';
import { marketCostIndexBp, ownCostIndexBp } from './trading';
import type { Contract, Desk, GameState, OrderOffer } from './types';

/** Mixed into the game seed for the desk's own generator. */
const DESK_SALT = 0x71c3_0f5d;

/** A new company's desk: empty, the first order a few days away. */
export function newDesk(seed: number, nowMs: number, msPerGameDay: number): Desk {
  const rng = createRng((seed ^ DESK_SALT) >>> 0);
  const first = rollOrderGapDays(rng, true);
  return {
    rngState: rng.state(),
    offers: [],
    made: 0,
    nextOrderAtMs: nowMs + first * msPerGameDay,
  };
}

/** Orders still waiting for an answer at `nowMs`, oldest first. */
export function openOrders(state: Pick<GameState, 'desk' | 'nowMs'>): OrderOffer[] {
  return state.desk.offers.filter((o) => state.nowMs < o.expiresAtMs);
}

/** Private jobs still running. */
export function runningOrders(state: Pick<GameState, 'contracts'>): Contract[] {
  return Object.values(state.contracts).filter((c) => c.client !== null && c.status === 'running');
}

/** What orders are drawn from. It holds for a whole advance, which can bring thousands of them. */
export interface DeskSource {
  /** The open districts' ids in a stable order, so the same roll picks the same district. */
  districtIds: readonly string[];
  /** The market's construction cost index: clients pay by it. */
  costIndexBp: number;
  country: CountryId;
}

export function deskSource(state: Pick<GameState, 'districts' | 'market' | 'country'>): DeskSource {
  return {
    districtIds: Object.keys(state.districts).sort(),
    costIndexBp: marketCostIndexBp(state),
    country: state.country,
  };
}

/** An order comes in at `atMs` unless the desk is full; the next one is set. */
export function orderComes(
  state: Pick<GameState, 'desk' | 'reputationBp' | 'msPerGameDay'>,
  { districtIds, costIndexBp, country }: DeskSource,
  atMs: number,
): Desk {
  const { desk, msPerGameDay } = state;
  const rng = createRng(desk.rngState);
  const offers = desk.offers.filter((o) => atMs < o.expiresAtMs);
  let made = desk.made;
  if (offers.length < DESK.maxOffers && districtIds.length > 0) {
    const { districtIndex, ...spec } = rollOrder(
      rng,
      state.reputationBp,
      districtIds.length,
      costIndexBp,
      country,
    );
    made += 1;
    offers.push({
      ...spec,
      id: `order-${made}`,
      districtId: districtIds[districtIndex] as string,
      atMs,
      expiresAtMs: atMs + DESK.answerDays * msPerGameDay,
    });
  }
  const gap = rollOrderGapDays(rng, false);
  return { rngState: rng.state(), offers, made, nextOrderAtMs: atMs + gap * msPerGameDay };
}

/** What the company pays to build an order now (its own plants' materials are cheaper). */
export function orderCost(
  state: Pick<GameState, 'market' | 'facilities' | 'country'>,
  order: Pick<OrderOffer, 'm2'>,
): bigint {
  return tenderEstimate(order.m2, ownCostIndexBp(state));
}

function waitingOrder(state: GameState, orderId: string): OrderOffer {
  const order = openOrders(state).find((o) => o.id === orderId);
  if (order === undefined) throw new GameError('NOT_FOUND', `no open order ${orderId}`);
  return order;
}

function without(state: GameState, orderId: string): Desk {
  return { ...state.desk, offers: state.desk.offers.filter((o) => o.id !== orderId) };
}

/**
 * Takes a private order: its cost is paid now and the price on delivery. Fails with DESK_FULL when
 * enough private jobs are running, and with INSUFFICIENT_CASH when cash is short.
 */
export function acceptOrder(state: GameState, orderId: string): GameState {
  const order = waitingOrder(state, orderId);
  if (runningOrders(state).length >= DESK.maxRunning) {
    throw new GameError('DESK_FULL', `at most ${DESK.maxRunning} private jobs at once`);
  }
  const rng = createRng(state.desk.rngState);
  const setback = rollSetback(rng);
  const length = daysToMs(state, order.durationDays);
  const next = awardContract(state, {
    tenderId: order.id,
    kind: order.kind,
    districtId: order.districtId,
    m2: order.m2,
    durationDays: order.durationDays,
    bid: order.price,
    cost: orderCost(state, order),
    client: order.client,
    setback:
      setback === null
        ? null
        : {
            atMs: state.nowMs + Math.floor((length * setback.atBp) / 10_000),
            days: setback.days,
          },
  });
  return { ...next, desk: { ...without(state, orderId), rngState: rng.state() } };
}

/** Turns an order down. */
export function declineOrder(state: GameState, orderId: string): GameState {
  waitingOrder(state, orderId);
  return { ...state, desk: without(state, orderId) };
}
