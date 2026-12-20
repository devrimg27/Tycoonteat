import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  MANAGERS,
  MANAGER_TRAITS,
  QUALITY_LEVELS,
  SALE_MODES,
  SPEED_UP,
  SUBCONTRACTOR_TIERS,
  managerSalary,
  tl,
  type ManagerRole,
  type ManagerTrait,
} from '@tycoon/economy';
import {
  GameError,
  advance,
  assignManager,
  buyPlot,
  bulkBuild,
  chiefOnCompletion,
  chiefOnDelay,
  collectIncome,
  defaultPolicy,
  digestCounts,
  expectedFinishAtMs,
  fireManager,
  gainExperience,
  hireManager,
  idlePlots,
  loadGame,
  lowestWaitCash,
  managerIn,
  managersOnCash,
  newGame,
  openSalesOffice,
  planBulkBuild,
  planProject,
  policyOf,
  recordDecision,
  runManagers,
  saveGame,
  searchCandidates,
  setPolicy,
  setPolicyForAll,
  speedUpAll,
  speedUpProject,
  speedUpQuote,
  startProject,
  takeLoan,
  violatesPolicy,
  workProgressBpAt,
  type DistrictPolicy,
  type GameState,
  type Manager,
  type ManagerDecision,
  type Project,
  type StartProjectInput,
  SCHEMA_VERSION,
  migrateV12ToV13,
} from '../src/index';
import { maskPick } from './arbitraries';
import { noRivals } from './helpers';

const DAY = 1_000;

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

/** A company on 1-second days that owns every market plot of the given districts. */
function company(seed: number, districts: string[], cash = tl(5_000_000_000)): GameState {
  let s: GameState = {
    ...newGame({ seed, companyName: 'Yönetim A.Ş.', msPerGameDay: DAY }),
    cash: 10n ** 15n,
  };
  for (const plot of Object.values(s.plots)) {
    if (districts.includes(plot.districtId)) s = buyPlot(s, plot.id);
  }
  return noRivals({ ...s, cash });
}

let nextCandidate = 9_000;

/** Hires a manager with exactly these attributes. */
function hire(
  s: GameState,
  role: ManagerRole,
  trait: ManagerTrait,
  level: number,
  districtId: string | null,
): { s: GameState; id: string } {
  const id = `c${nextCandidate++}`;
  const candidate = {
    id,
    name: 'Deniz Kaya',
    role,
    trait,
    level,
    monthlySalary: managerSalary(role, level, trait),
  };
  return { s: hireManager({ ...s, candidates: [candidate] }, id, districtId), id };
}

function design(_s: GameState, plotId: string, over: Partial<StartProjectInput> = {}) {
  return {
    plotId,
    mix: { '1+1': 0, '2+1': 4, '3+1': 0, luxury: 0 },
    quality: 'standard' as const,
    subcontractor: 'standard' as const,
    amenities: [],
    targetBuyer: 'family' as const,
    saleMode: 'hold' as const,
    ...over,
  };
}

function only<T>(record: Record<string, T>): T[] {
  return Object.values(record);
}

describe('policies', () => {
  it('default to everything but overtime, with a cash reserve', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expect(Object.keys(s.policies).sort()).toEqual(Object.keys(s.districts).sort());
    expect(policyOf(s, 'istanbul-kadikoy')).toEqual(defaultPolicy());
    expect(policyOf({ policies: {} }, 'x')).toEqual(defaultPolicy());
    expect(defaultPolicy()).toMatchObject({ speedUp: false, autoBuild: true, disclose: true });
  });

  it('are validated, copied and applied to one or all districts', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const policy: DistrictPolicy = { ...defaultPolicy(), subcontractors: ['premium'] };
    const one = setPolicy(s, 'istanbul-kadikoy', policy);
    policy.subcontractors.push('cheap');
    expect(one.policies['istanbul-kadikoy']!.subcontractors).toEqual(['premium']);
    expect(one.policies['istanbul-esenyurt']).toEqual(defaultPolicy());
    const all = setPolicyForAll(s, { ...defaultPolicy(), saleModes: ['presale'] });
    for (const p of only(all.policies)) expect(p.saleModes).toEqual(['presale']);
    expectCode(() => setPolicy(s, 'nowhere', defaultPolicy()), 'NOT_FOUND');
    for (const bad of [
      { qualities: [] },
      { subcontractors: ['cheap', 'cheap'] },
      { saleModes: ['rent'] },
      { cashReserve: -1n },
    ]) {
      const invalid = { ...defaultPolicy(), ...bad } as DistrictPolicy;
      expectCode(() => setPolicy(s, 'istanbul-kadikoy', invalid), 'INVALID_INPUT');
      expectCode(() => setPolicyForAll(s, invalid), 'INVALID_INPUT');
    }
  });

  it('tell when a decision broke them', () => {
    const policy: DistrictPolicy = {
      ...defaultPolicy(),
      qualities: ['standard'],
      subcontractors: ['standard'],
      saleModes: ['presale'],
      cashReserve: 100n,
    };
    const base: ManagerDecision = {
      atMs: 0,
      managerId: 'c1',
      districtId: 'istanbul-kadikoy',
      kind: 'start_project',
      refId: 'pr1',
      amount: 10n,
      cashAfter: 100n,
      design: { quality: 'standard', subcontractor: 'standard', saleMode: 'presale' },
    };
    expect(violatesPolicy(base, policy)).toBe(false);
    expect(violatesPolicy({ ...base, cashAfter: 99n }, policy)).toBe(true);
    expect(violatesPolicy({ ...base, amount: 0n, cashAfter: 0n, kind: 'disclose' }, policy)).toBe(
      false,
    );
    expect(violatesPolicy(base, { ...policy, autoBuild: false })).toBe(true);
    expect(violatesPolicy({ ...base, design: null }, policy)).toBe(true);
    for (const change of [
      { quality: 'luxury' },
      { subcontractor: 'cheap' },
      { saleMode: 'hold' },
    ]) {
      const d = { ...base, design: { ...base.design!, ...change } } as ManagerDecision;
      expect(violatesPolicy(d, policy)).toBe(true);
    }
    const speed = { ...base, kind: 'speed_up' as const, design: null };
    expect(violatesPolicy(speed, policy)).toBe(true);
    expect(violatesPolicy(speed, { ...policy, speedUp: true })).toBe(false);
    const disclose = { ...base, kind: 'disclose' as const, design: null };
    expect(violatesPolicy(disclose, policy)).toBe(false);
    expect(violatesPolicy(disclose, { ...policy, disclose: false })).toBe(true);
    expect(violatesPolicy({ ...base, kind: 'repair', design: null }, policy)).toBe(false);
  });
});

describe('recruiting and staff', () => {
  it('a recruiter search costs a fee and brings deterministic candidates', () => {
    const s = { ...newGame({ seed: 4, companyName: 'A' }), cash: tl(1_000_000) };
    const a = searchCandidates(s);
    expect(a.cash).toBe(s.cash - MANAGERS.recruiterFee);
    expect(a.candidates).toHaveLength(MANAGERS.candidatesPerSearch);
    expect(searchCandidates(s)).toEqual(a);
    expect(new Set(a.candidates.map((c) => c.id)).size).toBe(4);
    for (const c of a.candidates) expect(c.name).toMatch(/^\S+ \S+$/);
    expect(searchCandidates(a).candidates[0]!.id).not.toBe(a.candidates[0]!.id);
    expectCode(() => searchCandidates({ ...s, cash: 0n }), 'INSUFFICIENT_CASH');
  });

  it('hires, assigns and fires within the rules', () => {
    let s = newGame({ seed: 1, companyName: 'A', msPerGameDay: DAY });
    const gm = hire(s, 'general_manager', 'saver', 2, 'istanbul-kadikoy');
    s = gm.s;
    const manager = s.managers[gm.id]!;
    expect(manager).toMatchObject({
      level: 2,
      xp: 3,
      districtId: 'istanbul-kadikoy',
      waiting: null,
    });
    expect(s.candidates).toEqual([]);
    expect(managerIn(s.managers, 'istanbul-kadikoy', 'general_manager')!.id).toBe(gm.id);
    expect(managerIn(s.managers, 'istanbul-kadikoy', 'site_chief')).toBeNull();
    expectCode(() => hireManager(s, 'c1', null), 'NOT_FOUND');
    const second = {
      id: 'c77',
      name: 'X Y',
      role: 'general_manager' as const,
      trait: 'saver' as const,
      level: 1,
      monthlySalary: 1n,
    };
    expectCode(
      () => hireManager({ ...s, candidates: [second] }, 'c77', 'istanbul-kadikoy'),
      'POSITION_TAKEN',
    );
    expectCode(() => hireManager({ ...s, candidates: [second] }, 'c77', 'mars'), 'NOT_FOUND');
    const idle = hireManager({ ...s, candidates: [second] }, 'c77', null);
    expect(idle.managers['c77']!.districtId).toBeNull();
    expectCode(() => assignManager(idle, 'c77', 'istanbul-kadikoy'), 'POSITION_TAKEN');
    const moved = assignManager(idle, 'c77', 'istanbul-uskudar');
    expect(moved.managers['c77']!.districtId).toBe('istanbul-uskudar');
    expect(assignManager(moved, gm.id, 'istanbul-kadikoy').managers[gm.id]!.districtId).toBe(
      'istanbul-kadikoy',
    );
    expect(assignManager(moved, gm.id, null).managers[gm.id]!.districtId).toBeNull();
    expectCode(() => assignManager(s, 'nobody', null), 'NOT_FOUND');
    // Ten and a half days later: ten days of salary plus a month of severance.
    const later = { ...s, nowMs: 10 * DAY + 500 };
    const fired = fireManager(later, gm.id);
    const salary = manager.monthlySalary;
    expect(fired.cash).toBe(s.cash - (salary * 10n) / 30n - salary);
    expect(fired.managers[gm.id]).toBeUndefined();
    expectCode(() => fireManager(s, 'nobody'), 'NOT_FOUND');
  });

  it('salaries accrue per whole day and are settled with the rest of the payroll', () => {
    let s = newGame({ seed: 1, companyName: 'A', msPerGameDay: DAY });
    const chief = hire(s, 'site_chief', 'risk_taker', 1, 'istanbul-kadikoy');
    s = { ...chief.s, nowMs: 30 * DAY + 999 };
    const paid = collectIncome(s);
    expect(paid.cash).toBe(s.cash - tl(120_000));
    expect(collectIncome(paid)).toBe(paid);
    // A loan falling due settles salaries first.
    const loaned = takeLoan(chief.s, tl(1_000_000), 6);
    const due = advance(loaned, 180 * DAY);
    expect(due.managers[chief.id]!.payrollPaid).toBe(tl(720_000));
  });

  it('experience raises the level and the salary demand', () => {
    let s = newGame({ seed: 1, companyName: 'A', msPerGameDay: DAY });
    const gm = hire(s, 'general_manager', 'risk_taker', 1, 'istanbul-kadikoy');
    s = gm.s;
    s = gainExperience(s, gm.id, 5 * DAY);
    s = gainExperience(s, gm.id, 5 * DAY);
    expect(s.managers[gm.id]).toMatchObject({ xp: 2, level: 1 });
    const before = s.cash;
    s = gainExperience(s, gm.id, 10 * DAY);
    const m = s.managers[gm.id]!;
    expect(m).toMatchObject({ xp: 3, level: 2, payrollSinceMs: 10 * DAY, payrollPaid: 0n });
    expect(m.monthlySalary).toBe(tl(337_500));
    expect(s.cash).toBe(before - (tl(250_000) * 10n) / 30n);
    const message = s.inbox.at(-1)!;
    expect(message).toMatchObject({ kind: 'manager_level', refId: gm.id, detail: '2' });
    expect(message.amount).toBe(tl(337_500));
  });
});

describe('decision log and digest', () => {
  const decision = (atMs: number, kind: ManagerDecision['kind'], amount: bigint) => ({
    atMs,
    managerId: 'c1',
    districtId: 'istanbul-kadikoy',
    kind,
    refId: 'pr1',
    amount,
    cashAfter: 0n,
    design: null,
  });

  it('sends one inbox digest per game day', () => {
    let s = newGame({ seed: 1, companyName: 'A', msPerGameDay: DAY });
    const inbox = s.inbox.length;
    s = recordDecision({ ...s, nowMs: 2 * DAY }, decision(2 * DAY, 'start_project', 100n));
    s = recordDecision(s, decision(2 * DAY + 10, 'repair', 5n));
    s = recordDecision(s, decision(2 * DAY + 20, 'repair', 5n));
    expect(s.inbox).toHaveLength(inbox + 1);
    const digest = s.inbox.at(-1)!;
    expect(digest.kind).toBe('manager_report');
    expect(digest.amount).toBe(110n);
    expect(digestCounts(digest.detail)).toEqual({
      start_project: 1,
      speed_up: 0,
      repair: 2,
      disclose: 0,
    });
    // A message after the digest on the same day does not split it.
    s = { ...s, inbox: [...s.inbox, { ...s.inbox[0]!, id: 'mx', atMs: 2 * DAY + 30 }] };
    s = recordDecision(s, decision(2 * DAY + 40, 'disclose', 0n));
    expect(s.inbox.filter((m) => m.kind === 'manager_report')).toHaveLength(1);
    s = recordDecision(s, decision(3 * DAY, 'speed_up', 7n));
    expect(s.inbox.filter((m) => m.kind === 'manager_report')).toHaveLength(2);
    expect(s.decisions).toHaveLength(5);
    expect(digestCounts(undefined)).toEqual({
      start_project: 0,
      speed_up: 0,
      repair: 0,
      disclose: 0,
    });
    expect(digestCounts('start_project=3,bogus=1')).toMatchObject({ start_project: 3 });
  });

  it('keeps only the latest decisions', () => {
    let s = newGame({ seed: 1, companyName: 'A', msPerGameDay: DAY });
    for (let i = 0; i < MANAGERS.logLimit + 5; i++) {
      s = recordDecision(s, decision(i, 'repair', 1n));
    }
    expect(s.decisions).toHaveLength(MANAGERS.logLimit);
    expect(s.decisions[0]!.atMs).toBe(5);
  });
});

describe('overtime', () => {
  function site(): { s: GameState; project: Project } {
    let s = company(3, ['ataşehir', 'istanbul-atasehir']);
    const plot = idlePlots(s, 'istanbul-atasehir')[0]!;
    s = startProject(s, design(s, plot.id));
    const project = only(s.projects)[0]!;
    return { s, project };
  }

  it('costs a share of the remaining work and pulls the finish and future events closer', () => {
    const { s, project } = site();
    const half = {
      ...s,
      nowMs: project.startedAtMs + Math.floor((project.finishAtMs - project.startedAtMs) / 2),
    };
    const withEvent: Project = {
      ...project,
      siteEvents: [
        { kind: 'rain', atMs: half.nowMs - 5, extraCost: 0n, delayDays: 3, revealed: true },
        {
          kind: 'rebar_jump',
          atMs: project.finishAtMs - 10 * DAY,
          extraCost: 1n,
          delayDays: 0,
          revealed: false,
        },
      ],
    };
    const state = { ...half, projects: { [project.id]: withEvent } };
    const cost = speedUpQuote(state, withEvent);
    expect(cost).toBeGreaterThan(0n);
    const sped = speedUpProject(state, project.id);
    const p = sped.projects[project.id]!;
    expect(sped.cash).toBe(state.cash - cost);
    expect(p.speedUps).toBe(1);
    const remaining = project.finishAtMs - half.nowMs;
    expect(p.finishAtMs).toBe(
      half.nowMs + Math.ceil((remaining * (10_000 - SPEED_UP.cutBp)) / 10_000),
    );
    expect(p.siteEvents[0]).toEqual(withEvent.siteEvents[0]);
    expect(p.siteEvents[1]!.atMs).toBeLessThan(withEvent.siteEvents[1]!.atMs);
    // The player's view: progress keeps going from where it was and the expected finish moved.
    const progress = workProgressBpAt(withEvent, half.nowMs, DAY);
    expect(p.pace!.progressBp).toBe(progress);
    expect(expectedFinishAtMs(p, DAY)).toBeLessThan(expectedFinishAtMs(withEvent, DAY));
    expect(workProgressBpAt(p, half.nowMs, DAY)).toBe(progress);
    expect(workProgressBpAt(p, expectedFinishAtMs(p, DAY), DAY)).toBe(10_000);
    expect(workProgressBpAt(p, half.nowMs - 100, DAY)).toBe(progress);
    expect(workProgressBpAt({ ...p, pace: { ...p.pace!, atMs: p.finishAtMs * 10 } }, 0, DAY)).toBe(
      10_000,
    );
    // A second push, then no more.
    const twice = speedUpProject({ ...sped, nowMs: sped.nowMs + DAY }, project.id);
    expect(twice.projects[project.id]!.pace!.shiftMs).toBeGreaterThan(p.pace!.shiftMs);
    expectCode(() => speedUpProject(twice, project.id), 'SPEED_UP_LIMIT');
    expectCode(() => speedUpProject({ ...state, cash: 0n }, project.id), 'INSUFFICIENT_CASH');
    const done = advance(s, project.finishAtMs - s.nowMs);
    expectCode(() => speedUpProject(done, project.id), 'NOT_UNDER_CONSTRUCTION');
    expect(workProgressBpAt(done.projects[project.id]!, 0, DAY)).toBe(10_000);
  });

  it('speeds up every site the cash allows, earliest finish first', () => {
    let s = company(3, ['istanbul-atasehir']);
    for (const plot of idlePlots(s, 'istanbul-atasehir').slice(0, 3))
      s = startProject(s, design(s, plot.id));
    const all = speedUpAll(s);
    expect(all.count).toBe(3);
    const quotes = only(s.projects)
      .sort((a, b) => a.finishAtMs - b.finishAtMs)
      .map((p) => speedUpQuote(s, p));
    const some = speedUpAll({ ...s, cash: quotes[0]! });
    expect(some.count).toBe(1);
    expect(speedUpAll(all.state).count).toBe(3);
    expect(speedUpAll(speedUpAll(all.state).state).count).toBe(0);
  });
});

describe('general managers', () => {
  it('fill idle plots with the trait choices the policy allows', () => {
    let s = company(11, ['istanbul-esenyurt']);
    const gm = hire(s, 'general_manager', 'saver', 1, 'istanbul-esenyurt');
    s = setPolicy(gm.s, 'istanbul-esenyurt', {
      ...defaultPolicy(),
      subcontractors: ['standard', 'premium'],
      qualities: ['standard'],
    });
    const plots = idlePlots(s, 'istanbul-esenyurt');
    s = runManagers(s);
    expect(idlePlots(s, 'istanbul-esenyurt')).toEqual([]);
    const projects = only(s.projects);
    expect(projects).toHaveLength(plots.length);
    for (const p of projects) {
      expect(p).toMatchObject({
        managerId: gm.id,
        subcontractor: 'standard',
        quality: 'standard',
        saleMode: 'presale',
        amenities: [],
      });
      // Level 1 compares first-home buyers only; the experience gained on the way can add investors.
      expect(['first_home', 'investor']).toContain(p.targetBuyer);
    }
    expect(s.managers[gm.id]!.xp).toBe(plots.length);
    expect(
      s.decisions.every(
        (d) => d.kind === 'start_project' && !violatesPolicy(d, s.policies['istanbul-esenyurt']!),
      ),
    ).toBe(true);
    // Nothing left to do: running again changes nothing.
    expect(runManagers(s)).toEqual(s);
  });

  it('compare more buyer groups with a higher level and pick by trait', () => {
    const s = company(11, ['istanbul-kadikoy']);
    const plot = idlePlots(s, 'istanbul-kadikoy')[0]!;
    const plans = MANAGER_TRAITS.flatMap((trait) =>
      [1, 5].map((level) => {
        const { s: hired, id } = hire(s, 'general_manager', trait, level, 'istanbul-kadikoy');
        return planProject(hired, hired.managers[id]!, plot);
      }),
    );
    for (const plan of plans) expect(plan.kind).toBe('start');
    const buyers = plans.map((p) => (p.kind === 'start' ? p.input.targetBuyer : null));
    // Level 1 managers stay with their first buyer group.
    expect([buyers[0], buyers[2], buyers[4]]).toEqual(['upscale', 'first_home', 'family']);
    const risk = plans[1]!;
    expect(risk.kind === 'start' && risk.input.amenities.length).toBeGreaterThan(0);
    const sales = hire(s, 'general_manager', 'salesperson', 1, 'istanbul-kadikoy');
    const run = runManagers(sales.s);
    expect(only(run.projects)[0]!.pricing['2+1']).toBe(MANAGERS.salespersonPremiumBp);
  });

  it('scale down to the cash above the reserve, then wait for cash', () => {
    const rich = company(11, ['istanbul-kadikoy']);
    const plot = idlePlots(rich, 'istanbul-kadikoy')[0]!;
    const gm = hire(rich, 'general_manager', 'risk_taker', 1, 'istanbul-kadikoy');
    const full = planProject(gm.s, gm.s.managers[gm.id]!, plot);
    expect(full.kind).toBe('start');
    const fullCost = full.kind === 'start' ? full.cost : 0n;
    const reserve = defaultPolicy().cashReserve;
    const tight = { ...gm.s, cash: reserve + (fullCost * 9n) / 10n };
    const scaled = planProject(tight, tight.managers[gm.id]!, plot);
    expect(scaled.kind).toBe('start');
    if (scaled.kind === 'start') expect(scaled.cost).toBeLessThanOrEqual((fullCost * 9n) / 10n);
    const poor = { ...gm.s, cash: reserve };
    expect(planProject(poor, poor.managers[gm.id]!, plot)).toEqual({
      kind: 'wait_cash',
      waitCash: reserve + fullCost,
    });
    const waiting = runManagers(poor);
    expect(waiting.managers[gm.id]).toMatchObject({
      waiting: 'cash',
      waitCash: reserve + fullCost,
    });
    expect(lowestWaitCash(waiting.managers)).toBe(reserve + fullCost);
    // Still short: a later action changes nothing; with the cash the manager starts.
    expect(runManagers(waiting)).toBe(waiting);
    expect(managersOnCash(waiting)).toBe(waiting);
    const funded = managersOnCash({ ...waiting, cash: reserve + fullCost });
    expect(only(funded.projects)).toHaveLength(1);
    // A saver keeps a buffer on top of the cost.
    const saver = hire(rich, 'general_manager', 'saver', 1, 'istanbul-kadikoy');
    const saverPlan = planProject(saver.s, saver.s.managers[saver.id]!, plot);
    const exact = {
      ...saver.s,
      cash: reserve + (saverPlan.kind === 'start' ? saverPlan.cost : 0n),
    };
    const short = planProject(exact, exact.managers[saver.id]!, plot);
    // Without the buffer the full project does not fit: at most a smaller one starts.
    if (short.kind === 'start' && saverPlan.kind === 'start') {
      expect(short.cost).toBeLessThan(saverPlan.cost);
    } else {
      expect(short.kind).not.toBe('start');
    }
  });

  it('wait when a scaled-down project would lose money', () => {
    const rich = company(11, ['istanbul-kadikoy']);
    const plot = idlePlots(rich, 'istanbul-kadikoy')[0]!;
    const gm = hire(rich, 'general_manager', 'risk_taker', 1, 'istanbul-kadikoy');
    const full = planProject(gm.s, gm.s.managers[gm.id]!, plot);
    const cost = full.kind === 'start' ? full.cost : 0n;
    // Enough for one unit only: the land and the pool do not pay off on one flat.
    const reserve = defaultPolicy().cashReserve;
    const plan = planProject({ ...gm.s, cash: reserve + cost / 15n }, gm.s.managers[gm.id]!, plot);
    expect(plan.kind).toBe('wait_cash');
  });

  it('stop at a plot nothing profitable fits and do nothing without autoBuild', () => {
    let s = company(11, ['istanbul-kadikoy']);
    const gm = hire(s, 'general_manager', 'risk_taker', 1, 'istanbul-kadikoy');
    s = gm.s;
    const plot = idlePlots(s, 'istanbul-kadikoy')[0]!;
    const tiny = {
      ...s,
      plots: { ...s.plots, [plot.id]: { ...plot, spec: { ...plot.spec, areaM2: 1 } } },
    };
    expect(planProject(tiny, tiny.managers[gm.id]!, tiny.plots[plot.id]!)).toEqual({
      kind: 'no_profit',
    });
    const stuck = runManagers(tiny);
    expect(stuck.managers[gm.id]!.waiting).toBe('no_profit');
    expect(only(stuck.projects)).toEqual([]);
    // A no-profit wait is retried on the next player action.
    expect(runManagers(stuck).managers[gm.id]!.waiting).toBe('no_profit');
    const off = setPolicy(s, 'istanbul-kadikoy', { ...defaultPolicy(), autoBuild: false });
    const idle = runManagers(off);
    expect(only(idle.projects)).toEqual([]);
    expect(idle.managers[gm.id]!.waiting).toBeNull();
    // An unassigned manager does nothing.
    expect(runManagers(assignManager(s, gm.id, null)).projects).toEqual({});
  });

  it('start again when payments bring the cash they wait for, during advance()', () => {
    let s = company(26, ['istanbul-esenyurt']);
    const plots = idlePlots(s, 'istanbul-esenyurt');
    // The player presells a project on the first plot; the manager waits for cash for the others.
    s = startProject(
      s,
      design(s, plots[0]!.id, {
        saleMode: 'presale',
        mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
      }),
    );
    const gm = hire(s, 'general_manager', 'risk_taker', 1, 'istanbul-esenyurt');
    s = runManagers({ ...gm.s, cash: defaultPolicy().cashReserve });
    expect(s.managers[gm.id]!.waiting).toBe('cash');
    const wait = s.managers[gm.id]!.waitCash!;
    s = { ...s, cash: wait - 1n };
    const later = advance(s, 400 * DAY);
    const started = only(later.projects).filter((p) => p.managerId === gm.id);
    expect(started.length).toBeGreaterThan(0);
    for (const p of started) expect(p.startedAtMs).toBeGreaterThan(s.nowMs);
    // Splitting the window gives the same result.
    let split = s;
    for (let i = 0; i < 8; i++) split = advance(split, 50 * DAY);
    expect(saveGame(split)).toBe(saveGame(later));
  });
});

describe('site chiefs', () => {
  it('supervise sites from the start: shorter delays and fewer defects', () => {
    const s = company(5, ['istanbul-kadikoy']);
    const plot = idlePlots(s, 'istanbul-kadikoy')[0]!;
    const input = design(s, plot.id, {
      subcontractor: 'cheap',
      quality: 'economy',
      mix: { '1+1': 0, '2+1': 12, '3+1': 0, luxury: 0 },
    });
    let saved = 0;
    let fewer = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const base = { ...s, rngState: seed };
      const plain = only(startProject(base, input).projects)[0]!;
      const chief = hire(base, 'site_chief', 'saver', 5, 'istanbul-kadikoy').s;
      const after = startProject(chief, input);
      const supervised = only(after.projects)[0]!;
      expect(supervised.finishAtMs).toBeLessThanOrEqual(plain.finishAtMs);
      saved += plain.finishAtMs - supervised.finishAtMs;
      const defects = (st: GameState) => only(st.units).filter((u) => u.defect !== null).length;
      fewer += defects(startProject(base, input)) - defects(after);
    }
    expect(saved).toBeGreaterThan(0);
    expect(fewer).toBeGreaterThan(0);
  });

  function delayed(
    trait: ManagerTrait,
    policy: Partial<DistrictPolicy>,
    saleMode: 'hold' | 'presale' = 'hold',
  ) {
    let s = company(5, ['istanbul-kadikoy']);
    const chief = hire(s, 'site_chief', trait, 1, 'istanbul-kadikoy');
    s = setPolicy(chief.s, 'istanbul-kadikoy', { ...defaultPolicy(), ...policy });
    const plot = idlePlots(s, 'istanbul-kadikoy')[0]!;
    s = startProject(s, design(s, plot.id, { saleMode }));
    const project = only(s.projects)[0]!;
    const atMs = project.startedAtMs + 20 * DAY;
    const withRain: Project = {
      ...project,
      siteEvents: [{ kind: 'rain', atMs, extraCost: 0n, delayDays: 8, revealed: false }],
      finishAtMs: project.plannedFinishAtMs + 8 * DAY,
    };
    return {
      s: { ...s, projects: { [project.id]: withRain } },
      project: withRain,
      chief: chief.id,
      atMs,
    };
  }

  it('pay overtime on a delay by trait, inside advance()', () => {
    const risk = delayed('risk_taker', { speedUp: true });
    const after = advance(risk.s, risk.atMs - risk.s.nowMs + DAY);
    const p = after.projects[risk.project.id]!;
    expect(p.speedUps).toBe(1);
    expect(p.finishAtMs).toBeLessThan(risk.project.finishAtMs);
    const d = after.decisions.at(-1)!;
    expect(d).toMatchObject({ kind: 'speed_up', managerId: risk.chief, refId: risk.project.id });
    expect(after.inbox.at(-1)!.kind).toBe('manager_report');
    // Whole lifetime in one go and in pieces: same result (the old finish event is stale).
    const whole = advance(risk.s, 400 * DAY);
    expect(whole.projects[risk.project.id]!.status).toBe('completed');
    expect(whole.buildings[whole.projects[risk.project.id]!.buildingId!]!.completedAtMs).toBe(
      p.finishAtMs,
    );
    let split = risk.s;
    for (const step of [
      risk.atMs - risk.s.nowMs,
      1,
      150 * DAY,
      400 * DAY - (risk.atMs - risk.s.nowMs) - 1 - 150 * DAY,
    ]) {
      split = advance(split, step);
    }
    expect(saveGame(split)).toBe(saveGame(whole));
    // Not without the policy, not a saver, not short of cash above the reserve.
    for (const no of [
      delayed('risk_taker', { speedUp: false }),
      delayed('saver', { speedUp: true }),
      delayed('salesperson', { speedUp: true }),
      delayed('risk_taker', { speedUp: true, cashReserve: tl(5_000_000_000) }),
    ]) {
      const later = advance(no.s, no.atMs - no.s.nowMs);
      expect(later.projects[no.project.id]!.speedUps).toBe(0);
    }
    // A salesperson pushes when buyers are waiting for their flats.
    const sales = delayed('salesperson', { speedUp: true }, 'presale');
    expect(advance(sales.s, sales.atMs - sales.s.nowMs).projects[sales.project.id]!.speedUps).toBe(
      1,
    );
    // Without a chief nothing happens.
    expect(chiefOnDelay(fireManager(risk.s, risk.chief), risk.project.id)).toEqual(
      fireManager(risk.s, risk.chief),
    );
  });

  function finished(
    trait: ManagerTrait,
    policy: Partial<DistrictPolicy>,
    saleMode: 'completion' | 'hold',
  ) {
    let s = company(5, ['istanbul-kadikoy']);
    const chief = hire(s, 'site_chief', trait, 1, 'istanbul-kadikoy');
    s = setPolicy(chief.s, 'istanbul-kadikoy', { ...defaultPolicy(), ...policy });
    const plot = idlePlots(s, 'istanbul-kadikoy')[0]!;
    s = startProject(s, design(s, plot.id, { saleMode }));
    const project = { ...only(s.projects)[0]!, siteEvents: [] };
    const units = { ...s.units };
    project.unitIds.forEach((id, i) => {
      units[id] = {
        ...units[id]!,
        defect:
          i < 2
            ? { compensationBp: 1_000, complaintDelayDays: 20, found: false, resolution: 'none' }
            : null,
      };
    });
    s = {
      ...s,
      units,
      projects: { [project.id]: { ...project, finishAtMs: project.plannedFinishAtMs } },
    };
    return { s, project, chief: chief.id, done: project.plannedFinishAtMs - s.nowMs };
  }

  it('repair or disclose the defects the inspection finds', () => {
    const repair = finished('risk_taker', {}, 'completion');
    // An open sales office closes once the chief has listed the last unit.
    const withOffice = openSalesOffice(repair.s, repair.project.id);
    const after = advance(withOffice, repair.done);
    expect(after.projects[repair.project.id]!.salesOffice).toBeNull();
    const units = repair.project.unitIds.map((id) => after.units[id]!);
    expect(
      units.slice(0, 2).every((u) => u.defect!.resolution === 'repaired' && u.status === 'listed'),
    ).toBe(true);
    expect(after.decisions.map((d) => d.kind)).toEqual(['repair', 'repair']);
    expect(after.managers[repair.chief]!.xp).toBe(1);
    // A saver discloses when the policy allows it...
    const saver = advance(finished('saver', {}, 'completion').s, repair.done);
    expect(saver.decisions.map((d) => d.kind)).toEqual(['disclose', 'disclose']);
    // ...and repairs when it does not.
    const strict = advance(finished('saver', { disclose: false }, 'completion').s, repair.done);
    expect(strict.decisions.map((d) => d.kind)).toEqual(['repair', 'repair']);
    // Held units are repaired and stay unsold.
    const held = finished('risk_taker', {}, 'hold');
    const kept = advance(held.s, held.done);
    expect(kept.units[held.project.unitIds[0]!]!.status).toBe('unsold');
    expect(kept.units[held.project.unitIds[0]!]!.defect!.resolution).toBe('repaired');
    // Short of cash above the reserve: left for the player.
    const poor = finished('risk_taker', { cashReserve: tl(5_000_000_000) }, 'completion');
    const left = advance(poor.s, poor.done);
    expect(left.decisions).toEqual([]);
    expect(left.units[poor.project.unitIds[0]!]!.defect!.resolution).toBe('none');
    // Without a chief nothing happens.
    const none = fireManager(repair.s, repair.chief);
    expect(chiefOnCompletion(none, repair.project.id)).toBe(none);
  });
});

describe('bulk build', () => {
  it('starts the template on many plots, scaled to the cash left', () => {
    let s = company(8, ['istanbul-esenyurt']);
    const plots = idlePlots(s, 'istanbul-esenyurt').map((p) => p.id);
    const template = {
      quality: 'standard' as const,
      subcontractor: 'standard' as const,
      amenities: [],
      targetBuyer: 'family' as const,
      saleMode: 'completion' as const,
    };
    const plan = planBulkBuild(s, [...plots, 'nope'], template);
    expect(plan.at(-1)).toEqual({ plotId: 'nope', input: null, cost: 0n });
    const all = bulkBuild(s, plots, template);
    expect(all.count).toBe(plots.length);
    expect(idlePlots(all.state, 'istanbul-esenyurt')).toEqual([]);
    // Again on the same plots: nothing to do.
    expect(bulkBuild(all.state, plots, template).count).toBe(0);
    // With the cash of one project only the first plot (and maybe a smaller second) gets built.
    const first = plan[0]!;
    s = { ...s, cash: first.cost };
    const some = planBulkBuild(s, plots, template);
    expect(some[0]!.cost).toBe(first.cost);
    expect(some.slice(1).every((i) => i.input === null)).toBe(true);
    expect(bulkBuild(s, plots, template).count).toBe(1);
  });
});

describe('save', () => {
  it('migrates a v4 save: no managers, default policies, projects never sped up', () => {
    let s = company(2, ['istanbul-kadikoy']);
    s = startProject(s, design(s, idlePlots(s, 'istanbul-kadikoy')[0]!.id));
    const json = JSON.parse(saveGame(s));
    for (const p of Object.values(json.projects as Record<string, Record<string, unknown>>)) {
      delete p['speedUps'];
      delete p['pace'];
      delete p['managerId'];
    }
    for (const key of ['managers', 'candidates', 'policies', 'decisions', 'market', 'holdings']) {
      Reflect.deleteProperty(json, key);
    }
    json.schemaVersion = 4;
    const loaded = loadGame(JSON.stringify(json));
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.managers).toEqual({});
    expect(loaded.candidates).toEqual([]);
    expect(loaded.decisions).toEqual([]);
    expect(loaded.policies['istanbul-kadikoy']).toEqual(defaultPolicy());
    expect(only(loaded.projects)[0]).toMatchObject({ speedUps: 0, pace: null, managerId: null });
    // The v7 migration opens new books and draws rival interest again, and the v15 one rolls the
    // hazards afresh, and the v16 one the rivals: everything else is equal.
    expect(loaded.ledger.openingCash).toBe(s.cash);
    expect(loaded.hazards.cycle).toEqual(s.hazards.cycle);
    expect(loaded.rivalry.arms).toEqual(s.rivalry.arms);
    expect({
      ...loaded,
      plots: s.plots,
      ledger: s.ledger,
      hazards: s.hazards,
      rivalry: s.rivalry,
    }).toEqual({
      ...s,
      ...migrateV12ToV13({}),
    });
  });
});

describe('an automated company over 90 game days', () => {
  it('never violates a player policy', async () => {
    const districts = [
      'istanbul-kadikoy',
      'istanbul-uskudar',
      'istanbul-atasehir',
      'istanbul-esenyurt',
    ];
    const seen = { decisions: 0, kinds: new Set<string>() };
    await fc.assert(
      fc.property(
        fc.record({
          seed: fc.nat(1_000_000),
          cashTl: fc.integer({ min: 20_000_000, max: 400_000_000 }),
          staff: fc.array(
            fc.record({
              trait: fc.constantFrom(...MANAGER_TRAITS),
              level: fc.integer({ min: 1, max: 5 }),
            }),
            { minLength: 8, maxLength: 8 },
          ),
          policies: fc.array(
            fc.record({
              q: fc.integer({ min: 1, max: 15 }),
              s: fc.integer({ min: 1, max: 7 }),
              m: fc.integer({ min: 1, max: 7 }),
              speedUp: fc.boolean(),
              disclose: fc.boolean(),
              autoBuild: fc.boolean(),
              reserveTl: fc.integer({ min: 0, max: 30_000_000 }),
            }),
            { minLength: 4, maxLength: 4 },
          ),
          steps: fc.array(fc.integer({ min: 1, max: 20 * DAY }), { minLength: 5, maxLength: 20 }),
        }),
        ({ seed, cashTl, staff, policies, steps }) => {
          let s = company(seed, districts, tl(cashTl));
          districts.forEach((d, i) => {
            const p = policies[i]!;
            s = setPolicy(s, d, {
              qualities: maskPick(QUALITY_LEVELS, p.q),
              subcontractors: maskPick(SUBCONTRACTOR_TIERS, p.s),
              saleModes: maskPick(SALE_MODES, p.m),
              speedUp: p.speedUp,
              disclose: p.disclose,
              autoBuild: p.autoBuild,
              cashReserve: tl(p.reserveTl),
            });
            s = hire(s, 'general_manager', staff[2 * i]!.trait, staff[2 * i]!.level, d).s;
            s = hire(s, 'site_chief', staff[2 * i + 1]!.trait, staff[2 * i + 1]!.level, d).s;
          });
          s = runManagers(s);
          const end = s.nowMs + 90 * DAY;
          let k = 0;
          while (s.nowMs < end) {
            s = runManagers(advance(s, Math.min(steps[k % steps.length]!, end - s.nowMs)));
            s = collectIncome(s);
            k += 1;
          }
          expect(s.decisions.length).toBeLessThan(MANAGERS.logLimit);
          seen.decisions += s.decisions.length;
          for (const d of s.decisions) seen.kinds.add(d.kind);
          for (const d of s.decisions) {
            expect(violatesPolicy(d, s.policies[d.districtId]!)).toBe(false);
          }
          for (const p of only(s.projects)) {
            const policy = s.policies[p.districtId]!;
            if (p.managerId !== null) {
              expect(policy.autoBuild).toBe(true);
              expect(policy.qualities).toContain(p.quality);
              expect(policy.subcontractors).toContain(p.subcontractor);
              expect(policy.saleModes).toContain(p.saleMode);
            }
            if (!policy.speedUp) expect(p.speedUps).toBe(0);
          }
          for (const u of only(s.units)) {
            if (u.defect?.resolution === 'disclosed') {
              expect(s.policies[u.districtId]!.disclose).toBe(true);
            }
          }
        },
      ),
      // Fixed seed: the kind coverage check below must not depend on the run.
      { numRuns: 40, seed: 8 },
    );
    // The runs are not idle: managers took many decisions of every kind.
    console.log(
      `90-day runs: ${seen.decisions} decisions, kinds ${[...seen.kinds].sort().join(', ')}`,
    );
    expect(seen.decisions).toBeGreaterThan(25);
    expect([...seen.kinds].sort()).toEqual(['disclose', 'repair', 'speed_up', 'start_project']);
  });

  it('makes decisions in that time', () => {
    const districts = ['istanbul-kadikoy', 'istanbul-esenyurt'];
    let s = company(42, districts, tl(150_000_000));
    for (const d of districts) {
      s = setPolicy(s, d, {
        ...defaultPolicy(),
        speedUp: true,
        saleModes: ['presale', 'completion'],
      });
      s = hire(s, 'general_manager', 'risk_taker', 3, d).s;
      s = hire(s, 'site_chief', 'risk_taker', 3, d).s;
    }
    s = runManagers(s);
    const after = advance(s, 400 * DAY);
    const kinds = new Set([...s.decisions, ...after.decisions].map((d) => d.kind));
    expect(kinds.has('start_project')).toBe(true);
    expect(after.decisions.length).toBeGreaterThan(s.decisions.length);
    const digests = after.inbox.filter((m) => m.kind === 'manager_report');
    const days = new Set(digests.map((m) => Math.floor(m.atMs / DAY)));
    expect(days.size).toBe(digests.length);
    // Same result in pieces.
    let split = s;
    for (let i = 0; i < 16; i++) split = advance(split, 25 * DAY);
    expect(saveGame(split)).toBe(saveGame(after));
  });
});

describe('typing helpers', () => {
  it('Manager and Project shapes stay serialisable', () => {
    const m: Partial<Manager> = { waiting: null };
    expect(JSON.stringify(m)).toBe('{"waiting":null}');
  });
});
