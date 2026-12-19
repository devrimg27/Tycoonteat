import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  advance,
  buyPlot,
  newGame,
  startProject,
  type GameState,
  type InboxMessage,
  type Unit,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { levelProgress } from '../src/components/DevelopmentCard';
import { RENT_LEVELS, leaseText, letUnits } from '../src/components/ProjectDetail';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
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
const KADIKOY = 'istanbul-kadikoy';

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

/** A rich company with a finished, held building in Kadıköy. */
function withBuilding(s: GameState): GameState {
  const base = rich(s);
  const plot = Object.values(base.plots).find(
    (p) => p.districtId === KADIKOY && p.owner === 'market',
  )!;
  const started = startProject(buyPlot(base, plot.id), {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 1, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  const project = Object.values(started.projects)[0]!;
  const calm = {
    ...started,
    projects: {
      [project.id]: { ...project, siteEvents: [], finishAtMs: project.plannedFinishAtMs },
    },
  };
  return advance(calm, project.plannedFinishAtMs - calm.nowMs);
}

describe('development helpers', () => {
  it('fills the progress bar between levels', () => {
    expect(levelProgress(0, 0, 5)).toBe(0);
    expect(levelProgress(3, 0, 5)).toBe(60);
    expect(levelProgress(8, 1, 12)).toBe(42);
    expect(levelProgress(60, 5, null)).toBe(100);
  });

  it('writes the development messages', () => {
    const s = newGame({ seed: 3, companyName: 'A' });
    const msg = (kind: InboxMessage['kind'], over: Partial<InboxMessage> = {}): InboxMessage => ({
      id: 'm',
      atMs: 0,
      kind,
      refId: KADIKOY,
      amount: 1_000n,
      read: false,
      ...over,
    });
    expect(messageText(s, msg('improvement_started', { detail: 'square' }))).toBe(
      'Kadıköy: Meydan ve yeşil alan başladı (₺10).',
    );
    expect(messageText(s, msg('improvement_started', { amount: null }))).toBe(
      'Kadıköy:  başladı (₺0).',
    );
    expect(messageText(s, msg('improvement_done', { detail: 'culture' }))).toContain(
      'Kültür merkezi tamamlandı',
    );
    expect(messageText(s, msg('district_level', { detail: '2' }))).toContain('seviye 2');
    expect(messageText(s, msg('district_level'))).toContain('seviye 0');
  });

  it('describes a lease', () => {
    const s = withBuilding(newGame({ seed: 3, companyName: 'A' }));
    const unit = Object.values(s.units)[0]!;
    expect(leaseText(s, unit)).toBe('');
    const waiting: Unit = {
      ...unit,
      status: 'rented',
      lease: {
        startMs: s.nowMs + 3 * DAY,
        monthlyRent: 900n,
        askedRent: 100_000n,
        premiumBp: 1_000,
        occupancyBp: 8_000,
        collected: 0n,
      },
    };
    expect(leaseText(s, waiting)).toBe('kiracı aranıyor · 3 gün');
    const let1 = { ...waiting, lease: { ...waiting.lease!, startMs: s.nowMs } };
    expect(leaseText(s, let1)).toBe('₺1.000/ay · %80 dolu');
    expect(RENT_LEVELS).toContain(0);
    expect(letUnits(s, Object.values(s.projects)[0]!)).toEqual([]);
  });
});

describe('Arsalar: district development', () => {
  it('shows a district and pays for a neighbourhood project', async () => {
    const server = renderGame(memoryServer(3, 1_000, rich));
    await screen.findByTestId('cash');
    await go('#/arsalar');
    fireEvent.change(await screen.findByRole('combobox', { name: tr.plots.district }), {
      target: { value: KADIKOY },
    });
    const card = await screen.findByTestId('development');
    expect(card.textContent).toContain('İlçe gelişimi · Kadıköy');
    expect(within(card).getByTestId('dev-level').textContent).toBe('Seviye 0/5');
    expect(card.textContent).toContain('0 / 5 puan');
    expect(within(card).getByTestId('improve-streets').textContent).toMatch(/^Yaptır · ₺/);
    fireEvent.click(within(card).getByTestId('improve-streets'));
    await waitFor(() =>
      expect(within(card).getByTestId('improvement-streets').textContent).toContain('Yapılıyor'),
    );
    const state = [...server.games.values()][0]!.state;
    expect(state.districts[KADIKOY]!.dev[0]!.ref).toBe('i:streets');
    expect(within(card).getByTestId('dev-population').textContent).toContain('hedef');
  });

  it('shows a finished project', async () => {
    const done = (s: GameState) => {
      const started = rich(s);
      const district = started.districts[KADIKOY]!;
      return {
        ...started,
        districts: {
          ...started.districts,
          [KADIKOY]: { ...district, dev: [{ ref: 'i:streets', atMs: 0, points: 60 }] },
        },
      };
    };
    renderGame(memoryServer(3, 1_000, done));
    await screen.findByTestId('cash');
    await go('#/arsalar');
    fireEvent.change(await screen.findByRole('combobox', { name: tr.plots.district }), {
      target: { value: KADIKOY },
    });
    const card = await screen.findByTestId('development');
    expect(within(card).getByTestId('dev-level').textContent).toBe('Seviye 5/5');
    expect(card.textContent).toContain('60 puan · en üst seviye');
    expect(card.textContent).toContain('+%20 konut · +%50 lüks');
    expect(within(card).getByTestId('improvement-streets').textContent).toContain('Tamamlandı');
  });
});

describe('Projeler: rents', () => {
  it('lets units at a chosen rent level and updates let units', async () => {
    const server = renderGame(memoryServer(3, 1_000, withBuilding));
    await screen.findByTestId('cash');
    const project = Object.values([...server.games.values()][0]!.state.projects)[0]!;
    await go(`#/projeler/${project.id}`);
    const level = (await screen.findByTestId('rent-level')) as HTMLSelectElement;
    expect([...level.options].map((o) => o.textContent)).toEqual([
      '−%20',
      '−%10',
      'Piyasa',
      '+%10',
      '+%20',
      '+%30',
      '+%50',
    ]);
    expect(screen.getByTestId('rent-preview').textContent).toMatch(
      /^Örnek: ₺.*\/ay · doluluk %100 · kiracı \d+ günde bulunur$/,
    );
    fireEvent.change(level, { target: { value: '2000' } });
    expect(screen.getByTestId('rent-preview').textContent).toContain('doluluk %60');
    expect(screen.getByTestId('rent-update')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: tr.detail.rentAll }));
    await waitFor(() =>
      expect(screen.getByTestId('rent-update').textContent).toBe('Kiraları güncelle (3)'),
    );
    const unit = Object.values([...server.games.values()][0]!.state.units)[0]!;
    expect(unit.lease!.premiumBp).toBe(2_000);
    expect(screen.getByTestId(`unit-${unit.id}`).textContent).toContain('kiracı aranıyor');
    fireEvent.change(level, { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('rent-update'));
    await waitFor(() =>
      expect(Object.values([...server.games.values()][0]!.state.units)[0]!.lease!.premiumBp).toBe(
        0,
      ),
    );
  });

  it('lets one unit from its row', async () => {
    const server = renderGame(memoryServer(3, 1_000, withBuilding));
    await screen.findByTestId('cash');
    const project = Object.values([...server.games.values()][0]!.state.projects)[0]!;
    await go(`#/projeler/${project.id}`);
    fireEvent.change(await screen.findByTestId('rent-level'), { target: { value: '-1000' } });
    const id = project.unitIds[0]!;
    fireEvent.click(
      within(screen.getByTestId(`unit-${id}`)).getByRole('button', { name: 'Kirala' }),
    );
    await waitFor(() =>
      expect([...server.games.values()][0]!.state.units[id]!.lease!.premiumBp).toBe(-1_000),
    );
  });
});
