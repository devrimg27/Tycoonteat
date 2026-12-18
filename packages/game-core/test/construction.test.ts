import { describe, expect, it } from 'vitest';
import {
  BP_ONE,
  DEFECTS,
  defectCompensation,
  defectRepairCost,
  disclosedPrice,
  targetBuyerFit,
  type UnitType,
} from '@tycoon/economy';
import {
  GameError,
  advance,
  buyPlot,
  expectedFinishAtMs,
  hasOpenDefect,
  listedByType,
  migrateV2ToV3,
  previewProject,
  repairCost,
  repairDefect,
  revealedDelayDays,
  saveGame,
  loadGame,
  sellUnit,
  startProject,
  unitValue,
  type GameState,
  type Project,
  type StartProjectInput,
  type Unit,
} from '../src/index';
import { DAY, bigPlot, calm, plotIn, richGame } from './helpers';

const mix = (m: Partial<Record<UnitType, number>>) => ({
  '1+1': 0,
  '2+1': 0,
  '3+1': 0,
  luxury: 0,
  ...m,
});

function setup(seed: number, overrides: Partial<StartProjectInput> = {}) {
  const base = richGame(seed);
  const plot = bigPlot(base);
  const owned = buyPlot(base, plot.id);
  const input: StartProjectInput = {
    plotId: plot.id,
    mix: mix({ '1+1': 4, '2+1': 4 }),
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
    ...overrides,
  };
  const s = startProject(owned, input);
  const project = Object.values(s.projects)[0] as Project;
  return { owned, input, s, project };
}

/** First seed whose started project satisfies `predicate`. */
function findSeed(
  predicate: (r: ReturnType<typeof setup>) => boolean,
  overrides: Partial<StartProjectInput> = {},
) {
  for (let seed = 1; seed < 500; seed++) {
    const result = setup(seed, overrides);
    if (predicate(result)) return result;
  }
  throw new Error('no seed found');
}

const unitsOf = (s: GameState, p: Project) => p.unitIds.map((id) => s.units[id] as Unit);

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

describe('target buyer', () => {
  it('stores the fit on each unit and prices units with it', () => {
    const { s, project } = setup(1, {
      targetBuyer: 'upscale',
      amenities: ['pool', 'gym'],
      mix: mix({ '1+1': 1, luxury: 1 }),
    });
    const [small, large] = unitsOf(s, project);
    const fitSmall = targetBuyerFit('upscale', '1+1', 'standard', ['pool', 'gym']);
    expect(small).toMatchObject({ fitPriceBp: fitSmall.priceBp, fitDemandBp: fitSmall.demandBp });
    expect(large!.fitPriceBp).toBeGreaterThan(small!.fitPriceBp);
    const neutral = { ...small!, fitPriceBp: BP_ONE };
    expect(unitValue(s, small!, false)).toBeLessThan(unitValue(s, neutral, false));
  });
  it('rejects unknown buyers and sale modes', () => {
    const { owned, input } = setup(1);
    expectCode(
      () => startProject(owned, { ...input, targetBuyer: 'aliens' as 'family' }),
      'INVALID_INPUT',
    );
    expectCode(
      () => startProject(owned, { ...input, saleMode: 'auction' as 'hold' }),
      'INVALID_INPUT',
    );
  });
});

describe('site events', () => {
  it('stay hidden until they happen, then charge their cost and reveal their delay', () => {
    const { s, project } = findSeed((r) => r.project.siteEvents.some((e) => e.extraCost > 0n));
    const event = project.siteEvents.find((e) => e.extraCost > 0n)!;
    const index = project.siteEvents.indexOf(event);
    expect(revealedDelayDays(project)).toBe(0);
    expect(expectedFinishAtMs(project, DAY)).toBe(project.plannedFinishAtMs);
    const before = advance(s, event.atMs - 1);
    expect(before.projects[project.id]!.siteEvents[index]!.revealed).toBe(false);
    const after = advance(before, 1);
    const revealed = after.projects[project.id]!;
    expect(revealed.siteEvents[index]!.revealed).toBe(true);
    const earlierCosts = project.siteEvents
      .filter((e) => e.atMs <= event.atMs)
      .reduce((sum, e) => sum + e.extraCost, 0n);
    expect(after.cash).toBe(s.cash - earlierCosts);
    expect(after.inbox.some((m) => m.kind === 'site_event' && m.detail === event.kind)).toBe(true);
    expect(revealedDelayDays(revealed)).toBeGreaterThanOrEqual(event.delayDays);
  });
  it('delay the finish by the sum of their delays', () => {
    const { s, project } = findSeed((r) => r.project.siteEvents.some((e) => e.delayDays > 0));
    const delay = project.siteEvents.reduce((sum, e) => sum + e.delayDays, 0);
    expect(project.finishAtMs - project.plannedFinishAtMs).toBe(delay * DAY);
    const done = advance(s, project.finishAtMs);
    expect(done.projects[project.id]!.status).toBe('completed');
    expect(expectedFinishAtMs(done.projects[project.id]!, DAY)).toBe(project.finishAtMs);
  });
  it('hit rock almost always on unsurveyed rock, never on rock the plan expected', () => {
    let hits = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const base = richGame(seed);
      const plot = bigPlot(base);
      const rocky = {
        ...base,
        plots: { ...base.plots, [plot.id]: { ...plot, trueSoil: 'rock' as const } },
      };
      const owned = buyPlot(rocky, plot.id);
      const input: StartProjectInput = {
        plotId: plot.id,
        mix: mix({ '2+1': 2 }),
        quality: 'standard',
        subcontractor: 'premium',
        amenities: [],
        targetBuyer: 'family',
        saleMode: 'hold',
      };
      const blind = startProject(owned, input);
      const project = Object.values(blind.projects)[0]!;
      if (project.siteEvents.some((e) => e.kind === 'rock')) hits++;
      const known = {
        ...owned,
        plots: {
          ...owned.plots,
          [plot.id]: {
            ...owned.plots[plot.id]!,
            survey: {
              kind: 'detailed' as const,
              status: 'done' as const,
              commissionedAtMs: 0,
              completesAtMs: 0,
              pendingResult: 'rock' as const,
              reported: 'rock' as const,
            },
          },
        },
      };
      const planned = Object.values(startProject(known, input).projects)[0]!;
      expect(planned.siteEvents.some((e) => e.kind === 'rock' || e.kind === 'boulder')).toBe(false);
    }
    expect(hits).toBeGreaterThan(30);
  });
});

describe('hidden defects', () => {
  const sloppy = { subcontractor: 'cheap', quality: 'economy' } as const;

  it('are rolled at the start and found by the completion inspection', () => {
    const { s, project } = findSeed((r) => unitsOf(r.s, r.project).some((u) => u.defect), sloppy);
    const defective = unitsOf(s, project).filter((u) => u.defect !== null);
    expect(defective.every((u) => !u.defect!.found && !hasOpenDefect(u))).toBe(true);
    const done = advance(s, project.finishAtMs);
    for (const unit of defective) {
      expect(done.units[unit.id]!.defect).toMatchObject({ found: true, resolution: 'none' });
      expect(hasOpenDefect(done.units[unit.id]!)).toBe(true);
    }
    expect(done.inbox.find((m) => m.kind === 'defects_found')).toMatchObject({
      refId: project.id,
      detail: String(defective.length),
    });
  });
  it('never affect land owner units and are rare with a premium subcontractor', () => {
    const { s, project } = setup(3, {
      subcontractor: 'premium',
      quality: 'luxury',
      mix: mix({ '1+1': 10 }),
    });
    expect(unitsOf(s, project).filter((u) => u.defect).length).toBeLessThanOrEqual(1);
  });
  it('lead to a complaint 2-6 weeks after handover when sold without disclosure', () => {
    const r = findSeed((x) => unitsOf(x.s, x.project).some((u) => u.defect), sloppy);
    const done = advance(r.s, r.project.finishAtMs);
    const unit = unitsOf(done, r.project).find((u) => u.defect)!;
    const listed = sellUnit(done, unit.id);
    const sale = listed.units[unit.id]!.sale!;
    const complaint = sale.complaint!;
    const delay = complaint.atMs - sale.closesAtMs;
    expect(delay).toBe(unit.defect!.complaintDelayDays * DAY);
    expect(delay).toBeGreaterThanOrEqual(DEFECTS.complaintDelayDays[0] * DAY);
    expect(delay).toBeLessThanOrEqual(DEFECTS.complaintDelayDays[1] * DAY);
    expect(complaint.amount).toBe(defectCompensation(sale.price, unit.defect!.compensationBp));
    const closed = advance(listed, sale.closesAtMs - listed.nowMs);
    const after = advance(closed, complaint.atMs - closed.nowMs);
    expect(after.cash).toBe(closed.cash - complaint.amount);
    expect(after.reputationBp).toBe(closed.reputationBp - DEFECTS.complaintReputationBp);
    expect(after.units[unit.id]!.sale!.complaint!.done).toBe(true);
    expect(after.inbox.at(-1)).toMatchObject({
      kind: 'complaint',
      refId: unit.id,
      amount: complaint.amount,
    });
    // Reputation never drops below zero.
    const broke = advance({ ...closed, reputationBp: 10 }, complaint.atMs - closed.nowMs);
    expect(broke.reputationBp).toBe(0);
  });
  it('can be disclosed: cheaper sale, no complaint', () => {
    const r = findSeed((x) => unitsOf(x.s, x.project).some((u) => u.defect), sloppy);
    const done = advance(r.s, r.project.finishAtMs);
    const unit = unitsOf(done, r.project).find((u) => u.defect)!;
    const hidden = sellUnit(done, unit.id).units[unit.id]!.sale!;
    const open = sellUnit(done, unit.id, 0, true);
    const sale = open.units[unit.id]!.sale!;
    expect(sale.price).toBe(disclosedPrice(hidden.price));
    expect(sale).toMatchObject({ disclosed: true, complaint: null });
    expect(open.units[unit.id]!.defect!.resolution).toBe('disclosed');
    const clean = unitsOf(done, r.project).find((u) => u.defect === null && u.status === 'unsold')!;
    expectCode(() => sellUnit(done, clean.id, 0, true), 'NO_DEFECT');
  });
  it('can be repaired before the sale', () => {
    const r = findSeed((x) => unitsOf(x.s, x.project).some((u) => u.defect), sloppy);
    const done = advance(r.s, r.project.finishAtMs);
    const unit = unitsOf(done, r.project).find((u) => u.defect)!;
    const cost = repairCost(done, unit);
    expect(cost).toBe(defectRepairCost(unitValue(done, unit, false), unit.defect!.compensationBp));
    const fixed = repairDefect(done, unit.id);
    expect(fixed.cash).toBe(done.cash - cost);
    expect(fixed.units[unit.id]!.defect!.resolution).toBe('repaired');
    expect(sellUnit(fixed, unit.id).units[unit.id]!.sale!.complaint).toBeNull();
    expectCode(() => repairDefect(fixed, unit.id), 'NO_DEFECT');
    expectCode(() => repairDefect({ ...done, cash: 0n }, unit.id), 'INSUFFICIENT_CASH');
    expectCode(() => repairDefect(r.s, unit.id), 'NO_DEFECT');
  });
});

describe('sale modes', () => {
  it('presale lists every company unit at the start, matching the preview', () => {
    const base = richGame(5);
    const plot = bigPlot(base);
    const owned = buyPlot(base, plot.id);
    const input: StartProjectInput = {
      plotId: plot.id,
      mix: mix({ '1+1': 3, '2+1': 2, '3+1': 1 }),
      quality: 'premium',
      subcontractor: 'standard',
      amenities: ['security', 'parking'],
      targetBuyer: 'family',
      saleMode: 'presale',
    };
    const preview = previewProject(owned, input);
    const s = startProject(owned, input);
    const project = Object.values(s.projects)[0]!;
    const units = unitsOf(s, project);
    expect(units.every((u) => u.status === 'listed' && u.sale!.kind === 'presale')).toBe(true);
    expect(project.cost).toBe(preview.cost);
    expect(project.durationDays).toBe(preview.durationDays);
    expect(units.reduce((sum, u) => sum + u.sale!.price, 0n)).toBe(preview.revenue);
    const net = units.reduce(
      (sum, u) => sum + u.sale!.payments.reduce((t, p) => t + p.amount, 0n),
      0n,
    );
    expect(net).toBe(preview.netRevenue);
    const lastClose = Math.max(...units.map((u) => u.sale!.closesAtMs));
    expect(lastClose).toBe(preview.sellOutDays * DAY);
    expect(listedByType(s, plot.districtId)).toEqual({ '1+1': 3, '2+1': 2, '3+1': 1, luxury: 0 });
  });
  it('completion lists the clean units when the building is finished and sells them', () => {
    const r = findSeed(
      (x) =>
        unitsOf(x.s, x.project).some((u) => u.defect) &&
        unitsOf(x.s, x.project).some((u) => !u.defect),
      { subcontractor: 'cheap', quality: 'economy', saleMode: 'completion' },
    );
    const before = advance(r.s, r.project.finishAtMs - 1);
    expect(unitsOf(before, r.project).every((u) => u.status === 'unsold')).toBe(true);
    const done = advance(r.s, r.project.finishAtMs);
    for (const unit of unitsOf(done, r.project)) {
      if (unit.defect) {
        expect(unit.status).toBe('unsold');
      } else {
        expect(unit.status).toBe('listed');
        expect(unit.sale).toMatchObject({ kind: 'completion', listedAtMs: r.project.finishAtMs });
      }
    }
    // Sales listed on completion close inside the same advance call.
    const later = advance(r.s, r.project.finishAtMs + 400 * DAY);
    const clean = unitsOf(later, r.project).filter((u) => !u.defect);
    expect(clean.every((u) => u.status === 'sold')).toBe(true);
    expect(later).toEqual(advance(done, 400 * DAY));
  });
  it('hold leaves every unit to the player', () => {
    const { s, project } = setup(2);
    const done = advance(s, project.finishAtMs);
    expect(unitsOf(done, project).every((u) => u.status === 'unsold' && u.built)).toBe(true);
  });
  it('presale prices use the expected finish including revealed delays', () => {
    const r = findSeed((x) => x.project.siteEvents.some((e) => e.delayDays > 0 && e.atMs > 0));
    const event = r.project.siteEvents.find((e) => e.delayDays > 0 && e.atMs > 0)!;
    const s = advance(r.s, event.atMs);
    const project = s.projects[r.project.id]!;
    const unit = unitsOf(s, project)[0]!;
    const sale = sellUnit(s, unit.id).units[unit.id]!.sale!;
    expect(expectedFinishAtMs(project, DAY)).toBeGreaterThan(project.plannedFinishAtMs);
    expect(sale.kind).toBe('presale');
    // Delivery is paid when the building is actually finished.
    expect(sale.payments[1]!.atMs).toBe(Math.max(sale.closesAtMs, project.finishAtMs));
  });
});

describe('previewProject', () => {
  it('includes land cost, land owner share and existing listings', () => {
    const { owned, input } = setup(1);
    const plot = owned.plots[input.plotId]!;
    const preview = previewProject(owned, input);
    expect(preview.profit).toBe(preview.netRevenue - preview.cost - plot.purchasePrice!);
    const shared = {
      ...owned,
      plots: { ...owned.plots, [plot.id]: { ...plot, landShareBp: 5_000, purchasePrice: 0n } },
    };
    expect(previewProject(shared, input).landownerUnits).toBe(4);
    const market = previewProject(
      { ...owned, plots: { ...owned.plots, [plot.id]: { ...plot, purchasePrice: null } } },
      input,
    );
    expect(market.profit).toBe(market.netRevenue - market.cost - plot.askingPrice);
    const crowded = calm(startProject(owned, { ...input, saleMode: 'presale' }));
    const other = plotIn(crowded, plot.districtId);
    const next = buyPlot(crowded, other.id);
    const again = previewProject(next, { ...input, plotId: other.id, mix: mix({ '1+1': 1 }) });
    expect(again.byType[0]!.averagePrice).toBeLessThan(preview.byType[0]!.averagePrice);
  });
});

describe('save schema 3', () => {
  it('round-trips the new fields', () => {
    const { s } = setup(4, { saleMode: 'presale', subcontractor: 'cheap' });
    expect(loadGame(saveGame(s))).toEqual(s);
  });
  it('migrates a version 2 save to neutral values', () => {
    const { s } = setup(1);
    const sold = sellUnit(calm(s), Object.values(s.units)[0]!.id);
    const raw = JSON.parse(saveGame(sold)) as Record<string, unknown>;
    const projects = raw['projects'] as Record<string, Record<string, unknown>>;
    const units = raw['units'] as Record<string, Record<string, unknown>>;
    const v2Projects = Object.fromEntries(
      Object.entries(projects).map(([id, p]) => {
        const {
          targetBuyer: _buyer,
          saleMode: _mode,
          plannedFinishAtMs: _planned,
          siteEvents: _events,
          ...rest
        } = p;
        return [id, rest];
      }),
    );
    const v2Units = Object.fromEntries(
      Object.entries(units).map(([id, u]) => {
        const { fitPriceBp: _price, fitDemandBp: _demand, defect: _defect, ...rest } = u;
        const sale = rest['sale'] as Record<string, unknown> | null;
        if (sale) {
          const { disclosed: _disclosed, complaint: _complaint, ...saleRest } = sale;
          rest['sale'] = saleRest;
        }
        return [id, rest];
      }),
    );
    const v2 = { ...raw, schemaVersion: 2, projects: v2Projects, units: v2Units };
    const loaded = loadGame(JSON.stringify(v2));
    const project = Object.values(loaded.projects)[0]!;
    expect(project).toMatchObject({
      targetBuyer: 'family',
      saleMode: 'hold',
      plannedFinishAtMs: project.finishAtMs,
      siteEvents: [],
    });
    for (const unit of Object.values(loaded.units)) {
      expect(unit).toMatchObject({ fitPriceBp: BP_ONE, fitDemandBp: BP_ONE, defect: null });
    }
    const listed = Object.values(loaded.units).find((u) => u.sale)!;
    expect(listed.sale).toMatchObject({ disclosed: false, complaint: null });
    expect(migrateV2ToV3({ ...v2, projects: {}, units: {} })).toMatchObject({
      projects: {},
      units: {},
    });
    // The migrated game keeps running.
    expect(advance(loaded, 500 * DAY).nowMs).toBe(loaded.nowMs + 500 * DAY);
  });
});
