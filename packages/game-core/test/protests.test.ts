import { describe, expect, it } from 'vitest';
import {
  BP_ONE,
  PROTESTS,
  SANCTIONS,
  SITES,
  cheatFine,
  courtCompensation,
  legalFee,
  type InvestmentKind,
} from '@tycoon/economy';
import {
  GameError,
  PROVINCES,
  advance,
  allowedDistricts,
  answerProtest,
  appealBan,
  applyIntent,
  banAppealFee,
  banCompensationCost,
  banLeftMs,
  buildFacility,
  collectIncome,
  compensateBan,
  encodeIntent,
  facilityIncomeDue,
  grantProvince,
  incomeStatement,
  isBanned,
  kindBanned,
  migrateV10ToV11,
  newGame,
  noSanctions,
  openProtest,
  parseIntent,
  passTime,
  protestQuote,
  siteCheck,
  type Facility,
  type GameState,
  type ProtestAnswer,
} from '../src/index';
import { DAY, noRivals, richGame } from './helpers';

const RURAL = 'istanbul-sile';

/** A rich game with every tier open and no rival plot purchases. */
function game(): GameState {
  return { ...noRivals(richGame()), investmentTier: 5 };
}

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as GameError).code;
  }
  return 'none';
}

function last(state: GameState): Facility {
  return Object.values(state.facilities).at(-1)!;
}

/** Builds a quarry in a rural district with the first random state that rolls a protest. */
function protested(state = game(), kind: InvestmentKind = 'quarry', districtId = RURAL) {
  for (let rngState = 1; ; rngState++) {
    const s = buildFacility({ ...state, rngState }, kind, districtId);
    if (last(s).protest !== null) return { state: s, id: last(s).id };
  }
}

/** The state when the protest has started (the build halted, an answer due). */
function started(state = game()) {
  const { state: s, id } = protested(state);
  const at = (s.facilities[id] as Facility).protest!.atMs;
  return { state: advance(s, at - s.nowMs), id };
}

/** Runs `step` from the first random state whose result passes `want`. */
function withRoll(
  state: GameState,
  step: (s: GameState) => GameState,
  want: (s: GameState) => boolean,
) {
  for (let rngState = 1; ; rngState++) {
    const next = step({ ...state, rngState });
    if (want(next)) return next;
  }
}

function lastKind(state: GameState) {
  return state.inbox.at(-1)!;
}

describe('location rules', () => {
  it('names the rule a district breaks, its density and the protest chance', () => {
    const s = game();
    expect(siteCheck(s, 'quarry', RURAL)).toEqual({
      refusal: null,
      density: 62,
      protestChanceBp: 3_200,
      villagers: true,
    });
    expect(siteCheck(s, 'quarry', 'istanbul-kadikoy').refusal).toBe('density');
    expect(siteCheck(s, 'thermal_plant', RURAL).refusal).toBe('province');
    expect(siteCheck(s, 'park', 'istanbul-kadikoy')).toMatchObject({
      refusal: null,
      protestChanceBp: 0,
      villagers: false,
    });
    expect(code(() => siteCheck(s, 'park', 'ankara-cankaya'))).toBe('NOT_FOUND');
  });

  it('lists the opened districts a kind may go to; a new province opens new sites', () => {
    const s = game();
    expect(allowedDistricts(s, 'quarry')).toEqual(['istanbul-catalca', 'istanbul-sile']);
    expect(allowedDistricts(s, 'thermal_plant')).toEqual([]);
    const withZonguldak = grantProvince(s, 'small', 'zonguldak');
    expect(allowedDistricts(withZonguldak, 'thermal_plant').length).toBeGreaterThan(0);
  });

  it('refuses a site the rule does not allow, and a district not opened', () => {
    const s = game();
    expect(code(() => buildFacility(s, 'quarry', 'istanbul-kadikoy'))).toBe('SITE_NOT_ALLOWED');
    expect(code(() => buildFacility(s, 'military_base', 'istanbul-kadikoy'))).toBe(
      'SITE_NOT_ALLOWED',
    );
    expect(code(() => buildFacility(s, 'park', 'ankara-cankaya'))).toBe('NOT_FOUND');
  });

  it('every province a rule names exists', () => {
    const ids = new Set(PROVINCES.map((p) => p.id));
    for (const rule of Object.values(SITES)) {
      for (const id of (rule as { provinces?: readonly string[] }).provinces ?? []) {
        expect(ids.has(id), id).toBe(true);
      }
    }
  });
});

describe('protest roll', () => {
  it('a facility with no protest risk leaves the random sequence alone', () => {
    const s = game();
    const built = buildFacility(s, 'park', 'istanbul-kadikoy');
    expect(last(built).protest).toBeNull();
    expect(last(built).districtId).toBe('istanbul-kadikoy');
    expect(built.rngState).toBe(s.rngState);
  });

  it('rolls about as often as the chance says, from 15 % to 50 % of the build time', () => {
    let hits = 0;
    const s = game();
    for (let rngState = 1; rngState <= 400; rngState++) {
      const built = buildFacility({ ...s, rngState }, 'quarry', RURAL);
      const f = last(built);
      expect(built.rngState).not.toBe(rngState);
      if (f.protest === null) continue;
      hits += 1;
      const day = (f.protest.atMs - f.startedAtMs) / DAY;
      expect(day).toBeGreaterThanOrEqual(4);
      expect(day).toBeLessThanOrEqual(15);
      expect(f.protest).toMatchObject({ stage: 'pending', villagers: true, answer: null });
      expect(f.protest.dueAtMs).toBe(f.protest.atMs);
      expect(f.protest.settlement).toBe((f.cost * 1_440n + 5_000n) / 10_000n);
    }
    expect(hits).toBeGreaterThan(90);
    expect(hits).toBeLessThan(170);
  });
});

describe('a protest halts the build', () => {
  it('starts with a message and stops the opening', () => {
    const { state, id } = started();
    const f = state.facilities[id]!;
    expect(f.haltedAtMs).toBe(state.nowMs);
    expect(openProtest(f)).toMatchObject({ stage: 'open' });
    expect(f.protest!.dueAtMs).toBe(state.nowMs + PROTESTS.answerDays * DAY);
    expect(lastKind(state)).toMatchObject({
      kind: 'protest_started',
      refId: id,
      amount: f.protest!.settlement,
      detail: 'villagers',
    });
    // The original opening passes without the facility opening.
    const later = advance(state, f.opensAtMs - state.nowMs + DAY);
    expect(later.facilities[id]!.status).toBe('building');
  });

  it('a stale opening queued in the same window is skipped', () => {
    const { state, id } = protested();
    const f = state.facilities[id]!;
    const after = advance(state, f.opensAtMs - state.nowMs + DAY);
    const g = after.facilities[id]!;
    expect(g.status).toBe('building');
    // Unanswered, the case went to court on its own.
    expect(g.protest!.stage).toBe('court');
  });

  it('settling resumes the build; the halt moves the opening', () => {
    const { state, id } = started();
    const halted = passTime(state, 3 * DAY);
    const f = halted.facilities[id]!;
    const quote = protestQuote(f);
    const settled = answerProtest(halted, id, 'settle');
    const g = settled.facilities[id]!;
    expect(settled.cash).toBe(halted.cash - quote.settle);
    expect(settled.ledger.total.protests).toBe(-quote.settle);
    expect(g.haltedAtMs).toBeNull();
    expect(g.opensAtMs).toBe(f.opensAtMs + 3 * DAY);
    expect(g.protest).toMatchObject({ stage: 'closed', answer: 'settle', outcome: 'settled' });
    expect(lastKind(settled).kind).toBe('protest_settled');
    const open = advance(settled, g.opensAtMs - settled.nowMs);
    expect(open.facilities[id]!.status).toBe('open');
  });

  it('refuses an answer with no open protest, an unknown answer or short cash', () => {
    const { state, id } = started();
    expect(code(() => answerProtest(state, id, 'bribe' as ProtestAnswer))).toBe('INVALID_INPUT');
    expect(code(() => answerProtest(state, 'f999', 'settle'))).toBe('NOT_FOUND');
    expect(code(() => answerProtest({ ...state, cash: 0n }, id, 'cheat'))).toBe(
      'INSUFFICIENT_CASH',
    );
    const done = answerProtest(state, id, 'settle');
    expect(code(() => answerProtest(done, id, 'settle'))).toBe('NO_PROTEST');
    const park = buildFacility(game(), 'park', 'istanbul-kadikoy');
    expect(code(() => answerProtest(park, last(park).id, 'legal'))).toBe('NO_PROTEST');
  });
});

describe('court', () => {
  it('going to court costs the fee and keeps the build halted until the verdict', () => {
    const { state, id } = started();
    const f = state.facilities[id]!;
    const court = answerProtest(state, id, 'legal');
    expect(court.cash).toBe(state.cash - legalFee(f.cost));
    expect(court.facilities[id]!.protest).toMatchObject({
      stage: 'court',
      answer: 'legal',
      dueAtMs: state.nowMs + PROTESTS.courtDays * DAY,
    });
    expect(court.facilities[id]!.haltedAtMs).toBe(f.haltedAtMs);
  });

  it('a won case resumes the build and costs a little reputation', () => {
    const { state, id } = started();
    const court = answerProtest(state, id, 'legal');
    const span = PROTESTS.courtDays * DAY;
    const won = withRoll(
      court,
      (s) => advance(s, span),
      (s) => s.facilities[id]!.protest!.outcome === 'won',
    );
    const g = won.facilities[id]!;
    expect(g.haltedAtMs).toBeNull();
    expect(g.opensAtMs).toBe(state.facilities[id]!.opensAtMs + span);
    expect(won.reputationBp).toBe(court.reputationBp + PROTESTS.reputationWinBp);
    expect(lastKind(won)).toMatchObject({ kind: 'court_verdict', detail: 'won', amount: null });
    expect(won.cash).toBe(court.cash);
  });

  it('a lost case pays 1.5 times the settlement and more reputation', () => {
    const { state, id } = started();
    const court = answerProtest(state, id, 'legal');
    const lost = withRoll(
      court,
      (s) => advance(s, PROTESTS.courtDays * DAY),
      (s) => s.facilities[id]!.protest!.outcome === 'lost',
    );
    const owed = courtCompensation(state.facilities[id]!.protest!.settlement);
    expect(lost.cash).toBe(court.cash - owed);
    expect(lost.reputationBp).toBe(court.reputationBp + PROTESTS.reputationLossBp);
    expect(lastKind(lost)).toMatchObject({ kind: 'court_verdict', detail: 'lost', amount: owed });
  });

  it('no answer in time sends the case to court on its own', () => {
    const { state, id } = started();
    const f = state.facilities[id]!;
    const auto = advance(state, PROTESTS.answerDays * DAY);
    expect(auto.facilities[id]!.protest).toMatchObject({ stage: 'court', answer: 'legal' });
    expect(auto.cash).toBe(state.cash - legalFee(f.cost));
    expect(lastKind(auto)).toMatchObject({ kind: 'protest_court', detail: 'auto' });
  });
});

describe('cheating', () => {
  function cheated(state = game()) {
    const { state: s, id } = started(state);
    const next = answerProtest(s, id, 'cheat');
    return { before: s, state: next, id };
  }

  it('costs 3 %, resumes the build and schedules an inspection in 20 to 60 days', () => {
    const { before, state, id } = cheated();
    const f = state.facilities[id]!;
    expect(state.cash).toBe(before.cash - protestQuote(before.facilities[id]!).cheat);
    expect(f.haltedAtMs).toBeNull();
    expect(f.protest!.stage).toBe('inspection');
    const days = (f.protest!.dueAtMs - state.nowMs) / DAY;
    expect(days).toBeGreaterThanOrEqual(20);
    expect(days).toBeLessThanOrEqual(60);
    expect(state.rngState).not.toBe(before.rngState);
    expect(lastKind(state).kind).toBe('protest_cheated');
  });

  it('a clean inspection closes the case', () => {
    const { state, id } = cheated();
    const due = state.facilities[id]!.protest!.dueAtMs - state.nowMs;
    const clean = withRoll(
      state,
      (s) => advance(s, due),
      (s) => s.facilities[id]!.protest!.outcome === 'clean',
    );
    expect(clean.sanctions).toEqual(noSanctions());
    expect(lastKind(clean).kind).toBe('inspection_clean');
  });

  /** Advances to the inspection with a roll that finds the fraud. */
  function caught(state: GameState, id: string) {
    const due = state.facilities[id]!.protest!.dueAtMs - state.nowMs;
    return withRoll(
      state,
      (s) => advance(s, due),
      (s) => s.facilities[id]!.protest!.outcome === 'caught',
    );
  }

  it('found while still building: fine, reputation, a ban, and the opening 60 days later', () => {
    const { state, id } = cheated();
    // Push the opening far out so the inspection finds the site still building.
    const far = state.facilities[id]!;
    const building = {
      ...state,
      facilities: { ...state.facilities, [id]: { ...far, opensAtMs: far.opensAtMs + 200 * DAY } },
    };
    const found = caught(building, id);
    const f = found.facilities[id]!;
    const fine = cheatFine(far.cost);
    expect(found.cash).toBe(building.cash - fine);
    expect(found.ledger.total.fines).toBe(-fine);
    expect(found.reputationBp).toBe(building.reputationBp + PROTESTS.reputationCaughtBp);
    expect(f.status).toBe('building');
    expect(f.opensAtMs).toBe(far.opensAtMs + 200 * DAY + PROTESTS.sealDays * DAY);
    expect(f.sealedUntilMs).toBe(found.nowMs + PROTESTS.sealDays * DAY);
    expect(found.sanctions).toEqual({
      offences: 1,
      banUntilMs: found.nowMs + 30 * DAY,
      lastFine: fine,
      appealUsed: false,
      compensationUsed: false,
    });
    expect(lastKind(found)).toMatchObject({ kind: 'cheat_caught', amount: fine, detail: '30' });
    expect(isBanned(found)).toBe(true);
    expect(banLeftMs(found)).toBe(30 * DAY);
    // It opens at its new time, and the seal mark goes.
    const open = advance(found, f.opensAtMs - found.nowMs);
    expect(open.facilities[id]!).toMatchObject({ status: 'open', sealedUntilMs: null });
  });

  it('found once open: the facility is sealed, earns nothing, then earns again', () => {
    const { state, id } = cheated();
    const found = caught(state, id);
    const f = found.facilities[id]!;
    expect(f.status).toBe('sealed');
    expect(facilityIncomeDue(f, found.nowMs + 30 * DAY, DAY)).toBe(0n);
    // Income up to the seal was settled at the seal.
    const earnedBefore = f.collected;
    expect(earnedBefore).toBeGreaterThan(0n);
    const mid = collectIncome(advance(found, 30 * DAY));
    expect(mid.facilities[id]!.collected).toBe(earnedBefore);
    const back = advance(found, PROTESTS.sealDays * DAY);
    const g = back.facilities[id]!;
    expect(g).toMatchObject({ status: 'open', sealedUntilMs: null });
    expect(lastKind(back)).toMatchObject({ kind: 'facility_unsealed', refId: id });
    expect(facilityIncomeDue(g, back.nowMs, DAY)).toBe(0n);
    expect(facilityIncomeDue(g, back.nowMs + 30 * DAY, DAY)).toBe(g.monthlyIncome);
  });

  it('the ban stops heavy industry and state work but not the rest', () => {
    const { state, id } = cheated();
    const found = caught(state, id);
    expect(kindBanned(found, 'quarry')).toBe(true);
    expect(kindBanned(found, 'defence_plant')).toBe(true);
    expect(kindBanned(found, 'park')).toBe(false);
    expect(code(() => buildFacility(found, 'quarry', RURAL))).toBe('CONTRACTING_BANNED');
    expect(last(buildFacility(found, 'park', 'istanbul-kadikoy')).kind).toBe('park');
    const over = advance(found, banLeftMs(found));
    expect(isBanned(over)).toBe(false);
    expect(kindBanned(over, 'quarry')).toBe(false);
  });

  it('a second offence bans for 60 days and is found more often', () => {
    const first = cheated();
    const found = caught(first.state, first.id);
    const free = advance(found, banLeftMs(found));
    const again = cheated(free);
    const twice = caught(again.state, again.id);
    expect(twice.sanctions.offences).toBe(2);
    expect(twice.sanctions.banUntilMs).toBe(twice.nowMs + 60 * DAY);
    expect(lastKind(twice).detail).toBe('60');
  });

  it('applies the same however time is split', () => {
    const { state, id } = cheated();
    const span = state.facilities[id]!.protest!.dueAtMs - state.nowMs + 90 * DAY;
    for (let rngState = 1; rngState <= 6; rngState++) {
      const s = { ...state, rngState };
      const whole = advance(s, span);
      let parts = s;
      for (const step of [7, 13, 29, 41, 61, 97]) {
        parts = advance(parts, Math.min(step * DAY, s.nowMs + span - parts.nowMs));
      }
      parts = advance(parts, s.nowMs + span - parts.nowMs);
      expect(parts).toEqual(whole);
    }
  });
});

describe('shortening a ban', () => {
  function banned(): GameState {
    let s = game();
    const fine = cheatFine(10_000_000_000n);
    s = {
      ...s,
      nowMs: 10 * DAY,
      sanctions: { ...noSanctions(), offences: 1, banUntilMs: 40 * DAY, lastFine: fine },
    };
    return s;
  }

  it('an appeal costs 1 % of the fine and halves the time left when won', () => {
    const s = banned();
    const fee = banAppealFee(s);
    expect(fee).toBe(SANCTIONS.appealFeeFloor);
    const won = withRoll(s, appealBan, (n) => lastKind(n).detail === 'won');
    expect(won.cash).toBe(s.cash - fee);
    expect(won.sanctions.banUntilMs).toBe(s.nowMs + 15 * DAY);
    expect(won.sanctions.appealUsed).toBe(true);
    const lost = withRoll(s, appealBan, (n) => lastKind(n).detail === 'lost');
    expect(lost.sanctions.banUntilMs).toBe(s.sanctions.banUntilMs);
    expect(lost.ledger.total.fines).toBe(-fee);
    expect(code(() => appealBan(lost))).toBe('ALREADY_USED');
  });

  it('a compensation programme costs half the fine, cuts a third and wins reputation', () => {
    const s = banned();
    const cost = banCompensationCost(s);
    expect(cost).toBe(s.sanctions.lastFine / 2n);
    const next = compensateBan(s);
    expect(next.cash).toBe(s.cash - cost);
    expect(next.sanctions.banUntilMs).toBe(s.nowMs + 20 * DAY);
    expect(next.reputationBp).toBe(s.reputationBp + SANCTIONS.compensationReputationBp);
    expect(lastKind(next)).toMatchObject({ kind: 'ban_compensation', amount: cost });
    expect(code(() => compensateBan(next))).toBe('ALREADY_USED');
  });

  it('refuses without a ban or the cash', () => {
    const s = banned();
    expect(code(() => appealBan(game()))).toBe('NOT_BANNED');
    expect(code(() => compensateBan(game()))).toBe('NOT_BANNED');
    expect(code(() => appealBan({ ...s, cash: 0n }))).toBe('INSUFFICIENT_CASH');
    expect(code(() => compensateBan({ ...s, cash: 0n }))).toBe('INSUFFICIENT_CASH');
  });
});

describe('books, intents and saves', () => {
  it('protest costs and fines are expenses in the income statement', () => {
    const { state, id } = started();
    const paid = answerProtest(state, id, 'settle');
    const lines = incomeStatement(paid, 'this_month').expenses.map((e) => e.flow);
    expect(lines).toContain('protests');
  });

  it('parses and applies the protest and ban intents', () => {
    const round = (intent: Parameters<typeof encodeIntent>[0]) =>
      parseIntent(JSON.parse(encodeIntent(intent)));
    const { state, id } = started();
    const intent = { type: 'answerProtest', facilityId: id, answer: 'settle' } as const;
    expect(round(intent)).toEqual(intent);
    expect(applyIntent(state, intent).facilities[id]!.protest!.outcome).toBe('settled');
    expect(round({ type: 'appealBan' })).toEqual({ type: 'appealBan' });
    expect(round({ type: 'compensateBan' })).toEqual({ type: 'compensateBan' });
    expect(() => parseIntent({ type: 'answerProtest', facilityId: id, answer: 'run' })).toThrow(
      GameError,
    );
    expect(() => parseIntent({ type: 'appealBan', extra: 1 })).toThrow(GameError);
    const s = {
      ...game(),
      sanctions: { ...noSanctions(), offences: 1, banUntilMs: 30 * DAY, lastFine: BigInt(BP_ONE) },
    };
    expect(applyIntent(s, { type: 'compensateBan' }).sanctions.compensationUsed).toBe(true);
    expect(applyIntent(s, { type: 'appealBan' }).sanctions.appealUsed).toBe(true);
  });

  it('version 10 → 11 puts facilities in the starter district with a clean record', () => {
    const s = richGame();
    const raw = {
      ...s,
      facilities: { f1: { id: 'f1', kind: 'park' } },
    } as unknown as Record<string, unknown>;
    delete raw['sanctions'];
    const out = migrateV10ToV11(raw);
    expect(out['sanctions']).toEqual(noSanctions());
    expect((out['facilities'] as Record<string, Facility>)['f1']).toEqual({
      id: 'f1',
      kind: 'park',
      districtId: 'istanbul-esenyurt',
      haltedAtMs: null,
      sealedUntilMs: null,
      protest: null,
    });
    // A challenge game has only its own district.
    const challenge = newGame({ seed: 2, companyName: 'X', districtIds: ['istanbul-kadikoy'] });
    const one = migrateV10ToV11({
      ...challenge,
      facilities: { f1: { id: 'f1' } },
    } as unknown as Record<string, unknown>);
    expect((one['facilities'] as Record<string, Facility>)['f1']!.districtId).toBe(
      'istanbul-kadikoy',
    );
    expect(migrateV10ToV11({})).toEqual({ facilities: {}, sanctions: noSanctions() });
  });
});
