import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  GameError,
  acceptFloorForLand,
  advance,
  applyIntent,
  askBuyer,
  assignManager,
  bulkBuild,
  buyPlot,
  checkMilestones,
  closeSalesOffice,
  collectIncome,
  commissionSurvey,
  defaultPolicy,
  dismissMilestone,
  encodeIntent,
  endBuyerTalk,
  fireManager,
  hireManager,
  makeOffer,
  markAllRead,
  markRead,
  openSalesOffice,
  parseIntent,
  passTime,
  repairDefect,
  repayLoan,
  rentUnit,
  requestFloorForLand,
  runManagers,
  searchCandidates,
  sellUnit,
  setAgents,
  setPolicy,
  setPolicyForAll,
  setPricing,
  speedUpAll,
  speedUpProject,
  startBuyerTalk,
  startProject,
  takeLoan,
  walkAway,
  type GameState,
  type Intent,
  type StartProjectInput,
} from '../src/index';
import { stateArb } from './arbitraries';
import { DAY, bigPlot, calm, plotIn, richGame } from './helpers';

/** The intent after a trip over the wire: encoded, parsed as JSON, checked. */
function wire(intent: Intent): Intent {
  return parseIntent(JSON.parse(encodeIntent(intent)));
}

function outcome(fn: () => GameState): GameState | string {
  try {
    return fn();
  } catch (e) {
    if (e instanceof GameError) return e.code;
    throw e;
  }
}

/**
 * Applies `intent` (after a wire round trip) and checks it equals the reducer called directly,
 * followed by the managers and the milestone check. Returns the new state, or the old one when the
 * game refused the action.
 */
function same(state: GameState, intent: Intent, direct: (s: GameState) => GameState): GameState {
  const parsed = wire(intent);
  expect(parsed).toEqual(intent);
  const viaIntent = outcome(() => applyIntent(state, parsed));
  const viaReducer = outcome(() => checkMilestones(runManagers(direct(state))));
  expect(viaIntent).toEqual(viaReducer);
  return typeof viaIntent === 'string' ? state : viaIntent;
}

const mix = { '1+1': 4, '2+1': 4, '3+1': 0, luxury: 0 };

describe('applyIntent', () => {
  it('equals the reducers for every intent type', () => {
    let s = richGame(3);
    const plot = bigPlot(s);
    const market = plotIn(s, 'istanbul-kadikoy');
    const other = plotIn(s, 'istanbul-uskudar');
    s = same(s, { type: 'commissionSurvey', plotId: market.id, kind: 'cheap' }, (x) =>
      commissionSurvey(x, market.id, 'cheap'),
    );
    s = same(s, { type: 'makeOffer', plotId: other.id, offer: 1n }, (x) =>
      makeOffer(x, other.id, 1n),
    );
    s = same(s, { type: 'requestFloorForLand', plotId: other.id }, (x) =>
      requestFloorForLand(x, other.id),
    );
    s = same(s, { type: 'acceptFloorForLand', plotId: other.id }, (x) =>
      acceptFloorForLand(x, other.id),
    );
    s = same(s, { type: 'walkAway', plotId: market.id }, (x) => walkAway(x, market.id));
    s = same(s, { type: 'buyPlot', plotId: plot.id }, (x) => buyPlot(x, plot.id));
    const input: StartProjectInput = {
      plotId: plot.id,
      mix,
      quality: 'standard',
      subcontractor: 'standard',
      amenities: ['parking'],
      targetBuyer: 'family',
      saleMode: 'hold',
    };
    s = calm(same(s, { type: 'startProject', input }, (x) => startProject(x, input)));
    const project = Object.values(s.projects)[0]!;
    s = same(s, { type: 'speedUpProject', projectId: project.id }, (x) =>
      speedUpProject(x, project.id),
    );
    s = same(s, { type: 'speedUpAll' }, (x) => speedUpAll(x).state);
    const template = {
      quality: 'economy' as const,
      subcontractor: 'cheap' as const,
      amenities: [],
      targetBuyer: 'first_home' as const,
      saleMode: 'presale' as const,
    };
    s = same(s, { type: 'buyPlot', plotId: market.id }, (x) => buyPlot(x, market.id));
    s = same(
      s,
      { type: 'bulkBuild', plotIds: [market.id], template },
      (x) => bulkBuild(x, [market.id], template).state,
    );
    s = same(
      s,
      { type: 'setPricing', projectId: project.id, unitType: '2+1', premiumBp: 500 },
      (x) => setPricing(x, project.id, '2+1', 500),
    );
    s = same(s, { type: 'openSalesOffice', projectId: project.id }, (x) =>
      openSalesOffice(x, project.id),
    );
    s = same(s, { type: 'setAgents', projectId: project.id, agents: 2 }, (x) =>
      setAgents(x, project.id, 2),
    );
    s = passTime(s, s.projects[project.id]!.finishAtMs - s.nowMs + 30 * DAY);
    const [u1, u2, u3, u4] = project.unitIds as [string, string, string, string];
    s = same(s, { type: 'startBuyerTalk', projectId: project.id, unitId: u1 }, (x) =>
      startBuyerTalk(x, project.id, u1),
    );
    s = same(s, { type: 'askBuyer', projectId: project.id, ask: 10n ** 12n }, (x) =>
      askBuyer(x, project.id, 10n ** 12n),
    );
    s = same(s, { type: 'endBuyerTalk', projectId: project.id }, (x) =>
      endBuyerTalk(x, project.id),
    );
    s = same(s, { type: 'closeSalesOffice', projectId: project.id }, (x) =>
      closeSalesOffice(x, project.id),
    );
    s = same(s, { type: 'sellUnits', unitIds: [u2, u3], disclose: true }, (x) =>
      sellUnit(sellUnit(x, u2, undefined, true), u3, undefined, true),
    );
    s = same(s, { type: 'rentUnits', unitIds: [u4], premiumBp: 0 }, (x) => rentUnit(x, u4));
    s = same(s, { type: 'repairDefect', unitId: u1 }, (x) => repairDefect(x, u1));
    s = same(s, { type: 'takeLoan', principal: 100_000_000n, termMonths: 12 }, (x) =>
      takeLoan(x, 100_000_000n, 12),
    );
    const loan = s.loans[0]!;
    s = same(s, { type: 'repayLoan', loanId: loan.id }, (x) => repayLoan(x, loan.id));
    const message = s.inbox[0]!;
    s = same(s, { type: 'markRead', messageId: message.id }, (x) => markRead(x, message.id));
    s = same(s, { type: 'markAllRead' }, markAllRead);
    s = same(s, { type: 'dismissMilestone', kind: 'first_project' }, (x) =>
      dismissMilestone(x, 'first_project'),
    );
    s = same(s, { type: 'searchCandidates' }, searchCandidates);
    const candidate = s.candidates[0]!;
    s = same(s, { type: 'hireManager', candidateId: candidate.id, districtId: null }, (x) =>
      hireManager(x, candidate.id, null),
    );
    const manager = Object.values(s.managers)[0]!;
    s = same(
      s,
      { type: 'assignManager', managerId: manager.id, districtId: 'istanbul-esenyurt' },
      (x) => assignManager(x, manager.id, 'istanbul-esenyurt'),
    );
    const policy = { ...defaultPolicy(), speedUp: true, cashReserve: 5n };
    s = same(s, { type: 'setPolicy', districtId: 'istanbul-kadikoy', policy }, (x) =>
      setPolicy(x, 'istanbul-kadikoy', policy),
    );
    s = same(s, { type: 'setPolicyForAll', policy }, (x) => setPolicyForAll(x, policy));
    s = same(s, { type: 'fireManager', managerId: manager.id }, (x) => fireManager(x, manager.id));
    expect(Object.keys(s.managers)).toEqual([]);
    expect(s.loans).toEqual([]);
    expect(s.inbox.every((m) => m.read)).toBe(true);
  });

  it('refuses what the game refuses, with the same error', () => {
    const s = richGame(1);
    expect(() => applyIntent(s, { type: 'repairDefect', unitId: 'u999' })).toThrow(GameError);
    expect(() => applyIntent(s, { type: 'markRead', messageId: 'm999' })).toThrow(GameError);
  });
});

describe('passTime', () => {
  it('in two steps equals one step, so a server checkpoint never changes the game', async () => {
    // The one exception is when the first million was noticed: net worth is checked at the end of
    // each step, so a checkpoint can notice it earlier. The server stores a state as soon as it
    // shows a new milestone, so a milestone a player has seen never moves or disappears.
    const unstamped = (s: GameState): GameState => ({
      ...s,
      milestones: { ...s.milestones, first_million: null },
    });
    await fc.assert(
      fc.property(stateArb, fc.nat(40 * DAY), fc.nat(40 * DAY), (s, a, b) => {
        expect(unstamped(passTime(passTime(s, a), b))).toEqual(unstamped(passTime(s, a + b)));
      }),
      { numRuns: 60 },
    );
  });

  it('advances, settles income and checks milestones', () => {
    const s = richGame(2);
    expect(passTime(s, 3 * DAY)).toEqual(checkMilestones(collectIncome(advance(s, 3 * DAY))));
  });
});

describe('markAllRead', () => {
  it('marks every message read and keeps read ones', () => {
    const s = richGame(2);
    const one = markRead(s, s.inbox[0]!.id);
    expect(markAllRead(one).inbox.every((m) => m.read)).toBe(true);
    expect(markAllRead(one).inbox[0]).toBe(one.inbox[0]);
  });
});

describe('parseIntent', () => {
  const policy = {
    qualities: ['standard'],
    subcontractors: ['standard'],
    saleModes: ['presale'],
    autoBuild: true,
    speedUp: false,
    disclose: false,
    cashReserve: '100',
  };
  const bad: [string, unknown][] = [
    ['not an object', 'buyPlot'],
    ['null', null],
    ['an array', []],
    ['unknown type', { type: 'setCash', cash: '1' }],
    ['no type', { plotId: 'p1' }],
    ['extra field', { type: 'buyPlot', plotId: 'p1', cash: '999999999' }],
    ['missing field', { type: 'buyPlot' }],
    ['empty id', { type: 'buyPlot', plotId: '' }],
    ['id with odd characters', { type: 'buyPlot', plotId: 'p1; drop' }],
    ['long id', { type: 'buyPlot', plotId: 'p'.repeat(65) }],
    ['number id', { type: 'buyPlot', plotId: 7 }],
    ['float money', { type: 'makeOffer', plotId: 'p1', offer: 1.5 }],
    ['number money', { type: 'makeOffer', plotId: 'p1', offer: 100 }],
    ['negative money', { type: 'makeOffer', plotId: 'p1', offer: '-100' }],
    ['huge money', { type: 'askBuyer', projectId: 'r1', ask: '9'.repeat(31) }],
    ['bad survey kind', { type: 'commissionSurvey', plotId: 'p1', kind: 'free' }],
    ['float int', { type: 'setAgents', projectId: 'r1', agents: 1.5 }],
    ['int too big', { type: 'setAgents', projectId: 'r1', agents: 1_001 }],
    ['int too small', { type: 'takeLoan', principal: '100', termMonths: 0 }],
    ['bad unit type', { type: 'setPricing', projectId: 'r1', unitType: '5+1', premiumBp: 0 }],
    ['bool as string', { type: 'sellUnits', unitIds: ['u1'], disclose: 'yes' }],
    ['empty id list', { type: 'rentUnits', unitIds: [], premiumBp: 0 }],
    ['id list not an array', { type: 'rentUnits', unitIds: 'u1', premiumBp: 0 }],
    ['duplicate ids', { type: 'rentUnits', unitIds: ['u1', 'u1'], premiumBp: 0 }],
    [
      'too many ids',
      {
        type: 'rentUnits',
        unitIds: Array.from({ length: 5_001 }, (_, i) => `u${i}`),
        premiumBp: 0,
      },
    ],
    ['bad milestone', { type: 'dismissMilestone', kind: 'first_billion' }],
    ['bad district id', { type: 'hireManager', candidateId: 'c1', districtId: 5 }],
    ['policy not an object', { type: 'setPolicyForAll', policy: 'all' }],
    [
      'policy list not a list',
      { type: 'setPolicyForAll', policy: { ...policy, qualities: 'standard' } },
    ],
    [
      'policy list too long',
      {
        type: 'setPolicyForAll',
        policy: { ...policy, saleModes: ['presale', 'hold', 'completion', 'hold'] },
      },
    ],
    [
      'policy duplicates',
      { type: 'setPolicyForAll', policy: { ...policy, saleModes: ['hold', 'hold'] } },
    ],
    ['policy extra field', { type: 'setPolicyForAll', policy: { ...policy, cash: '1' } }],
    [
      'mix extra type',
      {
        type: 'startProject',
        input: {
          plotId: 'p1',
          mix: { ...mix, villa: 1 },
          quality: 'standard',
          subcontractor: 'standard',
          amenities: [],
          targetBuyer: 'family',
          saleMode: 'hold',
        },
      },
    ],
    [
      'mix negative',
      {
        type: 'startProject',
        input: {
          plotId: 'p1',
          mix: { ...mix, '1+1': -1 },
          quality: 'standard',
          subcontractor: 'standard',
          amenities: [],
          targetBuyer: 'family',
          saleMode: 'hold',
        },
      },
    ],
    [
      'template bad quality',
      {
        type: 'bulkBuild',
        plotIds: ['p1'],
        template: {
          quality: 'gold',
          subcontractor: 'standard',
          amenities: [],
          targetBuyer: 'family',
          saleMode: 'hold',
        },
      },
    ],
  ];
  for (const [name, raw] of bad) {
    it(`rejects ${name}`, () => {
      expect(() => parseIntent(raw)).toThrow(
        expect.objectContaining({ name: 'GameError', code: 'INVALID_INPUT' }),
      );
    });
  }

  it('accepts a null district and empty-argument intents', () => {
    expect(parseIntent({ type: 'hireManager', candidateId: 'c1', districtId: null })).toEqual({
      type: 'hireManager',
      candidateId: 'c1',
      districtId: null,
    });
    expect(parseIntent({ type: 'speedUpAll' })).toEqual({ type: 'speedUpAll' });
    expect(() => parseIntent({ type: 'speedUpAll', all: true })).toThrow(GameError);
  });

  it('reads money strings as exact bigints', () => {
    const big = '123456789012345678901234567890';
    expect(parseIntent({ type: 'askBuyer', projectId: 'r1', ask: big })).toEqual({
      type: 'askBuyer',
      projectId: 'r1',
      ask: BigInt(big),
    });
    expect(encodeIntent({ type: 'askBuyer', projectId: 'r1', ask: BigInt(big) })).toBe(
      `{"type":"askBuyer","projectId":"r1","ask":"${big}"}`,
    );
  });
});
