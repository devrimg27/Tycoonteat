/** What the Devlet güveni card shows: trust, its level, the record and the open offer. */
import { marginBp } from '@tycoon/economy';
import {
  contractDelayDays,
  deliveryOf,
  isBanned,
  openStateOffer,
  rushQuote,
  trustLevel,
  trustOf,
  type Contract,
  type GameState,
  type StateOffer,
} from '@tycoon/game-core';

export interface StateWorkView {
  trust: number;
  level: 0 | 1 | 2;
  onTime: number;
  late: number;
  offences: number;
  banned: boolean;
  offer: (StateOffer & { daysLeft: number; profitBp: number; affordable: boolean }) | null;
}

export function stateWorkView(state: GameState): StateWorkView {
  const offer = openStateOffer(state);
  return {
    trust: trustOf(state),
    level: trustLevel(state),
    onTime: state.stateWork.onTime,
    late: state.stateWork.late,
    offences: state.sanctions.offences,
    banned: isBanned(state),
    offer:
      offer === null
        ? null
        : {
            ...offer,
            daysLeft: Math.ceil((offer.expiresAtMs - state.nowMs) / state.msPerGameDay),
            profitBp: marginBp(offer.price, offer.cost),
            affordable: state.cash >= offer.cost,
          },
  };
}

/** Game days as whole years and the days left over. */
export function yearsAndDays(days: number): { years: number; days: number } {
  return { years: Math.floor(days / 365), days: days % 365 };
}

/** A running contract's delay: days late, the fee at delivery and what rushing costs (or null). */
export function contractDelay(
  state: GameState,
  contract: Contract,
): { days: number; fee: bigint; rush: bigint } | null {
  const days = contractDelayDays(contract, state.msPerGameDay);
  if (days === 0) return null;
  return {
    days,
    fee: deliveryOf(contract, state.msPerGameDay).fee,
    rush: rushQuote(state, contract.id),
  };
}
