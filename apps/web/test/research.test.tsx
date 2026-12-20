import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HOLDING, formatTL, holdingThreshold, researchCost, researchDays } from '@tycoon/economy';
import { newGame, startResearch, type GameState, type InboxMessage } from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { activeView, centresText, holdingView, researchRows } from '../src/game/research';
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

const game = () => newGame({ seed: 3, companyName: 'Ar-Ge Yapı' });

describe('research helpers', () => {
  it('list every branch with its effect, cost and what stops it', () => {
    const rows = researchRows(game());
    expect(rows.map((r) => r.id)).toEqual([
      'materials',
      'methods',
      'quality',
      'marketing',
      'property',
      'energy',
    ]);
    const materials = rows[0]!;
    expect(materials.now).toBeNull();
    expect(materials.next).toBe('İnşaat maliyeti %1 düşük');
    expect(materials.quote.cost).toBe(researchCost(1));
    expect(materials.blocked).toBeNull();
    expect(rows[1]!.blocked).toBe('Önce Malzeme bilimi 1. seviye');
    const running = startResearch(game(), 'marketing');
    const after = researchRows(running);
    expect(after[3]!.running).toBe(true);
    expect(after[0]!.blocked).toBe(tr.research.busy);
    expect(centresText(game())).toBe('Ar-Ge merkezin yok: araştırmalar tam süre sürer.');
  });

  it('show the research running and the holding card', () => {
    expect(activeView(game())).toBeNull();
    const running = { ...startResearch(game(), 'materials'), nowMs: 60_000 };
    expect(activeView(running)).toEqual({
      name: 'Malzeme bilimi',
      level: 1,
      leftMs: (researchDays(1, 0) - 1) * 60_000,
      pct: 20,
      gold: researchDays(1, 0) - 1,
    });
    const view = holdingView(game());
    expect(view.bonus).toBeNull();
    expect(view.pct).toBe(4);
    const starred: GameState = { ...game(), holding: { stars: 2, foundedAtMs: 0 } };
    expect(holdingView(starred).bonus).toBe(
      'Yıldızların: kira ve büyük yatırım geliri %10 fazla, satışlarda %2 prim.',
    );
    const last: GameState = { ...game(), holding: { stars: HOLDING.maxStars, foundedAtMs: 0 } };
    expect(holdingView(last).pct).toBe(100);
  });

  it('word the new inbox messages', () => {
    const s = game();
    const msg = (kind: InboxMessage['kind'], detail: string, amount: bigint | null) =>
      messageText(s, { id: 'm1', atMs: 0, kind, refId: null, amount, read: false, detail });
    expect(msg('research_done', 'quality:2', null)).toBe(
      'Ar-Ge tamamlandı: Kalite kontrol 2. seviye. Etkisi bundan sonraki işlerinde geçerli.',
    );
    expect(msg('holding_founded', '1', 30_000_000_000n)).toContain('Holding kuruldu (1. yıldız)');
  });
});

describe('Şirketim → Ar-Ge ve Holding', () => {
  it('starts a research and shows it running', async () => {
    renderGame(memoryServer(3, 1_000));
    await screen.findByTestId('cash');
    await go('#/sirketim/arge');
    const tree = await screen.findByTestId('research-tree');
    fireEvent.click(within(tree).getByTestId('research-start-materials'));
    await screen.findByTestId('research-running');
    expect((screen.getByTestId('research-speed-up') as HTMLButtonElement).disabled).toBe(true);
    expect(within(tree).queryByTestId('research-start-marketing')).toBeNull();
  });

  it('founds a holding after asking once, and the star shows', async () => {
    renderGame(memoryServer(3, 1_000, (s) => ({ ...s, cash: holdingThreshold(0)! + 1_000_000n })));
    await screen.findByTestId('cash');
    await go('#/sirketim/arge');
    const card = await screen.findByTestId('holding-card');
    expect(within(card).getByTestId('holding-threshold').textContent).toContain(
      formatTL(holdingThreshold(0)!),
    );
    fireEvent.click(within(card).getByTestId('holding-found'));
    fireEvent.click(within(card).getByTestId('holding-confirm-yes'));
    await waitFor(() =>
      expect(screen.getByTestId('holding-stars').textContent).toContain(`1/${HOLDING.maxStars}`),
    );
    expect((screen.getByTestId('holding-found') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says what stops the holding', async () => {
    renderGame(memoryServer(3, 1_000));
    await screen.findByTestId('cash');
    await go('#/sirketim/arge');
    expect((await screen.findByTestId('holding-blocker-net_worth')).textContent).toContain(
      tr.research.holding.blockers.net_worth,
    );
    expect((screen.getByTestId('holding-found') as HTMLButtonElement).disabled).toBe(true);
  });
});
