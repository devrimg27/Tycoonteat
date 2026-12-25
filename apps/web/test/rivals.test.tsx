import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AUCTIONS, MEGA_TENDERS, RIVALS, formatTL, managerSalary } from '@tycoon/economy';
import {
  auctionTotal,
  hireManager,
  newGame,
  type GameState,
  type InboxMessage,
  type Plot,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import {
  auctionView,
  grudgePercent,
  poachView,
  raisePercent,
  rivalRows,
  suggestedBid,
} from '../src/game/rivalry';
import { parseConsortiumBoard, parseTenderBoard } from '../src/game/api';
import { gameTimeLeft } from '../src/screens/PlotsScreen';
import { richTab } from '../src/screens/RichListScreen';
import { moneyInput } from '../src/game/money';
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
const AGGRESSIVE = RIVALS.find((r) => r.personality === 'aggressive')!;
const OTHER = RIVALS.find((r) => r.id !== AGGRESSIVE.id)!;

function quietFeed(): () => FeedSocket {
  return () => ({ onopen: null, onmessage: null, onclose: null, close: () => undefined });
}

function renderGame(server: MemoryServer, tokens = memoryTokens()) {
  render(
    <GameProvider
      server={server}
      tokens={tokens}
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

const game = () => newGame({ seed: 3, companyName: 'Rakip Yapı' });

/** The first market plot of the start province (the one the Arsalar screen lists first). */
function firstPlot(s: GameState): Plot {
  return Object.values(s.plots).find(
    (p) => p.owner === 'market' && s.districts[p.districtId]?.provinceId === s.provinces.start,
  )!;
}

/** A rival opened an auction on the first plot (quiet: no new rival moves, no poaching). */
function withAuction(
  s: GameState,
  kind: 'rival' | 'liquidation' = 'rival',
  maxBp = 20_000n,
): GameState {
  const plot = firstPlot(s);
  const opening = plot.askingPrice;
  return {
    ...s,
    cash: 10n ** 13n,
    rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
    plots: {
      ...s.plots,
      [plot.id]: {
        ...plot,
        rival: null,
        auction: {
          kind,
          opening,
          rivalId: AGGRESSIVE.id,
          rivalMax: (opening * maxBp) / 10_000n,
          rivalBid: opening,
          playerBid: null,
          endsAtMs: s.nowMs + AUCTIONS.days * s.msPerGameDay,
        },
      },
    },
  };
}

/** A level-3 manager with a rival's offer waiting. */
function withPoach(s0: GameState): GameState {
  const id = 'c9001';
  const s = hireManager(
    {
      ...s0,
      cash: 10n ** 13n,
      candidates: [
        {
          id,
          name: 'Deniz Kaya',
          role: 'general_manager',
          trait: 'saver',
          level: 3,
          monthlySalary: managerSalary('general_manager', 3, 'saver'),
        },
      ],
    },
    id,
    null,
  );
  const manager = Object.values(s.managers)[0]!;
  return {
    ...s,
    rivalry: {
      ...s.rivalry,
      nextPoachAtMs: Number.MAX_SAFE_INTEGER,
      poach: {
        managerId: manager.id,
        rivalId: AGGRESSIVE.id,
        salary: manager.monthlySalary * 2n,
        raiseBp: 3_000,
        atMs: s.nowMs,
        expiresAtMs: s.nowMs + 7 * s.msPerGameDay,
      },
    },
  };
}

describe('auction helpers', () => {
  it('describe an auction: leader, minimum bid with its fee, and the last day', () => {
    const s = withAuction(game());
    const plot = firstPlot(s);
    const view = auctionView(s, plot)!;
    expect(view).toMatchObject({ kind: 'rival', leader: 'rival', rivalName: AGGRESSIVE.name });
    expect(view.minBid).toBeGreaterThan(plot.auction!.opening);
    expect(view.minTotal).toBe(auctionTotal(view.minBid));
    expect(view.lastDay).toBe(false);
    expect(suggestedBid(view) % 100n).toBe(0n);
    expect(suggestedBid(view)).toBeGreaterThanOrEqual(view.minBid);
    const late = { ...s, nowMs: plot.auction!.endsAtMs - 1 };
    expect(auctionView(late, plot)!.lastDay).toBe(true);
    expect(auctionView(s, { ...plot, auction: null })).toBeNull();
    const nobody = { ...plot, auction: { ...plot.auction!, rivalId: null, rivalBid: null } };
    expect(auctionView(s, nobody)).toMatchObject({ leader: null, rivalName: '' });
    expect(moneyInput('12')).toBe(1_200n);
    expect(moneyInput('0')).toBeNull();
    expect(gameTimeLeft(2 * DAY + DAY / 4, DAY)).toBe('2 gün 6 sa');
    expect(gameTimeLeft(DAY / 2, DAY)).toBe('12 sa');
  });
});

describe('Arsalar auctions', () => {
  it('show the auction and take a bid; the company then leads', async () => {
    const server = renderGame(memoryServer(3, 1_000, (s) => withAuction(s, 'rival', 10_000n)));
    await go('#/arsalar');
    const box = await screen.findByTestId('auction');
    expect(within(box).getByTestId('auction-leader').textContent).toContain(AGGRESSIVE.name);
    // No haggling while it runs.
    const card = box.closest('article')!;
    expect(within(card as HTMLElement).queryByText(tr.plots.negotiate)).toBeNull();
    fireEvent.change(within(box).getByTestId('auction-amount'), { target: { value: '1' } });
    expect(within(box).getByText(/^En az/)).toBeTruthy();
    expect((within(box).getByTestId('auction-submit') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(box).getByTestId('auction-amount'), { target: { value: '' } });
    fireEvent.click(within(box).getByTestId('auction-submit'));
    await waitFor(() =>
      expect(within(box).getByTestId('auction-leader').textContent).toContain(tr.auction.you),
    );
    // The rival answered up to its max (twice the opening) or the company leads.
    const g = [...server.games.values()][0]!;
    const auction = Object.values(g.state.plots).find((p) => p.auction !== null)!.auction!;
    expect(auction.playerBid).not.toBeNull();
  });

  it('label a liquidation sale and warn when the company cannot pay', async () => {
    renderGame(memoryServer(3, 1_000, (s) => ({ ...withAuction(s, 'liquidation'), cash: 0n })));
    await go('#/arsalar');
    const box = await screen.findByTestId('auction');
    expect(box.textContent).toContain(tr.auction.liquidation);
    expect(box.textContent).toContain(tr.auction.noCash);
  });
});

describe('Rakipler', () => {
  it('lists every rival company, the angriest first, with the one that targets the company', async () => {
    const angry = (s: GameState): GameState => ({
      ...s,
      rivalry: {
        ...s.rivalry,
        nextPoachAtMs: Number.MAX_SAFE_INTEGER,
        arms: {
          ...s.rivalry.arms,
          [AGGRESSIVE.id]: {
            ...s.rivalry.arms[AGGRESSIVE.id]!,
            grudgeBp: 7_000,
            grudgeAtMs: s.nowMs,
          },
          [OTHER.id]: {
            ...s.rivalry.arms[OTHER.id]!,
            status: 'bankrupt',
            cash: 0n,
            refoundAtMs: s.nowMs + 10 * s.msPerGameDay,
            bankruptcies: 1,
          },
        },
      },
    });
    const rows = rivalRows(angry(game()));
    expect(rows).toHaveLength(RIVALS.length);
    expect(rows[0]).toMatchObject({ id: AGGRESSIVE.id, targets: true });
    expect(rows.find((r) => r.id === OTHER.id)).toMatchObject({
      status: 'bankrupt',
      refoundDays: 10,
    });
    expect(grudgePercent(0)).toBe(0);
    expect(grudgePercent(100_000)).toBe(100);
    expect(richTab('#/zenginler/rakipler')).toBe('rivals');
    renderGame(memoryServer(3, 1_000, angry));
    await go('#/zenginler/rakipler');
    const list = await screen.findByTestId('rivals');
    const card = within(list).getByTestId(`rival-${AGGRESSIVE.id}`);
    expect(within(card).getByTestId('rival-targets')).toBeTruthy();
    expect(within(card).getByTestId('grudge').textContent).toBe('çok yüksek');
    expect(within(list).getByTestId(`rival-${OTHER.id}`).textContent).toContain(tr.rivals.bankrupt);
    expect(tr.rivals.grudgeLevel(1_500)).toBe('var');
    expect(tr.rivals.grudgeLevel(3_500)).toBe('yüksek');
    expect(tr.rivals.grudgeLevel(0)).toBe('yok');
  });
});

describe('poaching', () => {
  it('shows the offer; matching keeps the manager on the new salary', async () => {
    const s = withPoach(game());
    const view = poachView(s)!;
    expect(view).toMatchObject({
      managerName: 'Deniz Kaya',
      rivalName: AGGRESSIVE.name,
      daysLeft: 7,
    });
    expect(raisePercent(3_000)).toBe('30');
    expect(poachView({ ...s, nowMs: s.rivalry.poach!.expiresAtMs })).toBeNull();
    expect(poachView({ ...s, managers: {} })).toBeNull();
    expect(poachView({ ...s, rivalry: { ...s.rivalry, poach: null } })).toBeNull();
    const server = renderGame(memoryServer(3, 1_000, withPoach));
    await go('#/sirketim');
    const card = await screen.findByTestId('poach-card');
    expect(card.textContent).toContain('Deniz Kaya');
    fireEvent.click(within(card).getByTestId('poach-match'));
    await waitFor(() => expect(screen.queryByTestId('poach-card')).toBeNull());
    const g = [...server.games.values()][0]!;
    expect(Object.values(g.state.managers)[0]!.monthlySalary).toBe(view.salary);
  });

  it('lets the manager go when declined', async () => {
    const server = renderGame(memoryServer(3, 1_000, withPoach));
    await go('#/sirketim');
    fireEvent.click(await screen.findByTestId('poach-decline'));
    await waitFor(() => expect(screen.queryByTestId('poach-card')).toBeNull());
    expect(Object.keys([...server.games.values()][0]!.state.managers)).toHaveLength(0);
  });
});

describe('consortium tenders', () => {
  it('open a consortium, show its invite code, let a partner join, and bid as the leader', async () => {
    const server = memoryServer(3, 1_000, (s) => ({
      ...s,
      rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
    }));
    renderGame(server);
    await go('#/piyasa/ihale');
    const section = await screen.findByTestId('consortium-section');
    const tender = await within(section).findByTestId('mega-tender');
    expect(tender.textContent).toContain(tr.tenders.kinds[server.mega.spec.kind]);
    fireEvent.click(within(tender).getByTestId('consortium-create'));
    const code = await within(tender).findByTestId('consortium-code-shown');
    expect(code.textContent).toMatch(/^KNS/);
    expect(within(tender).getByText(tr.tenders.consortium.needMembers(2))).toBeTruthy();
    // The leader breaks it up while nobody joined.
    fireEvent.click(within(tender).getByTestId('consortium-leave'));
    await waitFor(() => expect(within(tender).queryByTestId('consortium')).toBeNull());
    expect(server.mega.consortia.size).toBe(0);
    fireEvent.click(within(tender).getByTestId('consortium-create'));
    const again = await within(tender).findByTestId('consortium-code-shown');
    // A partner joins through the API with 40 %; the board shows it after a reload.
    const partner = await server.guest('Ortak Yapı', 'istanbul');
    await server.joinConsortium(partner.token, again.textContent!, 4_000);
    await go('#/piyasa/borsa');
    await go('#/piyasa/ihale');
    const fresh = await screen.findByTestId('mega-tender');
    await within(fresh).findByText('Ortak Yapı');
    expect(fresh.textContent).toContain('%60');
    const amount = within(fresh).getByTestId('consortium-amount');
    fireEvent.change(amount, { target: { value: (server.mega.spec.floor / 100n).toString() } });
    fireEvent.click(within(fresh).getByTestId('consortium-submit'));
    await within(fresh).findByTestId('consortium-bid');
    expect([...server.mega.consortia.values()][0]!.bid).toBe(server.mega.spec.floor);
    expect(within(fresh).queryByTestId('consortium-leave')).toBeNull();
  });

  it('joins a consortium by code, and shows refusals in Turkish', async () => {
    const server = memoryServer(3, 1_000);
    const leader = await server.guest('Lider Yapı', 'istanbul');
    const code = await server.createConsortium(leader.token, server.mega.id);
    renderGame(server);
    await go('#/piyasa/ihale');
    const tender = await screen.findByTestId('mega-tender');
    fireEvent.change(within(tender).getByTestId('consortium-code'), {
      target: { value: 'zzzzzz' },
    });
    fireEvent.click(within(tender).getByTestId('consortium-join'));
    expect(await within(tender).findByText(tr.errors.NO_CONSORTIUM)).toBeTruthy();
    fireEvent.change(within(tender).getByTestId('consortium-code'), { target: { value: code } });
    fireEvent.change(within(tender).getByTestId('consortium-share'), { target: { value: '95' } });
    fireEvent.click(within(tender).getByTestId('consortium-join'));
    expect(await within(tender).findByText(tr.errors.BAD_SHARE)).toBeTruthy();
    fireEvent.change(within(tender).getByTestId('consortium-share'), { target: { value: '30' } });
    fireEvent.click(within(tender).getByTestId('consortium-join'));
    const shown = await within(tender).findByTestId('consortium');
    expect(shown.textContent).toContain('Lider Yapı');
    expect(shown.textContent).toContain(tr.tenders.consortium.leaderBids);
    expect(MEGA_TENDERS.members[1]).toBe(4);
  });

  it('parse boards with consortia, targeted bids and consortium winners', () => {
    const t = {
      id: 1,
      kind: 'stadium',
      districtId: 'istanbul-kadikoy',
      m2: 50_000,
      durationDays: 300,
      estimate: '100',
      ceiling: '120',
      floor: '80',
      opensAtMs: 0,
      closesAtMs: 10,
      status: 'awarded',
      bidders: 3,
      yourBid: null,
      targetedBy: 'Kartal Holding',
      winner: { name: 'Lider', you: true, rival: false, consortium: true },
      winningBid: '90',
    };
    const board = parseConsortiumBoard({
      atMs: 0,
      minReputationBp: 0,
      intervalMs: 1,
      members: [2, 4],
      minShareBp: 1_000,
      tenders: [
        { ...t, consortium: null },
        {
          ...t,
          consortium: {
            code: 'ABCDEF',
            status: 'bid',
            youLead: true,
            members: [{ name: 'Lider', shareBp: 10_000, leader: true, you: true }],
            bid: '90',
          },
        },
      ],
    });
    expect(board.tenders[0]!.consortium).toBeNull();
    expect(board.tenders[1]!.consortium!.bid).toBe(90n);
    expect(board.tenders[0]!.targetedBy).toBe('Kartal Holding');
    const { targetedBy: _, ...old } = t;
    expect(
      parseTenderBoard({ atMs: 0, minReputationBp: 0, intervalMs: 1, tenders: [old] }).tenders[0]!
        .targetedBy,
    ).toBeNull();
  });
});

describe('inbox texts', () => {
  it('tell of auctions, bankruptcies and poaching in Turkish', () => {
    const s = withPoach(withAuction(game()));
    const plot = firstPlot(s);
    const manager = Object.values(s.managers)[0]!;
    const m = (kind: InboxMessage['kind'], refId: string, amount: bigint | null, detail?: string) =>
      messageText(s, {
        id: 'x',
        kind,
        atMs: 0,
        refId,
        amount,
        read: false,
        ...(detail === undefined ? {} : { detail }),
      } as InboxMessage);
    expect(m('auction_open', plot.id, 100n, AGGRESSIVE.id)).toContain('açık artırma başlattı');
    expect(m('auction_open', plot.id, 100n, '')).toContain('iflas satışında');
    expect(m('auction_won', plot.id, 100n, '')).toContain('kazandın');
    expect(m('auction_lost', plot.id, 100n, AGGRESSIVE.id)).toContain(AGGRESSIVE.name);
    expect(m('rival_bankrupt', AGGRESSIVE.id, 2n, AGGRESSIVE.id)).toContain('2 arsası');
    expect(m('rival_bankrupt', AGGRESSIVE.id, 0n, AGGRESSIVE.id)).toBe(
      `${AGGRESSIVE.name} inşaat şirketi iflas etti!`,
    );
    expect(m('rival_refounded', AGGRESSIVE.id, 100n, AGGRESSIVE.id)).toContain('yeni bir');
    expect(m('poach_offer', manager.id, 100n, AGGRESSIVE.id)).toContain('Deniz Kaya');
    expect(m('manager_kept', manager.id, 100n, AGGRESSIVE.id)).toContain(formatTL(100n));
    expect(m('manager_poached', manager.id, 100n, `${AGGRESSIVE.id}:Deniz Kaya`)).toBe(
      `Deniz Kaya, ${AGGRESSIVE.name} şirketine geçti.`,
    );
    expect(m('manager_kept', 'gone', null)).toContain('kalıyor');
    expect(m('manager_poached', 'gone', null)).toBe(',  şirketine geçti.');
    expect(m('poach_offer', 'gone', null)).toContain('teklif etti');
  });
});
