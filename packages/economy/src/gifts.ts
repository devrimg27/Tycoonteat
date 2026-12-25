/**
 * Gifts to every player and help for a single one, given by the game's operator. A gift's cash
 * grows with the company (whole rewarded ads' worth), so one gift suits a new company and an old
 * one; the limits keep a slip of the hand from breaking the economy.
 */
import type { Kurus } from './money';
import { adCashReward } from './store';
import { assertIntInRange } from './validate';

export const GIFT_LIMITS = {
  /** Most gold in one gift. */
  gold: 200,
  /** Most cash in one gift, in rewarded ads' worth (see adCashReward). */
  cashRewards: 10,
  /** Longest a gift can wait to be taken, days. */
  days: 30,
  titleLength: 60,
} as const;

export const SUPPORT_LIMITS = {
  /** Most gold given to one player at once. */
  gold: 10_000,
  /** Most cash given to one player at once: ₺10 billion. */
  cash: 1_000_000_000_000n as Kurus,
} as const;

/** Whether a gift gives something and stays within the limits. */
export function isGift(gold: unknown, cashRewards: unknown): boolean {
  const within = (value: unknown, max: number) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
  return (
    within(gold, GIFT_LIMITS.gold) &&
    within(cashRewards, GIFT_LIMITS.cashRewards) &&
    (gold !== 0 || cashRewards !== 0)
  );
}

/** Whether help for one player gives something and stays within the limits. */
export function isSupport(gold: unknown, cash: unknown): boolean {
  return (
    typeof gold === 'number' &&
    Number.isSafeInteger(gold) &&
    gold >= 0 &&
    gold <= SUPPORT_LIMITS.gold &&
    typeof cash === 'bigint' &&
    cash >= 0n &&
    cash <= SUPPORT_LIMITS.cash &&
    (gold > 0 || cash > 0n)
  );
}

/** Cash a gift pays a company with `netWorth`. */
export function giftCash(netWorth: Kurus, cashRewards: number): Kurus {
  assertIntInRange(cashRewards, 'cashRewards', 0, GIFT_LIMITS.cashRewards);
  return adCashReward(netWorth) * BigInt(cashRewards);
}
