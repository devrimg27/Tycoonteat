import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { newGame, saveGame } from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('App shell', () => {
  it('signs in as a guest, shows the top bar, nav and ticker of the server game', async () => {
    const server = memoryServer(3, 1_000);
    const tokens = memoryTokens();
    render(
      <GameProvider
        server={server}
        tokens={tokens}
        localSave={memorySave(null)}
        storage={memoryStorage()}
      >
        <App />
      </GameProvider>,
    );
    expect(screen.getByText('Oyun yükleniyor…')).toBeTruthy();
    expect(await screen.findByTestId('cash')).toHaveProperty('textContent', '₺10\u00a0Mn');
    expect(screen.getByTestId('day').textContent).toBe('1');
    expect(screen.getByRole('navigation').querySelectorAll('a')).toHaveLength(7);
    expect(screen.getByTestId('ticker').textContent).toContain('USD/TRY');
    expect(tokens.value).not.toBeNull();
    expect(server.games.size).toBe(1);
  });

  it('imports a local save once, switches screens by hash and toggles the inbox', async () => {
    const saved = newGame({ seed: 8, companyName: 'Kayıtlı A.Ş.' });
    const localSave = memorySave({ json: saveGame(saved), savedAtRealMs: 0 });
    const server = memoryServer(3, 120_000);
    render(
      <GameProvider
        server={server}
        tokens={memoryTokens()}
        localSave={localSave}
        storage={memoryStorage()}
      >
        <App />
      </GameProvider>,
    );
    expect((await screen.findByTestId('day')).textContent).toBe('3');
    expect(localSave.value).toBeNull();
    await act(async () => {
      window.location.hash = '#/zenginler';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByTestId('rich-player').textContent).toContain('Kayıtlı A.Ş.');
    fireEvent.click(screen.getByRole('button', { name: /Gelen kutusu/ }));
    expect(screen.getByRole('complementary').textContent).toContain('hoş geldin');
    fireEvent.click(screen.getByRole('button', { name: 'Tümü okundu' }));
    await waitFor(() => expect(screen.queryByTestId('unread')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
