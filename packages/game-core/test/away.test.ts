import { describe, expect, it } from 'vitest';
import {
  advance,
  awaySummary,
  awayWorthShowing,
  buyPlot,
  constructionAlerts,
  netWorth,
  startProject,
  type GameState,
  type InboxKind,
  type InboxMessage,
} from '../src/index';
import { DAY, calm, richGame } from './helpers';

/** Buys the district's largest market plot and starts a small hold project on it. */
function building(state: GameState, districtId: string): GameState {
  const plot = Object.values(state.plots)
    .filter((p) => p.districtId === districtId && p.owner === 'market')
    .reduce((a, b) => (b.spec.areaM2 * b.spec.emsalBp > a.spec.areaM2 * a.spec.emsalBp ? b : a));
  const bought = buyPlot(state, plot.id);
  return startProject(bought, {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 4, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
}

function message(id: string, kind: InboxKind, atMs: number, amount: bigint | null = null) {
  return { id, atMs, kind, refId: null, amount, read: false } satisfies InboxMessage;
}

describe('away summary', () => {
  it('reports the days, the money and the constructions that finished while away', () => {
    const start = calm(building(richGame(), 'istanbul-esenyurt'));
    const project = Object.values(start.projects)[0]!;
    const after = advance(start, project.finishAtMs - start.nowMs + 3 * DAY);
    const summary = awaySummary(start, after);
    expect(summary.days).toBe(Math.floor(after.nowMs / DAY) - Math.floor(start.nowMs / DAY));
    expect(summary.cashDelta).toBe(after.cash - start.cash);
    expect(summary.netWorthDelta).toBe(netWorth(after).total - netWorth(start).total);
    expect(summary.finishedProjects).toEqual([project.id]);
    expect(awayWorthShowing(summary)).toBe(true);
  });

  it('counts new messages by kind and skips the ones already seen or dated before', () => {
    const before = richGame();
    const t = before.nowMs;
    const seen = message('m-old', 'unit_sold', t + 5, 100n);
    const after: GameState = {
      ...before,
      nowMs: t + 10,
      inbox: [
        seen,
        message('m-past', 'unit_sold', t, 999n),
        message('m1', 'unit_sold', t + 1, 300n),
        message('m2', 'unit_sold', t + 2, 200n),
        message('m3', 'rent_collected', t + 3, 50n),
        message('m4', 'dividend', t + 3, 70n),
        message('m5', 'rival_bought', t + 4, 10n),
        message('m6', 'contract_done', t + 4, 10n),
        message('m7', 'site_event', t + 4),
        message('m8', 'complaint', t + 4, 5n),
        message('m9', 'defects_found', t + 4),
        message('m10', 'loan_late', t + 4),
        message('m11', 'manager_report', t + 4),
        message('m12', 'construction_done', t + 4),
        message('m13', 'rent_collected', t + 4),
        message('m14', 'auction_lost', t + 4, 20n),
        message('m15', 'manager_poached', t + 4),
      ],
    };
    const summary = awaySummary({ ...before, inbox: [seen] }, after);
    expect(summary).toMatchObject({
      days: 0,
      unitsSold: 2,
      salesTotal: 500n,
      rentTotal: 50n,
      dividendTotal: 70n,
      rivalPurchases: 2,
      contractsDone: 1,
      siteEvents: 1,
      problems: 4,
      finishedProjects: [],
    });
    expect(awayWorthShowing(summary)).toBe(true);
  });

  it('has nothing to show when no day passed and nothing happened', () => {
    const state = richGame();
    const summary = awaySummary(state, state);
    expect(summary.days).toBe(0);
    expect(awayWorthShowing(summary)).toBe(false);
    // A clock that went backwards (an older snapshot) never gives negative days.
    expect(awaySummary({ ...state, nowMs: state.nowMs + 5 * DAY }, state).days).toBe(0);
  });

  it('shows a card for any single kind of news', () => {
    const empty = awaySummary(richGame(), richGame());
    const cases: Partial<typeof empty>[] = [
      { days: 1 },
      { unitsSold: 1 },
      { rentTotal: 1n },
      { dividendTotal: 1n },
      { finishedProjects: ['x'] },
      { rivalPurchases: 1 },
      { contractsDone: 1 },
      { problems: 1 },
      { siteEvents: 1 },
    ];
    for (const change of cases) expect(awayWorthShowing({ ...empty, ...change })).toBe(true);
  });
});

describe('construction alerts', () => {
  it('lists running constructions soonest first with the real time left', () => {
    let s = building(richGame(), 'istanbul-esenyurt');
    s = advance(s, 2 * DAY);
    s = building(s, 'istanbul-kadikoy');
    const alerts = constructionAlerts(s);
    expect(alerts).toHaveLength(2);
    for (const alert of alerts) {
      const project = s.projects[alert.projectId]!;
      expect(alert.inMs).toBe(project.finishAtMs - s.nowMs);
      expect(alert.units).toBe(project.unitIds.length);
      expect(alert.districtId).toBe(project.districtId);
    }
    expect(alerts[0]!.inMs).toBeLessThanOrEqual(alerts[1]!.inMs);
  });

  it('orders ties by project id and leaves out finished and overdue projects', () => {
    const s = building(richGame(), 'istanbul-esenyurt');
    const project = Object.values(s.projects)[0]!;
    const twin = { ...project, id: 'a-twin' };
    const tied = { ...s, projects: { ...s.projects, [twin.id]: twin } };
    expect(constructionAlerts(tied).map((a) => a.projectId)).toEqual(['a-twin', project.id]);
    const overdue = { ...s, nowMs: project.finishAtMs };
    expect(constructionAlerts(overdue)).toEqual([]);
    const done = advance(s, project.finishAtMs - s.nowMs + DAY);
    expect(constructionAlerts(done)).toEqual([]);
  });
});
