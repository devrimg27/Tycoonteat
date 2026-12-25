import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL, PROTOCOL_HEADER } from '@tycoon/game-core';
import { App } from '../src/App';
import { UpdateNotice } from '../src/components/UpdateNotice';
import { PLAY_URL, UpdateScreen, reloadOnce } from '../src/components/UpdateScreen';
import { GameProvider } from '../src/game/GameContext';
import { ApiError, httpServer } from '../src/game/api';
import { webBridge, type NativeBridge, type Storefront } from '../src/native/bridge';
import { BridgeProvider, CHECK_AGAIN_MS } from '../src/native/BridgeContext';
import type { LastSeenStore } from '../src/native/lastSeen';
import { capacitorUpdater } from '../src/native/updatePlugin';
import type { UpdateState, Updater } from '../src/native/updater';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

vi.mock('@capgo/capacitor-updater', () => ({
  CapacitorUpdater: { addListener: vi.fn(async () => ({ remove: async () => undefined })) },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
});

/** An updater the test moves by hand. */
function fakeUpdater(first: UpdateState = { kind: 'idle' }) {
  let state = first;
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const updates: Updater = {
    launch: async () => undefined,
    confirm: () => void calls.push('confirm'),
    check: async () => {
      calls.push('check');
      return state;
    },
    apply: async () => void calls.push('apply'),
    retry: async () => {
      calls.push('retry');
      return state;
    },
    state: () => state,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const become = (next: UpdateState) =>
    act(() => {
      state = next;
      for (const l of listeners) l();
    });
  return { updates, calls, become };
}

const lastSeen: LastSeenStore = {
  load: async () => null,
  save: async () => undefined,
  clear: async () => undefined,
};

function phoneBridge(updates: Updater | null, platform: 'android' | 'ios' = 'android') {
  const resume = new Set<() => void>();
  const bridge: NativeBridge = {
    ...webBridge(),
    native: true,
    ready: vi.fn(),
    onResume: (l) => {
      resume.add(l);
      return () => resume.delete(l);
    },
    store: { platform } as Storefront,
    updates,
  };
  return { bridge, resume: () => resume.forEach((l) => l()) };
}

describe('looking for updates', () => {
  it('keeps the version as soon as a screen is on, without waiting for the server', async () => {
    const { updates, calls } = fakeUpdater();
    const { bridge, resume } = phoneBridge(updates);
    vi.useFakeTimers();
    render(
      <BridgeProvider bridge={bridge} lastSeen={lastSeen}>
        <p>Bağlanılamadı</p>
      </BridgeProvider>,
    );
    expect(bridge.ready).toHaveBeenCalledOnce();
    expect(calls).toEqual(['confirm', 'check']);
    resume();
    expect(calls).toHaveLength(2);
    vi.advanceTimersByTime(CHECK_AGAIN_MS);
    resume();
    expect(calls).toEqual(['confirm', 'check', 'check']);
  });

  it('is only for apps built for a server and with the owner’s key', () => {
    expect(capacitorUpdater('/api', 'KEY')).toBeNull();
    expect(capacitorUpdater('https://oyun.example/api', '')).toBeNull();
    expect(capacitorUpdater()).toBeNull();
    expect(capacitorUpdater('https://oyun.example/api', 'KEY')?.state()).toEqual({ kind: 'idle' });
  });
});

describe('the notice of a downloaded version', () => {
  function notice() {
    const fake = fakeUpdater();
    const { bridge } = phoneBridge(fake.updates);
    render(
      <BridgeProvider bridge={bridge} lastSeen={lastSeen}>
        <UpdateNotice />
      </BridgeProvider>,
    );
    return fake;
  }

  it('offers it now', async () => {
    const { calls, become } = notice();
    expect(screen.queryByTestId('update-notice')).toBeNull();
    become({ kind: 'downloading', percent: 5 });
    expect(screen.queryByTestId('update-notice')).toBeNull();
    become({ kind: 'ready' });
    fireEvent.click(screen.getByRole('button', { name: 'Şimdi yenile' }));
    expect(calls).toContain('apply');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Şimdi yenile' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
  });

  it('or later', () => {
    const { become } = notice();
    become({ kind: 'ready' });
    fireEvent.click(screen.getByRole('button', { name: 'Sonra' }));
    expect(screen.queryByTestId('update-notice')).toBeNull();
  });
});

describe('a version the server no longer understands', () => {
  function required(bridge: NativeBridge) {
    render(
      <BridgeProvider bridge={bridge} lastSeen={lastSeen}>
        <UpdateScreen />
      </BridgeProvider>,
    );
  }

  it('is replaced by the app itself', () => {
    const { updates, calls, become } = fakeUpdater();
    required(phoneBridge(updates).bridge);
    screen.getByRole('alertdialog', { name: 'Yeni sürüm yükleniyor' });
    become({ kind: 'downloading', percent: 37 });
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('37');
    screen.getByText('%37');
    expect(calls).not.toContain('apply');
    become({ kind: 'ready' });
    expect(calls).toContain('apply');
    screen.getByText('Yeni sürüm açılıyor…');
  });

  it('looks again until the new version is offered, and can be told to retry', () => {
    vi.useFakeTimers();
    const { updates, calls, become } = fakeUpdater();
    required(phoneBridge(updates).bridge);
    const before = calls.length;
    vi.advanceTimersByTime(15_000);
    expect(calls).toHaveLength(before + 1);
    become({ kind: 'failed' });
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(calls.at(-1)).toBe('retry');
  });

  it('sends the player to the store when only the store has it', () => {
    const { updates, become } = fakeUpdater();
    required(phoneBridge(updates).bridge);
    become({ kind: 'store' });
    screen.getByRole('alertdialog', { name: 'Güncelleme gerekli' });
    expect(screen.getByRole('link').getAttribute('href')).toBe(PLAY_URL);
    cleanup();
    required(phoneBridge(null).bridge);
    screen.getByRole('link');
    cleanup();
    required(phoneBridge(null, 'ios').bridge);
    screen.getByRole('alertdialog', { name: 'Güncelleme gerekli' });
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('reloads the page in a browser, but not over and over', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(reloadOnce(storage, reload, 1_000_000)).toBe(true);
    expect(reloadOnce(storage, reload, 1_030_000)).toBe(false);
    expect(reloadOnce(storage, reload, 1_060_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
    sessionStorage.setItem('update.reloadedAt', String(Date.now()));
    required(webBridge());
    screen.getByRole('button', { name: 'Şimdi yenile' });
  });
});

describe('the game and its server', () => {
  it('name their protocol, and the answer reaches the screen', async () => {
    let sent: string | null = null;
    const api = httpServer('/api', async (_url, init) => {
      sent = new Headers(init?.headers).get(PROTOCOL_HEADER);
      return new Response('{"error":"UPDATE_REQUIRED"}', { status: 426 });
    });
    await expect(api.me('t')).rejects.toMatchObject({ status: 426, code: 'UPDATE_REQUIRED' });
    expect(sent).toBe(String(PROTOCOL));
  });

  it('cover a running game while one of them is behind', async () => {
    const { updates } = fakeUpdater();
    const server = memoryServer();
    render(
      <BridgeProvider bridge={phoneBridge(updates).bridge} lastSeen={lastSeen}>
        <GameProvider
          server={server}
          tokens={memoryTokens()}
          localSave={memorySave(null)}
          storage={memoryStorage()}
          syncMs={20}
        >
          <App />
        </GameProvider>
      </BridgeProvider>,
    );
    await screen.findByTestId('cash');
    server.refuse = new ApiError(503, 'SERVER_OLD');
    await screen.findByRole('alertdialog', { name: 'Sunucu güncelleniyor' });
    server.refuse = new ApiError(426, 'UPDATE_REQUIRED');
    await screen.findByRole('alertdialog', { name: 'Yeni sürüm yükleniyor' });
    server.refuse = null;
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});
