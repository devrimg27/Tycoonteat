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
  OWN_MATERIALS,
  constructionCostIndexBp,
  ownMaterialDiscountBp,
  holdingValue,
  kurusToUsdCents,
  positionLimit,
  type MarketAsset,
  type MarketPrices,
  BP_ONE,
  costLevelBp,
  type CountryId,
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

/** Open plants of the company that make `material`. */
export function ownPlants(
  state: Pick<GameState, 'facilities'>,
  material: keyof typeof OWN_MATERIALS.plants,
): number {
  const kind = OWN_MATERIALS.plants[material];
  let count = 0;
  for (const f of Object.values(state.facilities)) {
    if (f.kind === kind && f.status === 'open') count += 1;
  }
  return count;
}

/** An index at the price level of the country. */
function atCostLevel(indexBp: number, country: CountryId): number {
  return Math.round((indexBp * costLevelBp(country)) / BP_ONE);
}

/** What building costs in the country for a company without plants of its own (bp). */
export function marketCostIndexBp(state: Pick<GameState, 'market' | 'country'>): number {
  return atCostLevel(constructionCostIndexBp(state.market), state.country);
}

/** The company's construction cost index: materials its own plants make are discounted. */
export function ownCostIndexBp(
  state: Pick<GameState, 'market' | 'facilities' | 'country'>,
): number {
  const index = constructionCostIndexBp(state.market, {
    rebar: ownMaterialDiscountBp(ownPlants(state, 'rebar')),
    cement: ownMaterialDiscountBp(ownPlants(state, 'cement')),
  });
  return atCostLevel(index, state.country);
}

/** Construction cost per gross m² at today's material prices, own materials discounted. */
export function baseCostPerM2(state: Pick<GameState, 'market' | 'facilities' | 'country'>): bigint {
  return applyBp(BASE_CONSTRUCTION_COST_PER_M2, ownCostIndexBp(state));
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
