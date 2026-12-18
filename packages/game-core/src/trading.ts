/**
 * The company's side of the shared market: quotes the server stamps on the game, holdings and
 * the settlement of a fill. The fill itself (price impact, slippage, band) is computed on the
 * server against the one global market with packages/economy.
 */
import {
  MARKET,
  MARKET_ASSETS,
  applyBp,
  BASE_CONSTRUCTION_COST_PER_M2,
  constructionCostIndexBp,
  holdingValue,
  kurusToUsdCents,
  positionLimit,
  type MarketAsset,
  type MarketPrices,
} from '@tycoon/economy';
import { GameError } from './errors';
import { withEntries } from './ledger';
import type { GameState, Holding } from './types';

/** No position in any asset. */
export function noHoldings(): Record<MarketAsset, Holding> {
  const holdings = {} as Record<MarketAsset, Holding>;
  for (const asset of MARKET_ASSETS) holdings[asset] = { quantity: 0n, cost: 0n };
  return holdings;
}

/** Stamps the server's current market prices on the game. */
export function setMarket(state: GameState, prices: MarketPrices): GameState {
  for (const asset of MARKET_ASSETS) {
    if (prices[asset] <= 0n) {
      throw new GameError('INVALID_INPUT', `market price of ${asset} must be positive`);
    }
  }
  return { ...state, market: { ...prices } };
}

/** Construction cost per gross m² at today's material prices. */
export function baseCostPerM2(state: Pick<GameState, 'market'>): bigint {
  return applyBp(BASE_CONSTRUCTION_COST_PER_M2, constructionCostIndexBp(state.market));
}

/** A filled order: signed lots (buy > 0) and the kuruş paid or received. */
export interface Fill {
  asset: MarketAsset;
  quantity: bigint;
  total: bigint;
}

/**
 * Settles a fill: a buy needs the cash and must stay within the position limit; a sell needs the
 * lots (no short selling). The cost basis shrinks in proportion on a sell.
 */
export function applyTrade(state: GameState, fill: Fill): GameState {
  if (fill.quantity === 0n || fill.total <= 0n) {
    throw new GameError('INVALID_INPUT', 'a fill needs lots and a positive total');
  }
  const held = state.holdings[fill.asset];
  if (fill.quantity > 0n) {
    if (state.cash < fill.total) {
      throw new GameError('INSUFFICIENT_CASH', `the order costs ${fill.total}`);
    }
    const quantity = held.quantity + fill.quantity;
    if (quantity > positionLimit(fill.asset)) {
      throw new GameError('POSITION_LIMIT', `at most ${positionLimit(fill.asset)} lots`);
    }
    return {
      ...withEntries(state, [{ flow: 'market_buy', amount: -fill.total }]),
      holdings: { ...state.holdings, [fill.asset]: { quantity, cost: held.cost + fill.total } },
    };
  }
  const lots = -fill.quantity;
  if (held.quantity < lots) {
    throw new GameError('NOT_ENOUGH_HOLDINGS', `only ${held.quantity} lots held`);
  }
  const quantity = held.quantity - lots;
  const sold = quantity === 0n ? held.cost : (held.cost * lots) / held.quantity;
  return {
    ...withEntries(state, [
      { flow: 'market_sell', amount: fill.total },
      { flow: 'market_cost_sold', amount: -sold },
    ]),
    holdings: { ...state.holdings, [fill.asset]: { quantity, cost: held.cost - sold } },
  };
}

/** Value of every holding at the quoted prices (before the slippage of selling it). */
export function holdingsValue(state: Pick<GameState, 'market' | 'holdings'>): bigint {
  let total = 0n;
  for (const asset of MARKET_ASSETS) {
    total += holdingValue(state.holdings[asset].quantity, state.market[asset]);
  }
  return total;
}

/** Kuruş to US dollar cents at the market's dollar rate. */
export function toUsdCents(state: Pick<GameState, 'market'>, kurus: bigint): bigint {
  return kurusToUsdCents(kurus * MARKET.assets.usd_try.lotSize, state.market.usd_try);
}
