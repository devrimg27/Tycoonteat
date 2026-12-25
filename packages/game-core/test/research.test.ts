import { describe, expect, it } from 'vitest';
import {
  HOLDING,
  RESEARCH,
  brandSaleBonus,
  holdingThreshold,
  noResearch,
  researchCost,
  researchDays,
  type ResearchLevels,
} from '@tycoon/economy';
import {
  GameError,
  START_CASH,
  advance,
  applyIntent,
  buyPlot,
  encodeIntent,
  facilityQuote,
  foundHolding,
  holdingQuote,
  incomeStatement,
  migrateV13ToV14,
  newChallengeGame,
  noHolding,
  noResearchState,
  openCentres,
  parseIntent,
  previewProject,
  projectCost,
  rentQuote,
  researchQuote,
  researchSpeedUpCost,
  speedUpResearch,
  startProject,
  startResearch,
  unlockProvince,
  type Contract,
  type GameState,
} from '../src/index';
import { build, calm, noRivals, plotIn, richGame } from './helpers';

const DAY = 60_000;
const KADIKOY = 'istanbul-kadikoy';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as GameError).code;
  }
  return 'none';
}

const project = (plotId: string, saleMode: 'hold' | 'presale' = 'hold') => ({
  plotId,
  mix: { '1+1': 4, '2+1': 0, '3+1': 0, luxury: 0 },
  quality: 'standard' as const,
  subcontractor: 'standard' as const,
  amenities: [],
  targetBuyer: 'family' as const,
  saleMode,
});

const levelsAt = (level: number): ResearchLevels =>
  Object.fromEntries(Object.keys(noResearch()).map((id) => [id, level])) as ResearchLevels;

function researched(state: GameState, level: number): GameState {
  return { ...state, research: { levels: levelsAt(level), active: null } };
}

describe('the Ar-Ge tree', () => {
  it('starts with nothing researched and no stars, also in a challenge game', () => {
    const s = richGame();
    expect(s.research).toEqual(noResearchState());
    expect(s.holding).toEqual(noHolding());
    const c = newChallengeGame('2026-W51', 'Yarış');
    expect(code(() => startResearch(c, 'materials'))).toBe('INVALID_INPUT');
  });

  it('quotes the next level, its requirement and the cash it needs', () => {
    const s = richGame();
    expect(researchQuote(s, 'materials')).toEqual({
      id: 'materials',
      level: 1,
      cost: researchCost(1),
      days: researchDays(1, 0),
      unlocked: true,
      cashOk: true,
    });
    expect(researchQuote(s, 'methods').unlocked).toBe(false);
    expect(researchQuote({ ...s, cash: 0n }, 'materials').cashOk).toBe(false);
    expect(researchQuote(researched(s, RESEARCH.maxLevel), 'energy')).toMatchObject({
      level: null,
      cost: 0n,
    });
  });

  it('pays when it starts and counts the level once its days have passed', () => {
    const s0 = richGame();
    const s = startResearch(s0, 'materials');
    expect(s.cash).toBe(s0.cash - researchCost(1));
    expect(s.research.active).toEqual({
      id: 'materials',
      level: 1,
      startedAtMs: 0,
      finishAtMs: researchDays(1, 0) * DAY,
      cost: researchCost(1),
    });
    expect(code(() => startResearch(s, 'marketing'))).toBe('RESEARCH_BUSY');
    expect(advance(s, researchDays(1, 0) * DAY - 1).research.levels.materials).toBe(0);
    const done = advance(s, researchDays(1, 0) * DAY);
    expect(done.research).toEqual({ levels: { ...noResearch(), materials: 1 }, active: null });
    expect(done.inbox.at(-1)).toMatchObject({ kind: 'research_done', detail: 'materials:1' });
    expect(done.ledger.total.research).toBe(-researchCost(1));
  });

  it('refuses a locked branch, a finished branch and a level it cannot pay for', () => {
    const s = richGame();
    expect(code(() => startResearch(s, 'energy'))).toBe('TIER_REQUIREMENTS');
    expect(code(() => startResearch(researched(s, 5), 'materials'))).toBe('ALREADY_OWNED');
    expect(code(() => startResearch({ ...s, cash: 0n }, 'materials'))).toBe('INSUFFICIENT_CASH');
  });

  it('runs faster with open Ar-Ge centres', () => {
    let s = build(richGame(), 'park');
    const facility = Object.values(s.facilities)[0]!;
    expect(openCentres(s)).toBe(0);
    s = {
      ...s,
      facilities: { [facility.id]: { ...facility, kind: 'rnd_center', status: 'open' } },
    };
    expect(openCentres(s)).toBe(1);
    expect(researchQuote(s, 'materials').days).toBe(researchDays(1, 1));
  });

  it('can be finished at once for one gold a day left', () => {
    const s = startResearch(richGame(), 'marketing');
    const later = advance(s, DAY + 1);
    const gold = researchSpeedUpCost(later);
    expect(gold).toBe(researchDays(1, 0) - 1);
    expect(code(() => speedUpResearch(later))).toBe('INSUFFICIENT_GOLD');
    const rich = { ...later, premium: { ...later.premium, gold: 100 } };
    const done = speedUpResearch(rich);
    expect(done.premium.gold).toBe(100 - gold);
    expect(done.research.levels.marketing).toBe(1);
    expect(done.research.active).toBeNull();
    expect(code(() => researchSpeedUpCost(done))).toBe('NOT_RESEARCHING');
  });

  it('runs through intents', () => {
    const intent = parseIntent(JSON.parse(encodeIntent({ type: 'startResearch', id: 'quality' })));
    expect(code(() => applyIntent(richGame(), intent))).toBe('TIER_REQUIREMENTS');
    expect(() => parseIntent({ type: 'startResearch', id: 'alchemy' })).toThrow(GameError);
    let s = applyIntent(richGame(), parseIntent({ type: 'startResearch', id: 'materials' }));
    s = { ...s, premium: { ...s.premium, gold: 50 } };
    s = applyIntent(s, parseIntent({ type: 'speedUpResearch' }));
    expect(s.research.levels.materials).toBe(1);
  });
});

describe('research effects', () => {
  it('cut construction cost, time and hidden defects of projects started afterwards', () => {
    const s = noRivals(richGame());
    const plot = plotIn(s, KADIKOY);
    const owned = buyPlot(s, plot.id);
    const top = researched(owned, RESEARCH.maxLevel);
    expect(projectCost(top, project(plot.id))).toBeLessThan(projectCost(owned, project(plot.id)));
    const plain = previewProject(owned, project(plot.id));
    const better = previewProject(top, project(plot.id));
    expect(better.durationDays).toBe(Math.ceil((plain.durationDays * 9_000) / 10_000));
    const started = Object.values(startProject(top, project(plot.id)).projects)[0]!;
    expect(started.durationDays).toBe(better.durationDays);
  });

  it('raise the market rent and cut big investment costs', () => {
    let s = calm(
      startProject(
        buyPlot(noRivals(richGame()), plotIn(richGame(), KADIKOY).id),
        project(plotIn(richGame(), KADIKOY).id),
      ),
    );
    s = calm(advance(s, Object.values(s.projects)[0]!.finishAtMs));
    const unit = Object.values(s.units)[0]!;
    const plain = rentQuote(s, unit, 0).marketRent;
    const top = researched(s, RESEARCH.maxLevel);
    expect(rentQuote(top, unit, 0).marketRent).toBe((plain * 10_500n + 5_000n) / 10_000n);
    expect(facilityQuote(top, 'park').cost).toBeLessThan(facilityQuote(s, 'park').cost);
  });

  it('pay a share of each sale price on top when it closes', () => {
    const base = noRivals(richGame());
    const plot = plotIn(base, KADIKOY);
    let s = researched(buyPlot(base, plot.id), 2);
    s = calm(startProject(s, project(plot.id, 'presale')));
    s = advance(s, 400 * DAY);
    const sold = Object.values(s.units).filter((u) => u.status === 'sold');
    expect(sold.length).toBeGreaterThan(0);
    const expected = sold.reduce(
      (sum, u) => sum + brandSaleBonus(u.sale!.price, levelsAt(2), 0),
      0n,
    );
    expect(s.ledger.total.brand_bonus).toBe(expected);
    expect(incomeStatement(s, 'all').premiumIncome).toBe(expected);
  });
});

describe('the holding', () => {
  function worthy(state: GameState): GameState {
    return { ...state, cash: holdingThreshold(state.holding.stars)! };
  }

  it('needs the net worth of the next star, no market positions and no tender running', () => {
    const s = richGame();
    expect(holdingQuote({ ...s, cash: 0n }).blockers).toEqual(['net_worth']);
    expect(holdingQuote(worthy(s)).blockers).toEqual([]);
    const asset = Object.keys(s.holdings)[0] as keyof GameState['holdings'];
    const holding = {
      ...worthy(s),
      holdings: { ...s.holdings, [asset]: { quantity: 1n, cost: 1n } },
    };
    expect(holdingQuote(holding).blockers).toEqual(['holdings']);
    const contract = { id: 'c1', status: 'running', cost: 0n } as unknown as Contract;
    expect(holdingQuote({ ...worthy(s), contracts: { c1: contract } }).blockers).toEqual([
      'contracts',
    ]);
    const last = { ...s, holding: { stars: HOLDING.maxStars, foundedAtMs: 0 } };
    expect(holdingQuote(last).blockers).toEqual(['max_stars']);
    expect(holdingQuote(last).threshold).toBeNull();
    const c = newChallengeGame('2026-W51', 'Yarış');
    expect(holdingQuote(c).blockers).toContain('side_game');
    expect(code(() => foundHolding({ ...s, cash: 0n }))).toBe('HOLDING_NOT_READY');
  });

  it('starts the company over and keeps provinces, gold, looks, the season and the Ar-Ge tree', () => {
    let s = noRivals(richGame());
    s = unlockProvince(s, 'bayburt');
    const plot = plotIn(s, KADIKOY);
    s = startProject(buyPlot(s, plot.id), project(plot.id));
    s = startResearch(s, 'materials');
    s = advance(s, 10 * DAY);
    s = {
      ...worthy(s),
      premium: { ...s.premium, gold: 77 },
      cosmetics: { owned: ['frame_gold'], frame: 'frame_gold', title: null },
    };
    const h = foundHolding(s);
    expect(h.holding).toEqual({ stars: 1, foundedAtMs: s.nowMs });
    expect(h.cash).toBe(START_CASH);
    expect(h.nowMs).toBe(s.nowMs);
    expect(h.projects).toEqual({});
    expect(h.units).toEqual({});
    expect(h.facilities).toEqual({});
    expect(h.loans).toEqual([]);
    expect(h.provinces).toEqual(s.provinces);
    expect(Object.keys(h.districts).sort()).toEqual(Object.keys(s.districts).sort());
    expect(
      Object.values(h.plots).every((p) => p.owner === 'market' && p.listedAtMs === s.nowMs),
    ).toBe(true);
    expect(h.premium.gold).toBe(77);
    expect(h.cosmetics).toEqual(s.cosmetics);
    expect(h.research).toEqual(s.research);
    expect(h.season).toEqual(s.season);
    expect(h.inbox).toHaveLength(1);
    expect(h.inbox[0]).toMatchObject({ kind: 'holding_founded', detail: '1' });
    // The next star needs twice the net worth.
    expect(holdingQuote(h).threshold).toBe(holdingThreshold(1));
    // Played on as usual: the starter plots of the start province are on the market again.
    expect(Object.values(h.plots).some((p) => p.districtId === KADIKOY)).toBe(true);
  });

  it('makes rent and big investments earn more for each star', () => {
    const s = richGame();
    const starred = { ...s, holding: { stars: 2, foundedAtMs: 0 } };
    const plain = facilityQuote(s, 'park').monthlyIncome;
    expect(facilityQuote(starred, 'park').monthlyIncome).toBe((plain * 11_000n + 5_000n) / 10_000n);
  });

  it('runs through an intent', () => {
    const s = { ...richGame(), cash: holdingThreshold(0)! };
    const h = applyIntent(s, parseIntent({ type: 'foundHolding' }));
    expect(h.holding.stars).toBe(1);
  });

  it('migrates schema 13 saves to no research and no stars', () => {
    expect(migrateV13ToV14({ a: 1 })).toEqual({
      a: 1,
      research: noResearchState(),
      holding: noHolding(),
    });
  });
});
