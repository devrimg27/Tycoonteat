import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { newGame, saveGame } from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import type { SaveStorage, StoredSave } from '../src/game/storage';

function memoryStorage(initial: StoredSave | null): SaveStorage & { value: StoredSave | null } {
  const store = {
    value: initial,
    load: async () => store.value,
    save: async (s: StoredSave) => {
      store.value = s;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('App shell', () => {
  it('loads a new game, shows the top bar, nav, ticker and saves it', async () => {
    const storage = memoryStorage(null);
    render(
      <GameProvider storage={storage} now={() => 1_000} seed={() => 3}>
        <App />
      </GameProvider>,
    );
    expect(screen.getByText('Oyun yükleniyor…')).toBeTruthy();
    expect(await screen.findByTestId('cash')).toHaveProperty('textContent', '₺10\u00a0Mn');
    expect(screen.getByTestId('day').textContent).toBe('1');
    expect(screen.getByRole('navigation').querySelectorAll('a')).toHaveLength(6);
    expect(screen.getByTestId('ticker').textContent).toContain('USD/TRY');
    expect(storage.value?.savedAtRealMs).toBe(1_000);
  });

  it('restores a save, switches screens by hash and toggles the inbox', async () => {
    const saved = newGame({ seed: 8, companyName: 'Kayıtlı A.Ş.' });
    const storage = memoryStorage({ json: saveGame(saved), savedAtRealMs: 0 });
    render(
      <GameProvider storage={storage} now={() => 120_000}>
        <App />
      </GameProvider>,
    );
    expect((await screen.findByTestId('day')).textContent).toBe('3');
    await act(async () => {
      window.location.hash = '#/zenginler';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByTestId('rich-player').textContent).toContain('Kayıtlı A.Ş.');
    fireEvent.click(screen.getByRole('button', { name: /Gelen kutusu/ }));
    expect(screen.getByRole('complementary').textContent).toContain('hoş geldin');
    fireEvent.click(screen.getByRole('button', { name: 'Tümü okundu' }));
    expect(screen.queryByTestId('unread')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
