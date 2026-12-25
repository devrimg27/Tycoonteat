/**
 * Public tender contracts. The server runs the tender (bids, winner) against the shared market; a
 * won contract is awarded to the winner's game here. The company pays the cost when it is awarded
 * and is paid its bid when the work is done (see advance.ts, 'contract' event).
 */
import { BP_ONE, isContractKind, type ContractKind } from '@tycoon/economy';
import { daysToMs } from './clock';
import { GameError } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { isBanned } from './sanctionsState';
import type { Contract, GameState } from './types';

export interface ContractAward {
  tenderId: string;
  kind: ContractKind;
  districtId: string;
  m2: number;
  durationDays: number;
  /** The company's part of the bid and of the cost (a consortium member's share of them). */
  bid: bigint;
  cost: bigint;
  /** The company's share of a consortium's work; a contract of its own when left out. */
  shareBp?: number;
  /** The private client who ordered the work, and its setback; public work when left out. */
  client?: string;
  setback?: { atMs: number; days: number } | null;
}

/**
 * Awards a won tender (or a private order): the cost is paid now. It fails with CONTRACTING_BANNED
 * while the company is banned from state work, and with INSUFFICIENT_CASH if cash is short.
 */
export function awardContract(state: GameState, award: ContractAward): GameState {
  if (
    !isContractKind(award.kind) ||
    (award.shareBp !== undefined &&
      (!Number.isSafeInteger(award.shareBp) || award.shareBp < 1 || award.shareBp > BP_ONE)) ||
    award.bid <= 0n ||
    award.cost <= 0n ||
    !Number.isSafeInteger(award.durationDays) ||
    award.durationDays < 1 ||
    state.districts[award.districtId] === undefined
  ) {
    throw new GameError('INVALID_INPUT', 'invalid contract award');
  }
  if (Object.values(state.contracts).some((c) => c.tenderId === award.tenderId)) {
    throw new GameError('INVALID_INPUT', `tender ${award.tenderId} already awarded`);
  }
  if (award.client === undefined && isBanned(state)) {
    throw new GameError('CONTRACTING_BANNED', 'a banned company may not take state work');
  }
  if (state.cash < award.cost) {
    throw new GameError('INSUFFICIENT_CASH', `the contract costs ${award.cost}`);
  }
  const { state: withId, id } = allocateId(state, 'c');
  const contract: Contract = {
    id,
    tenderId: award.tenderId,
    kind: award.kind,
    districtId: award.districtId,
    m2: award.m2,
    shareBp: award.shareBp ?? BP_ONE,
    bid: award.bid,
    cost: award.cost,
    startedAtMs: state.nowMs,
    finishAtMs: state.nowMs + daysToMs(state, award.durationDays),
    dueAtMs: state.nowMs + daysToMs(state, award.durationDays),
    client: award.client ?? null,
    setback: award.setback ?? null,
    status: 'running',
  };
  const booked = withEntries(withId, [{ flow: 'contract_cost', amount: -award.cost, project: id }]);
  const { state: next, id: messageId } = allocateId(booked, 'm');
  return {
    ...next,
    contracts: { ...next.contracts, [id]: contract },
    inbox: [
      ...next.inbox,
      {
        id: messageId,
        atMs: state.nowMs,
        kind: 'contract_won',
        refId: id,
        amount: award.bid,
        read: false,
      },
    ],
  };
}

/** Cost spent on contracts still running (work in progress). */
export function contractsInProgress(state: Pick<GameState, 'contracts'>): bigint {
  let total = 0n;
  for (const c of Object.values(state.contracts)) if (c.status === 'running') total += c.cost;
  return total;
}
