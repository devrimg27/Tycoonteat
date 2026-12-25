import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WASTE, WASTE_MATERIALS } from '@tycoon/economy';
import {
  advance,
  buildWasteCentre,
  collectIncome,
  improveWaste,
  newGame,
  openLedger,
  openWaste,
  passTime,
  setWasteUpkeep,
  signWaste,
  type GameState,
  type InboxKind,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { productName } from '../src/game/store';
import {
  centrePlaces,
  centreView,
  crowdOf,
  feeFor,
  targetChoices,
  tonnesText,
  townChoices,
  yardRows,
} from '../src/game/waste';
import { tr } from '../src/i18n/tr';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const DAY = 60_000;
const quietFeed = (): FeedSocket => ({
  onopen: null,
  onmessage: null,
  onclose: null,
  close: () => undefined,
});

async function show(prepare: (s: GameState) => GameState) {
  const server = memoryServer(3, 1_000, prepare);
  window.location.hash = '#/sirketim/atik';
  render(
    <GameProvider
      server={server}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
    >
      <MarketProvider connect={quietFeed}>
        <App />
      </MarketProvider>
    </GameProvider>,
  );
  await screen.findByTestId('cash');
  return server;
}

const rich = (s: GameState): GameState => ({
  ...s,
  cash: 10n ** 14n,
  ledger: openLedger(10n ** 14n),
  reputationBp: 7_000,
  hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
});

/** A working centre in Şile with Kadıköy's contract and some days of waste in the yard. */
const running = (s: GameState): GameState => {
  const built = passTime(buildWasteCentre(openWaste(rich(s)), 'istanbul-sile'), 30 * DAY);
  return passTime(signWaste(built, 'istanbul-kadikoy', 360), 12 * DAY);
};

function gameOf(server: Awaited<ReturnType<typeof show>>): GameState {
  return server.games.get('a1')!.state;
}

describe('Atık işi', () => {
  it('says what opening takes and where else it can be opened', async () => {
    await show((s) => s);
    const card = await screen.findByTestId('waste-open');
    expect(within(card).getByText(/50 Mn/)).toBeTruthy();
    expect((screen.getByTestId('waste-open-cash') as HTMLButtonElement).disabled).toBe(true);
    const store = screen.getByTestId('waste-open-store');
    expect(store.textContent).toContain('₺14,99');
    expect(store.getAttribute('href')).toBe('#/magaza');
  });

  it('is opened, then a centre is started in a chosen district', async () => {
    const server = await show(rich);
    fireEvent.click(await screen.findByTestId('waste-open-cash'));
    await screen.findByTestId('waste-build');
    // The least crowded district is suggested; a crowded one is said to be so.
    expect(screen.getByTestId('waste-crowd').textContent).toContain('Seyrek');
    fireEvent.change(screen.getByTestId('waste-place'), {
      target: { value: 'istanbul-kadikoy' },
    });
    expect(screen.getByTestId('waste-crowd').textContent).toContain('Kalabalık');
    fireEvent.click(screen.getByTestId('waste-start'));
    expect((await screen.findByTestId('waste-underway')).textContent).toContain('30 gün kaldı');
    expect(gameOf(server).waste.centre!.districtId).toBe('istanbul-kadikoy');
  });

  it('runs the centre, the yard and the contracts', async () => {
    const server = await show(running);
    const centre = () => gameOf(server).waste.centre!;
    expect((await screen.findByTestId('waste-level')).textContent).toContain('Seviye 1 / 5');
    expect(screen.getByTestId('waste-load').textContent).toContain('150 / 150 ton/gün');
    expect(screen.getByTestId('waste-smell').textContent).toContain('Sorun yok');
    fireEvent.click(screen.getByTestId('waste-sell-metal'));
    await waitFor(() => expect(centre().stock.metal).toBe(0));
    await waitFor(() =>
      expect(screen.getByTestId('waste-sell-metal').textContent).toBe(tr.waste.empty),
    );
    fireEvent.change(screen.getByTestId('waste-target-paper'), { target: { value: '11000' } });
    await waitFor(() => expect(centre().targets.paper).toBe(11_000));
    fireEvent.change(screen.getByTestId('waste-target-paper'), { target: { value: '' } });
    await waitFor(() => expect(centre().targets.paper).toBeNull());
    fireEvent.click(screen.getByTestId('waste-upkeep'));
    await screen.findByText(tr.waste.upkeepOff);
    fireEvent.click(screen.getByTestId('waste-improve-filter'));
    await waitFor(() => expect(centre().filter).toBe(1));
    // The centre is full: ending the contract frees it for another municipality.
    expect(screen.getByText(tr.waste.full)).toBeTruthy();
    fireEvent.click(screen.getByTestId('waste-end-istanbul-kadikoy'));
    await screen.findByText(tr.waste.noContracts);
    fireEvent.change(screen.getByTestId('waste-town'), { target: { value: 'istanbul-sile' } });
    fireEvent.change(screen.getByTestId('waste-term'), { target: { value: '1440' } });
    fireEvent.click(screen.getByTestId('waste-sign'));
    await screen.findByTestId('waste-contract-istanbul-sile');
    expect(centre().contracts[0]!.term).toBe(1_440);
    fireEvent.click(screen.getByTestId('waste-improve-level'));
    expect((await screen.findByTestId('waste-enlarging')).textContent).toContain('2. seviye');
  });

  it('shows in the finance tab', async () => {
    await show(running);
    await act(async () => {
      window.location.hash = '#/sirketim/finans';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const income = await screen.findByTestId('income-statement');
    expect(within(income).getByText(tr.finance.wasteIncome)).toBeTruthy();
    expect(within(income).getByText(tr.finance.expenses.waste_cost)).toBeTruthy();
    expect(within(screen.getByTestId('balance-sheet')).getByText(tr.company.waste)).toBeTruthy();
  });
});

describe('waste views', () => {
  const state = running(newGame({ seed: 3, companyName: 'Atık Yapı' }));

  it('describe the centre, its yard and the towns', () => {
    const centre = state.waste.centre!;
    const view = centreView(centre);
    expect(view).toMatchObject({ intake: 150, capacity: 150, loadBp: 10_000, smelly: false });
    expect(view.fees + view.materials).toBeGreaterThan(view.costs);
    const rows = yardRows(state, centre);
    expect(rows.map((r) => r.material)).toEqual([...WASTE_MATERIALS]);
    expect(rows[0]!.stock).toBe(12 * 150 * 30);
    expect(rows[0]!.fillBp).toBe(4_000);
    expect(rows[0]!.worth).toBe((BigInt(rows[0]!.stock) * rows[0]!.pricePerTonne) / 1_000n);
    // The game is 42 days old: five price steps so far.
    expect(rows[0]!.history).toHaveLength(5);
    const towns = townChoices(state);
    expect(towns.some((t) => t.districtId === 'istanbul-kadikoy')).toBe(false);
    expect(towns[0]!.waste).toBeGreaterThanOrEqual(towns[1]!.waste);
    expect(feeFor(0, 360)).toBe(0n);
    expect(feeFor(10, 360)).toBe(10n * WASTE.contract.feePerTonne);
    const places = centrePlaces(state);
    expect(places[0]!.density).toBeLessThan(places.at(-1)!.density);
    expect([100, 1_000, 9_000].map(crowdOf)).toEqual(['low', 'mid', 'high']);
    expect(targetChoices('metal').map((t) => t.bp)).toEqual([
      7_000, 8_000, 9_000, 10_000, 11_000, 12_000, 13_000, 14_000,
    ]);
    expect(['0', '0,1 t', '1,5 t', '1.250 t']).toEqual([0, 40, 1_500, 1_250_400].map(tonnesText));
    expect(productName('waste')).toBe('Atık işi');
  });

  it('tell the news in Turkish', () => {
    const text = (kind: InboxKind, amount: bigint | null, refId: string | null, detail?: string) =>
      messageText(state, {
        id: 'm1',
        atMs: 0,
        kind,
        refId,
        amount,
        read: false,
        ...(detail === undefined ? {} : { detail }),
      });
    expect(text('waste_opened', null, null)).toContain('Atık işi açıldı:');
    expect(text('waste_opened', 5_000_000_000n, null)).toContain('50');
    expect(text('waste_built', null, null, '1')).toContain('açıldı');
    expect(text('waste_built', null, null, '3')).toContain('3. seviyeye');
    expect(text('waste_ended', null, 'istanbul-kadikoy')).toContain('Kadıköy Belediyesi');
    expect(text('waste_fine', 100n, null)).toContain('ceza');
    expect(text('waste_complaint', 100n, null)).toContain('şikâyetçi');
    // Sanity: the state itself reaches every one of these through play.
    let s = setWasteUpkeep(improveWaste(state, 'level'), false);
    s = collectIncome(advance(s, 900 * DAY));
    const kinds = new Set(s.inbox.map((m) => m.kind));
    expect(kinds.has('waste_built') && kinds.has('waste_ended') && kinds.has('waste_fine')).toBe(
      true,
    );
  });
});
