import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { equilibriumPrices, orderBonus } from '@tycoon/economy';
import {
  newGame,
  orderCost,
  type Contract,
  type Facility,
  type GameState,
  type InboxMessage,
  type OrderOffer,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { deskView, ownMaterialSavingBp, suppliedMaterial } from '../src/game/desk';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const DAY = 60_000;

const ORDER: OrderOffer = {
  id: 'order-1',
  kind: 'factory',
  client: 'Bereket Tekstil',
  districtId: 'istanbul-tuzla',
  m2: 6_000,
  durationDays: 120,
  price: 200_000_000_00n,
  atMs: 0,
  expiresAtMs: 20 * DAY,
};

const JOB: Contract = {
  id: 'c1',
  tenderId: 'order-9',
  kind: 'villa',
  districtId: 'istanbul-kadikoy',
  m2: 400,
  shareBp: 10_000,
  bid: 12_000_000_00n,
  cost: 10_000_000_00n,
  startedAtMs: 0,
  finishAtMs: 70 * DAY,
  dueAtMs: 60 * DAY,
  client: 'Selin Aksoy',
  setback: null,
  status: 'running',
};

function withDesk(s: GameState): GameState {
  return {
    ...s,
    cash: 10n ** 13n,
    market: equilibriumPrices(),
    desk: { ...s.desk, offers: [ORDER], made: 1, nextOrderAtMs: 500 * DAY },
  };
}

const base = () => withDesk(newGame({ seed: 3, companyName: 'Masa Yapı' }));

const plant = (id: string, kind: Facility['kind']) => ({ id, kind, status: 'open' }) as Facility;

function quietFeed(): () => FeedSocket {
  return () => ({ onopen: null, onmessage: null, onclose: null, close: () => undefined });
}

describe('desk view', () => {
  it('prices the waiting orders and counts the running jobs', () => {
    const s = base();
    const [order] = deskView(s).offers;
    expect(order).toMatchObject({ daysLeft: 20, affordable: true, bonus: orderBonus(ORDER.price) });
    expect(order!.cost).toBe(orderCost(s, ORDER));
    expect(deskView({ ...s, cash: 0n }).offers[0]!.affordable).toBe(false);
    const jobs = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, { ...JOB, id }]));
    expect(deskView(s).full).toBe(false);
    expect(deskView({ ...s, contracts: jobs }).full).toBe(true);
  });

  it('shows what the company’s own plants save', () => {
    const s = base();
    expect(ownMaterialSavingBp(s)).toBe(0);
    expect(suppliedMaterial(s, 'mall')).toBeNull();
    expect(suppliedMaterial(s, 'steel_mill')).toEqual({ material: 'rebar', discountBp: 0 });
    const own = {
      ...s,
      facilities: { a: plant('a', 'cement_plant'), b: plant('b', 'steel_mill') },
    };
    expect(suppliedMaterial(own, 'cement_plant')).toEqual({
      material: 'cement',
      discountBp: 1_500,
    });
    // 15 % off 8 % and 12 % of the cost.
    expect(ownMaterialSavingBp(own)).toBe(300);
  });
});

describe('desk messages', () => {
  it('name the client and the reputation, not the state', () => {
    const s = { ...base(), contracts: { c1: JOB } };
    const text = (kind: InboxMessage['kind'], amount: bigint | null, detail?: string, ref = 'c1') =>
      messageText(s, {
        id: 'x',
        kind,
        atMs: 0,
        refId: ref,
        amount,
        read: false,
        ...(detail === undefined ? {} : { detail }),
      } as InboxMessage);
    expect(text('contract_won', JOB.cost)).toMatch(/^Selin Aksoy ile anlaştın: .*villa/);
    expect(text('contract_done', JOB.bid)).toMatch(/^Selin Aksoy için .*villa işi teslim edildi/);
    expect(text('contract_late', 5n, '4')).toMatch(/4 gün geç .*itibarın düştü/);
    expect(text('order_delayed', null, '12')).toMatch(/villa işinde aksilik çıktı: 12 gün/);
    expect(text('order_delayed', null, undefined, 'c9')).toContain('aksilik çıktı');
  });
});

describe('İş masası', () => {
  it('takes an order, then shows it as a running job', async () => {
    window.location.hash = '#/projeler/is-masasi';
    const server = memoryServer(3, 1_000, (s) => ({ ...withDesk(s), contracts: { c1: JOB } }));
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
    const card = await screen.findByTestId('order-1');
    expect(card.textContent).toContain('Tuzla (İstanbul) fabrika inşaatı');
    expect(card.textContent).toContain('Bereket Tekstil');
    expect(screen.getByRole('link', { name: 'İş masası (1)' })).toBeTruthy();
    const running = screen.getByTestId('contracts');
    expect(running.textContent).toContain('Süren özel işler (1/3)');
    expect(within(running).getByTestId('contract-delay').textContent).toContain('10 gün gecikmede');
    fireEvent.click(within(card).getByTestId('order-accept'));
    await waitFor(() => expect(screen.queryByTestId('order-1')).toBeNull());
    expect(screen.getByTestId('contracts').textContent).toContain('Süren özel işler (2/3)');
    expect(screen.getByTestId('no-orders')).toBeTruthy();
  });
});
