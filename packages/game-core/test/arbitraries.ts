import * as fc from 'fast-check';
import {
  QUALITY_LEVELS,
  SALE_MODES,
  SUBCONTRACTOR_TIERS,
  TARGET_BUYERS,
  UNIT_TYPES,
  buildableAreaM2,
  unitNetM2,
} from '@tycoon/economy';
import {
  GameError,
  advance,
  askBuyer,
  closeSalesOffice,
  endBuyerTalk,
  openSalesOffice,
  repayLoan,
  setAgents,
  setPricing,
  startBuyerTalk,
  takeLoan,
  buyPlot,
  collectIncome,
  commissionSurvey,
  newGame,
  openLedger,
  rentUnit,
  repairDefect,
  sellUnit,
  startProject,
  fireManager,
  hireManager,
  runManagers,
  searchCandidates,
  setPolicy,
  speedUpProject,
  type GameState,
} from '../src/index';

type Action =
  | { t: 'buy'; i: number }
  | { t: 'survey'; i: number; detailed: boolean }
  | {
      t: 'start';
      i: number;
      type: number;
      fill: number;
      q: number;
      s: number;
      buyer: number;
      mode: number;
    }
  | { t: 'sell'; i: number; n: number; premium: number; disclose: boolean }
  | { t: 'repair'; i: number; n: number }
  | { t: 'rent'; i: number; n: number }
  | { t: 'collect' }
  | { t: 'price'; i: number; type: number; premium: number }
  | { t: 'office'; i: number; op: number; agents: number }
  | { t: 'talk'; i: number; n: number; askBp: number }
  | { t: 'loan'; amountTl: number; term: number; repay: boolean }
  | { t: 'wait'; days: number; extraMs: number }
  | { t: 'recruit' }
  | { t: 'hire'; i: number; d: number }
  | { t: 'fire'; i: number }
  | {
      t: 'policy';
      d: number;
      q: number;
      s: number;
      m: number;
      speedUp: boolean;
      disclose: boolean;
      autoBuild: boolean;
      reserveTl: number;
    }
  | { t: 'speed'; i: number };

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ t: fc.constant('buy' as const), i: fc.nat(40) }),
  fc.record({ t: fc.constant('survey' as const), i: fc.nat(40), detailed: fc.boolean() }),
  fc.record({
    t: fc.constant('start' as const),
    i: fc.nat(40),
    type: fc.nat(3),
    fill: fc.integer({ min: 1, max: 30 }),
    q: fc.nat(3),
    s: fc.nat(2),
    buyer: fc.nat(3),
    mode: fc.nat(2),
  }),
  fc.record({
    t: fc.constant('sell' as const),
    i: fc.nat(400),
    n: fc.integer({ min: 1, max: 8 }),
    premium: fc.integer({ min: -2_000, max: 2_000 }),
    disclose: fc.boolean(),
  }),
  fc.record({
    t: fc.constant('repair' as const),
    i: fc.nat(400),
    n: fc.integer({ min: 1, max: 8 }),
  }),
  fc.record({ t: fc.constant('rent' as const), i: fc.nat(400), n: fc.integer({ min: 1, max: 8 }) }),
  fc.record({ t: fc.constant('collect' as const) }),
  fc.record({
    t: fc.constant('price' as const),
    i: fc.nat(40),
    type: fc.nat(3),
    premium: fc.integer({ min: -2_000, max: 3_000 }),
  }),
  fc.record({
    t: fc.constant('office' as const),
    i: fc.nat(40),
    op: fc.nat(2),
    agents: fc.integer({ min: 1, max: 5 }),
  }),
  fc.record({
    t: fc.constant('talk' as const),
    i: fc.nat(40),
    n: fc.nat(400),
    askBp: fc.integer({ min: 8_000, max: 12_000 }),
  }),
  fc.record({
    t: fc.constant('loan' as const),
    amountTl: fc.integer({ min: 50_000, max: 20_000_000 }),
    term: fc.nat(2),
    repay: fc.boolean(),
  }),
  fc.record({ t: fc.constant('wait' as const), days: fc.nat(200), extraMs: fc.nat(59_999) }),
  fc.record({ t: fc.constant('recruit' as const) }),
  fc.record({ t: fc.constant('hire' as const), i: fc.nat(3), d: fc.nat(5) }),
  fc.record({ t: fc.constant('fire' as const), i: fc.nat(10) }),
  fc.record({
    t: fc.constant('policy' as const),
    d: fc.nat(4),
    q: fc.integer({ min: 1, max: 15 }),
    s: fc.integer({ min: 1, max: 7 }),
    m: fc.integer({ min: 1, max: 7 }),
    speedUp: fc.boolean(),
    disclose: fc.boolean(),
    autoBuild: fc.boolean(),
    reserveTl: fc.nat(50_000_000),
  }),
  fc.record({ t: fc.constant('speed' as const), i: fc.nat(40) }),
);

/** Options of `all` picked by the bits of `mask`. */
export function maskPick<T>(all: readonly T[], mask: number): T[] {
  return all.filter((_, i) => (mask >> i) & 1);
}

function pick<T>(items: T[], i: number): T | undefined {
  return items.length === 0 ? undefined : items[i % items.length];
}

/** Applies `fn` to up to `n` units starting at index `i`, skipping units where it is not allowed. */
function eachUnit(
  state: GameState,
  units: { id: string }[],
  i: number,
  n: number,
  fn: (state: GameState, id: string) => GameState,
): GameState {
  let next = state;
  for (let k = 0; k < Math.min(n, units.length); k++) {
    try {
      next = fn(next, pick(units, i + k)!.id);
    } catch (e) {
      if (!(e instanceof GameError)) throw e;
    }
  }
  return next;
}

function apply(state: GameState, action: Action): GameState {
  const plots = Object.values(state.plots);
  const units = Object.values(state.units);
  switch (action.t) {
    case 'buy':
      return buyPlot(state, pick(plots, action.i)!.id);
    case 'survey':
      return commissionSurvey(
        state,
        pick(plots, action.i)!.id,
        action.detailed ? 'detailed' : 'cheap',
      );
    case 'start': {
      let plot = pick(plots, action.i)!;
      if (plot.owner === 'market') {
        state = buyPlot(state, plot.id);
        plot = state.plots[plot.id]!;
      }
      const type = UNIT_TYPES[action.type]!;
      const max = Math.floor(buildableAreaM2(plot.spec) / Math.ceil(unitNetM2(type) * 1.25));
      const count = Math.max(1, Math.floor((max * action.fill) / 100));
      const mix = { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0, [type]: count };
      return startProject(state, {
        plotId: plot.id,
        mix,
        quality: QUALITY_LEVELS[action.q]!,
        subcontractor: SUBCONTRACTOR_TIERS[action.s]!,
        amenities: [],
        targetBuyer: TARGET_BUYERS[action.buyer]!,
        saleMode: SALE_MODES[action.mode]!,
      });
    }
    case 'sell':
      return eachUnit(state, units, action.i, action.n, (st, id) =>
        sellUnit(st, id, action.premium, action.disclose),
      );
    case 'repair':
      return eachUnit(state, units, action.i, action.n, repairDefect);
    case 'rent':
      return eachUnit(state, units, action.i, action.n, rentUnit);
    case 'collect':
      return collectIncome(state);
    case 'price': {
      const project = pick(Object.values(state.projects), action.i);
      return project === undefined
        ? state
        : setPricing(state, project.id, UNIT_TYPES[action.type]!, action.premium);
    }
    case 'office': {
      const project = pick(Object.values(state.projects), action.i);
      if (project === undefined) return state;
      if (action.op === 0) return openSalesOffice(state, project.id);
      if (action.op === 1) return setAgents(state, project.id, action.agents);
      return closeSalesOffice(state, project.id);
    }
    case 'talk': {
      const project = pick(Object.values(state.projects), action.i);
      if (project === undefined) return state;
      const talk = project.salesOffice?.talk ?? null;
      if (talk === null) {
        return startBuyerTalk(state, project.id, pick(project.unitIds, action.n)!);
      }
      if (action.askBp > 11_800) return endBuyerTalk(state, project.id);
      const ask = (talk.negotiator.currentAsk * BigInt(action.askBp)) / 10_000n;
      return askBuyer(state, project.id, ask);
    }
    case 'loan': {
      const open = state.loans[0];
      if (action.repay && open !== undefined) return repayLoan(state, open.id);
      return takeLoan(state, BigInt(action.amountTl) * 100n, [6, 12, 24][action.term]!);
    }
    case 'wait':
      return advance(
        state,
        action.days * state.msPerGameDay + (action.extraMs % state.msPerGameDay),
      );
    case 'recruit':
      return searchCandidates(state);
    case 'hire': {
      const candidate = pick(state.candidates, action.i);
      if (candidate === undefined) return state;
      const districts = Object.keys(state.districts);
      return hireManager(state, candidate.id, districts[action.d] ?? null);
    }
    case 'fire': {
      const manager = pick(Object.values(state.managers), action.i);
      return manager === undefined ? state : fireManager(state, manager.id);
    }
    case 'policy':
      return setPolicy(state, Object.keys(state.districts)[action.d]!, {
        qualities: maskPick(QUALITY_LEVELS, action.q),
        subcontractors: maskPick(SUBCONTRACTOR_TIERS, action.s),
        saleModes: maskPick(SALE_MODES, action.m),
        speedUp: action.speedUp,
        disclose: action.disclose,
        autoBuild: action.autoBuild,
        cashReserve: BigInt(action.reserveTl) * 100n,
      });
    case 'speed': {
      const project = pick(Object.values(state.projects), action.i);
      return project === undefined ? state : speedUpProject(state, project.id);
    }
  }
}

/** Random reachable game states: a seed, a day length and a sequence of player actions. */
export const stateArb: fc.Arbitrary<GameState> = fc
  .record({
    seed: fc.nat(),
    msPerGameDay: fc.constantFrom(1_000, 60_000),
    rich: fc.integer({ min: 0, max: 9 }).map((n) => n < 8),
    actions: fc.array(actionArb, { maxLength: 60 }),
  })
  .map(({ seed, msPerGameDay, rich, actions }) => {
    let state = newGame({ seed, companyName: 'Prop A.Ş.', msPerGameDay });
    if (rich) state = { ...state, cash: 10n ** 13n, ledger: openLedger(10n ** 13n) };
    for (const action of actions) {
      try {
        // Managers react right after every player action, as in the game.
        state = runManagers(apply(state, action));
      } catch (e) {
        if (!(e instanceof GameError)) throw e;
      }
    }
    return state;
  });
