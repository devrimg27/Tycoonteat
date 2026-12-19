import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  CASH_FLOWS,
  LEDGER_MONTHS,
  LedgerWriter,
  MEMO_FLOWS,
  accrualEntries,
  advance,
  buyPlot,
  cashOf,
  flowOf,
  isCashFlow,
  monthIndex,
  netCash,
  openLedger,
  sumFlows,
  trimLedger,
  withEntries,
  type GameState,
} from '../src/index';
import { stateArb } from './arbitraries';
import { DAY, plotIn, richGame } from './helpers';

const MONTH = 30 * DAY;

function reconciles(state: GameState): void {
  expect(state.ledger.openingCash + netCash(state.ledger.total)).toBe(state.cash);
}

describe('ledger', () => {
  it('opens empty books and tells cash flows from memo flows', () => {
    expect(openLedger(5n)).toEqual({
      openingCash: 5n,
      months: [],
      total: {},
      projects: {},
      plots: {},
    });
    expect(CASH_FLOWS.every(isCashFlow)).toBe(true);
    expect(MEMO_FLOWS.some(isCashFlow)).toBe(false);
    expect(monthIndex(0, DAY)).toBe(0);
    expect(monthIndex(MONTH - 1, DAY)).toBe(0);
    expect(monthIndex(MONTH, DAY)).toBe(1);
  });

  it('sums flows, net cash without memo flows, and reads absent flows as zero', () => {
    const entries = [
      { flow: 'stock_sell' as const, amount: 100n },
      { flow: 'stock_cost_sold' as const, amount: -80n },
      { flow: 'land' as const, amount: -30n },
    ];
    expect(cashOf(entries)).toBe(70n);
    const flows = sumFlows([
      { land: -30n, stock_cost_sold: -80n },
      { land: -5n, rent: 7n },
    ]);
    expect(flows).toEqual({ land: -35n, stock_cost_sold: -80n, rent: 7n });
    expect(netCash(flows)).toBe(-28n);
    expect(flowOf(flows, 'rent')).toBe(7n);
    expect(flowOf(flows, 'interest')).toBe(0n);
    expect(flowOf(undefined, 'rent')).toBe(0n);
  });

  it('books by month, project and plot, and keeps only the last 13 months', () => {
    const base = openLedger(0n);
    const writer = new LedgerWriter(base, DAY);
    writer.add(0, { flow: 'land', amount: -10n, plot: 'p1' });
    writer.add(5 * DAY, { flow: 'construction', amount: -20n, project: 'j1' });
    writer.add(6 * DAY, { flow: 'construction', amount: -1n, project: 'j1' });
    writer.add(7 * DAY, { flow: 'rent', amount: 0n, project: 'j1' });
    writer.add(MONTH, { flow: 'rent', amount: 3n, project: 'j1', plot: 'p1' });
    const once = writer.result();
    expect(once.months).toEqual([
      { index: 0, flows: { land: -10n, construction: -21n } },
      { index: 1, flows: { rent: 3n } },
    ]);
    expect(once.total).toEqual({ land: -10n, construction: -21n, rent: 3n });
    expect(once.projects).toEqual({ j1: { construction: -21n, rent: 3n } });
    expect(once.plots).toEqual({ p1: { land: -10n, rent: 3n } });
    // The base is never touched; a second writer copies before it writes.
    expect(base).toEqual(openLedger(0n));
    const again = new LedgerWriter(once, DAY);
    again.add(MONTH + 1, { flow: 'rent', amount: 1n, project: 'j1' });
    again.add(LEDGER_MONTHS * MONTH, { flow: 'rent', amount: 2n });
    const twice = again.result();
    expect(once.months[1]).toEqual({ index: 1, flows: { rent: 3n } });
    expect(once.projects['j1']).toEqual({ construction: -21n, rent: 3n });
    expect(twice.months.map((m) => m.index)).toEqual([1, LEDGER_MONTHS]);
    expect(twice.months[0]!.flows).toEqual({ rent: 4n });
    expect(twice.projects['j1']).toEqual({ construction: -21n, rent: 4n });
  });

  it('applies entries to cash at the current clock', () => {
    const s = richGame();
    const next = withEntries({ ...s, nowMs: 2 * MONTH }, [
      { flow: 'rent', amount: 5n },
      { flow: 'market_cost_sold', amount: -9n },
    ]);
    expect(next.cash).toBe(s.cash + 5n);
    expect(next.ledger.months).toEqual([{ index: 2, flows: { rent: 5n, market_cost_sold: -9n } }]);
    reconciles(next);
  });

  it('books a plot purchase to the plot', () => {
    const s = richGame();
    const plot = plotIn(s, 'istanbul-kadikoy');
    const bought = buyPlot(s, plot.id);
    expect(bought.ledger.plots[plot.id]).toEqual({ land: bought.cash - s.cash });
    expect(bought.cash - s.cash).toBeLessThan(-plot.askingPrice);
    reconciles(bought);
  });
});

describe('accruals', () => {
  const accrual = { monthly: 3_000n, sinceMs: 10 * DAY, settled: 0n };

  it('are booked in the month they accrued in', () => {
    expect(accrualEntries(accrual, 10 * DAY, DAY, 'rent', 1n)).toEqual([]);
    expect(accrualEntries(accrual, 2 * MONTH + 5 * DAY, DAY, 'agents', -1n, 'j1')).toEqual([
      { flow: 'agents', amount: -2_000n, atMs: 0, project: 'j1' },
      { flow: 'agents', amount: -3_000n, atMs: MONTH, project: 'j1' },
      { flow: 'agents', amount: -500n, atMs: 2 * MONTH, project: 'j1' },
    ]);
    // Settled part-way: only the rest is booked.
    expect(accrualEntries({ ...accrual, settled: 2_500n }, 2 * MONTH, DAY, 'rent', 1n)).toEqual([
      { flow: 'rent', amount: 2_500n, atMs: MONTH },
    ]);
  });

  it('lump months already out of the books into one entry', () => {
    const long = accrualEntries(accrual, 40 * MONTH + 3 * DAY, DAY, 'rent', 1n);
    expect(long).toHaveLength(LEDGER_MONTHS + 1);
    expect(long[0]!.atMs).toBe((40 - LEDGER_MONTHS) * MONTH);
    expect(long.reduce((sum, e) => sum + e.amount, 0n)).toBe(3_000n * 40n - 1_000n + 300n);
    // Booked now, the lump reaches only the totals.
    const writer = new LedgerWriter(openLedger(0n), DAY);
    for (const e of long) writer.add(40 * MONTH + 3 * DAY, e);
    const books = writer.result();
    expect(books.months).toHaveLength(LEDGER_MONTHS);
    expect(books.months[0]!.index).toBe(40 - LEDGER_MONTHS + 1);
    expect(books.total.rent).toBe(3_000n * 40n - 1_000n + 300n);
  });

  it('give the same books however often they are settled', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.nat(30 * MONTH), { maxLength: 6 }),
        fc.nat(30 * MONTH),
        (cuts, end) => {
          const points = [...cuts.filter((c) => c < end).sort((a, b) => a - b), end];
          const once = new LedgerWriter(openLedger(0n), DAY);
          for (const e of accrualEntries(accrual, end, DAY, 'rent', 1n)) once.add(end, e);
          const often = new LedgerWriter(openLedger(0n), DAY);
          let settled = 0n;
          for (const at of points) {
            const entries = accrualEntries({ ...accrual, settled }, at, DAY, 'rent', 1n);
            for (const e of entries) often.add(at, e);
            settled += entries.reduce((sum, e) => sum + e.amount, 0n);
          }
          once.trim(end);
          often.trim(end);
          expect(often.result()).toEqual(once.result());
        },
      ),
    );
  });

  it('are inserted in month order and dropped once out of the books', () => {
    const writer = new LedgerWriter(openLedger(0n), DAY);
    writer.add(5 * MONTH, { flow: 'rent', amount: 1n });
    writer.add(20 * MONTH, { flow: 'rent', amount: 4n });
    writer.add(20 * MONTH, { flow: 'rent', amount: 5n, atMs: 3 * MONTH });
    writer.add(20 * MONTH, { flow: 'rent', amount: 6n, atMs: 8 * MONTH });
    const books = writer.result();
    expect(books.months).toEqual([
      { index: 8, flows: { rent: 6n } },
      { index: 20, flows: { rent: 4n } },
    ]);
    expect(books.total).toEqual({ rent: 16n });
    // Time alone takes months out of the books.
    expect(trimLedger(books, 21 * MONTH, DAY).months.map((m) => m.index)).toEqual([20]);
    expect(trimLedger(books, 20 * MONTH, DAY)).toBe(books);
    expect(trimLedger(openLedger(0n), 99 * MONTH, DAY)).toEqual(openLedger(0n));
    expect(
      advance(withEntries(richGame(), [{ flow: 'rent', amount: 1n }]), 13 * MONTH).ledger.months,
    ).toEqual([]);
    const early = new LedgerWriter(openLedger(0n), DAY);
    early.add(5 * MONTH, { flow: 'rent', amount: 1n });
    early.add(0, { flow: 'rent', amount: 2n, atMs: 2 * MONTH });
    early.add(0, { flow: 'rent', amount: 3n, atMs: 4 * MONTH });
    early.add(0, { flow: 'rent', amount: 3n, atMs: 4 * MONTH });
    expect(early.result().months).toEqual([
      { index: 2, flows: { rent: 2n } },
      { index: 4, flows: { rent: 6n } },
      { index: 5, flows: { rent: 1n } },
    ]);
  });
});

describe('property: the books always reconcile with cash', () => {
  it('holds for random reachable states, before and after time passes', async () => {
    await fc.assert(
      fc.property(stateArb, fc.nat(800 * DAY), (state, elapsed) => {
        reconciles(state);
        reconciles(advance(state, elapsed));
      }),
      { numRuns: 60 },
    );
  });
});
