import { describe, expect, it } from 'vitest';
import { AUCTIONS, STOCK_SYMBOLS, listingPrices, tl } from '@tycoon/economy';
import {
  CHALLENGE,
  GameError,
  advance,
  applyIntent,
  applyShareTrade,
  awardContract,
  challengeOver,
  challengeScore,
  clampElapsed,
  contractsInProgress,
  isoWeek,
  loadGame,
  migrateV6ToV7,
  netCash,
  netWorth,
  newChallengeGame,
  newGame,
  noShares,
  passTime,
  receiveDividend,
  rivalInterestFor,
  saveGame,
  setStocks,
  sharesValue,
  weekSeed,
  type ContractAward,
  type GameErrorCode,
  type GameState,
  SCHEMA_VERSION,
} from '../src/index';
import { DAY, richGame } from './helpers';

function expectCode(fn: () => unknown, code: GameErrorCode) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

function reconciles(state: GameState): void {
  expect(state.ledger.openingCash + netCash(state.ledger.total)).toBe(state.cash);
}

describe('shares', () => {
  it('start empty at listing prices, and take new prices from the server', () => {
    const s = richGame();
    expect(s.shares).toEqual(noShares());
    expect(s.stocks).toEqual(listingPrices());
    expect(sharesValue(s)).toBe(0n);
    const prices = { ...listingPrices(), MRCMT: 20_000n };
    expect(setStocks(s, prices).stocks).toEqual(prices);
    expectCode(() => setStocks(s, { ...prices, KYCAM: 0n }), 'INVALID_INPUT');
  });

  it('buy and sell with the cost basis in proportion, booking the realised gain', () => {
    const s = richGame();
    const bought = applyShareTrade(s, { symbol: 'MRCMT', quantity: 1_000n, total: 10_000_000n });
    expect(bought.cash).toBe(s.cash - 10_000_000n);
    expect(bought.shares.MRCMT).toEqual({ quantity: 1_000n, cost: 10_000_000n });
    expect(sharesValue(bought)).toBe(1_000n * bought.stocks.MRCMT);
    expect(netWorth(bought).shares).toBe(sharesValue(bought));
    const part = applyShareTrade(bought, { symbol: 'MRCMT', quantity: -400n, total: 5_000_000n });
    expect(part.shares.MRCMT).toEqual({ quantity: 600n, cost: 6_000_000n });
    expect(part.ledger.total).toMatchObject({
      stock_buy: -10_000_000n,
      stock_sell: 5_000_000n,
      stock_cost_sold: -4_000_000n,
    });
    const closed = applyShareTrade(part, { symbol: 'MRCMT', quantity: -600n, total: 1n });
    expect(closed.shares.MRCMT).toEqual({ quantity: 0n, cost: 0n });
    expect(closed.ledger.total.stock_cost_sold).toBe(-10_000_000n);
    reconciles(closed);
  });

  it('refuse empty fills, short cash and short holdings', () => {
    const s = richGame();
    expectCode(
      () => applyShareTrade(s, { symbol: 'BGZGY', quantity: 0n, total: 1n }),
      'INVALID_INPUT',
    );
    expectCode(
      () => applyShareTrade(s, { symbol: 'BGZGY', quantity: 1n, total: 0n }),
      'INVALID_INPUT',
    );
    expectCode(
      () => applyShareTrade({ ...s, cash: 9n }, { symbol: 'BGZGY', quantity: 1n, total: 10n }),
      'INSUFFICIENT_CASH',
    );
    expectCode(
      () => applyShareTrade(s, { symbol: 'BGZGY', quantity: -1n, total: 10n }),
      'NOT_ENOUGH_HOLDINGS',
    );
  });

  it('pay dividends into cash, the books and the inbox', () => {
    const s = richGame();
    const paid = receiveDividend(s, 'ANDLJ', 7_500n);
    expect(paid.cash).toBe(s.cash + 7_500n);
    expect(paid.ledger.total.dividends).toBe(7_500n);
    expect(paid.inbox.at(-1)).toMatchObject({ kind: 'dividend', detail: 'ANDLJ', amount: 7_500n });
    expectCode(() => receiveDividend(s, 'ANDLJ', 0n), 'INVALID_INPUT');
    reconciles(paid);
    expect(STOCK_SYMBOLS).toHaveLength(6);
  });
});

describe('tender contracts', () => {
  const award: ContractAward = {
    tenderId: 't1',
    kind: 'school',
    districtId: 'istanbul-kadikoy',
    m2: 5_000,
    durationDays: 90,
    bid: tl(120_000_000),
    cost: tl(100_000_000),
  };

  it('pay the cost on award and the bid when the work is done', () => {
    const s = richGame();
    const won = awardContract(s, award);
    const contract = Object.values(won.contracts)[0]!;
    expect(contract).toMatchObject({
      tenderId: 't1',
      status: 'running',
      startedAtMs: 0,
      finishAtMs: 90 * DAY,
    });
    expect(won.cash).toBe(s.cash - award.cost);
    expect(won.inbox.at(-1)).toMatchObject({
      kind: 'contract_won',
      refId: contract.id,
      amount: award.bid,
    });
    expect(contractsInProgress(won)).toBe(award.cost);
    expect(netWorth(won).total).toBe(netWorth(s).total);
    expect(advance(won, 90 * DAY - 1).contracts[contract.id]!.status).toBe('running');
    const done = advance(won, 90 * DAY);
    expect(done.contracts[contract.id]!.status).toBe('completed');
    expect(done.cash).toBe(won.cash + award.bid);
    expect(done.ledger.projects[contract.id]).toEqual({
      contract_cost: -award.cost,
      contract_income: award.bid,
    });
    expect(done.inbox.at(-1)).toMatchObject({ kind: 'contract_done', amount: award.bid });
    expect(contractsInProgress(done)).toBe(0n);
    reconciles(done);
  });

  it('refuse invalid awards, a tender awarded twice and short cash', () => {
    const s = richGame();
    for (const bad of [
      { kind: 'castle' },
      { shareBp: 0 },
      { shareBp: 10_001 },
      { shareBp: 1.5 },
      { bid: 0n },
      { cost: 0n },
      { durationDays: 0 },
      { durationDays: 1.5 },
      { districtId: 'nowhere' },
    ]) {
      expectCode(() => awardContract(s, { ...award, ...bad } as ContractAward), 'INVALID_INPUT');
    }
    expectCode(() => awardContract(awardContract(s, award), award), 'INVALID_INPUT');
    expectCode(() => awardContract({ ...s, cash: award.cost - 1n }, award), 'INSUFFICIENT_CASH');
    expectCode(
      () => awardContract({ ...s, sanctions: { ...s.sanctions, banUntilMs: s.nowMs + 1 } }, award),
      'CONTRACTING_BANNED',
    );
  });
});

describe('rival plot bids', () => {
  it('a rival opens an auction at its time and buys at its end; a fresh plot is listed', () => {
    const s = newGame({ seed: 3, companyName: 'A', msPerGameDay: DAY });
    const target = Object.values(s.plots)
      .filter((p) => p.owner === 'market' && p.rival !== null)
      .sort((a, b) => a.rival!.atMs - b.rival!.atMs)[0]!;
    const atMs = target.rival!.atMs;
    const before = advance(s, atMs - 1);
    expect(before.plots[target.id]!.auction).toBeNull();
    const opened = advance(s, atMs);
    expect(opened.plots[target.id]).toMatchObject({
      owner: 'market',
      auction: {
        kind: 'rival',
        rivalId: target.rival!.rivalId,
        rivalBid: target.askingPrice,
        playerBid: null,
        endsAtMs: atMs + AUCTIONS.days * DAY,
      },
    });
    expect(opened.inbox.at(-1)).toMatchObject({ kind: 'auction_open', refId: target.id });
    const endMs = atMs + AUCTIONS.days * DAY;
    const after = advance(s, endMs);
    expect(after.plots[target.id]).toMatchObject({ owner: 'rival', seller: null, auction: null });
    expect(after.inbox.at(-1)).toMatchObject({
      kind: 'rival_bought',
      refId: target.id,
      detail: target.rival!.rivalId,
      amount: target.askingPrice,
    });
    const listed = Object.values(after.plots).filter((p) => !(p.id in s.plots));
    expect(listed.length).toBeGreaterThanOrEqual(1);
    expect(listed.find((p) => p.listedAtMs === endMs)).toMatchObject({
      districtId: target.districtId,
      owner: 'market',
    });
    // Over a long window rivals keep buying, and the market keeps at least its size (a bankrupt
    // rival's plots come back on it).
    const later = advance(s, 400 * DAY);
    const market = (state: GameState) =>
      Object.values(state.plots).filter((p) => p.owner === 'market').length;
    expect(market(later)).toBeGreaterThanOrEqual(market(s));
    expect(Object.values(later.plots).filter((p) => p.owner === 'rival').length).toBeGreaterThan(1);
    expect(later).toEqual(advance(advance(s, 123 * DAY), 277 * DAY));
  });

  it('rival interest is deterministic per seed and plot', () => {
    const all = Array.from({ length: 200 }, (_, i) => rivalInterestFor(7, `p${i}`, 1_000, DAY));
    expect(all).toEqual(
      Array.from({ length: 200 }, (_, i) => rivalInterestFor(7, `p${i}`, 1_000, DAY)),
    );
    const some = all.filter((r) => r !== null);
    expect(some.length).toBeGreaterThan(30);
    expect(some.length).toBeLessThan(120);
    expect(some.every((r) => r.atMs > 1_000 && r.rivalId.startsWith('npc-'))).toBe(true);
  });
});

describe('schema v7', () => {
  it('migrates a v6 save: market plots listed now with rival interest, empty books', () => {
    const s = advance(richGame(), 3 * DAY);
    const json = JSON.parse(saveGame(s)) as Record<string, unknown>;
    for (const key of ['stocks', 'shares', 'contracts', 'ledger', 'challenge'])
      Reflect.deleteProperty(json, key);
    for (const plot of Object.values(json['plots'] as Record<string, Record<string, unknown>>)) {
      delete plot['listedAtMs'];
      delete plot['rival'];
    }
    json['schemaVersion'] = 6;
    const loaded = loadGame(JSON.stringify(json));
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.stocks).toEqual(listingPrices());
    expect(loaded.shares).toEqual(noShares());
    expect(loaded.contracts).toEqual({});
    expect(loaded.challenge).toBeNull();
    expect(loaded.ledger).toEqual({
      openingCash: s.cash,
      months: [],
      total: {},
      projects: {},
      plots: {},
    });
    for (const plot of Object.values(loaded.plots)) {
      if (plot.owner === 'market') {
        expect(plot.listedAtMs).toBe(s.nowMs);
        expect(plot.rival).toEqual(rivalInterestFor(s.seed, plot.id, s.nowMs, s.msPerGameDay));
      } else {
        expect(plot).toMatchObject({ listedAtMs: 0, rival: null });
      }
    }
    expect(
      migrateV6ToV7({ seed: 1, nowMs: 0, msPerGameDay: DAY, cash: 5n, plots: {} }),
    ).toMatchObject({
      ledger: { openingCash: 5n },
    });
    expect(migrateV6ToV7({ cash: 1n })).not.toHaveProperty('plots');
  });
});

describe('weekly challenge', () => {
  it('names ISO weeks, Monday to Sunday, with the Thursday deciding the year', () => {
    expect(isoWeek(Date.UTC(2026, 11, 14))).toBe('2026-W51'); // Monday
    expect(isoWeek(Date.UTC(2026, 11, 20, 23, 59))).toBe('2026-W51'); // Sunday
    expect(isoWeek(Date.UTC(2026, 11, 21))).toBe('2026-W52');
    expect(isoWeek(Date.UTC(2021, 0, 3))).toBe('2020-W53');
    expect(isoWeek(Date.UTC(2024, 11, 30))).toBe('2025-W01');
    expect(weekSeed('2026-W51')).toBe(weekSeed('2026-W51'));
    expect(weekSeed('2026-W51')).not.toBe(weekSeed('2026-W52'));
    expect(weekSeed('2026-W51')).toBeGreaterThanOrEqual(0);
  });

  it('gives everyone the same Kadıköy world, cash and days', () => {
    const a = newChallengeGame('2026-W51', 'A', DAY);
    const b = newChallengeGame('2026-W51', 'B', DAY);
    expect({ ...a, company: b.company }).toEqual(b);
    expect(a.cash).toBe(CHALLENGE.cash);
    expect(Object.keys(a.districts)).toEqual([CHALLENGE.districtId]);
    expect(Object.values(a.plots)).toHaveLength(CHALLENGE.plots);
    expect(Object.values(a.plots).every((p) => p.owner === 'market')).toBe(true);
    expect(a.challenge).toEqual({ week: '2026-W51', endsAtMs: CHALLENGE.days * DAY });
    expect(newChallengeGame('2026-W52', 'A', DAY).plots).not.toEqual(a.plots);
    expect(newChallengeGame('2026-W51', 'A').msPerGameDay).toBe(
      newGame({ seed: 1, companyName: 'A' }).msPerGameDay,
    );
    expectCode(() => newChallengeGame('2026-51', 'A'), 'INVALID_INPUT');
    expect(challengeScore(a)).toBe(CHALLENGE.cash);
  });

  it('stops the clock at the end and refuses actions after it', () => {
    const s = newChallengeGame('2026-W51', 'A', DAY);
    expect(challengeOver(s)).toBe(false);
    expect(clampElapsed(s, 5 * DAY)).toBe(5 * DAY);
    expect(clampElapsed(s, 100 * DAY)).toBe(CHALLENGE.days * DAY);
    // The cheapest plots fit the challenge cash.
    const plot = Object.values(s.plots).sort((x, y) => Number(x.askingPrice - y.askingPrice))[0]!;
    expect(plot.askingPrice).toBeLessThan(CHALLENGE.cash / 2n);
    const bought = applyIntent(s, { type: 'buyPlot', plotId: plot.id });
    expect(bought.plots[plot.id]!.owner).toBe('player');
    const ended = passTime(bought, 100 * DAY);
    expect(ended.nowMs).toBe(CHALLENGE.days * DAY);
    expect(challengeOver(ended)).toBe(true);
    expect(clampElapsed(ended, DAY)).toBe(0);
    expect(passTime(ended, DAY).nowMs).toBe(ended.nowMs);
    const other = Object.values(ended.plots).find((p) => p.owner === 'market')!;
    expectCode(() => applyIntent(ended, { type: 'buyPlot', plotId: other.id }), 'CHALLENGE_OVER');
    expect(challengeScore(ended)).toBe(netWorth(ended).total);
    // A normal game is never over and its clock is never clamped.
    const normal = richGame();
    expect(challengeOver({ ...normal, nowMs: 10 ** 12 })).toBe(false);
    expect(clampElapsed(normal, 10 ** 12)).toBe(10 ** 12);
  });

  it('refuses an unknown district list', () => {
    expectCode(
      () => newGame({ seed: 1, companyName: 'A', districtIds: ['nowhere'] }),
      'INVALID_INPUT',
    );
  });
});
