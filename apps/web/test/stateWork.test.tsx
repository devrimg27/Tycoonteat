import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { formatTL, lateFee, rushCost } from '@tycoon/economy';
import {
  newGame,
  type Contract,
  type GameState,
  type InboxMessage,
  type StateOffer,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { contractDelay, stateWorkView, yearsAndDays } from '../src/game/stateWork';
import { durationText } from '../src/components/StateWorkCard';
import { tr } from '../src/i18n/tr';
import {
  memorySave,
  memoryServer,
  memoryStorage,
  memoryTokens,
  type MemoryServer,
} from './memoryServer';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const DAY = 60_000;

function quietFeed(): () => FeedSocket {
  return () => ({ onopen: null, onmessage: null, onclose: null, close: () => undefined });
}

function renderGame(server: MemoryServer) {
  render(
    <GameProvider
      server={server}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
    >
      <MarketProvider connect={quietFeed()}>
        <App />
      </MarketProvider>
    </GameProvider>,
  );
}

async function go(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

const OFFER: StateOffer = {
  id: 'state:1',
  kind: 'city_hospital',
  districtId: 'istanbul-kadikoy',
  m2: 60_000,
  durationDays: 730,
  cost: 2_000_000_000_00n,
  price: 2_300_000_000_00n,
  marginBp: 1_500,
  atMs: 0,
  expiresAtMs: 10 * DAY,
};

function trusted(s: GameState): GameState {
  return {
    ...s,
    cash: 10n ** 14n,
    reputationBp: 10_000,
    stateWork: { ...s.stateWork, onTime: 4, offer: OFFER, offers: 1 },
  };
}

const CONTRACT: Contract = {
  id: 'c1',
  tenderId: '7',
  kind: 'school',
  districtId: 'istanbul-kadikoy',
  m2: 4000,
  shareBp: 10_000,
  bid: 1_100_000_000n,
  cost: 1_000_000_000n,
  startedAtMs: 0,
  finishAtMs: 112 * DAY,
  dueAtMs: 100 * DAY,
  client: null,
  setback: null,
  status: 'running',
};

describe('state trust view', () => {
  it('reads trust, level, record and the open offer', () => {
    const s = newGame({ seed: 3, companyName: 'Devlet Yapı' });
    const fresh = stateWorkView(s);
    expect(fresh).toMatchObject({ level: 0, onTime: 0, late: 0, offences: 0, offer: null });
    expect(fresh.banned).toBe(false);
    const view = stateWorkView(trusted(s));
    expect(view.level).toBe(2);
    expect(view.offer).toMatchObject({ id: 'state:1', daysLeft: 10, profitBp: 1_500 });
    expect(view.offer!.affordable).toBe(true);
    expect(stateWorkView({ ...trusted(s), cash: 0n }).offer!.affordable).toBe(false);
    expect(stateWorkView({ ...trusted(s), nowMs: 10 * DAY }).offer).toBeNull();
  });

  it('writes durations in years and days', () => {
    expect(yearsAndDays(800)).toEqual({ years: 2, days: 70 });
    expect(durationText(730)).toBe('2 yıl');
    expect(durationText(400)).toBe('1 yıl 35 gün');
    expect(durationText(90)).toBe('90 gün');
  });

  it('prices a contract’s delay', () => {
    const s = { ...newGame({ seed: 3, companyName: 'Devlet Yapı' }), contracts: { c1: CONTRACT } };
    expect(contractDelay(s, CONTRACT)).toEqual({
      days: 12,
      fee: lateFee(CONTRACT.bid, 12),
      rush: rushCost(CONTRACT.cost, 12),
    });
    expect(contractDelay(s, { ...CONTRACT, finishAtMs: CONTRACT.dueAtMs })).toBeNull();
  });

  it('words the new inbox messages', () => {
    const s = { ...newGame({ seed: 3, companyName: 'Devlet Yapı' }), contracts: { c1: CONTRACT } };
    const text = (kind: InboxMessage['kind'], refId: string, amount: bigint, detail?: string) =>
      messageText(s, {
        id: 'x',
        kind,
        atMs: 0,
        refId,
        amount,
        read: false,
        ...(detail === undefined ? {} : { detail }),
      });
    expect(text('state_offer', 'state:1', OFFER.price, 'city_hospital:istanbul-kadikoy')).toBe(
      tr.messages.stateOffer('şehir hastanesi', 'Kadıköy', formatTL(OFFER.price)),
    );
    expect(text('state_offer', 'state:1', 1n, 'nope')).toBe(
      tr.messages.stateOffer('', '', formatTL(1n)),
    );
    expect(text('contract_late', 'c1', 5n, '12')).toBe(
      tr.messages.contractLate('okul', 'Kadıköy', '12', formatTL(5n)),
    );
    expect(text('contract_late', 'c9', 5n)).toBe(
      tr.messages.contractLate('', '', '', formatTL(5n)),
    );
    const state = { ...s, contracts: { c1: { ...CONTRACT, tenderId: 'state:3' } } };
    expect(
      messageText(state, {
        id: 'y',
        kind: 'contract_won',
        atMs: 0,
        refId: 'c1',
        amount: 1n,
        read: false,
      }),
    ).toBe(tr.messages.stateContractWon('okul', 'Kadıköy', formatTL(1n)));
  });
});

describe('Devlet güveni card', () => {
  it('shows a new company it has to earn the state’s trust', async () => {
    renderGame(memoryServer(3, 1_000));
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    const card = await screen.findByTestId('state-work');
    expect(within(card).getByTestId('trust-level').textContent).toBe(tr.stateWork.levels[0]);
    expect(within(card).queryByTestId('state-offer')).toBeNull();
    expect(card.textContent).toContain(tr.stateWork.clean);
  });

  it('takes the state’s offer: a state contract starts', async () => {
    renderGame(memoryServer(3, 1_000, trusted));
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    const offer = await screen.findByTestId('state-offer');
    expect(within(offer).getByTestId('state-offer-price').textContent).toBe(formatTL(OFFER.price));
    expect(offer.textContent).toContain('2 yıl');
    fireEvent.click(within(offer).getByTestId('state-accept'));
    await waitFor(() => expect(screen.queryByTestId('state-offer')).toBeNull());
    const contracts = screen.getByTestId('contracts');
    expect(contracts.textContent).toContain('şehir hastanesi');
    expect(contracts.textContent).toContain(tr.stateWork.stateTag);
  });

  it('turns the offer down', async () => {
    renderGame(memoryServer(3, 1_000, trusted));
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    fireEvent.click(within(await screen.findByTestId('state-offer')).getByTestId('state-decline'));
    await waitFor(() => expect(screen.queryByTestId('state-offer')).toBeNull());
    expect(screen.getByTestId('trust-level').textContent).toBe(tr.stateWork.levels[2]);
  });

  it('shows a banned company gets no offers and its offences', async () => {
    renderGame(
      memoryServer(3, 1_000, (s) => ({
        ...s,
        sanctions: { ...s.sanctions, offences: 2, banUntilMs: 10 ** 12 },
      })),
    );
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    const card = await screen.findByTestId('state-work');
    expect(within(card).getByTestId('trust-level').textContent).toBe(tr.stateWork.banned);
    expect(card.textContent).toContain(tr.stateWork.offences(2));
  });

  it('rushes a delayed contract back to its due date', async () => {
    renderGame(
      memoryServer(3, 1_000, (s) => ({ ...s, cash: 10n ** 14n, contracts: { c1: CONTRACT } })),
    );
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    const delay = await screen.findByTestId('contract-delay');
    expect(delay.textContent).toContain(tr.stateWork.delayed(12));
    fireEvent.click(within(delay).getByTestId('contract-rush'));
    await waitFor(() => expect(screen.queryByTestId('contract-delay')).toBeNull());
  });
});
