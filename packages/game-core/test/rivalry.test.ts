import { describe, expect, it } from 'vitest';
import {
  AUCTIONS,
  POACHING,
  RIVALRY,
  RIVALS,
  armDebtPart,
  armInterest,
  armProjectCost,
  armSaleValue,
  auctionMinBid,
  managerSalary,
  titleDeedFee,
} from '@tycoon/economy';
import {
  GameError,
  PROVINCES,
  advance,
  grantProvince,
  applyIntent,
  armDefaultAtMs,
  armEquity,
  armGrudge,
  armInterestBetween,
  armRateBp,
  auctionLeader,
  bidPlot,
  buyPlot,
  declinePoach,
  hireManager,
  leadingBid,
  loadGame,
  managerLeaves,
  matchPoach,
  migrateV15ToV16,
  minPlayerBid,
  newArm,
  newRivalry,
  newStateWork,
  parseIntent,
  saveGame,
  settleArm,
  tenderRival,
  withGrudge,
  type ActiveCrisis,
  type GameErrorCode,
  type GameState,
  type Hazards,
  type Plot,
  type PlotAuction,
  type RivalArm,
} from '../src/index';
import { DAY, flatMarket, noRivals, richGame } from './helpers';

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

const AGGRESSIVE = 'npc-yildizkent';
const CAUTIOUS = 'npc-lodos';

/** A quiet game: flat market, no crisis, no rival interest, no poaching. */
function quiet(seed = 1): GameState {
  return noRivals(flatMarket(richGame(seed)));
}

function marketPlot(s: GameState): Plot {
  return Object.values(s.plots).find((p) => p.owner === 'market')!;
}

function withArm(s: GameState, arm: RivalArm): GameState {
  return { ...s, rivalry: { ...s.rivalry, arms: { ...s.rivalry.arms, [arm.rivalId]: arm } } };
}

function withPlot(s: GameState, plot: Plot): GameState {
  return { ...s, plots: { ...s.plots, [plot.id]: plot } };
}

function auctionOf(s: GameState, over: Partial<PlotAuction> = {}): PlotAuction {
  return {
    kind: 'rival',
    opening: 100_000_000n,
    rivalId: AGGRESSIVE,
    rivalMax: 150_000_000n,
    rivalBid: 100_000_000n,
    playerBid: null,
    endsAtMs: s.nowMs + AUCTIONS.days * DAY,
    ...over,
  };
}

/** A quiet game with one market plot in an open auction. */
function inAuction(over: Partial<PlotAuction> = {}, seed = 1) {
  const s0 = quiet(seed);
  const plot = marketPlot(s0);
  const s = withPlot(s0, { ...plot, askingPrice: 100_000_000n, auction: auctionOf(s0, over) });
  return { s, plot: s.plots[plot.id]! };
}

function ratesCrisis(startMs: number, untilMs: number, loanRateBp = 1_000): ActiveCrisis {
  return { kind: 'rates', startMs, untilMs, costBp: 0, loanRateBp, demandCutBp: 0 };
}

function hazardsWith(s: GameState, active: ActiveCrisis[]): Hazards {
  return { ...s.hazards, active };
}

describe('rival companies', () => {
  it('start with their personality capital and no debt; the first poaching comes later', () => {
    const r = newRivalry(7, 1_000, DAY);
    expect(Object.keys(r.arms)).toEqual(RIVALS.map((x) => x.id));
    expect(r.arms[AGGRESSIVE]).toMatchObject({
      status: 'active',
      cash: RIVALRY.startCash.aggressive,
      debt: 0n,
      holdings: [],
      sinceMs: 1_000,
    });
    expect(r.arms[CAUTIOUS]!.cash).toBe(RIVALRY.startCash.cautious);
    expect(r.nextPoachAtMs).toBeGreaterThanOrEqual(1_000 + POACHING.firstDays[0] * DAY);
    expect(r.nextPoachAtMs).toBeLessThanOrEqual(1_000 + POACHING.firstDays[1] * DAY);
    expect(newRivalry(7, 1_000, DAY)).toEqual(r);
    expect(newArm(AGGRESSIVE, 5, 2).bankruptcies).toBe(2);
  });

  it('pay interest rate by rate, a rate shock on top', () => {
    const s = quiet();
    const debt = 1_000_000_000n;
    const plain = hazardsWith(s, []);
    // A year at 30 %.
    expect(armInterestBetween(debt, plain, 0, 365 * DAY, DAY)).toBe(300_000_000n);
    // The middle half of the year at 40 %.
    const shock = hazardsWith(s, [ratesCrisis(100 * DAY, 200 * DAY)]);
    expect(armRateBp(shock, 150 * DAY)).toBe(RIVALRY.rateBp + 1_000);
    expect(armRateBp(shock, 250 * DAY)).toBe(RIVALRY.rateBp);
    const year = armInterestBetween(debt, shock, 0, 365 * DAY, DAY);
    expect(year).toBe(
      armInterest(debt, RIVALRY.rateBp, 100 * DAY, DAY) +
        armInterest(debt, RIVALRY.rateBp + 1_000, 100 * DAY, DAY) +
        armInterest(debt, RIVALRY.rateBp, 165 * DAY, DAY),
    );
    // A crisis that costs materials only changes no rate.
    const materials: ActiveCrisis = { ...ratesCrisis(0, 365 * DAY), loanRateBp: 0, costBp: 2_000 };
    expect(armInterestBetween(debt, hazardsWith(s, [materials]), 0, 365 * DAY, DAY)).toBe(
      300_000_000n,
    );
    const arm = { ...newArm(AGGRESSIVE, 0), debt };
    expect(settleArm(arm, plain, 0, DAY)).toBe(arm);
    expect(settleArm(arm, plain, 365 * DAY, DAY)).toMatchObject({
      cash: arm.cash - 300_000_000n,
      sinceMs: 365 * DAY,
    });
  });

  it('know when interest eats their cash, through rate shocks', () => {
    const s = quiet();
    const plain = hazardsWith(s, []);
    expect(armDefaultAtMs(newArm(AGGRESSIVE, 0), plain, DAY)).toBeNull();
    const broke = { ...newArm(AGGRESSIVE, 0), status: 'bankrupt' as const, debt: 5n };
    expect(armDefaultAtMs(broke, plain, DAY)).toBeNull();
    const under = { ...newArm(AGGRESSIVE, 10), debt: 5n, cash: -1n };
    expect(armDefaultAtMs(under, plain, DAY)).toBe(10);
    const arm = { ...newArm(AGGRESSIVE, 0), cash: 100_000_000n, debt: 1_000_000_000n };
    for (const hazards of [
      plain,
      hazardsWith(s, [ratesCrisis(10 * DAY, 20 * DAY)]),
      hazardsWith(s, [ratesCrisis(10 * DAY, 400 * DAY, 9_000)]),
      // A shock that started before and one that never touches the window.
      hazardsWith(s, [ratesCrisis(-5 * DAY, 30 * DAY), ratesCrisis(-9 * DAY, -1)]),
    ]) {
      const at = armDefaultAtMs(arm, hazards, DAY)!;
      expect(armInterestBetween(arm.debt, hazards, 0, at, DAY)).toBeGreaterThan(arm.cash);
      expect(armInterestBetween(arm.debt, hazards, 0, at - 1, DAY)).toBeLessThanOrEqual(arm.cash);
    }
  });

  it('hold grudges that fade', () => {
    const arm = withGrudge(newArm(AGGRESSIVE, 0), 0, DAY, 2_000);
    expect(armGrudge(arm, 0, DAY)).toBe(2_000);
    expect(armGrudge(arm, 10 * DAY, DAY)).toBe(2_000 - 10 * RIVALRY.grudgeDecayPerDayBp);
    // A clock before the grudge reads it as it stood.
    expect(armGrudge(arm, -DAY, DAY)).toBe(2_000);
    expect(withGrudge(arm, 10 * DAY, DAY, 9_000).grudgeBp).toBe(10_000);
  });

  it('are worth their cash less debt plus their projects at cost', () => {
    const arm: RivalArm = {
      ...newArm(AGGRESSIVE, 0),
      cash: 10n,
      debt: 30n,
      holdings: [{ plotId: 'p1', price: 1n, cost: 50n, debtPart: 30n, sellAtMs: 9 }],
    };
    expect(armEquity(arm)).toBe(30n);
  });

  it('target the company in tenders once their grudge is big enough', () => {
    const s = quiet();
    expect(tenderRival(s)).toBeNull();
    const small = withArm(s, withGrudge(s.rivalry.arms[CAUTIOUS]!, s.nowMs, DAY, 2_000));
    expect(tenderRival(small)).toBeNull();
    const angry = withArm(small, withGrudge(s.rivalry.arms[AGGRESSIVE]!, s.nowMs, DAY, 5_000));
    const angrier = withArm(angry, withGrudge(s.rivalry.arms[CAUTIOUS]!, s.nowMs, DAY, 6_000));
    expect(tenderRival(angry)).toBe(AGGRESSIVE);
    expect(tenderRival(angrier)).toBe(CAUTIOUS);
    const broke = withArm(angrier, { ...angrier.rivalry.arms[CAUTIOUS]!, status: 'bankrupt' });
    expect(tenderRival(broke)).toBe(AGGRESSIVE);
  });
});

describe('open auctions', () => {
  it('know the leader, the leading bid and the lowest next bid', () => {
    const { s } = inAuction();
    const a = auctionOf(s);
    expect(auctionLeader(a)).toBe('rival');
    expect(leadingBid(a)).toBe(100_000_000n);
    expect(minPlayerBid(a)).toBe(auctionMinBid(100_000_000n));
    const empty = auctionOf(s, { rivalId: null, rivalBid: null });
    expect(auctionLeader(empty)).toBeNull();
    expect(leadingBid(empty)).toBeNull();
    expect(minPlayerBid(empty)).toBe(100_000_000n);
    const mine = auctionOf(s, { playerBid: 120_000_000n });
    expect(auctionLeader(mine)).toBe('player');
    expect(leadingBid(mine)).toBe(120_000_000n);
    expect(auctionLeader(auctionOf(s, { rivalId: null, rivalBid: null, playerBid: 1n }))).toBe(
      'player',
    );
  });

  it('refuse bids that do not fit', () => {
    const { s, plot } = inAuction();
    expectCode(() => bidPlot(s, plot.id, 1n), 'BID_TOO_LOW');
    expectCode(() => bidPlot({ ...s, cash: 0n }, plot.id, 200_000_000n), 'INSUFFICIENT_CASH');
    const ended = { ...s, nowMs: plot.auction!.endsAtMs };
    expectCode(() => bidPlot(ended, plot.id, 200_000_000n), 'NO_AUCTION');
    const plain = marketPlot(quiet());
    expectCode(() => bidPlot(quiet(), plain.id, 200_000_000n), 'NO_AUCTION');
    // A plot in an auction cannot be bought or bargained for outside it.
    expectCode(() => buyPlot(s, plot.id), 'IN_AUCTION');
  });

  it('let the rival answer until the company passes its highest bid', () => {
    const { s, plot } = inAuction();
    const first = bidPlot(s, plot.id, 110_000_000n);
    expect(first.plots[plot.id]!.auction).toMatchObject({
      playerBid: 110_000_000n,
      rivalBid: auctionMinBid(110_000_000n),
    });
    expect(first.rivalry).toBe(s.rivalry);
    const won = bidPlot(first, plot.id, 150_000_000n);
    expect(auctionLeader(won.plots[plot.id]!.auction!)).toBe('player');
    expect(armGrudge(won.rivalry.arms[AGGRESSIVE]!, won.nowMs, DAY)).toBe(RIVALRY.grudgeOutbidBp);
    // Bidding again over its own lead makes no new grudge.
    const again = bidPlot(won, plot.id, 200_000_000n);
    expect(again.rivalry).toBe(won.rivalry);
  });

  it('let no bankrupt rival answer; a bid at the end moves the end', () => {
    const { s, plot } = inAuction();
    const broke = withArm(s, { ...s.rivalry.arms[AGGRESSIVE]!, status: 'bankrupt' });
    const late = { ...broke, nowMs: plot.auction!.endsAtMs - 1 };
    const bid = bidPlot(late, plot.id, 110_000_000n);
    expect(bid.plots[plot.id]!.auction).toMatchObject({
      playerBid: 110_000_000n,
      rivalBid: 100_000_000n,
      endsAtMs: late.nowMs + AUCTIONS.extendDays * DAY,
    });
  });

  it('sell the plot to the company when it leads at the end', () => {
    const { s, plot } = inAuction();
    const bid = bidPlot(s, plot.id, 160_000_000n);
    const end = advance(bid, AUCTIONS.days * DAY);
    const total = 160_000_000n + titleDeedFee(160_000_000n).buyer;
    expect(end.plots[plot.id]).toMatchObject({
      owner: 'player',
      auction: null,
      purchasePrice: total,
      seller: null,
    });
    expect(end.cash).toBe(bid.cash - total);
    expect(end.stats.plots_bought).toBe(bid.stats.plots_bought + 1);
    expect(end.inbox.at(-1)).toMatchObject({ kind: 'auction_won', refId: plot.id, amount: total });
  });

  it('go to the rival when the company cannot pay its bid at the end', () => {
    const { s, plot } = inAuction();
    const bid = bidPlot(s, plot.id, 160_000_000n);
    const end = advance({ ...bid, cash: 0n }, AUCTIONS.days * DAY);
    expect(end.plots[plot.id]).toMatchObject({ owner: 'rival', rival: { rivalId: AGGRESSIVE } });
    expect(end.inbox.at(-1)).toMatchObject({ kind: 'auction_lost', amount: 100_000_000n });
    const arm = end.rivalry.arms[AGGRESSIVE]!;
    const cost = armProjectCost(100_000_000n);
    expect(arm.debt).toBe(armDebtPart(cost, 'aggressive'));
    expect(arm.holdings).toHaveLength(1);
    // A new plot of the district is listed in its place.
    expect(Object.keys(end.plots).length).toBe(Object.keys(s.plots).length + 1);
  });

  it('stay on the market when neither can buy at the end', () => {
    const { s, plot } = inAuction();
    const poor = withArm(s, { ...s.rivalry.arms[AGGRESSIVE]!, cash: 0n });
    const end = advance(poor, AUCTIONS.days * DAY);
    expect(end.plots[plot.id]).toMatchObject({
      owner: 'market',
      auction: null,
      rival: null,
      askingPrice: 100_000_000n,
    });
    const broke = withArm(s, { ...s.rivalry.arms[AGGRESSIVE]!, status: 'bankrupt' });
    expect(advance(broke, AUCTIONS.days * DAY).plots[plot.id]!.owner).toBe('market');
    const nobody = inAuction({ rivalId: null, rivalBid: null, kind: 'liquidation' });
    expect(advance(nobody.s, AUCTIONS.days * DAY).plots[nobody.plot.id]!.auction).toBeNull();
  });
});

describe('rival interest in a plot', () => {
  function wanted(rivalId: string) {
    const s = quiet();
    const plot = marketPlot(s);
    return {
      s: withPlot(s, { ...plot, rival: { rivalId, atMs: s.nowMs + DAY } }),
      plot,
    };
  }

  it('opens an auction at the asking price', () => {
    const { s, plot } = wanted(AGGRESSIVE);
    const opened = advance(s, DAY);
    const auction = opened.plots[plot.id]!.auction!;
    expect(auction).toMatchObject({
      kind: 'rival',
      rivalId: AGGRESSIVE,
      rivalBid: plot.askingPrice,
    });
    expect(auction.rivalMax).toBeGreaterThanOrEqual(plot.askingPrice);
    expect(opened.inbox.at(-1)).toMatchObject({ kind: 'auction_open', detail: AGGRESSIVE });
  });

  it('tells the company only of moves in its start province or where it holds a plot', () => {
    const other = PROVINCES.find((p) => p.id !== 'istanbul')!;
    const s0 = grantProvince(quiet(), other.size, other.id);
    expect(s0.provinces.start).toBe('istanbul');
    const far = Object.values(s0.plots).filter(
      (p) => p.owner === 'market' && s0.districts[p.districtId]?.provinceId === other.id,
    );
    const [plot, neighbour] = [
      far[0]!,
      far.find((p, i) => i > 0 && p.districtId === far[0]!.districtId)!,
    ];
    const s = withPlot(s0, { ...plot, rival: { rivalId: AGGRESSIVE, atMs: s0.nowMs + DAY } });
    const quietly = advance(s, DAY);
    expect(quietly.plots[plot.id]!.auction).not.toBeNull();
    expect(quietly.inbox.some((m) => m.kind === 'auction_open')).toBe(false);
    // Nobody bid: the rival buys it, and the company hears nothing of it either.
    const bought = advance(quietly, AUCTIONS.days * DAY);
    expect(bought.plots[plot.id]!.owner).toBe('rival');
    expect(bought.inbox.some((m) => m.kind === 'rival_bought')).toBe(false);
    // Once the company holds a plot there, it hears of both.
    const owns = buyPlot(s, neighbour.id);
    const told = advance(advance(owns, DAY), AUCTIONS.days * DAY);
    expect(told.inbox.filter((m) => m.kind === 'auction_open')).toHaveLength(1);
    expect(told.inbox.at(-1)).toMatchObject({ kind: 'rival_bought', refId: plot.id });
  });

  it('lapses when the rival is bankrupt or cannot carry the plot', () => {
    const { s, plot } = wanted(AGGRESSIVE);
    const broke = withArm(s, { ...s.rivalry.arms[AGGRESSIVE]!, status: 'bankrupt' });
    expect(advance(broke, DAY).plots[plot.id]).toMatchObject({ auction: null, rival: null });
    const poor = withArm(s, { ...s.rivalry.arms[AGGRESSIVE]!, cash: 1n });
    expect(advance(poor, DAY).plots[plot.id]).toMatchObject({ auction: null, rival: null });
  });
});

describe('rival companies over time', () => {
  /** A quiet game where the aggressive rival holds one plot it sells at `sellAtMs`. */
  function holding(cash: bigint, debt: bigint, sellInDays = 10) {
    const s = quiet();
    const plot = marketPlot(s);
    const price = 100_000_000n;
    const cost = armProjectCost(price);
    const debtPart = armDebtPart(cost, 'aggressive');
    const arm: RivalArm = {
      ...s.rivalry.arms[AGGRESSIVE]!,
      cash,
      debt,
      holdings: [{ plotId: plot.id, price, cost, debtPart, sellAtMs: s.nowMs + sellInDays * DAY }],
    };
    const state = withArm(
      withPlot(s, {
        ...plot,
        owner: 'rival',
        seller: null,
        rival: { rivalId: AGGRESSIVE, atMs: s.nowMs },
      }),
      arm,
    );
    return { s: state, plot, cost, debtPart };
  }

  it('sell a finished building: the borrowed part is repaid, the rest kept', () => {
    const { s, cost, debtPart } = holding(10_000_000_000n, 187_500_000n);
    const sold = advance(s, 10 * DAY);
    const arm = sold.rivalry.arms[AGGRESSIVE]!;
    const interest = armInterestBetween(187_500_000n, s.hazards, s.nowMs, s.nowMs + 10 * DAY, DAY);
    const value = armSaleValue(cost, 'aggressive', { priceBp: 10_000, demandBp: 10_000 });
    expect(arm.holdings).toHaveLength(0);
    expect(arm.debt).toBe(187_500_000n - debtPart);
    expect(arm.cash).toBe(10_000_000_000n - interest + value - debtPart);
  });

  it('go bankrupt when a sale leaves them short; the holding founds a new company later', () => {
    // Its debt is far more than the building brings in.
    const { s: base, plot } = holding(0n, 10n ** 12n, 0);
    const arm0 = base.rivalry.arms[AGGRESSIVE]!;
    const s = withArm(base, {
      ...arm0,
      holdings: [{ ...arm0.holdings[0]!, debtPart: 10n ** 12n }],
    });
    const after = advance(s, 1);
    const arm = after.rivalry.arms[AGGRESSIVE]!;
    expect(arm).toMatchObject({ status: 'bankrupt', cash: 0n, debt: 0n, bankruptcies: 1 });
    expect(after.inbox.some((m) => m.kind === 'rival_bankrupt')).toBe(true);
    // Its plot had been sold already: nothing is auctioned.
    expect(after.plots[plot.id]!.owner).toBe('rival');
    const back = advance(after, RIVALRY.refoundDays[1] * DAY);
    expect(back.rivalry.arms[AGGRESSIVE]).toMatchObject({
      status: 'active',
      cash: RIVALRY.startCash.aggressive,
      bankruptcies: 1,
    });
    expect(back.inbox.at(-1)).toMatchObject({ kind: 'rival_refounded', refId: AGGRESSIVE });
  });

  it('run out of cash on interest: unsold plots go to auction at a discount', () => {
    const { s, plot } = holding(1_000_000n, 1_000_000_000n, 400);
    const at = armDefaultAtMs(s.rivalry.arms[AGGRESSIVE]!, s.hazards, DAY)!;
    expect(advance(s, at - s.nowMs - 1).rivalry.arms[AGGRESSIVE]!.status).toBe('active');
    const broke = advance(s, at - s.nowMs);
    expect(broke.rivalry.arms[AGGRESSIVE]!.status).toBe('bankrupt');
    const listed = broke.plots[plot.id]!;
    expect(listed).toMatchObject({ owner: 'market', rival: null, listedAtMs: at });
    expect(listed.auction).toMatchObject({
      kind: 'liquidation',
      endsAtMs: at + AUCTIONS.days * DAY,
    });
    expect(listed.askingPrice).toBeGreaterThanOrEqual(
      (100_000_000n * BigInt(AUCTIONS.liquidationBp[0])) / 10_000n,
    );
    expect(listed.askingPrice).toBeLessThanOrEqual(
      (100_000_000n * BigInt(AUCTIONS.liquidationBp[1])) / 10_000n,
    );
    expect(listed.seller!.negotiator.currentAsk).toBe(listed.askingPrice);
    // Split or in one go, the same.
    const far = 600 * DAY;
    expect(advance(s, far)).toEqual(
      advance(advance(s, at - s.nowMs - 7), far - (at - s.nowMs - 7)),
    );
  });

  it('sometimes bid for a bankrupt company’s plots; or nobody does', () => {
    let withBidder = 0;
    let without = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { s, plot } = holding(1_000_000n, 1_000_000_000n, 400);
      const reseeded = { ...s, rivalry: { ...s.rivalry, rngState: seed * 7_919 } };
      const at = armDefaultAtMs(s.rivalry.arms[AGGRESSIVE]!, s.hazards, DAY)!;
      const auction = advance(reseeded, at - s.nowMs).plots[plot.id]!.auction!;
      if (auction.rivalId === null) without++;
      else {
        withBidder++;
        expect(auction.rivalId).not.toBe(AGGRESSIVE);
        expect(auction.rivalBid).toBe(auction.opening);
      }
    }
    expect(withBidder).toBeGreaterThan(0);
    expect(without).toBeGreaterThan(0);
    // With no other rival running, nobody bids.
    const { s, plot } = holding(1_000_000n, 1_000_000_000n, 400);
    const arms = Object.fromEntries(
      Object.entries(s.rivalry.arms).map(([id, a]) => [
        id,
        id === AGGRESSIVE ? a : { ...a, status: 'bankrupt' as const, refoundAtMs: null },
      ]),
    );
    const alone = { ...s, rivalry: { ...s.rivalry, arms } };
    const at = armDefaultAtMs(s.rivalry.arms[AGGRESSIVE]!, s.hazards, DAY)!;
    expect(advance(alone, at - s.nowMs).plots[plot.id]!.auction!.rivalId).toBeNull();
    // A poor bidder places no bid.
    const poorArms = Object.fromEntries(
      Object.entries(s.rivalry.arms).map(([id, a]) => [
        id,
        id === AGGRESSIVE ? a : { ...a, cash: 0n },
      ]),
    );
    const poor = { ...s, rivalry: { ...s.rivalry, arms: poorArms } };
    expect(advance(poor, at - s.nowMs).plots[plot.id]!.auction!.rivalId).toBeNull();
  });

  it('pay more interest in a rate shock, and default sooner', () => {
    const { s } = holding(100_000_000n, 1_000_000_000n, 400);
    const calmAt = armDefaultAtMs(s.rivalry.arms[AGGRESSIVE]!, s.hazards, DAY)!;
    // A rate shock strikes at once and lasts long.
    const shocked: GameState = {
      ...s,
      hazards: { ...s.hazards, nextCrisisAtMs: s.nowMs + DAY },
    };
    let found = false;
    for (let seed = 0; seed < 40 && !found; seed++) {
      const h = { ...shocked, hazards: { ...shocked.hazards, rngState: seed } };
      const struck = advance(h, DAY);
      const crisis = struck.hazards.active.at(-1);
      if (crisis?.kind !== 'rates') continue;
      found = true;
      const arm = struck.rivalry.arms[AGGRESSIVE]!;
      expect(arm.sinceMs).toBe(s.nowMs + DAY);
      const at = armDefaultAtMs(arm, struck.hazards, DAY)!;
      expect(at).toBeLessThan(calmAt);
      expect(advance(h, at - s.nowMs).rivalry.arms[AGGRESSIVE]!.status).toBe('bankrupt');
    }
    expect(found).toBe(true);
  });
});

describe('hiring away managers', () => {
  function withManager(level: number, seed = 1) {
    const s0 = quiet(seed);
    const id = 'c9001';
    const salary = managerSalary('general_manager', level, 'saver');
    const s = hireManager(
      {
        ...s0,
        candidates: [
          {
            id,
            name: 'Deniz Kaya',
            role: 'general_manager',
            trait: 'saver',
            level,
            monthlySalary: salary,
          },
        ],
      },
      id,
      null,
    );
    const managerId = Object.keys(s.managers)[0]!;
    return {
      s: { ...s, rivalry: { ...s.rivalry, nextPoachAtMs: s.nowMs + DAY } },
      managerId,
      salary,
    };
  }

  it('offers a raise to the best manager; without an answer the manager leaves', () => {
    const { s, managerId, salary } = withManager(3);
    const offered = advance(s, DAY);
    const offer = offered.rivalry.poach!;
    expect(offer).toMatchObject({
      managerId,
      expiresAtMs: s.nowMs + DAY + POACHING.answerDays * DAY,
    });
    expect(offer.salary).toBeGreaterThan(salary);
    expect(offered.inbox.at(-1)).toMatchObject({ kind: 'poach_offer', refId: managerId });
    expect(offered.rivalry.nextPoachAtMs).toBeGreaterThanOrEqual(
      s.nowMs + DAY + POACHING.gapDays[0] * DAY,
    );
    const gone = advance(offered, POACHING.answerDays * DAY);
    expect(gone.managers[managerId]).toBeUndefined();
    expect(gone.rivalry.poach).toBeNull();
    expect(gone.inbox.at(-1)).toMatchObject({ kind: 'manager_poached', refId: managerId });
    expect(gone.cash).toBeLessThan(offered.cash);
  });

  it('keeps the manager on the offered salary when the company matches', () => {
    const { s, managerId } = withManager(3);
    const offered = advance(s, DAY);
    const offer = offered.rivalry.poach!;
    const kept = matchPoach(offered);
    expect(kept.managers[managerId]!.monthlySalary).toBe(offer.salary);
    expect(kept.rivalry.poach).toBeNull();
    expect(armGrudge(kept.rivalry.arms[offer.rivalId]!, kept.nowMs, DAY)).toBe(
      RIVALRY.grudgeMatchBp,
    );
    expect(kept.inbox.at(-1)).toMatchObject({ kind: 'manager_kept', amount: offer.salary });
    expect(advance(kept, POACHING.answerDays * DAY).managers[managerId]).toBeDefined();
    expect(applyIntent(offered, parseIntent({ type: 'matchPoach' })).managers).toEqual(
      kept.managers,
    );
  });

  it('lets the manager go at once when the company declines', () => {
    const { s, managerId } = withManager(3);
    const offered = advance(s, DAY);
    const gone = declinePoach(offered);
    expect(gone.managers[managerId]).toBeUndefined();
    expect(gone.inbox.at(-1)).toMatchObject({ kind: 'manager_poached' });
    expect(applyIntent(offered, parseIntent({ type: 'declinePoach' })).managers).toEqual(
      gone.managers,
    );
    expectCode(() => matchPoach(gone), 'NO_POACH');
    const late = { ...offered, nowMs: offered.rivalry.poach!.expiresAtMs };
    expectCode(() => declinePoach(late), 'NO_POACH');
    // A manager already gone leaves nothing to settle.
    expect(managerLeaves(gone, managerId, AGGRESSIVE).rivalry.poach).toBeNull();
  });

  it('goes after the highest level, the oldest manager on a tie', () => {
    const { s, managerId } = withManager(3);
    const m = s.managers[managerId]!;
    const managers = {
      m9: { ...m, id: 'm9' },
      m2: { ...m, id: 'm2', level: 2 },
      m5: { ...m, id: 'm5' },
    };
    expect(advance({ ...s, managers }, DAY).rivalry.poach!.managerId).toBe('m5');
  });

  it('skips juniors, a company without rivals running, and a second offer at once', () => {
    const junior = withManager(1).s;
    const none = advance(junior, DAY);
    expect(none.rivalry.poach).toBeNull();
    expect(none.rivalry.nextPoachAtMs).toBeGreaterThan(junior.rivalry.nextPoachAtMs);
    const { s } = withManager(3);
    const arms = Object.fromEntries(
      Object.entries(s.rivalry.arms).map(([id, a]) => [id, { ...a, status: 'bankrupt' as const }]),
    );
    expect(advance({ ...s, rivalry: { ...s.rivalry, arms } }, DAY).rivalry.poach).toBeNull();
    // The next attempt falls inside the answer window: no second offer.
    const offered = advance(s, DAY);
    const soon = { ...offered, rivalry: { ...offered.rivalry, nextPoachAtMs: offered.nowMs + 1 } };
    expect(advance(soon, 1).rivalry.poach).toEqual(offered.rivalry.poach);
    // The manager was fired before the offer ran out: nothing more happens.
    const fired = { ...offered, managers: {} };
    const end = advance(fired, POACHING.answerDays * DAY);
    expect(end.rivalry.poach).toBeNull();
    expect(end.inbox.at(-1)!.kind).not.toBe('manager_poached');
  });
});

describe('intents and saves', () => {
  it('parses and applies a plot bid', () => {
    const { s, plot } = inAuction();
    const intent = parseIntent({ type: 'bidPlot', plotId: plot.id, amount: '200000000' });
    expect(intent).toEqual({ type: 'bidPlot', plotId: plot.id, amount: 200_000_000n });
    expect(applyIntent(s, intent).plots[plot.id]).toEqual(
      bidPlot(s, plot.id, 200_000_000n).plots[plot.id],
    );
    expect(() => parseIntent({ type: 'matchPoach', extra: 1 })).toThrow(GameError);
  });

  it('migrates a v15 save: rivals start afresh, no auctions, full shares', () => {
    const s = richGame(4);
    const json = JSON.parse(saveGame(s)) as Record<string, unknown>;
    Reflect.deleteProperty(json, 'rivalry');
    for (const p of Object.values(json['plots'] as Record<string, Record<string, unknown>>)) {
      Reflect.deleteProperty(p, 'auction');
    }
    Reflect.deleteProperty(json, 'stateWork');
    json['contracts'] = { c1: { id: 'c1', finishAtMs: 9 * DAY } };
    json['schemaVersion'] = 15;
    const loaded = loadGame(JSON.stringify(json));
    expect(loaded.rivalry).toEqual(newRivalry(s.seed, s.nowMs, s.msPerGameDay));
    expect(Object.values(loaded.plots).every((p) => p.auction === null)).toBe(true);
    expect(loaded.contracts['c1']!.shareBp).toBe(10_000);
    expect(loaded.contracts['c1']!.dueAtMs).toBe(9 * DAY);
    expect(loaded.stateWork).toEqual(newStateWork(s.seed, s.nowMs, s.msPerGameDay));
    for (const broken of [
      { seed: 1.5 },
      { nowMs: 'x' },
      { msPerGameDay: 0 },
      { msPerGameDay: 1.5 },
      { plots: null },
      { contracts: [] },
    ]) {
      const raw = { ...json, ...broken };
      expect(migrateV15ToV16(raw)).toBe(raw);
    }
    expect(() => loadGame(JSON.stringify({ ...json, contracts: [] }))).toThrow(GameError);
  });
});
