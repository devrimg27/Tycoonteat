import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { formatTL, tierLicenceFee } from '@tycoon/economy';
import { newGame, type Facility, type GameState, type InboxMessage } from '@tycoon/game-core';
import { App } from '../src/App';
import { daysToOpen, sortedFacilities } from '../src/components/InvestmentsPanel';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { companyTab } from '../src/screens/CompanyScreen';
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
  return server;
}

async function go(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function rich(s: GameState): GameState {
  const cash = 10n ** 14n;
  return {
    ...s,
    cash,
    ledger: { ...s.ledger, openingCash: s.ledger.openingCash + cash - s.cash },
  };
}

function facility(over: Partial<Facility>): Facility {
  return {
    id: 'f1',
    kind: 'park',
    districtId: 'istanbul-kadikoy',
    ordinal: 0,
    cost: 25_000_000_00n,
    monthlyIncome: 2_500_000_00n,
    startedAtMs: 0,
    opensAtMs: 20 * DAY,
    status: 'building',
    collected: 0n,
    haltedAtMs: null,
    sealedUntilMs: null,
    protest: null,
    ...over,
  };
}

describe('Şirketim → Yatırımlar helpers', () => {
  it('reads the tab hash', () => {
    expect(companyTab('#/sirketim/yatirimlar')).toBe('investments');
  });

  it('counts days to opening, rounding up, and zero once open', () => {
    const clock = { nowMs: 5 * DAY + 1, msPerGameDay: DAY };
    expect(daysToOpen(clock, facility({}))).toBe(15);
    expect(daysToOpen({ ...clock, nowMs: 30 * DAY }, facility({}))).toBe(0);
    expect(daysToOpen(clock, facility({ status: 'open' }))).toBe(0);
  });

  it('lists facilities being built first, soonest opening first, then open ones', () => {
    const facilities = {
      a: facility({ id: 'a', status: 'open', opensAtMs: 1 }),
      b: facility({ id: 'b', opensAtMs: 50 }),
      c: facility({ id: 'c', opensAtMs: 10 }),
      d: facility({ id: 'd', opensAtMs: 10 }),
    };
    expect(sortedFacilities({ facilities }).map((f) => f.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('writes the investment messages', () => {
    const s = { ...newGame({ seed: 3, companyName: 'A' }), facilities: { f1: facility({}) } };
    const msg = (
      kind: InboxMessage['kind'],
      over: Partial<InboxMessage>,
      withAmount = true,
    ): InboxMessage => {
      const m: InboxMessage = {
        id: 'm',
        atMs: 0,
        kind,
        refId: 'f1',
        amount: 1_00n,
        read: false,
        ...over,
      };
      if (!withAmount) m.amount = null;
      return m;
    };
    expect(messageText(s, msg('tier_opened', { refId: null, detail: '3' }))).toBe(
      'Kademe 3 yatırım lisansı alındı: ₺1.',
    );
    expect(messageText(s, msg('tier_opened', { refId: null }, false))).toBe(
      'Kademe 0 yatırım lisansı alındı: ₺0.',
    );
    expect(messageText(s, msg('facility_started', {}))).toBe('Şehir parkı inşaatı başladı: ₺1.');
    expect(messageText(s, msg('facility_opened', { refId: 'zz' }, false))).toBe(
      ' açıldı! Aylık geliri: ₺0.',
    );
    expect(messageText(s, msg('facility_started', { refId: null }, false))).toBe(
      ' inşaatı başladı: ₺0.',
    );
  });
});

describe('Şirketim → Yatırımlar', () => {
  it('builds a park and shows it being built, with later tiers locked', async () => {
    renderGame(memoryServer(3, 1_000, rich));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const park = await screen.findByTestId('facility-park');
    expect(within(screen.getByTestId('tier-2')).getByText('Kilitli')).toBeTruthy();
    const school = within(screen.getByTestId('facility-private_school')).getByRole('button');
    expect((school as HTMLButtonElement).disabled).toBe(true);
    const next = screen.getByTestId('next-tier');
    expect(within(next).getByRole('button')).toHaveProperty('disabled', true);
    expect(next.textContent).toContain('✗');
    expect(screen.getByTestId('your-facilities').textContent).toContain('Henüz tesisin yok');
    fireEvent.click(within(park).getByRole('button'));
    await waitFor(() =>
      expect(screen.getByTestId('your-facilities').textContent).toMatch(
        /Şehir parkı · .+ · açılışa 20 gün/,
      ),
    );
    expect(park.textContent).toContain('1 adet');
  });

  it('opens the next tier once a park runs', async () => {
    const server = renderGame(
      memoryServer(3, 1_000, (s) => ({
        ...rich(s),
        reputationBp: 9_000,
        facilities: { f1: facility({ status: 'open', opensAtMs: 0 }) },
      })),
    );
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const next = await screen.findByTestId('next-tier');
    expect(screen.getByTestId('facilities-monthly').textContent).toBe(formatTL(2_500_000_00n));
    expect(screen.getByTestId('your-facilities').textContent).toContain(
      'Şehir parkı · Kadıköy · aylık',
    );
    const button = within(next).getByRole('button');
    expect(button.textContent).toContain(formatTL(tierLicenceFee(2)));
    fireEvent.click(button);
    await waitFor(() =>
      expect(within(screen.getByTestId('tier-2')).getByText('Açık')).toBeTruthy(),
    );
    expect([...server.games.values()][0]!.state.investmentTier).toBe(2);
  });

  it('says so once every tier is open, and refuses facilities it cannot pay for', async () => {
    renderGame(memoryServer(3, 1_000, (s) => ({ ...s, investmentTier: 5 })));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const next = await screen.findByTestId('next-tier');
    expect(next.textContent).toContain('Bütün kademeler açık');
    const plant = within(screen.getByTestId('facility-defence_plant')).getByRole('button');
    expect(plant).toHaveProperty('disabled', true);
    expect(plant.getAttribute('title')).toBe('Yeterli nakit yok.');
  });
});
