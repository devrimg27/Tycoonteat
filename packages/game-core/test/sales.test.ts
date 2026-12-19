import { describe, expect, it } from 'vitest';
import {
  DEMAND,
  LOANS,
  SALES_OFFICE,
  anchorAfterLead,
  createBuyerNegotiator,
  createRng,
  randomInt,
  OWNER_TRAITS,
  debtLimit,
  deliveryReputationDeltaBp,
  leadIntervalMs,
  loanInterest,
  loanRateBp,
  negotiatedProceeds,
  officeMonthlyPayroll,
  originationFee,
  rentForDays,
  reputationAfterDelivery,
  salesOfficeCost,
  timeToSellDays,
  listingMonthlyDemand,
  type UnitType,
} from '@tycoon/economy';
import {
  GameError,
  OWNER_FIRST_NAMES,
  OWNER_LAST_NAMES,
  START_CASH,
  advance,
  askBuyer,
  bankOffer,
  buyPlot,
  buyersWaiting,
  checkMilestones,
  closeSalesOffice,
  collectIncome,
  companyCreditScore,
  dismissMilestone,
  endBuyerTalk,
  loadGame,
  loanDueAtMaturity,
  migrateV3ToV4,
  netWorth,
  newGame,
  nextBuyerAtMs,
  openSalesOffice,
  outstandingDebt,
  payrollDue,
  pendingPayroll,
  rentUnit,
  repairDefect,
  repayLoan,
  saveGame,
  sellUnit,
  setAgents,
  setPricing,
  startBuyerTalk,
  startProject,
  takeLoan,
  unitReferencePrice,
  unseenMilestone,
  type GameErrorCode,
  type GameState,
  type Project,
  type StartProjectInput,
  SCHEMA_VERSION,
} from '../src/index';
import { DAY, bigPlot, calm, richGame } from './helpers';

const mix = (m: Partial<Record<UnitType, number>>) => ({
  '1+1': 0,
  '2+1': 0,
  '3+1': 0,
  luxury: 0,
  ...m,
});

function expectCode(fn: () => unknown, code: GameErrorCode) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    expect((e as GameError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

function setup(overrides: Partial<StartProjectInput> = {}, seed = 3) {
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
  const s = calm(startProject(owned, input));
  const project = Object.values(s.projects)[0] as Project;
  return { s, project };
}

const proj = (s: GameState, id: string) => s.projects[id]!;

describe('pricing per unit type', () => {
  it('stores a premium per type and listings use it', () => {
    const { s, project } = setup();
    const priced = setPricing(s, project.id, '2+1', 1_000);
    expect(proj(priced, project.id).pricing).toEqual({
      '1+1': 0,
      '2+1': 1_000,
      '3+1': 0,
      luxury: 0,
    });
    const unit2 = project.unitIds.find((id) => s.units[id]!.type === '2+1')!;
    const plain = sellUnit(s, unit2).units[unit2]!.sale!;
    const premium = sellUnit(priced, unit2).units[unit2]!.sale!;
    expect(premium.price).toBeGreaterThan(plain.price);
    expect(premium.closesAtMs).toBeGreaterThan(plain.closesAtMs);
    // An explicit premium still wins.
    expect(sellUnit(priced, unit2, 0).units[unit2]!.sale!.price).toBe(plain.price);
  });

  it('rejects out of range premiums and unknown types', () => {
    const { s, project } = setup();
    expectCode(() => setPricing(s, project.id, '2+1', 3_001), 'INVALID_INPUT');
    expectCode(() => setPricing(s, project.id, '2+1', -2_001), 'INVALID_INPUT');
    expectCode(() => setPricing(s, project.id, '2+1', 1.5), 'INVALID_INPUT');
    expectCode(() => setPricing(s, project.id, 'villa' as UnitType, 0), 'INVALID_INPUT');
    expectCode(() => setPricing(s, 'nope', '2+1', 0), 'NOT_FOUND');
  });

  it('completion mode lists at the project premium', () => {
    const { s, project } = setup({ saleMode: 'completion' });
    const priced = setPricing(s, project.id, '1+1', 2_000);
    const done = advance(priced, project.finishAtMs - s.nowMs);
    const plainDone = advance(s, project.finishAtMs - s.nowMs);
    const id = project.unitIds[0]!;
    expect(done.units[id]!.sale!.price).toBeGreaterThan(plainDone.units[id]!.sale!.price);
  });
});

describe('sales office', () => {
  it('costs a setup fee, starts with one agent and buyers arrive over time', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    const office = proj(open, project.id).salesOffice!;
    expect(open.cash).toBe(s.cash - salesOfficeCost(8));
    expect(office).toMatchObject({ agents: 1, leadsAnchorMs: s.nowMs, talk: null });
    expect(office.leadIntervalMs).toBe(leadIntervalMs(1, s.reputationBp, s.msPerGameDay));
    expect(buyersWaiting(open, proj(open, project.id))).toBe(0);
    expect(buyersWaiting(s, project)).toBe(0);
    expect(nextBuyerAtMs(open, proj(open, project.id))).toBe(s.nowMs + office.leadIntervalMs);
    expect(nextBuyerAtMs(s, project)).toBeNull();
    const later = advance(open, office.leadIntervalMs * 10);
    expect(buyersWaiting(later, proj(later, project.id))).toBe(SALES_OFFICE.maxWaitingLeads);
    expect(nextBuyerAtMs(later, proj(later, project.id))).toBeNull();
  });

  it('rejects a second office, nothing to sell and too little cash', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    expectCode(() => openSalesOffice(open, project.id), 'OFFICE_OPEN');
    let all = s;
    for (const id of project.unitIds) all = sellUnit(all, id);
    expectCode(() => openSalesOffice(all, project.id), 'NOTHING_TO_SELL');
    expectCode(() => openSalesOffice({ ...s, cash: 0n }, project.id), 'INSUFFICIENT_CASH');
    expectCode(() => setAgents(s, project.id, 2), 'NO_OFFICE');
  });

  it('pays its agents analytically and settles payroll when agents change', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    const later = advance(open, 45 * DAY + 500);
    const monthly = officeMonthlyPayroll(1);
    expect(pendingPayroll(later)).toBe(rentForDays(monthly, 45));
    const settled = collectIncome(later);
    expect(settled.cash).toBe(later.cash - rentForDays(monthly, 45));
    expect(pendingPayroll(settled)).toBe(0n);
    const three = setAgents(later, project.id, 3);
    expect(three.cash).toBe(later.cash - rentForDays(monthly, 45));
    const office = proj(three, project.id).salesOffice!;
    // The part of a day already worked is kept: the accrual restarts at the last whole day.
    expect(office.payrollSinceMs).toBe(open.nowMs + 45 * DAY);
    expect(office.payrollPaid).toBe(0n);
    expect(payrollDue(office, three.nowMs + 30 * DAY, DAY)).toBe(officeMonthlyPayroll(3));
    expectCode(() => setAgents(later, project.id, 0), 'INVALID_INPUT');
    expectCode(() => setAgents(later, project.id, SALES_OFFICE.maxAgents + 1), 'INVALID_INPUT');
  });

  it('more agents bring buyers faster; waiting buyers keep waiting', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    const interval = proj(open, project.id).salesOffice!.leadIntervalMs;
    const one = advance(open, interval + 10);
    expect(buyersWaiting(one, proj(one, project.id))).toBe(1);
    const five = setAgents(one, project.id, 5);
    const office = proj(five, project.id).salesOffice!;
    expect(office.leadIntervalMs).toBeLessThan(interval);
    expect(buyersWaiting(five, proj(five, project.id))).toBe(1);
    const soon = advance(five, office.leadIntervalMs);
    expect(buyersWaiting(soon, proj(soon, project.id))).toBe(2);
  });

  it('boosts how fast its project’s listings sell', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    const id = project.unitIds[0]!;
    const plain = sellUnit(s, id).units[id]!.sale!;
    const boosted = sellUnit(open, id).units[id]!.sale!;
    expect(boosted.price).toBe(plain.price);
    expect(boosted.closesAtMs).toBeLessThanOrEqual(plain.closesAtMs);
    const unit = s.units[id]!;
    const demand = s.districts[unit.districtId]!.demand[unit.type].monthlyDemand;
    expect(boosted.closesAtMs - s.nowMs).toBe(
      timeToSellDays({
        monthlyDemand: listingMonthlyDemand(demand, unit.fitDemandBp, s.reputationBp, true),
        unitsOnSale: 0,
        askingPremiumBp: 0,
      }) * DAY,
    );
  });

  it('closes by hand (payroll paid) and by itself once nothing is left to sell', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    const later = advance(open, 31 * DAY);
    const closed = closeSalesOffice(later, project.id);
    expect(proj(closed, project.id).salesOffice).toBeNull();
    expect(closed.cash).toBe(later.cash - rentForDays(officeMonthlyPayroll(1), 31));
    expectCode(() => closeSalesOffice(closed, project.id), 'NO_OFFICE');

    let all = later;
    for (const id of project.unitIds) all = sellUnit(all, id);
    expect(proj(all, project.id).salesOffice).toBeNull();
    expect(all.inbox.at(-1)).toMatchObject({ kind: 'office_closed', refId: project.id });
    expect(all.cash).toBe(later.cash - rentForDays(officeMonthlyPayroll(1), 31));
  });

  it('closes by itself when completion mode lists every unit', () => {
    const { s, project } = setup({ saleMode: 'completion' });
    const open = openSalesOffice(s, project.id);
    const done = advance(open, project.finishAtMs - s.nowMs + 5);
    expect(proj(done, project.id).salesOffice).toBeNull();
    expect(done.inbox.some((m) => m.kind === 'office_closed')).toBe(true);
    const days = Math.floor((project.finishAtMs - s.nowMs) / DAY);
    expect(done.cash).toBeLessThan(open.cash);
    expect(
      done.cash - open.cash + rentForDays(officeMonthlyPayroll(1), days),
    ).toBeGreaterThanOrEqual(0n);
  });
});

/** A project with an office and one buyer waiting. */
function withBuyer(overrides: Partial<StartProjectInput> = {}) {
  const { s, project } = setup(overrides);
  const open = openSalesOffice(s, project.id);
  const interval = proj(open, project.id).salesOffice!.leadIntervalMs;
  return { s: advance(open, interval), project };
}

describe('office after completion', () => {
  it('stays open while a defective unit is left to sell', () => {
    const { s, project } = setup({ saleMode: 'completion' });
    const id = project.unitIds[0]!;
    const defective: GameState = {
      ...s,
      units: {
        ...s.units,
        [id]: {
          ...s.units[id]!,
          defect: {
            compensationBp: 1_000,
            complaintDelayDays: 20,
            found: false,
            resolution: 'none',
          },
        },
      },
    };
    const open = openSalesOffice(defective, project.id);
    const done = advance(open, project.finishAtMs - s.nowMs);
    expect(done.units[id]!.status).toBe('unsold');
    expect(proj(done, project.id).salesOffice).not.toBeNull();
  });
});

describe('walk-in buyer negotiation', () => {
  it('a buyer takes a waiting slot and starts from what a listing would fetch', () => {
    const { s, project } = withBuyer();
    const unitId = project.unitIds[5]!;
    const talking = startBuyerTalk(s, project.id, unitId);
    const office = proj(talking, project.id).salesOffice!;
    expect(buyersWaiting(talking, proj(talking, project.id))).toBe(0);
    expect(office.leadsAnchorMs).toBe(
      anchorAfterLead(
        proj(s, project.id).salesOffice!.leadsAnchorMs,
        s.nowMs,
        office.leadIntervalMs,
      ),
    );
    const talk = office.talk!;
    expect(talk.unitId).toBe(unitId);
    expect(talk.name).toMatch(/\S+ \S+/);
    expect(talking.rngState).not.toBe(s.rngState);
    // Same RNG draws: name, trait, then the negotiator.
    const rng = createRng(s.rngState);
    randomInt(rng, OWNER_FIRST_NAMES.length);
    randomInt(rng, OWNER_LAST_NAMES.length);
    randomInt(rng, OWNER_TRAITS.length);
    const expected = createBuyerNegotiator(
      rng,
      unitReferencePrice(s, s.units[unitId]!),
      talk.negotiator.trait,
      s.reputationBp,
    );
    expect(talk.negotiator).toEqual(expected);
  });

  it('rejects a second talk, missing buyers, unavailable units and known defects', () => {
    const { s, project } = withBuyer();
    const talking = startBuyerTalk(s, project.id, project.unitIds[0]!);
    expectCode(() => startBuyerTalk(talking, project.id, project.unitIds[1]!), 'TALK_IN_PROGRESS');
    const ended = endBuyerTalk(talking, project.id);
    expectCode(() => startBuyerTalk(ended, project.id, project.unitIds[1]!), 'NO_BUYER_WAITING');
    const listed = sellUnit(s, project.unitIds[2]!);
    expectCode(() => startBuyerTalk(listed, project.id, project.unitIds[2]!), 'UNIT_NOT_AVAILABLE');
    expectCode(() => startBuyerTalk(s, project.id, 'u999999'), 'NOT_FOUND');
    const foreign: GameState = {
      ...s,
      units: { ...s.units, x1: { ...s.units[project.unitIds[4]!]!, id: 'x1', projectId: 'pr0' } },
    };
    expectCode(() => startBuyerTalk(foreign, project.id, 'x1'), 'UNIT_NOT_AVAILABLE');
    const id = project.unitIds[3]!;
    const defective: GameState = {
      ...s,
      units: {
        ...s.units,
        [id]: {
          ...s.units[id]!,
          defect: {
            compensationBp: 1_000,
            complaintDelayDays: 20,
            found: true,
            resolution: 'none',
          },
        },
      },
    };
    expectCode(() => startBuyerTalk(defective, project.id, id), 'OPEN_DEFECT');
    expectCode(() => endBuyerTalk(s, project.id), 'NO_TALK');
    expectCode(() => askBuyer(s, project.id, 1n), 'NO_TALK');
    expectCode(() => askBuyer(talking, project.id, 0n), 'INVALID_INPUT');
  });

  it('counters, then accepts: the unit is sold through the office after the paperwork days', () => {
    const { s, project } = withBuyer();
    const unitId = project.unitIds[0]!;
    let st = startBuyerTalk(s, project.id, unitId);
    const talk = proj(st, project.id).salesOffice!.talk!;
    const reserve = talk.negotiator.reservePrice;
    st = askBuyer(st, project.id, reserve + reserve / 20n);
    const answered = proj(st, project.id).salesOffice!.talk!;
    expect(answered.lastOutcome!.kind).toBe('counter');
    expect(answered.lastAsk).toBe(reserve + reserve / 20n);
    // Asking exactly the current bid closes the deal at the bid.
    const bid = answered.negotiator.currentAsk;
    const sold = askBuyer(st, project.id, bid);
    const unit = sold.units[unitId]!;
    expect(unit.status).toBe('listed');
    expect(proj(sold, project.id).salesOffice!.talk).toBeNull();
    const sale = unit.sale!;
    expect(sale).toMatchObject({
      channel: 'office',
      kind: 'presale',
      price: bid,
      closesAtMs: s.nowMs + DEMAND.minDaysToSell * DAY,
    });
    const proceeds = negotiatedProceeds(bid, unit.netM2, true);
    expect(sale.payments).toEqual([
      { atMs: sale.closesAtMs, amount: proceeds.netAtSigning, paid: false },
      { atMs: project.finishAtMs, amount: proceeds.atDelivery, paid: false },
    ]);
    const closed = advance(sold, DEMAND.minDaysToSell * DAY);
    expect(closed.units[unitId]!.status).toBe('sold');
  });

  it('insulted buyers lose patience; a buyer out of patience leaves', () => {
    const { s, project } = withBuyer();
    let st = startBuyerTalk(s, project.id, project.unitIds[0]!);
    for (let i = 0; i < 10 && proj(st, project.id).salesOffice!.talk !== null; i++) {
      const talk = proj(st, project.id).salesOffice!.talk!;
      st = askBuyer(st, project.id, talk.negotiator.reservePrice * 2n);
    }
    expect(proj(st, project.id).salesOffice!.talk).toBeNull();
    expect(st.units[project.unitIds[0]!]!.status).toBe('unsold');
  });

  it('listing or renting the unit under discussion ends the talk', () => {
    const { s, project } = withBuyer({ saleMode: 'hold' });
    const unitId = project.unitIds[0]!;
    const talking = startBuyerTalk(s, project.id, unitId);
    expect(proj(sellUnit(talking, unitId), project.id).salesOffice!.talk).toBeNull();
    // Listing another unit keeps the talk going.
    expect(
      proj(sellUnit(talking, project.unitIds[1]!), project.id).salesOffice!.talk,
    ).not.toBeNull();
    const built = advance(talking, project.finishAtMs - talking.nowMs);
    expect(proj(rentUnit(built, unitId), project.id).salesOffice!.talk).toBeNull();
  });

  it('a finished unit sold in the office is paid in full at closing', () => {
    const { s, project } = setup();
    const done = advance(s, project.finishAtMs - s.nowMs);
    const open = openSalesOffice(done, project.id);
    const waited = advance(open, proj(open, project.id).salesOffice!.leadIntervalMs);
    const unitId = project.unitIds[0]!;
    const talking = startBuyerTalk(waited, project.id, unitId);
    const bid = proj(talking, project.id).salesOffice!.talk!.negotiator.currentAsk;
    const sale = askBuyer(talking, project.id, bid).units[unitId]!.sale!;
    expect(sale.kind).toBe('completion');
    expect(sale.payments).toHaveLength(1);
  });
});

describe('reputation', () => {
  it('rises on an on-time delivery and moves walk-in buyer timing', () => {
    const { s, project } = setup();
    const open = openSalesOffice(s, project.id);
    const done = advance(open, project.finishAtMs - s.nowMs);
    expect(done.reputationBp).toBe(reputationAfterDelivery(s.reputationBp, 'standard', 0));
    expect(done.inbox.find((m) => m.kind === 'reputation')).toMatchObject({
      refId: project.id,
      detail: String(deliveryReputationDeltaBp('standard', 0)),
    });
    expect(proj(done, project.id).salesOffice!.leadIntervalMs).toBe(
      leadIntervalMs(1, done.reputationBp, DAY),
    );
  });

  it('falls on a late delivery', () => {
    const { s, project } = setup();
    const late: GameState = {
      ...s,
      projects: {
        ...s.projects,
        [project.id]: { ...project, finishAtMs: project.plannedFinishAtMs + 20 * DAY },
      },
    };
    const done = advance(late, project.plannedFinishAtMs + 20 * DAY - s.nowMs);
    expect(done.reputationBp).toBe(reputationAfterDelivery(s.reputationBp, 'standard', 20));
    expect(done.reputationBp).toBeLessThan(s.reputationBp);
  });

  it('a better reputation sells faster', () => {
    const { s, project } = setup();
    const id = project.unitIds[0]!;
    const famous = sellUnit({ ...s, reputationBp: 10_000 }, id).units[id]!.sale!;
    const unknown = sellUnit({ ...s, reputationBp: 0 }, id).units[id]!.sale!;
    expect(famous.closesAtMs).toBeLessThan(unknown.closesAtMs);
    expect(famous.price).toBe(unknown.price);
  });

  it('a complaint re-times the walk-in buyers', () => {
    const { s, project } = setup();
    const id = project.unitIds[0]!;
    const withDefect: GameState = {
      ...s,
      units: {
        ...s.units,
        [id]: {
          ...s.units[id]!,
          defect: {
            compensationBp: 1_000,
            complaintDelayDays: 14,
            found: false,
            resolution: 'none',
          },
        },
      },
    };
    const listed = openSalesOffice(sellUnit(withDefect, id), project.id);
    const sale = listed.units[id]!.sale!;
    const after = advance(listed, sale.complaint!.atMs - listed.nowMs);
    const office = proj(after, project.id).salesOffice!;
    expect(office.leadIntervalMs).toBe(leadIntervalMs(1, after.reputationBp, DAY));
  });
});

describe('bank loans', () => {
  it('a new company gets an offer from its credit score', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const offer = bankOffer(s);
    expect(offer.score).toBe(companyCreditScore(s));
    expect(offer.score).toBe(650);
    expect(offer.rateBp).toBe(loanRateBp(650));
    expect(offer.limit).toBe(debtLimit(650, START_CASH));
    expect(offer.available).toBe(offer.limit);
    expect(offer.debt).toBe(0n);
  });

  it('takes a loan: cash less the fee, rate fixed, debt counted in net worth', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const principal = 300_000_000n;
    const t = takeLoan(s, principal, 12);
    expect(t.cash).toBe(s.cash + principal - originationFee(principal));
    expect(t.loans).toEqual([
      {
        id: t.loans[0]!.id,
        principal,
        rateBp: loanRateBp(650),
        takenAtMs: 0,
        termMonths: 12,
        dueAtMs: 360 * DAY,
      },
    ]);
    expect(t.inbox.at(-1)).toMatchObject({ kind: 'loan_taken', amount: principal });
    const later = advance(t, 90 * DAY + 7);
    const interest = loanInterest(principal, loanRateBp(650), 90);
    expect(outstandingDebt(later)).toBe(principal + interest);
    expect(netWorth(later).debt).toBe(principal + interest);
    expect(bankOffer(later).score).toBeLessThan(650);
  });

  it('rejects bad terms, tiny loans, loans over the limit and no credit', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expectCode(() => takeLoan(s, 300_000_000n, 7), 'INVALID_INPUT');
    expectCode(() => takeLoan(s, LOANS.minPrincipal - 1n, 12), 'INVALID_INPUT');
    expectCode(() => takeLoan(s, bankOffer(s).available + 1n, 12), 'LOAN_LIMIT');
    const bad = { ...s, credit: { repaidLoans: 0, latePayments: 3 } };
    expectCode(() => takeLoan(bad, LOANS.minPrincipal, 12), 'NOT_ENOUGH_CREDIT');
    const full = takeLoan(s, bankOffer(s).available, 6);
    expect(bankOffer(full).available).toBe(0n);
  });

  it('repays early with interest for the days it ran; repaid loans improve the score', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const t = takeLoan(s, 300_000_000n, 24);
    const later = advance(t, 100 * DAY + 50);
    const id = t.loans[0]!.id;
    const repaid = repayLoan(later, id);
    const due = 300_000_000n + loanInterest(300_000_000n, t.loans[0]!.rateBp, 100);
    expect(repaid.cash).toBe(later.cash - due);
    expect(repaid.loans).toEqual([]);
    expect(repaid.credit.repaidLoans).toBe(1);
    expect(repaid.inbox.at(-1)).toMatchObject({ kind: 'loan_repaid', amount: due });
    expectCode(() => repayLoan(repaid, id), 'NOT_FOUND');
    expectCode(() => repayLoan({ ...later, cash: 0n }, id), 'INSUFFICIENT_CASH');
  });

  it('falls due: the bank collects principal and interest on time', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const t = takeLoan(s, 300_000_000n, 6);
    const loan = t.loans[0]!;
    const due = advance(t, loan.dueAtMs);
    expect(due.cash).toBe(t.cash - loanDueAtMaturity(loan));
    expect(loanDueAtMaturity(loan)).toBe(
      loan.principal + loanInterest(loan.principal, loan.rateBp, 180),
    );
    expect(due.loans).toEqual([]);
    expect(due.credit).toEqual({ repaidLoans: 1, latePayments: 0 });
    expect(due.inbox.at(-1)).toMatchObject({ kind: 'loan_repaid', atMs: loan.dueAtMs });
  });

  it('a loan the cash cannot cover counts as late', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const t = takeLoan(s, 300_000_000n, 6);
    const broke = { ...t, cash: 0n };
    const due = advance(broke, t.loans[0]!.dueAtMs);
    expect(due.cash).toBe(-loanDueAtMaturity(t.loans[0]!));
    expect(due.credit).toEqual({ repaidLoans: 0, latePayments: 1 });
    expect(due.inbox.at(-1)).toMatchObject({ kind: 'loan_late' });
  });

  it('rent and payroll are settled before the bank collects', () => {
    const { s, project } = setup();
    const built = advance(s, project.finishAtMs - s.nowMs);
    const rented = rentUnit(built, project.unitIds[0]!);
    const loaned = takeLoan(
      { ...rented, cash: 0n, credit: { repaidLoans: 5, latePayments: 0 } },
      LOANS.minPrincipal,
      6,
    );
    const loan = loaned.loans[0]!;
    const due = advance(loaned, loan.dueAtMs - loaned.nowMs);
    const lease = due.units[project.unitIds[0]!]!.lease!;
    // Rent runs from the day a tenant moved in.
    const days = Math.floor((loan.dueAtMs - lease.startMs) / s.msPerGameDay);
    expect(days).toBeLessThan(180);
    expect(lease.collected).toBe(rentForDays(lease.monthlyRent, days));
    expect(due.cash).toBe(
      loaned.cash + rentForDays(lease.monthlyRent, days) - loanDueAtMaturity(loan),
    );
  });
});

describe('milestones', () => {
  it('first project and first building are recorded when they happen', () => {
    const { s, project } = setup();
    expect(s.milestones.first_project).toEqual({ atMs: project.startedAtMs, seen: false });
    expect(s.milestones.first_building).toBeNull();
    const done = advance(s, project.finishAtMs - s.nowMs + 1);
    expect(done.milestones.first_building).toEqual({ atMs: project.finishAtMs, seen: false });
    // A second project does not move the first one.
    expect(unseenMilestone(done)).toBe('first_project');
    const seen = dismissMilestone(done, 'first_project');
    expect(unseenMilestone(seen)).toBe('first_building');
    expect(unseenMilestone(dismissMilestone(seen, 'first_building'))).toBeNull();
    expectCode(() => dismissMilestone(done, 'first_million'), 'NOT_FOUND');
  });

  it('the first million is net worth ₺1M above the starting capital', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    expect(checkMilestones(s)).toBe(s);
    const richer = { ...s, cash: START_CASH + 100_000_000n, nowMs: 5 * DAY };
    const reached = checkMilestones(richer);
    expect(reached.milestones.first_million).toEqual({ atMs: 5 * DAY, seen: false });
    expect(checkMilestones(reached)).toBe(reached);
    expect(checkMilestones({ ...richer, cash: START_CASH + 99_999_999n })).toEqual({
      ...richer,
      cash: START_CASH + 99_999_999n,
    });
  });

  it('the earliest unseen milestone comes first', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const both: GameState = {
      ...s,
      milestones: {
        first_project: { atMs: 50, seen: false },
        first_building: null,
        first_million: { atMs: 10, seen: false },
      },
    };
    expect(unseenMilestone(both)).toBe('first_million');
  });
});

describe('schema v4 migration', () => {
  it('adds pricing, offices, broker channel, loans, credit and past milestones as seen', () => {
    const { s, project } = setup({ saleMode: 'presale' });
    const built = advance(s, project.finishAtMs - s.nowMs + 1);
    const json = JSON.parse(saveGame(built));
    for (const p of Object.values(json.projects as Record<string, Record<string, unknown>>)) {
      delete p['pricing'];
      delete p['salesOffice'];
    }
    for (const u of Object.values(json.units as Record<string, Record<string, unknown>>)) {
      if (u['sale'] !== null) delete (u['sale'] as Record<string, unknown>)['channel'];
    }
    delete json.loans;
    delete json.credit;
    delete json.milestones;
    json.schemaVersion = 3;
    const loaded = loadGame(JSON.stringify(json));
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.projects[project.id]!.pricing).toEqual(mix({}));
    expect(loaded.projects[project.id]!.salesOffice).toBeNull();
    expect(loaded.units[project.unitIds[0]!]!.sale!.channel).toBe('broker');
    expect(loaded.loans).toEqual([]);
    expect(loaded.credit).toEqual({ repaidLoans: 0, latePayments: 0 });
    expect(loaded.milestones).toEqual({
      first_project: { atMs: project.startedAtMs, seen: true },
      first_building: { atMs: project.finishAtMs, seen: true },
      first_million: null,
    });
    expect(migrateV3ToV4({ projects: {}, buildings: {}, units: {} })).toMatchObject({
      milestones: { first_project: null, first_building: null, first_million: null },
    });
    expect(advance(loaded, 100 * DAY).nowMs).toBe(loaded.nowMs + 100 * DAY);
  });

  it('dates past milestones from the earliest project and building', () => {
    const migrated = migrateV3ToV4({
      projects: { a: { startedAtMs: 500 }, b: { startedAtMs: 200 }, c: { startedAtMs: 900 } },
      buildings: { x: { completedAtMs: 7_000 }, y: { completedAtMs: 3_000 } },
      units: {},
    });
    expect(migrated['milestones']).toEqual({
      first_project: { atMs: 200, seen: true },
      first_building: { atMs: 3_000, seen: true },
      first_million: null,
    });
  });

  it('rejects saves without a loan book', () => {
    const json = JSON.parse(saveGame(richGame()));
    json.loans = {};
    expectCode(() => loadGame(JSON.stringify(json)), 'INVALID_INPUT');
  });
});

describe('repairs keep working with offices', () => {
  it('a repaired unit can be talked about', () => {
    const { s, project } = withBuyer();
    const id = project.unitIds[0]!;
    const built = advance(s, project.finishAtMs - s.nowMs);
    const defective: GameState = {
      ...built,
      cash: 10n ** 15n,
      units: {
        ...built.units,
        [id]: {
          ...built.units[id]!,
          defect: {
            compensationBp: 1_000,
            complaintDelayDays: 20,
            found: true,
            resolution: 'none',
          },
        },
      },
    };
    const repaired = repairDefect(defective, id);
    expect(
      proj(startBuyerTalk(repaired, project.id, id), project.id).salesOffice!.talk!.unitId,
    ).toBe(id);
  });
});
