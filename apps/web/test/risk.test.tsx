import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { formatTL } from '@tycoon/economy';
import {
  advance,
  buyPlot,
  daskQuote,
  newGame,
  siteQuote,
  startProject,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { buildingRows, crisisRows, cycleView, quakeRows, siteRows } from '../src/game/hazards';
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

const game = () => newGame({ seed: 3, companyName: 'Risk Yapı' });

/** A rich company with one project: finished (with a building) when `finish` is set. */
function withProject(state: GameState, finish: boolean): GameState {
  let s: GameState = {
    ...state,
    cash: 10n ** 14n,
    hazards: { ...state.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
  };
  const plot = Object.values(s.plots).find((p) => p.owner === 'market' && p.spec.areaM2 > 800)!;
  s = startProject(buyPlot(s, plot.id), {
    plotId: plot.id,
    mix: { '1+1': 4, '2+1': 0, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  if (!finish) return s;
  const project = Object.values(s.projects)[0]!;
  return advance(s, project.finishAtMs - s.nowMs);
}

describe('risk helpers', () => {
  it('show the cycle phase, its price and demand, and the days to the next phase', () => {
    const view = cycleView(game());
    expect(view.phase).toBe('rise');
    expect(view.daysToNext).toBeGreaterThan(0);
    expect(view.price).toMatch(/^(%0|[+−]%)/);
    const flat: GameState = {
      ...game(),
      hazards: { ...game().hazards, cycle: { ...game().hazards.cycle, priceAmpBp: 0 } },
    };
    expect(cycleView(flat).price).toBe('%0');
  });

  it('list running crises and the last quakes', () => {
    const s = game();
    expect(crisisRows(s)).toEqual([]);
    const struck: GameState = {
      ...s,
      hazards: {
        ...s.hazards,
        active: [
          {
            kind: 'materials',
            startMs: 0,
            untilMs: 30 * 60_000,
            costBp: 2_500,
            loanRateBp: 0,
            demandCutBp: 0,
          },
          {
            kind: 'rates',
            startMs: 0,
            untilMs: 61 * 60_000,
            costBp: 0,
            loanRateBp: 700,
            demandCutBp: 2_000,
          },
        ],
        quakes: [
          { atMs: 0, provinceId: 'istanbul', magnitude: 62, damaged: 0, loss: 0n, paid: 0n },
          { atMs: 5, provinceId: 'istanbul', magnitude: 70, damaged: 2, loss: 500n, paid: 100n },
        ],
      },
    };
    expect(crisisRows(struck)).toEqual([
      { kind: 'materials', text: 'İnşaat ve yatırım maliyeti %25 fazla.', daysLeft: 30 },
      { kind: 'rates', text: 'Kredi faizi %7 puan yüksek, alıcı ve kiracı %20 az.', daysLeft: 61 },
    ]);
    const quakes = quakeRows(struck);
    expect(quakes.map((q) => q.size)).toEqual(['7,0', '6,2']);
    expect(quakes[0]!.province).toBe('İstanbul');
  });

  it('list buildings to insure and sites under construction', () => {
    const site = withProject(game(), false);
    expect(buildingRows(site)).toEqual([]);
    const [row] = siteRows(site);
    expect(row!.insured).toBe(false);
    expect(row!.premium).toBe(siteQuote(site, row!.id));
    const done = withProject(game(), true);
    const [building] = buildingRows(done);
    expect(building!.risk).toBe('high');
    expect(building!.daysLeft).toBeNull();
    expect(building!.damage).toBeNull();
    expect(building!.quote.value).toBe(daskQuote(done, building!.id).value);
    expect(siteRows(done)).toEqual([]);
  });

  it('word the crisis, quake and insurance messages', () => {
    const s = game();
    const msg = (kind: InboxMessage['kind'], detail: string | undefined, amount: bigint | null) =>
      messageText(s, {
        id: 'm1',
        atMs: 0,
        kind,
        refId: null,
        amount,
        read: false,
        ...(detail === undefined ? {} : { detail }),
      });
    expect(msg('crisis', 'materials:3000:45', null)).toBe(
      'Malzeme krizi! İnşaat ve yatırım maliyetleri 45 gün boyunca %30 arttı; süren şantiyeler kalan işin farkını ödedi.',
    );
    expect(msg('crisis', 'rates:800:90', null)).toContain('Faiz şoku!');
    expect(msg('quake', 'istanbul:68:3', 1_000_000n)).toBe(
      `İstanbul'da 6,8 büyüklüğünde deprem! 3 bina ya da şantiye hasar gördü, toplam zarar ${formatTL(1_000_000n)}.`,
    );
    expect(msg('quake', 'istanbul:58:0', 0n)).toContain('zarar gelmedi');
    expect(msg('insurance_paid', undefined, 5_000n)).toBe(
      `Sigorta ödedi: ${formatTL(5_000n)} hesabına yattı.`,
    );
  });
});

describe('Şirketim → Risk ve sigorta', () => {
  it('shows the cycle and no crisis, and buys DASK on a building', async () => {
    renderGame(memoryServer(3, 1_000, (s) => withProject(s, true)));
    await screen.findByTestId('cash');
    await go('#/sirketim/sigorta');
    expect((await screen.findByTestId('cycle-phase')).textContent).toMatch(
      /^(Dip|Yükseliş|Zirve|Düşüş)$/,
    );
    expect(screen.getByTestId('crisis-none').textContent).toBe(tr.risk.crisis.none);
    const card = screen.getByTestId('dask-card');
    const buy = within(card).getByText(/DASK yaptır/);
    fireEvent.click(buy);
    await waitFor(() => expect(within(card).getByText(/DASK: 360 gün/)).toBeTruthy());
    expect(within(card).queryByText(/DASK yaptır/)).toBeNull();
  });

  it('repairs a damaged building, which blocks its units until then', async () => {
    const server = memoryServer(3, 1_000, (s) => {
      const done = withProject(s, true);
      const building = Object.values(done.buildings)[0]!;
      return {
        ...done,
        insurance: {
          ...done.insurance,
          damage: { [building.id]: { level: 'heavy', repairCost: 1_000_000n, atMs: done.nowMs } },
        },
      };
    });
    renderGame(server);
    await screen.findByTestId('cash');
    await go('#/sirketim/sigorta');
    const card = await screen.findByTestId('dask-card');
    expect(within(card).getByText('Ağır hasar')).toBeTruthy();
    const project = Object.keys([...server.games.values()][0]!.state.projects)[0]!;
    await go(`#/projeler/${project}`);
    const notice = await screen.findByTestId('damage-notice');
    expect(notice.textContent).toContain('Ağır hasar');
    expect(screen.queryAllByText(tr.detail.sell)).toHaveLength(0);
    fireEvent.click(within(notice).getByTestId('damage-repair'));
    await waitFor(() => expect(screen.queryByTestId('damage-notice')).toBeNull());
    expect(screen.getAllByText(tr.detail.sell).length).toBeGreaterThan(0);
  });

  it('insures a site from its project page', async () => {
    const server = memoryServer(3, 1_000, (s) => withProject(s, false));
    renderGame(server);
    await screen.findByTestId('cash');
    const project = Object.keys([...server.games.values()][0]!.state.projects)[0]!;
    await go(`#/projeler/${project}`);
    fireEvent.click(await screen.findByTestId('site-insure'));
    expect((await screen.findByTestId('site-insured')).textContent).toContain('Sigortalı');
    await go('#/sirketim/sigorta');
    expect(within(await screen.findByTestId('site-card')).getByText(/Sigortalı/)).toBeTruthy();
  });
});
