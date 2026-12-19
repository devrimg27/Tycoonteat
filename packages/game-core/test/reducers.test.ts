import { describe, expect, it } from 'vitest';
import {
  BASE_CONSTRUCTION_COST_PER_M2,
  SUBCONTRACTOR_PROFILES,
  buildableAreaM2,
  completionSale,
  constructionCost,
  monthlyRent,
  presale,
  rentYieldBp,
  vacancyDays,
  residentialVatRateBp,
  soilFoundationAdjustment,
  surveyCost,
  totalDelayDays,
  titleDeedFee,
  vatFromGross,
  type UnitType,
} from '@tycoon/economy';
import {
  GameError,
  accruedRent,
  advance,
  buyPlot,
  collectIncome,
  commissionSurvey,
  markRead,
  mixGrossM2,
  projectCost,
  rentUnit,
  sellUnit,
  startProject,
  unitValue,
  unitsOnSale,
  type GameState,
  type StartProjectInput,
  type UnitMix,
} from '../src/index';
import { DAY, bigPlot, calm, plotIn, richGame } from './helpers';

const mix = (m: Partial<Record<UnitType, number>>): UnitMix => ({
  '1+1': 0,
  '2+1': 0,
  '3+1': 0,
  luxury: 0,
  ...m,
});

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
  }
}

function withProject(
  base = richGame(),
  m = mix({ '1+1': 2, '2+1': 1 }),
): { s: GameState; input: StartProjectInput } {
  const plot = bigPlot(base);
  const s = buyPlot(base, plot.id);
  const input: StartProjectInput = {
    plotId: plot.id,
    mix: m,
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  };
  return { s: calm(startProject(s, input)), input };
}

describe('buyPlot', () => {
  it('pays asking price plus buyer title deed fee and takes ownership', () => {
    const s0 = richGame();
    const plot = plotIn(s0, 'istanbul-kadikoy');
    const s1 = buyPlot(s0, plot.id);
    const total = plot.askingPrice + titleDeedFee(plot.askingPrice).buyer;
    expect(s1.cash).toBe(s0.cash - total);
    expect(s1.plots[plot.id]).toMatchObject({
      owner: 'player',
      purchasePrice: total,
      purchasedAtMs: 0,
    });
    expect(s0.plots[plot.id]!.owner).toBe('market');
  });
  it('rejects unknown, owned and unaffordable plots', () => {
    const s0 = richGame();
    const plot = plotIn(s0, 'istanbul-kadikoy');
    expectCode(() => buyPlot(s0, 'nope'), 'NOT_FOUND');
    expectCode(() => buyPlot(buyPlot(s0, plot.id), plot.id), 'NOT_FOR_SALE');
    expectCode(() => buyPlot({ ...s0, cash: 0n }, plot.id), 'INSUFFICIENT_CASH');
  });
});

describe('commissionSurvey', () => {
  it('charges the survey, advances the RNG and reveals the result when done', () => {
    const s0 = richGame();
    const plot = plotIn(s0, 'istanbul-uskudar');
    const s1 = commissionSurvey(s0, plot.id, 'detailed');
    expect(s1.cash).toBe(s0.cash - surveyCost('detailed', plot.spec.areaM2));
    expect(s1.rngState).not.toBe(s0.rngState);
    expect(s1.plots[plot.id]!.survey).toMatchObject({
      status: 'pending',
      reported: null,
      completesAtMs: 10 * DAY,
    });
    expectCode(() => commissionSurvey(s1, plot.id, 'cheap'), 'SURVEY_PENDING');
    const s2 = advance(s1, 10 * DAY);
    expect(s2.plots[plot.id]!.survey).toMatchObject({ status: 'done', reported: plot.trueSoil });
    expect(s2.inbox.at(-1)).toMatchObject({ kind: 'survey_done', refId: plot.id, atMs: 10 * DAY });
    // A new survey may follow a finished one.
    expect(commissionSurvey(s2, plot.id, 'cheap').plots[plot.id]!.survey!.status).toBe('pending');
  });
  it('rejects unaffordable surveys', () => {
    const s0 = richGame();
    expectCode(
      () => commissionSurvey({ ...s0, cash: 0n }, plotIn(s0, 'istanbul-kadikoy').id, 'cheap'),
      'INSUFFICIENT_CASH',
    );
  });
});

describe('startProject', () => {
  it('creates a project and its units, pays the cost and schedules the finish', () => {
    const base = richGame();
    const plot = bigPlot(base);
    const owned = buyPlot(base, plot.id);
    const input: StartProjectInput = {
      plotId: plot.id,
      mix: mix({ '1+1': 2, '2+1': 1 }),
      quality: 'premium',
      subcontractor: 'cheap',
      amenities: ['pool', 'pool', 'security'],
      targetBuyer: 'family',
      saleMode: 'hold',
    };
    const s = startProject(owned, input);
    const project = Object.values(s.projects)[0]!;
    expect(project.grossM2).toBe(mixGrossM2(input.mix));
    expect(project.amenities).toEqual(['pool', 'security']);
    expect(project.cost).toBe(projectCost(owned, input));
    expect(s.cash).toBe(owned.cash - project.cost);
    expect(project.plannedFinishAtMs).toBe(project.durationDays * DAY);
    expect(project.finishAtMs).toBe(
      (project.durationDays + totalDelayDays(project.siteEvents)) * DAY,
    );
    expect(project.siteEvents.every((e) => !e.revealed)).toBe(true);
    expect(s.inbox.at(-1)).toMatchObject({
      kind: 'construction_started',
      refId: project.id,
      amount: project.cost,
    });
    expect(project.unitIds).toHaveLength(3);
    expect(project.unitIds.map((id) => s.units[id]!.type)).toEqual(['1+1', '1+1', '2+1']);
    expect(s.units[project.unitIds[0]!]).toMatchObject({
      built: false,
      status: 'unsold',
      quality: 'premium',
    });
    expect(s.plots[plot.id]!.projectId).toBe(project.id);
  });
  it('prices the foundation for the reported soil (firm until surveyed)', () => {
    const base = richGame();
    const plot = bigPlot(base);
    const input: StartProjectInput = {
      plotId: plot.id,
      mix: mix({ '2+1': 2 }),
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    };
    const building = constructionCost({
      grossM2: mixGrossM2(input.mix),
      baseCostPerM2: BASE_CONSTRUCTION_COST_PER_M2,
      quality: 'standard',
      subcontractor: SUBCONTRACTOR_PROFILES.standard,
      amenities: [],
    });
    expect(projectCost(base, input)).toBe(building);
    const surveyed = advance(commissionSurvey(base, plot.id, 'detailed'), 10 * DAY);
    expect(projectCost(surveyed, input)).toBe(
      building + soilFoundationAdjustment(building, plot.trueSoil),
    );
  });
  it('mixGrossM2 converts net to gross area', () => {
    expect(mixGrossM2(mix({ '1+1': 1 }))).toBe(75);
    expect(mixGrossM2(mix({ '2+1': 1, luxury: 1 }))).toBe(394);
  });
  it('rejects invalid projects', () => {
    const base = richGame();
    const plot = bigPlot(base);
    const owned = buyPlot(base, plot.id);
    const ok: StartProjectInput = {
      plotId: plot.id,
      mix: mix({ '1+1': 1 }),
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    };
    expectCode(() => startProject(base, ok), 'NOT_OWNED');
    expectCode(() => startProject(startProject(owned, ok), ok), 'PLOT_HAS_PROJECT');
    expectCode(() => startProject(owned, { ...ok, mix: mix({}) }), 'INVALID_MIX');
    expectCode(
      () => startProject(owned, { ...ok, mix: mix({ '1+1': -1, '2+1': 2 }) }),
      'INVALID_MIX',
    );
    expectCode(() => startProject(owned, { ...ok, mix: mix({ '1+1': 1.5 }) }), 'INVALID_MIX');
    const tooMany = Math.floor(buildableAreaM2(plot.spec) / 75) + 1;
    expectCode(() => startProject(owned, { ...ok, mix: mix({ '1+1': tooMany }) }), 'MIX_TOO_LARGE');
    expectCode(() => startProject({ ...owned, cash: 0n }, ok), 'INSUFFICIENT_CASH');
  });
});

describe('sellUnit', () => {
  it('presells a unit under construction with packages/economy terms', () => {
    const { s } = withProject();
    const project = Object.values(s.projects)[0]!;
    const unitId = project.unitIds[0]!;
    const unit = s.units[unitId]!;
    const sold = sellUnit(s, unitId);
    const sale = sold.units[unitId]!.sale!;
    const terms = presale(unitValue(s, unit, true), project.durationDays);
    const vat = vatFromGross(terms.price, residentialVatRateBp(unit.netM2));
    const deed = titleDeedFee(terms.price).seller;
    expect(sale.kind).toBe('presale');
    expect(sale.price).toBe(terms.price);
    expect(sale.payments).toEqual([
      {
        atMs: sale.closesAtMs,
        amount: terms.cashAtSigning - vat - deed - terms.commission,
        paid: false,
      },
      {
        atMs: Math.max(sale.closesAtMs, project.finishAtMs),
        amount: terms.cashAtDelivery,
        paid: false,
      },
    ]);
    expect(sold.units[unitId]!.status).toBe('listed');
    expectCode(() => sellUnit(sold, unitId), 'UNIT_NOT_AVAILABLE');
  });
  it('sells a finished unit on completion terms with a single payment', () => {
    const { s } = withProject();
    const project = Object.values(s.projects)[0]!;
    const done = advance(s, project.finishAtMs);
    const unitId = project.unitIds[2]!;
    const unit = done.units[unitId]!;
    const sold = sellUnit(done, unitId, 500);
    const sale = sold.units[unitId]!.sale!;
    const terms = completionSale((unitValue(done, unit, true) * 10_500n + 5_000n) / 10_000n);
    expect(sale.kind).toBe('completion');
    expect(sale.price).toBe(terms.price);
    expect(sale.payments).toHaveLength(1);
    expect(sale.closesAtMs).toBeGreaterThan(done.nowMs);
    const closed = advance(sold, sale.closesAtMs - sold.nowMs);
    expect(closed.units[unitId]!.status).toBe('sold');
    expect(closed.cash).toBe(done.cash + sale.payments[0]!.amount);
    expect(closed.inbox.at(-1)).toMatchObject({
      kind: 'unit_sold',
      refId: unitId,
      amount: sale.price,
    });
  });
  it('saturation: a second listing of the same type is cheaper and slower', () => {
    const { s } = withProject(richGame(), mix({ '1+1': 3 }));
    const [a, b] = Object.values(s.projects)[0]!.unitIds;
    const s1 = sellUnit(s, a!);
    expect(unitsOnSale(s1, s1.units[b!]!)).toBe(1);
    const s2 = sellUnit(s1, b!);
    expect(s2.units[b!]!.sale!.price).toBeLessThanOrEqual(s1.units[a!]!.sale!.price);
    expect(s2.units[b!]!.sale!.closesAtMs).toBeGreaterThanOrEqual(s1.units[a!]!.sale!.closesAtMs);
  });
  it('rejects invalid premiums and unknown units', () => {
    const { s } = withProject();
    const unitId = Object.values(s.projects)[0]!.unitIds[0]!;
    expectCode(() => sellUnit(s, unitId, -10_000), 'INVALID_INPUT');
    expectCode(() => sellUnit(s, unitId, 0.5), 'INVALID_INPUT');
    expectCode(() => sellUnit(s, 'u0'), 'NOT_FOUND');
  });
});

describe('rentUnit / collectIncome', () => {
  it('rents a finished unit and accrues rent analytically', () => {
    const { s } = withProject();
    const project = Object.values(s.projects)[0]!;
    const unitId = project.unitIds[1]!;
    expectCode(() => rentUnit(s, unitId), 'UNIT_NOT_BUILT');
    const done = advance(s, project.finishAtMs);
    const rented = rentUnit(done, unitId);
    const unit = done.units[unitId]!;
    const rent = monthlyRent(unitValue(done, unit, false), rentYieldBp(unit.type));
    const search = vacancyDays(unit.type, 0, 0);
    expect(rented.units[unitId]!.lease).toEqual({
      startMs: done.nowMs + search * DAY,
      monthlyRent: rent,
      askedRent: rent,
      premiumBp: 0,
      occupancyBp: 10_000,
      collected: 0n,
    });
    expectCode(() => rentUnit(rented, unitId), 'UNIT_NOT_AVAILABLE');
    expectCode(() => sellUnit(rented, unitId), 'UNIT_NOT_AVAILABLE');
    // Nothing accrues while a tenant is searched for.
    const waiting = advance(rented, search * DAY - 1);
    expect(accruedRent(waiting, waiting.units[unitId]!)).toBe(0n);

    const later = advance(rented, (search + 45) * DAY + 123);
    expect(accruedRent(later, later.units[unitId]!)).toBe((rent * 45n) / 30n);
    const collected = collectIncome(later);
    expect(collected.cash).toBe(later.cash + (rent * 45n) / 30n);
    expect(collected.inbox).toBe(later.inbox);
    expect(collectIncome(collected)).toBe(collected);
  });
  it('collecting often or once yields the same total', () => {
    const { s } = withProject();
    const project = Object.values(s.projects)[0]!;
    let a = advance(s, project.finishAtMs);
    for (const id of project.unitIds) a = rentUnit(a, id);
    let often = a;
    for (let i = 0; i < 97; i++) often = collectIncome(advance(often, DAY + 17));
    const once = collectIncome(advance(a, 97 * (DAY + 17)));
    expect(often.cash).toBe(once.cash);
  });
  it('accruedRent is zero for units without a lease', () => {
    const { s } = withProject();
    expect(accruedRent(s, Object.values(s.units)[0]!)).toBe(0n);
  });
});

describe('markRead', () => {
  it('marks one message read', () => {
    const s = richGame();
    const id = s.inbox[0]!.id;
    expect(markRead(s, id).inbox[0]!.read).toBe(true);
    const two = { ...s, inbox: [...s.inbox, { ...s.inbox[0]!, id: 'm999' }] };
    expect(markRead(two, 'm999').inbox.map((m) => m.read)).toEqual([false, true]);
    expectCode(() => markRead(s, 'm0'), 'NOT_FOUND');
  });
});
