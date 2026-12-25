/**
 * Plot negotiation reducers: offers, walking away and floor-for-land (kat karşılığı) deals.
 * All negotiation maths comes from packages/economy.
 */
import { NEGOTIATION, floorForLandShareBp, respondToOffer, titleDeedFee } from '@tycoon/economy';
import { daysToMs } from './clock';
import { GameError } from './errors';
import { marketPlot, transferPlot } from './reducers';
import { isRefusing } from './sellers';
import type { GameState, Plot, Seller } from './types';

function withSeller(state: GameState, plotId: string, seller: Seller): GameState {
  const plot = state.plots[plotId] as Plot;
  return { ...state, plots: { ...state.plots, [plotId]: { ...plot, seller } } };
}

function talkingSeller(state: GameState, plotId: string): Seller {
  const { seller } = marketPlot(state, plotId);
  if (isRefusing(seller, state.nowMs)) {
    throw new GameError('OWNER_REFUSES', `The owner of ${plotId} refuses to talk`);
  }
  return seller;
}

/**
 * Makes a cash offer for a market plot. The owner accepts (the plot is bought at the agreed price
 * plus the buyer's title deed fee), counters, is insulted by a lowball, or runs out of patience and
 * refuses to talk for the configured number of game days.
 */
export function makeOffer(state: GameState, plotId: string, offer: bigint): GameState {
  const seller = talkingSeller(state, plotId);
  if (offer <= 0n) {
    throw new GameError('INVALID_INPUT', 'Offer must be positive');
  }
  if (state.cash < offer + titleDeedFee(offer, state.country).buyer) {
    throw new GameError('INSUFFICIENT_CASH', 'Not enough cash to back this offer');
  }
  const { negotiator, outcome } = respondToOffer(seller.negotiator, offer);
  const answered: Seller = { ...seller, negotiator, lastOffer: offer, lastOutcome: outcome };
  if (outcome.kind === 'accepted') {
    return transferPlot(withSeller(state, plotId, answered), plotId, outcome.price, 0);
  }
  if (outcome.kind === 'refused') {
    const refusesUntilMs = state.nowMs + daysToMs(state, NEGOTIATION.refusalDays);
    return withSeller(state, plotId, { ...answered, refusesUntilMs });
  }
  return withSeller(state, plotId, answered);
}

/** Leaves the conversation. The owner keeps the current ask and remembers lost patience. */
export function walkAway(state: GameState, plotId: string): GameState {
  const { seller } = marketPlot(state, plotId);
  return withSeller(state, plotId, { ...seller, lastOffer: null, lastOutcome: null });
}

/** Asks the owner for a floor-for-land deal: the owner names the share of units they want. */
export function requestFloorForLand(state: GameState, plotId: string): GameState {
  const seller = talkingSeller(state, plotId);
  const share = floorForLandShareBp(seller.negotiator.trait, state.reputationBp);
  return withSeller(state, plotId, { ...seller, floorForLandShareBp: share });
}

/**
 * Accepts the owner's floor-for-land offer: the plot passes to the company without a cash price;
 * the owner receives the agreed share of every unit type when the project is built.
 */
export function acceptFloorForLand(state: GameState, plotId: string): GameState {
  const seller = talkingSeller(state, plotId);
  if (seller.floorForLandShareBp === null) {
    throw new GameError('NO_FLOOR_FOR_LAND_OFFER', `No floor-for-land offer for ${plotId}`);
  }
  return transferPlot(state, plotId, 0n, seller.floorForLandShareBp);
}
