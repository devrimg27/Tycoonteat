import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  advance,
  buildFacility,
  newGame,
  noSanctions,
  type Facility,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { facilityLine, siteChoices, siteRuleText } from '../src/components/InvestmentsPanel';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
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
    investmentTier: 5,
    ledger: { ...s.ledger, openingCash: s.ledger.openingCash + cash - s.cash },
  };
}

/** A rich company whose quarry in Şile meets a protest, advanced to when it starts. */
function protested(s: GameState): GameState {
  const base = rich(s);
  for (let rngState = 1; ; rngState++) {
    const built = buildFacility({ ...base, rngState }, 'quarry', 'istanbul-sile');
    const f = Object.values(built.facilities).at(-1) as Facility;
    if (f.protest !== null) return advance(built, f.protest.atMs - built.nowMs);
  }
}

function banned(s: GameState): GameState {
  return {
    ...rich(s),
    sanctions: { ...noSanctions(), offences: 1, banUntilMs: 30 * DAY, lastFine: 10_000_000_000n },
  };
}

describe('location helpers', () => {
  it('writes each location rule', () => {
    expect(siteRuleText('park')).toBe('Her ilçede kurulabilir.');
    expect(siteRuleText('hospital')).toBe('En az 100.000 nüfuslu ilçelerde.');
    expect(siteRuleText('technopark')).toBe(
      'Yalnızca orta ve büyük illerde. En az 100.000 nüfuslu ilçelerde.',
    );
    expect(siteRuleText('thermal_plant')).toMatch(/^Yalnızca şu illerde: Adana, Ankara, Bartın/);
    expect(siteRuleText('quarry')).toBe('km² başına 200 kişiden seyrek ilçelerde.');
  });

  it('offers the allowed districts, the lowest protest risk first', () => {
    const s = rich(newGame({ seed: 3, companyName: 'A' }));
    expect(siteChoices(s, 'cement_plant').slice(0, 2)).toEqual([
      'istanbul-arnavutkoy',
      'istanbul-beykoz',
    ]);
    expect(siteChoices(s, 'thermal_plant')).toEqual([]);
  });

  it('describes every facility state', () => {
    const s = protested(newGame({ seed: 3, companyName: 'A' }));
    const f = Object.values(s.facilities)[0] as Facility;
    expect(facilityLine(s, f)).toBe('Taş ocağı · Şile · protesto nedeniyle durdu');
    const sealed: Facility = { ...f, status: 'sealed', sealedUntilMs: s.nowMs + 12 * DAY };
    expect(facilityLine(s, sealed)).toBe('Taş ocağı · Şile · mühürlü, 12 gün');
    const noDate: Facility = { ...sealed, sealedUntilMs: null };
    expect(facilityLine(s, noDate)).toBe('Taş ocağı · Şile · mühürlü, 0 gün');
    const open: Facility = { ...f, status: 'open', haltedAtMs: null };
    expect(facilityLine(s, open)).toContain('Taş ocağı · Şile · aylık');
  });

  it('writes the protest and ban messages', () => {
    const s = protested(newGame({ seed: 3, companyName: 'A' }));
    const id = Object.keys(s.facilities)[0] as string;
    const msg = (kind: InboxMessage['kind'], over: Partial<InboxMessage> = {}): InboxMessage => ({
      id: 'm',
      atMs: 0,
      kind,
      refId: id,
      amount: 100n,
      read: false,
      ...over,
    });
    expect(messageText(s, msg('protest_started', { detail: 'villagers' }))).toBe(
      'Köylüler Taş ocağı şantiyesini protesto ediyor! İnşaat durdu; talepleri ₺1. Yatırımlar ekranından cevap ver.',
    );
    expect(messageText(s, msg('protest_started', { detail: 'residents', amount: null }))).toMatch(
      /^Mahalle sakinleri .* ₺0\./,
    );
    expect(messageText(s, msg('protest_settled'))).toContain('uzlaşıldı (₺1)');
    expect(messageText(s, msg('protest_court', { detail: 'auto' }))).toContain(
      'cevap verilmedi; dava açıldı',
    );
    expect(messageText(s, msg('protest_court'))).toContain('mahkemeye taşındı');
    expect(messageText(s, msg('protest_cheated'))).toContain('sahte ÇED raporu');
    expect(messageText(s, msg('court_verdict', { detail: 'won' }))).toBe(
      'Taş ocağı davası kazanıldı. İnşaat devam ediyor.',
    );
    expect(messageText(s, msg('court_verdict', { detail: 'lost' }))).toContain('₺1 tazminat');
    expect(messageText(s, msg('inspection_clean'))).toBe('Taş ocağı denetiminden temiz çıkıldı.');
    expect(messageText(s, msg('cheat_caught', { detail: '30' }))).toContain(
      '30 gün ihale ve ağır sanayi yasağı',
    );
    expect(messageText(s, msg('cheat_caught', { amount: null }))).toContain('0 gün');
    expect(messageText(s, msg('facility_unsealed'))).toContain('mührü kaldırıldı');
    expect(messageText(s, msg('ban_appeal', { refId: null, detail: 'won' }))).toContain(
      'kabul edildi',
    );
    expect(messageText(s, msg('ban_appeal', { refId: null, detail: 'lost' }))).toContain(
      'reddedildi',
    );
    expect(messageText(s, msg('ban_compensation', { refId: null }))).toContain(
      'Telafi programı başladı (₺1)',
    );
    expect(messageText(s, msg('ban_compensation', { refId: null, amount: null }))).toContain('₺0');
  });
});

describe('Yatırımlar: sites, protests and the ban', () => {
  it('builds a quarry where the player picks, showing the protest risk', async () => {
    const server = renderGame(memoryServer(3, 1_000, rich));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const card = await screen.findByTestId('facility-quarry');
    const select = within(card).getByTestId('site-quarry') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Çatalca', 'Şile']);
    expect(within(card).getByTestId('risk-quarry').textContent).toBe(
      'Protesto riski: %32 (köylüler)',
    );
    fireEvent.change(select, { target: { value: 'istanbul-sile' } });
    fireEvent.click(within(card).getByRole('button'));
    await waitFor(() =>
      expect(screen.getByTestId('your-facilities').textContent).toContain('Taş ocağı · Şile'),
    );
    const state = [...server.games.values()][0]!.state;
    expect(Object.values(state.facilities)[0]!.districtId).toBe('istanbul-sile');
    // A park carries no risk; a thermal plant has no site in İstanbul.
    expect(screen.getByTestId('facility-park').textContent).toContain('Protesto riski yok');
    const thermal = screen.getByTestId('facility-thermal_plant');
    expect(thermal.textContent).toContain('Açık illerinde uygun ilçe yok');
    expect(within(thermal).getByRole('button')).toHaveProperty('disabled', true);
  });

  it('answers a protest by settling', async () => {
    const server = renderGame(memoryServer(3, 1_000, (s) => protested(s)));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const card = await screen.findByTestId('protests');
    expect(card.textContent).toContain('Şile: köylüler Taş ocağı şantiyesini protesto ediyor');
    expect(screen.getByTestId('your-facilities').textContent).toContain('protesto nedeniyle durdu');
    expect(within(card).getByTestId('answer-cheat').textContent).toMatch(/^Hile · ₺/);
    expect(card.textContent).toContain('Yakalanma şansı %40');
    fireEvent.click(within(card).getByTestId('answer-settle'));
    await waitFor(() => expect(screen.queryByTestId('protests')).toBeNull());
    const f = Object.values([...server.games.values()][0]!.state.facilities)[0]!;
    expect(f.protest!.outcome).toBe('settled');
  });

  it('shows a court case and an inspection under way', async () => {
    renderGame(memoryServer(3, 1_000, (s) => protested(s)));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const card = await screen.findByTestId('protests');
    fireEvent.click(within(card).getByTestId('answer-legal'));
    await waitFor(() =>
      expect(screen.getByTestId('protests').textContent).toContain(
        'Taş ocağı · Şile: dava sürüyor, karar 30 gün sonra.',
      ),
    );
  });

  it('shows the inspection after cheating', async () => {
    renderGame(memoryServer(3, 1_000, (s) => protested(s)));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    fireEvent.click(within(await screen.findByTestId('protests')).getByTestId('answer-cheat'));
    await waitFor(() =>
      expect(screen.getByTestId('protests').textContent).toContain(
        'Taş ocağı · Şile: denetim bekleniyor.',
      ),
    );
  });

  it('shows the ban, blocks heavy industry and shortens the ban', async () => {
    const server = renderGame(memoryServer(3, 1_000, banned));
    await screen.findByTestId('cash');
    await go('#/sirketim/yatirimlar');
    const ban = await screen.findByTestId('ban');
    expect(ban.textContent).toContain('30 gün kaldı');
    expect(ban.textContent).toContain('Sicil: 1 ihlal');
    const quarry = within(screen.getByTestId('facility-quarry')).getByRole('button');
    expect(quarry).toHaveProperty('disabled', true);
    expect(quarry.getAttribute('title')).toBe('Yasak sürerken başlatılamaz.');
    expect(within(screen.getByTestId('facility-park')).getByRole('button')).toHaveProperty(
      'disabled',
      false,
    );
    fireEvent.click(within(ban).getByTestId('ban-compensate'));
    await waitFor(() =>
      expect(within(screen.getByTestId('ban')).getByTestId('ban-compensate')).toHaveProperty(
        'disabled',
        true,
      ),
    );
    expect(screen.getByTestId('ban').textContent).toContain('Bu yasakta kullanıldı');
    fireEvent.click(within(screen.getByTestId('ban')).getByTestId('ban-appeal'));
    await waitFor(() =>
      expect([...server.games.values()][0]!.state.sanctions.appealUsed).toBe(true),
    );
  });

  it('keeps a banned company out of tenders', async () => {
    renderGame(memoryServer(3, 1_000, banned));
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    await screen.findByTestId('open-tender');
    expect(screen.getByTestId('tenders-ban').textContent).toContain('30 gün daha');
    expect(screen.getByTestId('tender-banned').textContent).toBe(
      'Yasak sürerken teklif veremezsin.',
    );
    expect(screen.queryByTestId('bid-submit')).toBeNull();
  });
});
