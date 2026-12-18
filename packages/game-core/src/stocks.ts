/**
 * The company's side of the stock market: quotes the server stamps on the game, shares held, the
 * settlement of a fill and dividends paid in. Price impact, free float and control are worked out
 * on the server against the one shared market.
 */
import { STOCK_SYMBOLS, type StockPrices, type StockSymbol } from '@tycoon/economy';
import { GameError } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import type { GameState, Holding } from './types';

/** No shares of any company. */
export function noShares(): Record<StockSymbol, Holding> {
  const shares = {} as Record<StockSymbol, Holding>;
  for (const symbol of STOCK_SYMBOLS) shares[symbol] = { quantity: 0n, cost: 0n };
  return shares;
}

/** Stamps the server's current stock prices on the game. */
export function setStocks(state: GameState, prices: StockPrices): GameState {
  for (const symbol of STOCK_SYMBOLS) {
    if (prices[symbol] <= 0n) {
      throw new GameError('INVALID_INPUT', `stock price of ${symbol} must be positive`);
    }
  }
  return { ...state, stocks: { ...prices } };
}

export interface ShareFill {
  symbol: StockSymbol;
  /** Signed shares (buy > 0). */
  quantity: bigint;
  total: bigint;
}

/** Settles a stock fill: a buy needs the cash, a sell needs the shares (cost basis in proportion). */
export function applyShareTrade(state: GameState, fill: ShareFill): GameState {
  if (fill.quantity === 0n || fill.total <= 0n) {
    throw new GameError('INVALID_INPUT', 'a fill needs shares and a positive total');
  }
  const held = state.shares[fill.symbol];
  if (fill.quantity > 0n) {
    if (state.cash < fill.total) {
      throw new GameError('INSUFFICIENT_CASH', `the order costs ${fill.total}`);
    }
    return {
      ...withEntries(state, [{ flow: 'stock_buy', amount: -fill.total }]),
      shares: {
        ...state.shares,
        [fill.symbol]: { quantity: held.quantity + fill.quantity, cost: held.cost + fill.total },
      },
    };
  }
  const count = -fill.quantity;
  if (held.quantity < count) {
    throw new GameError('NOT_ENOUGH_HOLDINGS', `only ${held.quantity} shares held`);
  }
  const quantity = held.quantity - count;
  const sold = quantity === 0n ? held.cost : (held.cost * count) / held.quantity;
  return {
    ...withEntries(state, [
      { flow: 'stock_sell', amount: fill.total },
      { flow: 'stock_cost_sold', amount: -sold },
    ]),
    shares: { ...state.shares, [fill.symbol]: { quantity, cost: held.cost - sold } },
  };
}

/** A dividend paid on the company's shares: cash in, booked, and a line in the inbox. */
export function receiveDividend(state: GameState, symbol: StockSymbol, amount: bigint): GameState {
  if (amount <= 0n) throw new GameError('INVALID_INPUT', 'a dividend must be positive');
  const booked = withEntries(state, [{ flow: 'dividends', amount }]);
  const { state: next, id } = allocateId(booked, 'm');
  return {
    ...next,
    inbox: [
      ...next.inbox,
      { id, atMs: state.nowMs, kind: 'dividend', refId: null, detail: symbol, amount, read: false },
    ],
  };
}

/** Value of every share held at the quoted prices. */
export function sharesValue(state: Pick<GameState, 'stocks' | 'shares'>): bigint {
  let total = 0n;
  for (const symbol of STOCK_SYMBOLS) total += state.shares[symbol].quantity * state.stocks[symbol];
  return total;
}
