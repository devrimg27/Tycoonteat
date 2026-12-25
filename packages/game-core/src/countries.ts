/**
 * Countries abroad. Each opened country is a branch: a game of its own (its own save, clock and
 * cash box, in its own currency) that starts in the province of the capital with an empty cash
 * box. The main game keeps a record of every branch, with its worth in lira as last seen, so the
 * company's total worth counts them. Money moves between two countries at the live rate.
 *
 * A branch's books are in its currency at the reference rate (see economy countries.ts), so all
 * rules of the game work in it unchanged.
 */
import {
  COUNTRY_UNLOCK,
  MILESTONE_KINDS,
  countryUnlockPrice,
  debtLimit,
  isAbroadCountry,
  toHome,
  transferQuote,
  TRANSFER,
  type AbroadCountry,
  type FxRates,
  type MilestoneKind,
  type TransferQuote,
} from '@tycoon/economy';
import { creditScoreWith } from './bank';
import { GameError } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { newGame } from './newGame';
import { earningPower } from './provinces';
import { isSideGame } from './sideGame';
import type { Branch, GameState, InboxMessage, Milestone } from './types';
import { netWorth, outstandingDebt } from './wealth';

/** The branches abroad, in the order they were opened. */
export function openedCountries(state: Pick<GameState, 'abroad'>): AbroadCountry[] {
  return (Object.entries(state.abroad) as [AbroadCountry, Branch][])
    .sort(([a, x], [b, y]) => x.openedAtMs - y.openedAtMs || a.localeCompare(b))
    .map(([country]) => country);
}

/** Net worth of the whole company: this game's, and its branches' as last seen. */
export function totalWorth(state: GameState): bigint {
  return Object.values(state.abroad).reduce((sum, b) => sum + b.worth, netWorth(state).total);
}

/** What opening the next country in game takes. */
export interface CountryQuote {
  price: bigint;
  minReputationBp: number;
  reputationOk: boolean;
  cashOk: boolean;
}

/** The in-game price of the next country: the same for every country. */
export function countryQuote(state: GameState): CountryQuote {
  const branches = Object.values(state.abroad);
  const profit = branches.reduce((sum, b) => sum + b.dailyProfit, earningPower(state));
  const price = countryUnlockPrice(profit, branches.length);
  return {
    price,
    minReputationBp: COUNTRY_UNLOCK.reputationBp,
    reputationOk: state.reputationBp >= COUNTRY_UNLOCK.reputationBp,
    cashOk: state.cash >= price,
  };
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

/** The country asked for, if the main game may open it. */
function closedCountry(state: GameState, country: unknown): AbroadCountry {
  if (isSideGame(state)) {
    throw new GameError('INVALID_INPUT', 'countries are opened from the main game');
  }
  if (!isAbroadCountry(country)) {
    throw new GameError('NOT_FOUND', `country ${String(country)} not found`);
  }
  if (state.abroad[country] !== undefined) {
    throw new GameError('ALREADY_OWNED', `${country} is already open`);
  }
  return country;
}

function withBranch(state: GameState, country: AbroadCountry, paid: bigint | null): GameState {
  const branch: Branch = { openedAtMs: state.nowMs, worth: 0n, dailyProfit: 0n };
  const opened = { ...state, abroad: { ...state.abroad, [country]: branch } };
  return message(opened, 'country_opened', paid, country);
}

/** Opens a country with in-game money. The branch itself is made with newBranch. */
export function openCountry(state: GameState, asked: unknown): GameState {
  const country = closedCountry(state, asked);
  const quote = countryQuote(state);
  if (!quote.reputationOk) {
    throw new GameError(
      'TIER_REQUIREMENTS',
      `opening ${country} needs reputation ${quote.minReputationBp}`,
    );
  }
  if (!quote.cashOk) {
    throw new GameError('INSUFFICIENT_CASH', `opening ${country} costs ${quote.price}`);
  }
  const paid = withEntries(state, [{ flow: 'country_open', amount: -quote.price }]);
  return withBranch(paid, country, quote.price);
}

/** Opens a country bought in the store. */
export function grantCountry(state: GameState, asked: unknown): GameState {
  return withBranch(state, closedCountry(state, asked), null);
}

/** The game of a new branch: the capital's province is open and the cash box is empty. */
export function newBranch(
  country: AbroadCountry,
  options: { seed: number; companyName: string; msPerGameDay?: number },
): GameState {
  const seen: Milestone = { atMs: 0, seen: true };
  return {
    ...newGame({ ...options, country, startCash: 0n }),
    // The welcome speaks of the starting capital; a branch has none.
    inbox: [],
    // The first-project, first-building and first-million cards are the main game's.
    milestones: Object.fromEntries(MILESTONE_KINDS.map((k) => [k, seen])) as Record<
      MilestoneKind,
      Milestone
    >,
  };
}

/** What a branch is worth and earns, in its own books. */
export interface BranchBooks {
  worth: bigint;
  dailyProfit: bigint;
}

export function branchBooks(branch: GameState): BranchBooks {
  return { worth: netWorth(branch).total, dailyProfit: earningPower(branch) };
}

/** The main game with what a branch is worth and earns, in lira at the main game's rates. */
export function recordBranch(
  main: GameState,
  country: AbroadCountry,
  books: BranchBooks,
): GameState {
  const known = main.abroad[country];
  if (known === undefined) throw new GameError('NOT_FOUND', `no branch in ${country}`);
  const worth = toHome(country, books.worth, main.market);
  const dailyProfit = toHome(country, books.dailyProfit, main.market);
  if (worth === known.worth && dailyProfit === known.dailyProfit) return main;
  return { ...main, abroad: { ...main.abroad, [country]: { ...known, worth, dailyProfit } } };
}

/**
 * The most a company may send out of this country now: its cash, but never so much that what it
 * leaves behind no longer covers the bank's limit for its loans here.
 */
export function sendable(state: GameState): bigint {
  const cash = state.cash > 0n ? state.cash : 0n;
  const debt = outstandingDebt(state);
  if (debt === 0n) return cash;
  const worth = netWorth(state).total;
  const covered = (amount: bigint): boolean =>
    debtLimit(creditScoreWith(state, worth - amount, debt), worth - amount) >= debt;
  if (!covered(0n)) return 0n;
  // The limit only falls as worth leaves, so halving finds the largest amount still covered.
  let low = 0n;
  let high = cash;
  while (low < high) {
    const middle = (low + high + 1n) / 2n;
    if (covered(middle)) low = middle;
    else high = middle - 1n;
  }
  return low;
}

export interface Transfer {
  from: GameState;
  to: GameState;
  quote: TransferQuote;
}

/** Sends `amount` (in the sender's books) from one country's game to another's at the live rate. */
export function sendMoney(
  from: GameState,
  to: GameState,
  amount: bigint,
  rates: FxRates,
): Transfer {
  if (from.challenge !== null || to.challenge !== null) {
    throw new GameError('INVALID_INPUT', 'a challenge game sends no money');
  }
  if (from.country === to.country || amount < TRANSFER.min) {
    throw new GameError('INVALID_INPUT', 'a transfer needs two countries and the least amount');
  }
  if (amount > from.cash) {
    throw new GameError('INSUFFICIENT_CASH', `cannot send ${amount}`);
  }
  if (amount > sendable(from)) {
    throw new GameError('BACKS_LOANS', 'the money backs loans in this country');
  }
  const quote = transferQuote(from.country, to.country, amount, rates);
  const sent = withEntries(from, [{ flow: 'transfer', amount: -quote.sent }]);
  const received = withEntries(to, [{ flow: 'transfer', amount: quote.received }]);
  return {
    from: message(sent, 'money_sent', quote.sent, to.country),
    to: message(received, 'money_received', quote.received, from.country),
    quote,
  };
}
