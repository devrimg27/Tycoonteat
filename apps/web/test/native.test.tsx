/**
 * Part 12: the device layer. Back button walking, the browser and app bridges, the opt-in
 * construction notices, the last-seen store and the "sen yokken" card on resume.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { buyPlot, newGame, saveGame, startProject, type GameState } from '@tycoon/game-core';
import { useState } from 'react';
import { AwayCard, awayLines } from '../src/components/AwayCard';
import { NotifyCard } from '../src/components/NotifyCard';
import { GameProvider } from '../src/game/GameContext';
import { backTarget, handleBack, useBackLayer } from '../src/native/back';
import {
  webBridge,
  type NativeBridge,
  type NoticePermission,
  type Notifier,
  type ScheduledNotice,
} from '../src/native/bridge';
import { BridgeProvider } from '../src/native/BridgeContext';
import { deviceBridge } from '../src/native/device';
import { indexedDbLastSeen, type LastSeenStore } from '../src/native/lastSeen';
import {
  constructionNotices,
  MAX_NOTICES,
  NOTIFY_KEY,
  notifyEnabled,
  scheduleNotices,
  setNotifyEnabled,
} from '../src/native/notices';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

vi.mock('../src/native/capacitor', () => ({
  capacitorBridge: (): NativeBridge => ({ ...webBridge(), native: true }),
}));

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const DAY = 60_000;

/** A game with one construction site in Kadıköy. */
function siteState(): GameState {
  let s = newGame({ seed: 12, companyName: 'Site A.Ş.' });
  s = { ...s, cash: s.cash * 20n };
  const plot = Object.values(s.plots).find(
    (p) => p.districtId === 'istanbul-kadikoy' && p.owner === 'market',
  )!;
  s = buyPlot(s, plot.id);
  return startProject(s, {
    plotId: plot.id,
    mix: { '1+1': 4, '2+1': 2, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
}

/** A notifier that records what it is asked. */
function fakeNotifier(permission: NoticePermission, grant = true) {
  const calls: string[] = [];
  let pending: readonly ScheduledNotice[] = [];
  let current = permission;
  const notifier: Notifier = {
    permission: async () => current,
    request: async () => {
      calls.push('request');
      current = grant ? 'granted' : 'denied';
      return grant;
    },
    replaceAll: async (notices) => {
      calls.push(`replace ${notices.length}`);
      pending = notices;
    },
    cancelAll: async () => {
      calls.push('cancel');
      pending = [];
    },
  };
  return {
    notifier,
    calls,
    pending: () => pending,
    revoke: () => {
      current = 'denied';
    },
  };
}

/** A bridge the test drives: pause, resume and back by hand. */
function fakeBridge(notifier: Notifier | null = null) {
  const listeners = {
    pause: new Set<() => void>(),
    resume: new Set<() => void>(),
    back: new Set<() => void>(),
  };
  const on = (set: Set<() => void>) => (l: () => void) => {
    set.add(l);
    return () => set.delete(l);
  };
  const fire = (set: Set<() => void>) => set.forEach((l) => l());
  const bridge: NativeBridge = {
    native: true,
    onPause: on(listeners.pause),
    onResume: on(listeners.resume),
    onBack: on(listeners.back),
    exit: vi.fn(),
    ready: vi.fn(),
    notifier,
    store: null,
    updates: null,
  };
  return {
    bridge,
    pause: () => fire(listeners.pause),
    resume: () => fire(listeners.resume),
  };
}

function memoryLastSeen(): LastSeenStore & { value: { accountId: string; json: string } | null } {
  const store = {
    value: null as { accountId: string; json: string } | null,
    load: async () => store.value,
    save: async (seen: { accountId: string; json: string }) => {
      store.value = seen;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

describe('back button', () => {
  it('goes up one level, then home, then leaves', () => {
    expect(backTarget('#/projeler/pr4')).toBe('#/projeler');
    expect(backTarget('#/piyasa/borsa')).toBe('#/piyasa');
    expect(backTarget('#/arsalar')).toBe('#/sehrim');
    expect(backTarget('#/sehrim')).toBeNull();
    expect(backTarget('')).toBeNull();
    const location = { hash: '#/arsalar' };
    const exit = vi.fn();
    handleBack(location, exit);
    expect(location.hash).toBe('#/sehrim');
    handleBack(location, exit);
    expect(exit).toHaveBeenCalledOnce();
  });

  it('closes open layers first, newest first, and forgets closed ones', () => {
    const first = vi.fn();
    const second = vi.fn();
    const one = renderHook(({ open }) => useBackLayer(open, first), {
      initialProps: { open: true },
    });
    const two = renderHook(({ open }) => useBackLayer(open, second), {
      initialProps: { open: true },
    });
    const location = { hash: '#/arsalar' };
    handleBack(location, vi.fn());
    expect(second).toHaveBeenCalledOnce();
    two.rerender({ open: false });
    handleBack(location, vi.fn());
    expect(first).toHaveBeenCalledOnce();
    one.unmount();
    two.unmount();
    handleBack(location, vi.fn());
    expect(location.hash).toBe('#/sehrim');
  });
});

describe('bridges', () => {
  it('follows page visibility in a browser and has no back button or notifier', () => {
    let visibility: DocumentVisibilityState = 'visible';
    const doc = new EventTarget() as unknown as Document;
    Object.defineProperty(doc, 'visibilityState', { get: () => visibility });
    const bridge = webBridge(doc);
    const seen: string[] = [];
    const offPause = bridge.onPause(() => seen.push('pause'));
    const offResume = bridge.onResume(() => seen.push('resume'));
    visibility = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    visibility = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    offPause();
    offResume();
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(seen).toEqual(['pause', 'resume']);
    expect(bridge.native).toBe(false);
    expect(bridge.notifier).toBeNull();
    bridge.onBack(() => seen.push('back'))();
    bridge.exit();
    bridge.ready();
    expect(seen).toHaveLength(2);
  });

  it('loads the app bridge only inside the app', async () => {
    expect((await deviceBridge(() => false)).native).toBe(false);
    expect((await deviceBridge(() => true)).native).toBe(true);
    expect((await deviceBridge()).native).toBe(false);
  });
});

describe('construction notices', () => {
  it('are off until the player turns them on', () => {
    const storage = memoryStorage();
    expect(notifyEnabled(storage)).toBe(false);
    setNotifyEnabled(storage, true);
    expect(storage.getItem(NOTIFY_KEY)).toBe('on');
    setNotifyEnabled(storage, false);
    expect(notifyEnabled(storage)).toBe(false);
  });

  it('come at the real time each site finishes, at most MAX_NOTICES', () => {
    const state = siteState();
    const notices = constructionNotices(state, 5_000);
    expect(notices).toHaveLength(1);
    const project = Object.values(state.projects)[0]!;
    const inGameMs = project.finishAtMs - state.nowMs;
    expect(notices[0]!.atMs).toBe(5_000 + inGameMs);
    expect(notices[0]!.title).toBe('İnşaat bitti');
    expect(notices[0]!.body).toContain('Kadıköy');
    expect(MAX_NOTICES).toBeGreaterThan(0);
  });

  it('are scheduled only when opted in and allowed', async () => {
    const state = siteState();
    const storage = memoryStorage();
    const denied = fakeNotifier('denied');
    setNotifyEnabled(storage, true);
    await scheduleNotices(denied.notifier, storage, state, 0);
    expect(denied.calls).toEqual(['cancel']);
    const granted = fakeNotifier('granted');
    await scheduleNotices(granted.notifier, storage, state, 0);
    expect(granted.calls).toEqual(['replace 1']);
    setNotifyEnabled(storage, false);
    await scheduleNotices(granted.notifier, storage, state, 0);
    expect(granted.pending()).toHaveLength(0);
  });
});

describe('last seen store', () => {
  it('keeps one game in IndexedDB', async () => {
    const store = indexedDbLastSeen();
    expect(await store.load()).toBeNull();
    await store.save({ accountId: 'a', json: '{}' });
    expect(await store.load()).toEqual({ accountId: 'a', json: '{}' });
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});

describe('NotifyCard', () => {
  function show(notifier: Notifier | null, storage = memoryStorage()) {
    render(
      <BridgeProvider bridge={fakeBridge(notifier).bridge} lastSeen={memoryLastSeen()}>
        <NotifyCard storage={storage} />
      </BridgeProvider>,
    );
    return storage;
  }

  it('says where notices work in a browser', () => {
    show(null);
    expect(screen.getByTestId('notify-web').textContent).toContain('mobil uygulamada');
  });

  it('asks the permission when turned on and cancels when turned off', async () => {
    const fake = fakeNotifier('prompt');
    const storage = show(fake.notifier);
    const toggle = screen.getByTestId('notify-toggle') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(true));
    expect(notifyEnabled(storage)).toBe(true);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(false));
    expect(fake.calls).toEqual(['request', 'cancel']);
  });

  it('stays off and explains when the phone refuses', async () => {
    const fake = fakeNotifier('prompt', false);
    show(fake.notifier);
    fireEvent.click(screen.getByTestId('notify-toggle'));
    expect(await screen.findByTestId('notify-denied')).toBeTruthy();
    expect((screen.getByTestId('notify-toggle') as HTMLInputElement).checked).toBe(false);
  });

  it('turns off when the permission was taken away in the settings', async () => {
    const fake = fakeNotifier('granted');
    fake.revoke();
    const storage = memoryStorage();
    setNotifyEnabled(storage, true);
    show(fake.notifier, storage);
    expect(await screen.findByTestId('notify-denied')).toBeTruthy();
    expect(notifyEnabled(storage)).toBe(false);
  });
});

describe('AwayCard', () => {
  function Harness({
    device,
    lastSeen,
    storage,
    server,
  }: {
    device: ReturnType<typeof fakeBridge>;
    lastSeen: LastSeenStore;
    storage: ReturnType<typeof memoryStorage>;
    server: ReturnType<typeof memoryServer>;
  }) {
    const [save] = useState(() => memorySave({ json: saveGame(siteState()), savedAtRealMs: 0 }));
    return (
      <BridgeProvider bridge={device.bridge} lastSeen={lastSeen}>
        <GameProvider
          server={server}
          tokens={memoryTokens()}
          localSave={save}
          storage={memoryStorage()}
        >
          <AwayCard storage={storage} />
        </GameProvider>
      </BridgeProvider>
    );
  }

  it('sums up the time away on resume and schedules opted-in notices on pause', async () => {
    const fake = fakeNotifier('granted');
    const device = fakeBridge(fake.notifier);
    const lastSeen = memoryLastSeen();
    const storage = memoryStorage();
    setNotifyEnabled(storage, true);
    const server = memoryServer(3, 1_000);
    render(<Harness device={device} lastSeen={lastSeen} storage={storage} server={server} />);
    await waitFor(() => expect(server.games.size).toBe(1));
    await waitFor(() => expect(server.calls).toContain('importSave'));
    act(() => device.pause());
    await waitFor(() => expect(lastSeen.value).not.toBeNull());
    expect(fake.calls).toContain('replace 1');

    server.clock.now += 200 * DAY;
    const started = performance.now();
    act(() => device.resume());
    const card = await screen.findByTestId('away-card');
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(screen.getByTestId('away-days').textContent).toMatch(/oyun günü geçti/);
    expect(card.textContent).toContain('1 inşaat bitti');
    expect(fake.calls.at(-1)).toBe('cancel');
    expect(lastSeen.value).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Devam et' }));
    expect(screen.queryByTestId('away-card')).toBeNull();
  });

  it('compares with the kept game after the system closed the app', async () => {
    const device = fakeBridge();
    const lastSeen = memoryLastSeen();
    const server = memoryServer(3, 1_000);
    render(
      <Harness device={device} lastSeen={lastSeen} storage={memoryStorage()} server={server} />,
    );
    await waitFor(() => expect(server.calls).toContain('importSave'));
    cleanup();
    // The kept game is the one before; the server has moved on since.
    const accountId = [...server.tokens.values()][0]!;
    const before = server.games.get(accountId)!.state;
    lastSeen.value = { accountId, json: saveGame(before) };
    server.clock.now += 3 * DAY;
    render(
      <BridgeProvider bridge={device.bridge} lastSeen={lastSeen}>
        <GameProvider
          server={server}
          tokens={memoryTokens([...server.tokens.keys()][0]!)}
          localSave={memorySave(null)}
          storage={memoryStorage()}
        >
          <AwayCard storage={memoryStorage()} />
        </GameProvider>
      </BridgeProvider>,
    );
    expect(await screen.findByTestId('away-card')).toBeTruthy();
    expect(lastSeen.value).toBeNull();
  });

  it('lists what happened, most important first', () => {
    expect(
      awayLines({
        days: 2,
        cashDelta: 1n,
        netWorthDelta: -1n,
        finishedProjects: ['a', 'b'],
        unitsSold: 3,
        salesTotal: 300_00n,
        rentTotal: 5_00n,
        dividendTotal: 7_00n,
        facilityIncome: 9_00n,
        facilitiesOpened: 1,
        contractsDone: 1,
        rivalPurchases: 2,
        problems: 4,
        siteEvents: 5,
      } as Parameters<typeof awayLines>[0]),
    ).toEqual([
      '2 inşaat bitti',
      '3 daire satıldı · ₺300',
      'Kira geliri: ₺5',
      '1 tesis açıldı',
      'Tesis geliri: ₺9',
      'Temettü geliri: ₺7',
      '1 ihale işi tamamlandı ve ödendi',
      'Rakip holdingler 2 arsa aldı',
      '4 sorun seni bekliyor (şikâyet, kusur, gecikmiş ödeme)',
      '5 şantiye olayı yaşandı',
    ]);
  });
});
