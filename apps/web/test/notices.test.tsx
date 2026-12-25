/** The owner's notices as players see them: announcements, gifts, maintenance, a closed account. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { tl } from '@tycoon/economy';
import { grantGift, grantSupport, newGame, renameCompany } from '@tycoon/game-core';
import { App } from '../src/App';
import { ApiError, httpServer } from '../src/game/api';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, applyLive, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import {
  memorySave,
  memoryServer,
  memoryStorage,
  memoryTokens,
  type MemoryServer,
} from './memoryServer';
import { MARKET_ASSETS } from '@tycoon/economy';

afterEach(cleanup);

const strings = Object.fromEntries(MARKET_ASSETS.map((a) => [a, '100']));
const SNAPSHOT = {
  type: 'snapshot',
  snapshot: {
    atMs: 1_000,
    prices: strings,
    depths: strings,
    activePlayers: 1,
    history: {},
    news: [],
  },
};

function start(server: MemoryServer) {
  const socket: FeedSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    close: () => undefined,
  };
  render(
    <GameProvider
      server={server}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
      syncMs={20}
      sleep={async () => undefined}
    >
      <MarketProvider connect={() => socket}>
        <App />
      </MarketProvider>
    </GameProvider>,
  );
  return async (message: unknown) => {
    // The page can show before the feed listens; a real socket cannot speak that early.
    await waitFor(() => expect(socket.onmessage).not.toBeNull());
    socket.onmessage?.({ data: JSON.stringify(message) });
  };
}

describe('announcements', () => {
  it('lead the ticker while they run', async () => {
    const send = start(memoryServer());
    await screen.findByTestId('ticker');
    await send(SNAPSHOT);
    expect(screen.queryAllByText(/^Duyuru: /)).toEqual([]);
    await send({
      type: 'notices',
      announcements: [{ id: 1, text: 'Bakım 22.00', endsAtMs: 5_000 }],
    });
    await screen.findAllByText(/^Duyuru: /);
    expect(screen.getByTestId('ticker').textContent?.startsWith('Duyuru: Bakım 22.00')).toBe(true);
    // Time passes: the server's clock on the next snapshot is after the end.
    await send({
      ...SNAPSHOT,
      snapshot: {
        ...SNAPSHOT.snapshot,
        atMs: 6_000,
        announcements: [{ id: 1, text: 'Bakım 22.00', endsAtMs: 5_000 }],
      },
    });
    await waitFor(() => expect(screen.queryAllByText(/^Duyuru: /)).toEqual([]));
  });

  it('wait for the first snapshot', () => {
    expect(applyLive(null, { type: 'notices', announcements: [] })).toBeNull();
  });
});

describe('gifts and help', () => {
  it('are shown once, until the player takes note', async () => {
    const server = memoryServer(3, 1_000, (s) =>
      grantSupport(
        grantGift(s, { title: '29 Ekim hediyesi', gold: 29, cashRewards: 0 }),
        5,
        tl(1_000),
      ),
    );
    start(server);
    const gift = await screen.findByTestId('gift-card');
    expect(gift.textContent).toContain('29 Ekim hediyesi');
    expect(gift.textContent).toContain('29 altın');
    fireEvent.click(screen.getByRole('button', { name: 'Teşekkürler' }));
    await waitFor(() =>
      expect(screen.getByTestId('gift-card').textContent).toContain('Destek ekibinden'),
    );
    expect(screen.getByTestId('gift-card').textContent).toContain('₺1.000');
    fireEvent.click(screen.getByRole('button', { name: 'Teşekkürler' }));
    await waitFor(() => expect(screen.queryByTestId('gift-card')).toBeNull());
  });

  it('are told in the inbox', () => {
    let s = newGame({ seed: 1, companyName: 'Eski' });
    const last = () => messageText(s, s.inbox.at(-1)!);
    s = grantGift(s, { title: 'Bayram', gold: 3, cashRewards: 1 });
    expect(last()).toMatch(/^Bayram: 3 altın ve ₺.* hesabına eklendi\.$/);
    s = grantSupport(s, 0, tl(50));
    expect(last()).toBe('Destek ekibi hesabına ₺50 ekledi.');
    s = renameCompany(s, 'Yeni', true);
    expect(last()).toContain('"Yeni"');
  });
});

describe('a closed game', () => {
  const maintenance = new ApiError(503, 'MAINTENANCE', null, null, {
    reason: 'Yarım saat sürer',
    untilMs: null,
  });

  it('covers a running game and lets go when it opens', async () => {
    const server = memoryServer();
    start(server);
    await screen.findByTestId('cash');
    server.refuse = maintenance;
    await screen.findByRole('alertdialog', { name: 'Bakımdayız' });
    expect(screen.getByText('Yarım saat sürer')).toBeTruthy();
    server.refuse = null;
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByTestId('cash')).toBeTruthy();
  });

  it('waits at the start, and starts by itself', async () => {
    const server = memoryServer();
    server.refuse = maintenance;
    start(server);
    await screen.findByRole('alertdialog', { name: 'Bakımdayız' });
    server.refuse = null;
    await screen.findByTestId('cash');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('tells a closed account why and until when', async () => {
    const server = memoryServer();
    start(server);
    await screen.findByTestId('cash');
    const untilMs = Date.UTC(2027, 0, 5, 9);
    server.refuse = new ApiError(403, 'BANNED', null, null, { reason: 'Hile', untilMs });
    const card = await screen.findByRole('alertdialog', { name: 'Hesabın kapatıldı' });
    expect(card.textContent).toContain('Sebep: Hile');
    expect(card.textContent).toContain('5 Ocak 2027');
    server.refuse = new ApiError(403, 'BANNED', null, null, { reason: '', untilMs: null });
    await screen.findByText('Hesap kalıcı olarak kapatıldı.');
  });

  it('says when an address opened too many accounts', async () => {
    const server = memoryServer();
    server.refuse = new ApiError(429, 'TOO_MANY_ACCOUNTS');
    start(server);
    await screen.findByText(/çok fazla yeni hesap/);
    server.refuse = null;
    fireEvent.click(screen.getByRole('button'));
    await screen.findByTestId('cash');
  });

  it('arrives over HTTP with its reason, on game and plain calls', async () => {
    const answer = { error: 'BANNED', reason: 'Hile', untilMs: 5 };
    const api = httpServer(
      '/api',
      async () => new Response(JSON.stringify(answer), { status: 403 }),
    );
    const expected = { status: 403, code: 'BANNED', notice: { reason: 'Hile', untilMs: 5 } };
    await expect(api.getGame('t')).rejects.toMatchObject(expected);
    await expect(api.me('t')).rejects.toMatchObject(expected);
  });
});
