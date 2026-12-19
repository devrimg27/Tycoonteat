import { describe, expect, it } from 'vitest';
import { rentForDays } from '@tycoon/economy';
import {
  advance,
  buyPlot,
  markRead,
  monthlyIncomeRate,
  pendingIncome,
  receivables,
  rentUnit,
  sellUnit,
  startProject,
  unreadMessages,
  unitValue,
} from '../src/index';
import { DAY, bigPlot, richGame } from './helpers';

function finishedProject() {
  const base = richGame();
  const plot = bigPlot(base);
  let s = startProject(buyPlot(base, plot.id), {
    plotId: plot.id,
    mix: { '1+1': 1, '2+1': 1, '3+1': 1, luxury: 0 },
    quality: 'standard',
    subcontractor: 'premium',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  const project = Object.values(s.projects)[0]!;
  s = advance(s, project.finishAtMs);
  return { s, ids: project.unitIds };
}

describe('selectors', () => {
  it('income rate and pending income follow leases', () => {
    const { s, ids } = finishedProject();
    expect(monthlyIncomeRate(s)).toBe(0n);
    expect(pendingIncome(s)).toBe(0n);
    const rented = rentUnit(rentUnit(s, ids[0]!), ids[1]!);
    const rate = monthlyIncomeRate(rented);
    expect(rate).toBe(
      rented.units[ids[0]!]!.lease!.monthlyRent + rented.units[ids[1]!]!.lease!.monthlyRent,
    );
    // Each lease runs from the day its tenant moved in.
    const later = advance(rented, 60 * DAY);
    const due = (id: string) => {
      const lease = rented.units[id]!.lease!;
      return rentForDays(lease.monthlyRent, Math.floor((later.nowMs - lease.startMs) / DAY));
    };
    expect(pendingIncome(later)).toBe(due(ids[0]!) + due(ids[1]!));
  });
  it('receivables count unpaid sale payments', () => {
    const { s, ids } = finishedProject();
    expect(receivables(s)).toBe(0n);
    const listed = sellUnit(s, ids[2]!);
    const payment = listed.units[ids[2]!]!.sale!.payments[0]!;
    expect(receivables(listed)).toBe(payment.amount);
    expect(receivables(advance(listed, payment.atMs - listed.nowMs))).toBe(0n);
  });
  it('unread messages exclude read ones', () => {
    const s = richGame();
    expect(unreadMessages(s)).toHaveLength(1);
    expect(unreadMessages(markRead(s, s.inbox[0]!.id))).toHaveLength(0);
  });
  it('unit value with saturation is not above the value without', () => {
    const { s, ids } = finishedProject();
    const unit = s.units[ids[0]!]!;
    expect(unitValue(s, unit, true)).toBe(unitValue(s, unit, false));
  });
});
