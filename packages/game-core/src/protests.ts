/**
 * Protests against energy and heavy-industry sites, and what the state does to a company that
 * cheats. A protest is rolled when construction starts (investments.ts) and starts at a fixed time
 * (advance.ts, 'protest' event): the build halts until the company answers.
 *
 * - settle: the company pays the people; construction resumes.
 * - legal: lawyers' fee; the build stays halted until the verdict (advance.ts). A lost case costs
 *   1.5 times the settlement. Not answering in time sends the case to court on its own.
 * - cheat: a forged impact report; construction resumes, and an inspection comes later. If it
 *   finds the fraud: a fine, lost reputation, the facility sealed, and a ban on state work and
 *   heavy industry (30, 60, then 90 days) that an appeal or a compensation programme can shorten.
 */
import {
  PROTESTS,
  SANCTIONS,
  afterAppealMs,
  afterCompensationMs,
  appealFee,
  cheatCost,
  clampReputation,
  compensationCost,
  createRng,
  inspectionDay,
  legalFee,
  rollBp,
  randomInt,
  BP_ONE,
} from '@tycoon/economy';
import { daysToMs } from './clock';
import { GameError, mustFind } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { retimeLeads } from './office';
import { banLeftMs, isBanned } from './sanctionsState';
import type { Facility, GameState, InboxMessage, Protest, ProtestAnswer } from './types';

/** The answers to a protest, in the order the game offers them. */
export const PROTEST_ANSWERS: readonly ProtestAnswer[] = ['settle', 'legal', 'cheat'];

/** The protest a facility's company must answer now, or null. */
export function openProtest(facility: Facility): Protest | null {
  return facility.protest?.stage === 'open' ? facility.protest : null;
}

/** What each answer to an open protest costs now. */
export function protestQuote(facility: Facility): Record<ProtestAnswer, bigint> {
  const protest = facility.protest as Protest;
  return {
    settle: protest.settlement,
    legal: legalFee(facility.cost),
    cheat: cheatCost(facility.cost),
  };
}

/** Construction resumes at `atMs`: the halt moves the opening later by its length. */
export function resumed(facility: Facility, atMs: number): Facility {
  const halted = facility.haltedAtMs as number;
  return { ...facility, haltedAtMs: null, opensAtMs: facility.opensAtMs + (atMs - halted) };
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  refId: string | null,
  amount: bigint | null,
  detail?: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = { id, atMs: state.nowMs, kind, refId, amount, read: false };
  if (detail !== undefined) sent.detail = detail;
  return { ...next, inbox: [...next.inbox, sent] };
}

/** The state with reputation moved by `deltaBp` (sales offices retime their walk-in buyers). */
export function withReputation(state: GameState, deltaBp: number): GameState {
  const reputationBp = clampReputation(state.reputationBp + deltaBp);
  return { ...state, reputationBp, projects: retimeLeads({ ...state, reputationBp }, state.nowMs) };
}

/** Answers the open protest against a facility; the answer's cost is paid now. */
export function answerProtest(
  state: GameState,
  facilityId: string,
  answer: ProtestAnswer,
): GameState {
  if (!PROTEST_ANSWERS.includes(answer)) {
    throw new GameError('INVALID_INPUT', `unknown answer ${String(answer)}`);
  }
  const facility = mustFind(state.facilities, facilityId, 'Facility');
  const protest = openProtest(facility);
  if (protest === null) {
    throw new GameError('NO_PROTEST', `facility ${facilityId} has no protest to answer`);
  }
  const cost = protestQuote(facility)[answer];
  if (state.cash < cost) {
    throw new GameError('INSUFFICIENT_CASH', `answering costs ${cost}`);
  }
  const paid = withEntries(state, [{ flow: 'protests', amount: -cost, project: facilityId }]);
  let next: Facility;
  let kind: InboxMessage['kind'];
  let rngState = paid.rngState;
  if (answer === 'settle') {
    next = {
      ...resumed(facility, state.nowMs),
      protest: { ...protest, stage: 'closed', answer, outcome: 'settled' },
    };
    kind = 'protest_settled';
  } else if (answer === 'legal') {
    next = {
      ...facility,
      protest: {
        ...protest,
        stage: 'court',
        answer,
        dueAtMs: state.nowMs + daysToMs(state, PROTESTS.courtDays),
      },
    };
    kind = 'protest_court';
  } else {
    const rng = createRng(rngState);
    const days = inspectionDay(randomInt(rng, BP_ONE + 1));
    rngState = rng.state();
    next = {
      ...resumed(facility, state.nowMs),
      protest: {
        ...protest,
        stage: 'inspection',
        answer,
        dueAtMs: state.nowMs + daysToMs(state, days),
      },
    };
    kind = 'protest_cheated';
  }
  return message(
    { ...paid, rngState, facilities: { ...paid.facilities, [facilityId]: next } },
    kind,
    facilityId,
    cost,
  );
}

function assertBanned(state: GameState): void {
  if (!isBanned(state)) throw new GameError('NOT_BANNED', 'the company is not banned');
}

/** What an appeal against the current ban costs. */
export function banAppealFee(state: Pick<GameState, 'sanctions'>): bigint {
  return appealFee(state.sanctions.lastFine);
}

/** What the compensation programme against the current ban costs. */
export function banCompensationCost(state: Pick<GameState, 'sanctions'>): bigint {
  return compensationCost(state.sanctions.lastFine);
}

/**
 * Appeals the ban, once per ban: the fee is paid now, and a won appeal halves the time left.
 * The verdict is drawn from the game's random sequence.
 */
export function appealBan(state: GameState): GameState {
  assertBanned(state);
  if (state.sanctions.appealUsed) {
    throw new GameError('ALREADY_USED', 'this ban was already appealed');
  }
  const fee = banAppealFee(state);
  if (state.cash < fee) throw new GameError('INSUFFICIENT_CASH', `the appeal costs ${fee}`);
  const rng = createRng(state.rngState);
  const won = rollBp(rng, SANCTIONS.appealWinBp);
  const banUntilMs = won
    ? state.nowMs + afterAppealMs(banLeftMs(state))
    : state.sanctions.banUntilMs;
  const paid = withEntries(state, [{ flow: 'fines', amount: -fee }]);
  return message(
    {
      ...paid,
      rngState: rng.state(),
      sanctions: { ...paid.sanctions, appealUsed: true, banUntilMs },
    },
    'ban_appeal',
    null,
    fee,
    won ? 'won' : 'lost',
  );
}

/**
 * Pays a compensation programme for the people around the site, once per ban: the ban is cut by
 * a third and the company wins back some reputation.
 */
export function compensateBan(state: GameState): GameState {
  assertBanned(state);
  if (state.sanctions.compensationUsed) {
    throw new GameError('ALREADY_USED', 'this ban was already cut by a compensation programme');
  }
  const cost = banCompensationCost(state);
  if (state.cash < cost) {
    throw new GameError('INSUFFICIENT_CASH', `the programme costs ${cost}`);
  }
  const banUntilMs = state.nowMs + afterCompensationMs(banLeftMs(state));
  const paid = withEntries(state, [{ flow: 'fines', amount: -cost }]);
  return message(
    withReputation(
      { ...paid, sanctions: { ...paid.sanctions, compensationUsed: true, banUntilMs } },
      SANCTIONS.compensationReputationBp,
    ),
    'ban_compensation',
    null,
    cost,
  );
}
