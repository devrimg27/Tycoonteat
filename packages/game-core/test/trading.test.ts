import { describe, expect, it } from 'vitest';
import {
  BASE_CONSTRUCTION_COST_PER_M2,
  MARKET,
  equilibriumPrices,
  positionLimit,
} from '@tycoon/economy';
import {
  GameError,
  applyTrade,
  baseCostPerM2,
  buyPlot,
  holdingsValue,
  loadGame,
  migrateV5ToV6,
  migrateV12ToV13,
  netWorth,
  netWorthUsdCents,
  newGame,
  noHoldings,
  saveGame,
  setMarket,
  startProject,
  toUsdCents,
  type GameState,
  type StartProjectInput,
} from '../src';
import { bigPlot, richGame } from './helpers';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof GameError) return e.code;
    throw e;
  }
  return 'none';
}

describe('market quotes on the game', () => {
  it('a new game starts at equilibrium with no holdings', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expect(s.market).toEqual(equilibriumPrices());
    expect(s.holdings).toEqual(noHoldings());
    expect(s.holdings.gold).toEqual({ quantity: 0n, cost: 0n });
  });

  it('setMarket stamps positive prices and refuses others', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const prices = { ...equilibriumPrices(), usd_try: 4_500_000n };
    const next = setMarket(s, prices);
    expect(next.market.usd_try).toBe(4_500_000n);
    expect(next.market).not.toBe(prices);
    expect(code(() => setMarket(s, { ...prices, cement: 0n }))).toBe('INVALID_INPUT');
  });

  it('material prices feed the construction cost of new projects', () => {
    const base = richGame();
    expect(baseCostPerM2(base)).toBe(BASE_CONSTRUCTION_COST_PER_M2);
    // Rebar +25% → cost +3%.
    const dear = setMarket(base, { ...base.market, rebar: 3_125_000n });
    expect(baseCostPerM2(dear)).toBe((BASE_CONSTRUCTION_COST_PER_M2 * 10_300n) / 10_000n);
    const plot = bigPlot(base);
    const input: StartProjectInput = {
      plotId: plot.id,
      mix: { '1+1': 2, '2+1': 2, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    };
    const normal = Object.values(startProject(buyPlot(base, plot.id), input).projects)[0]!;
    const costly = Object.values(startProject(buyPlot(dear, plot.id), input).projects)[0]!;
    expect(costly.cost).toBeGreaterThan(normal.cost);
  });
});

describe('applyTrade', () => {
  const s0 = (): GameState => newGame({ seed: 1, companyName: 'A' });

  it('buys with cash and builds a cost basis', () => {
    const s = applyTrade(s0(), { asset: 'usd_try', quantity: 10n, total: 42_600_000n });
    expect(s.cash).toBe(s0().cash - 42_600_000n);
    expect(s.holdings.usd_try).toEqual({ quantity: 10n, cost: 42_600_000n });
    const more = applyTrade(s, { asset: 'usd_try', quantity: 5n, total: 21_400_000n });
    expect(more.holdings.usd_try).toEqual({ quantity: 15n, cost: 64_000_000n });
  });

  it('sells what is held and shrinks the cost basis in proportion', () => {
    let s = applyTrade(s0(), { asset: 'gold', quantity: 4n, total: 2_200_000n });
    s = applyTrade(s, { asset: 'gold', quantity: -1n, total: 540_000n });
    expect(s.holdings.gold).toEqual({ quantity: 3n, cost: 1_650_000n });
    expect(s.cash).toBe(s0().cash - 2_200_000n + 540_000n);
    s = applyTrade(s, { asset: 'gold', quantity: -3n, total: 1_700_000n });
    expect(s.holdings.gold).toEqual({ quantity: 0n, cost: 0n });
  });

  it('refuses without cash, past the position limit, short sales and empty fills', () => {
    const s = s0();
    expect(code(() => applyTrade(s, { asset: 'usd_try', quantity: 1n, total: s.cash + 1n }))).toBe(
      'INSUFFICIENT_CASH',
    );
    const rich = { ...s, cash: 10n ** 20n };
    expect(
      code(() =>
        applyTrade(rich, { asset: 'cement', quantity: positionLimit('cement') + 1n, total: 1n }),
      ),
    ).toBe('POSITION_LIMIT');
    expect(
      applyTrade(rich, { asset: 'cement', quantity: positionLimit('cement'), total: 1n }).holdings
        .cement.quantity,
    ).toBe(positionLimit('cement'));
    expect(code(() => applyTrade(s, { asset: 'rebar', quantity: -1n, total: 1n }))).toBe(
      'NOT_ENOUGH_HOLDINGS',
    );
    expect(code(() => applyTrade(s, { asset: 'rebar', quantity: 0n, total: 1n }))).toBe(
      'INVALID_INPUT',
    );
    expect(code(() => applyTrade(s, { asset: 'rebar', quantity: 1n, total: 0n }))).toBe(
      'INVALID_INPUT',
    );
  });
});

describe('holdings in net worth', () => {
  it('values holdings at the quote and converts at the market dollar rate', () => {
    let s = applyTrade(newGame({ seed: 1, companyName: 'A' }), {
      asset: 'usd_try',
      quantity: 100n,
      total: 425_000_000n,
    });
    expect(holdingsValue(s)).toBe(425_000_000n);
    expect(netWorth(s).holdings).toBe(425_000_000n);
    expect(netWorth(s).total).toBe(s.cash + 425_000_000n);
    // The lira weakens 10%: dollars held are worth more lira, net worth in dollars is lower.
    s = setMarket(s, { ...s.market, usd_try: 4_675_000n });
    expect(holdingsValue(s)).toBe(467_500_000n);
    expect(toUsdCents(s, 4_675n)).toBe(100n);
    expect(netWorthUsdCents(s)).toBe(toUsdCents(s, netWorth(s).total));
    expect(MARKET.assets.usd_try.lotSize).toBe(1_000n);
  });
});

describe('schema v6', () => {
  it('migrates a v5 save to equilibrium prices and no holdings', () => {
    const s = richGame();
    const json = JSON.parse(saveGame(s)) as Record<string, unknown>;
    delete json['market'];
    delete json['holdings'];
    json['schemaVersion'] = 5;
    delete json['ledger'];
    expect(migrateV5ToV6({ a: 1 })).toEqual({
      a: 1,
      market: equilibriumPrices(),
      holdings: noHoldings(),
    });
    // Saves from before tasks start their counters and season afresh.
    expect(loadGame(JSON.stringify(json))).toEqual({ ...s, ...migrateV12ToV13({}) });
  });
});
