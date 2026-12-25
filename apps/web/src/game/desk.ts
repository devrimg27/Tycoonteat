/** What the İş masası shows: the orders waiting with their cost and profit, and the running jobs. */
import {
  BP_ONE,
  DESK,
  OWN_MATERIALS,
  constructionCostIndexBp,
  marginBp,
  orderBonus,
  ownMaterialDiscountBp,
  type InvestmentKind,
} from '@tycoon/economy';
import {
  openOrders,
  orderCost,
  ownCostIndexBp,
  ownPlants,
  runningOrders,
  type Contract,
  type GameState,
  type OrderOffer,
} from '@tycoon/game-core';

export interface OrderView extends OrderOffer {
  cost: bigint;
  profitBp: number;
  bonus: bigint;
  daysLeft: number;
  affordable: boolean;
}

export interface DeskView {
  offers: OrderView[];
  running: Contract[];
  /** As many private jobs running as the company may take at once. */
  full: boolean;
}

export function deskView(state: GameState): DeskView {
  const running = runningOrders(state);
  return {
    offers: openOrders(state).map((order) => {
      const cost = orderCost(state, order);
      return {
        ...order,
        cost,
        profitBp: marginBp(order.price, cost),
        bonus: orderBonus(order.price),
        daysLeft: Math.ceil((order.expiresAtMs - state.nowMs) / state.msPerGameDay),
        affordable: state.cash >= cost,
      };
    }),
    running,
    full: running.length >= DESK.maxRunning,
  };
}

/** How much the company's own materials take off its construction cost (bp, 0 without a plant). */
export function ownMaterialSavingBp(state: Pick<GameState, 'market' | 'facilities'>): number {
  const market = constructionCostIndexBp(state.market);
  return Math.round(((market - ownCostIndexBp(state)) * BP_ONE) / market);
}

/** The material a facility kind makes for the company and today's discount on it, or null. */
export function suppliedMaterial(
  state: Pick<GameState, 'facilities'>,
  kind: InvestmentKind,
): { material: 'cement' | 'rebar'; discountBp: number } | null {
  for (const material of ['cement', 'rebar'] as const) {
    if (OWN_MATERIALS.plants[material] === kind) {
      return { material, discountBp: ownMaterialDiscountBp(ownPlants(state, material)) };
    }
  }
  return null;
}
