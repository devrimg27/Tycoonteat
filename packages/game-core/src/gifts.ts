/**
 * What the game's operator does to a company from outside the game: gifts to everyone, help for
 * one player (a lost purchase, a mistake put right) and a new name for a company whose name is
 * unfit. Each one leaves a message, so the player knows what happened.
 */
import { GIFT_LIMITS, giftCash, isGift, isSupport, type Kurus } from '@tycoon/economy';
import { GameError } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { isSideGame } from './sideGame';
import type { GameState, InboxMessage } from './types';
import { netWorth } from './wealth';

/** Longest company name. */
export const COMPANY_NAME_LENGTH = 40;

export interface Gift {
  title: string;
  gold: number;
  /** Cash in rewarded ads' worth for the company (see giftCash). */
  cashRewards: number;
}

function give(
  state: GameState,
  gold: number,
  cash: Kurus,
  message: Pick<InboxMessage, 'kind' | 'refId' | 'detail'>,
): GameState {
  if (isSideGame(state)) throw new GameError('INVALID_INPUT', 'gifts go to the main game');
  const paid = cash > 0n ? withEntries(state, [{ flow: 'gift', amount: cash }]) : state;
  const { state: next, id } = allocateId(paid, 'm');
  return {
    ...next,
    premium: { ...next.premium, gold: next.premium.gold + gold },
    inbox: [
      ...next.inbox,
      { id, atMs: next.nowMs, amount: cash > 0n ? cash : null, read: false, ...message },
    ],
  };
}

/** Gives a gift to a company. The caller makes sure each company takes it once. */
export function grantGift(state: GameState, gift: Gift): GameState {
  if (!isGift(gift.gold, gift.cashRewards)) {
    throw new GameError('INVALID_INPUT', 'a gift outside the limits');
  }
  const title = gift.title.slice(0, GIFT_LIMITS.titleLength);
  const cash = giftCash(netWorth(state).total, gift.cashRewards);
  return give(state, gift.gold, cash, { kind: 'gift', refId: title, detail: String(gift.gold) });
}

/** Gives gold and cash to one player. */
export function grantSupport(state: GameState, gold: number, cash: Kurus): GameState {
  if (!isSupport(gold, cash)) throw new GameError('INVALID_INPUT', 'help outside the limits');
  return give(state, gold, cash, { kind: 'support', refId: null, detail: String(gold) });
}

/** A company name with single spaces and none around it, or null when it is empty or too long. */
export function cleanCompanyName(name: string): string | null {
  const clean = name.replace(/\s+/g, ' ').trim();
  return clean.length === 0 || clean.length > COMPANY_NAME_LENGTH ? null : clean;
}

/** The company under another name. `tell` leaves a message (once per account is enough). */
export function renameCompany(state: GameState, name: string, tell: boolean): GameState {
  const clean = cleanCompanyName(name);
  if (clean === null) throw new GameError('INVALID_INPUT', 'a name of 1 to 40 characters');
  const renamed = { ...state, company: { ...state.company, name: clean } };
  if (!tell) return renamed;
  const { state: next, id } = allocateId(renamed, 'm');
  const message: InboxMessage = {
    id,
    atMs: next.nowMs,
    kind: 'renamed',
    refId: null,
    amount: null,
    read: false,
    detail: clean,
  };
  return { ...next, inbox: [...next.inbox, message] };
}
