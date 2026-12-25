/** The owner's panel on a stand-in for its API (the API itself is tested in apps/server). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminApp } from '../admin/AdminApp';
import {
  PanelError,
  httpPanel,
  type LogEntry,
  type Overview,
  type Panel,
  type Player,
} from '../admin/api';
import { BACKUP_LATE_MS, warnings } from '../admin/OverviewPage';
import { ago, errorText, logText } from '../admin/text';

afterEach(cleanup);

const NOW = Date.now();
const OVERVIEW: Overview = {
  atMs: NOW,
  players: 1_234,
  online: 7,
  today: 50,
  newToday: 9,
  week: 200,
  closed: 1,
  servers: 4,
  databaseBytes: 12_345_678,
  backup: { atMs: NOW - 3_600_000, bytes: 1_000_000 },
  maintenance: null,
};
const PLAYER: Player = {
  id: 'p1',
  companyName: 'Ege Yapı',
  email: null,
  google: false,
  netWorth: '100000000',
  lastSeenAtMs: NOW - 5 * 60_000,
  hidden: false,
  ban: null,
  createdAtMs: NOW - 86_400_000,
  cash: '50000000',
  gold: 12,
  reputationBp: 6_100,
  stars: 1,
  provinces: 2,
  countries: ['de'],
  projects: 3,
  purchases: [{ productId: 'gold_80', orderId: 'GPA.1', atMs: NOW }],
  adsWatched: 4,
  log: [],
};
const entry = (id: number, over: Partial<LogEntry> = {}): LogEntry => ({
  id,
  atMs: NOW,
  admin: 'Patron',
  action: 'login',
  accountId: null,
  companyName: null,
  detail: {},
  reason: null,
  ...over,
});

function fakePanel(over: Partial<Panel> = {}) {
  let inside = true;
  const act = vi.fn<Panel['act']>(async () => undefined);
  const panel: Panel = {
    signedIn: () => inside,
    signIn: async (_name, password) => {
      if (password !== 'right') throw new PanelError('WRONG_LOGIN');
      inside = true;
    },
    signOut: async () => {
      inside = false;
    },
    overview: async () => OVERVIEW,
    findPlayers: async (q) => (q === 'yok' ? [] : [PLAYER]),
    player: async () => PLAYER,
    notices: async () => ({
      atMs: NOW,
      maintenance: null,
      announcements: [
        { id: 4, text: 'Bakım 22.00', startsAtMs: NOW, endsAtMs: NOW + 60_000 },
        { id: 3, text: 'Eski duyuru', startsAtMs: 1, endsAtMs: 2 },
      ],
      gifts: [
        {
          id: 9,
          title: 'Bayram',
          gold: 5,
          cashRewards: 2,
          startsAtMs: NOW,
          endsAtMs: NOW + 60_000,
          taken: 31,
        },
      ],
    }),
    sales: async () => ({
      products: [{ productId: 'gold_80', all: 3, month: 2, total: '9000' }],
      total: '9000',
      month: '6000',
      salesToday: 1,
      ads: { all: 10, today: 2, month: 6 },
      last: [
        {
          productId: 'gold_80',
          orderId: 'GPA.1',
          accountId: 'p1',
          companyName: 'Ege Yapı',
          atMs: NOW,
          price: '3000',
        },
      ],
    }),
    log: async (before) =>
      before === undefined
        ? Array.from({ length: 50 }, (_, i) => entry(100 - i))
        : [entry(1, { action: 'maintenance_off' })],
    act,
    ...over,
  };
  return { panel, act };
}

const open = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const type = (label: string | RegExp, value: string, within_: HTMLElement = document.body) =>
  fireEvent.change(within(within_).getByLabelText(label), { target: { value } });
const formOf = (name: string) => screen.findByRole('form', { name });

describe('signing in', () => {
  it('needs a name and the right password, and ends with the session', async () => {
    const { panel } = fakePanel();
    await panel.signOut();
    render(<AdminApp panel={panel} />);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Giriş yap' });
    expect(button.disabled).toBe(true);
    type(/Adın/, 'Patron');
    type(/Şifre/, 'wrong');
    fireEvent.click(button);
    await screen.findByText(/Şifre yanlış/);
    type(/Şifre/, 'right');
    fireEvent.click(button);
    await screen.findByText('Her şey yolunda. Oyun açık.');
    await open('Çıkış');
    await screen.findByRole('button', { name: 'Giriş yap' });
  });

  it('comes back when the session has run out', async () => {
    const { panel } = fakePanel({
      overview: async () => {
        throw new PanelError('UNAUTHORIZED');
      },
    });
    render(<AdminApp panel={panel} />);
    await screen.findByRole('button', { name: 'Giriş yap' });
  });
});

describe('overview', () => {
  it('shows the numbers and warns about what is wrong', async () => {
    render(<AdminApp panel={fakePanel().panel} />);
    await screen.findByText('1.234');
    expect(screen.getByText('1 sa önce')).toBeTruthy();
    expect(warnings(OVERVIEW)).toEqual([]);
    expect(warnings({ ...OVERVIEW, servers: 0, backup: null })).toHaveLength(2);
    const late = { atMs: NOW - BACKUP_LATE_MS - 1, bytes: 1 };
    const maintenance = { text: 'x', sinceMs: NOW };
    expect(warnings({ ...OVERVIEW, backup: late, maintenance })).toHaveLength(2);
    const { backup: _unknown, ...blind } = OVERVIEW;
    expect(warnings(blind)).toEqual([]);
  });
});

describe('a player', () => {
  const visit = async (over: Partial<Panel> = {}) => {
    const fake = fakePanel(over);
    render(<AdminApp panel={fake.panel} />);
    await open('Oyuncular');
    await open('Ege Yapı');
    await screen.findByRole('heading', { name: 'Ege Yapı' });
    return fake;
  };

  it('is found, shown and left again', async () => {
    await visit();
    expect(screen.getByText('₺500.000')).toBeTruthy();
    expect(screen.getByText('GPA.1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '← Oyuncu listesi' }));
    type('Şirket adı ya da e-posta', 'yok');
    await open('Ara');
    await screen.findByText('Kimse bulunamadı.');
  });

  it('gets help only with a reason, after a second yes, once', async () => {
    const { act } = await visit();
    const form = await formOf('Destek ver');
    const give = within(form).getByRole<HTMLButtonElement>('button', { name: 'Ver' });
    expect(give.disabled).toBe(true);
    type('Altın', '50x', form);
    expect(within(form).getByText('Önce sebebi yaz.')).toBeTruthy();
    type(/Oyun parası/, '1500', form);
    type('Sebep', 'Kayıp altın', form);
    fireEvent.click(give);
    expect(act).not.toHaveBeenCalled();
    expect(form.textContent).toContain('50 altın ve ₺1.500 oyun parası verilecek');
    fireEvent.click(within(form).getByRole('button', { name: 'Evet, yap' }));
    await within(form).findByText('Yapıldı.');
    expect(act.mock.calls).toEqual([
      [
        'players/p1/support',
        expect.stringMatching(/^[0-9a-f-]{36}$/),
        { gold: 50, cash: '150000', reason: 'Kayıp altın' },
      ],
    ]);
  });

  it('cannot get more than the limit', async () => {
    await visit();
    const form = await formOf('Destek ver');
    type('Altın', '999999', form);
    type('Sebep', 'x', form);
    expect(form.textContent).toContain('Bir seferde en çok 10.000 altın');
    expect(within(form).getByRole<HTMLButtonElement>('button').disabled).toBe(true);
  });

  it('is closed, renamed and hidden; a retry keeps the form id', async () => {
    const { act } = await visit();
    act.mockRejectedValueOnce(new PanelError('NETWORK'));
    const ban = await formOf('Hesabı kapat');
    fireEvent.change(within(ban).getByLabelText('Süre'), { target: { value: 'good' } });
    type(/Sebep/, 'Hile', ban);
    fireEvent.click(within(ban).getByRole('button', { name: 'Kapat' }));
    expect(ban.textContent).toContain('(kalıcı)');
    fireEvent.click(within(ban).getByRole('button', { name: 'Evet, yap' }));
    await within(ban).findByText(/Panele ulaşılamadı/);
    fireEvent.click(within(ban).getByRole('button', { name: 'Evet, yap' }));
    await within(ban).findByText('Yapıldı.');
    expect(act.mock.calls[0]).toEqual(act.mock.calls[1]);
    expect(act.mock.calls[0]?.[2]).toEqual({ days: null, reason: 'Hile' });

    const rename = await formOf('Şirket adını değiştir');
    type('Yeni ad', '  Yeni   Ad ', rename);
    type('Sebep', 'Uygunsuz', rename);
    fireEvent.click(within(rename).getByRole('button', { name: 'Değiştir' }));
    fireEvent.click(within(rename).getByRole('button', { name: 'Vazgeç' }));
    expect(act).toHaveBeenCalledTimes(2);
    fireEvent.click(within(rename).getByRole('button', { name: 'Değiştir' }));
    fireEvent.click(within(rename).getByRole('button', { name: 'Evet, yap' }));
    await waitFor(() =>
      expect(act.mock.calls[2]?.[2]).toEqual({ name: 'Yeni Ad', reason: 'Uygunsuz' }),
    );
    const hide = await formOf('Listelerden gizle');
    type('Sebep', 'x', hide);
    fireEvent.click(within(hide).getByRole('button', { name: 'Gizle' }));
    fireEvent.click(within(hide).getByRole('button', { name: 'Evet, yap' }));
    await waitFor(() => expect(act.mock.calls[3]?.[2]).toEqual({ hidden: true, reason: 'x' }));
  });

  it('who is closed can be opened again', async () => {
    const closed = { ...PLAYER, hidden: true, ban: { untilMs: null, reason: 'Hile' } };
    const { act } = await visit({ player: async () => closed });
    expect(screen.getByText('Hesap kapalı (kalıcı). Sebep: Hile')).toBeTruthy();
    expect(await formOf('Listelerde göster')).toBeTruthy();
    const form = await formOf('Hesabı aç');
    type('Sebep', 'Yanlışlık', form);
    fireEvent.click(within(form).getByRole('button', { name: 'Aç' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Evet, yap' }));
    await waitFor(() => expect(act.mock.calls[0]?.[0]).toBe('players/p1/unban'));
  });
});

describe('notices', () => {
  const visit = async (over: Partial<Panel> = {}) => {
    const fake = fakePanel(over);
    render(<AdminApp panel={fake.panel} />);
    await open('Duyuru, bakım, hediye');
    await formOf('Duyuru yap');
    return fake;
  };
  const send = (form: HTMLElement, button: string) => {
    fireEvent.click(within(form).getByRole('button', { name: button }));
    fireEvent.click(within(form).getByRole('button', { name: 'Evet, yap' }));
  };

  it('are written, given and stopped', async () => {
    const { act } = await visit();
    const last = () => act.mock.calls.at(-1);
    const announce = await formOf('Duyuru yap');
    type(/^Metin/, 'Bakım var', announce);
    send(announce, 'Duyur');
    await waitFor(() => expect(last()?.[2]).toEqual({ text: 'Bakım var', minutes: 60 }));

    const gift = await formOf('Herkese hediye');
    type(/Hediyenin adı/, '29 Ekim', gift);
    type('Altın', '999', gift);
    expect(gift.textContent).toContain('En çok 200 altın');
    type('Altın', '29', gift);
    type(/Oyun parası/, '1', gift);
    send(gift, 'Hediyeyi başlat');
    await waitFor(() =>
      expect(last()?.[2]).toEqual({ title: '29 Ekim', gold: 29, cashRewards: 1, days: 1 }),
    );
    expect(screen.getByText(/31 kişi aldı/)).toBeTruthy();

    const stops = await screen.findAllByRole('form', { name: 'Bitir' });
    expect(stops).toHaveLength(2);
    send(stops[0]!, 'Bitir');
    await waitFor(() => expect(last()?.[0]).toBe('gifts/9/stop'));
    send(stops[1]!, 'Bitir');
    await waitFor(() => expect(last()?.[0]).toBe('announcements/4/stop'));

    const maintenance = await formOf('Bakım modu');
    send(maintenance, 'Bakıma al');
    await waitFor(() => expect(last()?.[2]).toMatchObject({ on: true }));
  });

  it('open the game again after maintenance', async () => {
    const maintenance = { text: 'Kapalıyız', sinceMs: NOW };
    const { act } = await visit({
      notices: async () => ({ atMs: NOW, maintenance, announcements: [], gifts: [] }),
    });
    const form = await formOf('Oyun bakımda');
    expect(form.textContent).toContain('Kapalıyız');
    send(form, 'Oyunu aç');
    await waitFor(() => expect(act.mock.calls[0]?.[2]).toEqual({ on: false }));
  });
});

describe('sales and the record', () => {
  it('are listed', async () => {
    render(<AdminApp panel={fakePanel().panel} />);
    await open('Satışlar');
    await screen.findByText('Ürünlere göre');
    expect(screen.getAllByText('₺90').length).toBeGreaterThan(0);
    await open('İşlem kaydı');
    expect(await screen.findAllByText('Panele girdi')).toHaveLength(50);
    await open('Daha eskileri göster');
    await screen.findByText('Oyunu bakımdan çıkardı');
    expect(screen.queryByRole('button', { name: 'Daha eskileri göster' })).toBeNull();
  });

  it('says every action in words', () => {
    const say = (action: string, detail: LogEntry['detail'] = {}) =>
      logText(entry(1, { action, detail, companyName: 'Ege' }));
    expect(say('support', { gold: 0, cash: '10000' })).toBe('Ege: ₺100 oyun parası verdi');
    expect(say('ban', { days: 3 })).toBe('Ege: hesabı kapattı (3 gün)');
    expect(say('ban', { days: null })).toContain('kalıcı');
    expect(say('unban')).toContain('açtı');
    expect(say('hide')).toContain('gizledi');
    expect(say('show')).toContain('gösterdi');
    expect(say('rename', { name: 'Yeni' })).toContain('"Yeni"');
    expect(say('announce', { text: 'a' })).toBe('Duyuru yaptı: a');
    expect(say('announce_stop', { text: 'a' })).toBe('Duyuruyu bitirdi: a');
    expect(say('maintenance_on', { text: 'a' })).toContain('bakıma aldı');
    expect(say('gift', { title: 'B', gold: 2, cashRewards: 1, days: 3 })).toContain(
      '(2 altın + 1 reklam ödülü kadar oyun parası, 3 gün)',
    );
    expect(say('gift_stop', { title: 'B' })).toBe('Hediyeyi bitirdi: B');
    expect(ago(0, NOW)).toBe('hiç');
    expect(ago(NOW, NOW)).toBe('şimdi');
    expect(errorText('???')).toContain('yapılamadı');
  });
});

describe('the API client', () => {
  it('keeps the session, sends forms and reads refusals', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const seen: [string, RequestInit][] = [];
    let answer = new Response(JSON.stringify({ token: 'T' }));
    const panel = httpPanel(storage, async (url, init) => {
      seen.push([String(url), init ?? {}]);
      return answer;
    });
    await panel.signIn('Patron', 'x');
    expect(panel.signedIn()).toBe(true);
    answer = new Response('{"ok":true}');
    await panel.act('gifts', 'id-1', { gold: 1 });
    expect(seen[1]?.[0]).toBe('/admin/api/gifts');
    expect(seen[1]?.[1]).toMatchObject({
      headers: { authorization: 'Bearer T' },
      body: '{"gold":1,"requestId":"id-1"}',
    });
    answer = new Response('{"error":"UNAUTHORIZED"}', { status: 401 });
    await expect(panel.overview()).rejects.toThrow('UNAUTHORIZED');
    expect(panel.signedIn()).toBe(false);
    const offline = httpPanel(storage, async () => Promise.reject(new TypeError('x')));
    await expect(offline.sales()).rejects.toThrow('NETWORK');
  });
});
