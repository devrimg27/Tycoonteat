/** Screenshots of every screen at 1280x720 and 844x390 for the visual check (reports/part-12). */
import { test } from '@playwright/test';
import { checkMilestones, newGame, type GameState } from '@tycoon/game-core';
import { openCity, tapLot } from './city-helpers';
import {
  cityState,
  clock,
  managedState,
  midGameState,
  milestonesSeen,
  openWithSave,
} from './fixtures';

const SCREENS = [
  ['sehrim', '#/sehrim'],
  ['arsalar', '#/arsalar'],
  ['projeler', '#/projeler'],
  ['piyasa', '#/piyasa'],
  ['piyasa-borsa', '#/piyasa/borsa'],
  ['piyasa-ihale', '#/piyasa/ihale'],
  ['sirketim', '#/sirketim'],
  ['sirketim-finans', '#/sirketim/finans'],
  ['zenginler-liste', '#/zenginler'],
  ['zenginler-yarisma-tab', '#/zenginler/yarisma'],
] as const;

/** What each screen waits for before its screenshot (data from the server). */
const READY: Partial<Record<string, string>> = {
  '#/piyasa/borsa': 'stock-company',
  '#/piyasa/ihale': 'contracts',
  '#/sirketim/finans': 'income-statement',
  '#/zenginler': 'rich-player',
  '#/zenginler/yarisma': 'challenge-card',
};

const OUT = process.env['SCREENS_OUT'] ?? '../../reports/part-12';

test.describe('screenshots', () => {
  test.use({ reducedMotion: 'reduce' });

  test('every screen', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    const state = midGameState();
    await openWithSave(page, state);
    for (const [name, hash] of SCREENS) {
      await page.goto(`/${hash}`);
      await page.getByTestId('cash').waitFor();
      if (hash === '#/sehrim') {
        await page.locator('[data-testid="city-view"][data-status="ready"]').waitFor();
      }
      if (hash === '#/piyasa') await page.getByTestId('feed-status').getByText('Canlı').waitFor();
      const ready = READY[hash];
      if (ready !== undefined) await page.getByTestId(ready).waitFor();
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${OUT}/${name}-${size}.png` });
    }
    // Part 5: project designer, a finished project with found defects, a site with events.
    const owned = Object.values(state.plots).find(
      (p) => p.owner === 'player' && p.projectId === null,
    )!;
    await page.goto(`/#/projeler/tasarla/${owned.id}`);
    await page.getByTestId('preview').waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-tasarla-${size}.png` });
    await page.getByRole('button', { name: '2+1 çıkar' }).click();
    await page.getByRole('button', { name: '1+1 ekle' }).click();
    await page.getByRole('radio', { name: 'Üst gelir' }).click();
    await page.getByRole('radio', { name: 'Elde tut' }).click();
    await page
      .getByRole('radiogroup', { name: 'Taşeron' })
      .getByRole('radio', { name: 'Ucuz' })
      .click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-tasarla-secimler-${size}.png` });
    // Scrolled to the bottom: the start button and the risks must be reachable on a phone.
    await page.getByRole('button', { name: 'İnşaata başla' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-tasarla-alt-${size}.png` });
    const [finished, site] = Object.values(state.projects);
    await page.goto(`/#/projeler/${finished!.id}`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-detay-kusurlar-${size}.png` });
    await page.goto(`/#/projeler/${site!.id}`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-detay-santiye-${size}.png` });
    await page.goto(`/#/projeler/${finished!.id}`);
    await page.getByRole('table').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-detay-daireler-${size}.png` });

    await page.goto('/#/sehrim');
    await page.getByRole('button', { name: /Gelen kutusu/ }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/inbox-${size}.png` });
    await page.getByRole('button', { name: 'Kapat' }).click();

    // Arsalar filtered by a district on the map, then a negotiation with a counter offer.
    await page.goto('/#/arsalar');
    await page
      .getByRole('group', { name: 'İstanbul haritası: ilçe seç' })
      .getByRole('button', { name: 'Beşiktaş' })
      // Central İstanbul's markers overlap on a phone; the click goes to Beşiktaş itself.
      .dispatchEvent('click');
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/arsalar-besiktas-${size}.png` });
    const besiktas = Object.values(state.plots).filter(
      (p) => p.districtId === 'istanbul-besiktas' && p.owner === 'market',
    );
    const market = besiktas.find((p) => p.seller?.negotiator.trait === 'stubborn') ?? besiktas[0]!;
    await page
      .getByTestId(`plot-${market.id}`)
      .getByRole('button', { name: 'Pazarlık et' })
      .click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/pazarlik-${size}.png` });
    await page.getByRole('slider', { name: 'Teklif tutarı' }).fill('9000');
    await page.getByRole('button', { name: 'Teklif ver' }).click();
    await page.getByRole('button', { name: 'Kat karşılığı sor' }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/pazarlik-karsi-teklif-${size}.png` });
    await page.getByRole('button', { name: 'İstenen fiyata al' }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/pazarlik-anlasma-${size}.png` });

    // Part 6: sales card with the office, a walk-in buyer negotiation, the bank.
    await page.goto(`/#/projeler/${finished!.id}`);
    await page.getByTestId('sales-card').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-satis-${size}.png` });
    await page
      .getByRole('button', { name: /alıcıyla görüş/ })
      .first()
      .click();
    await page.getByTestId('buyer-talk').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-satis-pazarlik-${size}.png` });
    await page.getByRole('slider', { name: 'İstediğin fiyat' }).fill('12000');
    await page.getByRole('button', { name: 'Fiyatı söyle' }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-satis-karsi-teklif-${size}.png` });
    await page.getByRole('button', { name: 'Teklifi kabul et' }).click();
    await page.getByTestId('talk-result').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-satis-anlasma-${size}.png` });
    await page.goto('/#/sirketim');
    await page.getByTestId('bank').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-banka-${size}.png` });
  });

  test('managers and bulk actions', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    const state = managedState();
    await openWithSave(page, state, undefined, '#/sirketim/yonetim');
    await page
      .getByTestId(/^manager-/)
      .first()
      .waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-yonetim-${size}.png` });
    await page
      .getByTestId(/^candidate-/)
      .first()
      .scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-adaylar-${size}.png` });
    await page.getByTestId('policy-form').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-politika-${size}.png` });
    await page.getByTestId('decisions').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-kararlar-${size}.png` });

    await page.goto('/#/projeler');
    const bulk = page.getByTestId('bulk-card');
    await bulk.getByRole('button', { name: 'Hepsini seç' }).click();
    await bulk.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/projeler-toplu-${size}.png` });

    const site = Object.values(state.projects).find(
      (p) => p.status === 'under_construction' && p.managerId !== null,
    )!;
    await page.goto(`/#/projeler/${site.id}`);
    await page.getByRole('button', { name: /^Hızlandır · / }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/proje-hizlandir-${size}.png` });

    await page.getByRole('button', { name: /Gelen kutusu/ }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/inbox-yonetici-${size}.png` });
  });

  test('milestone cards', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    const state = midGameState();
    const unseen = (kind: keyof GameState['milestones']): GameState => {
      const reached = checkMilestones(state);
      return {
        ...reached,
        milestones: {
          ...reached.milestones,
          [kind]: { atMs: state.nowMs - state.msPerGameDay, seen: false },
        },
      };
    };
    for (const kind of ['first_project', 'first_building', 'first_million'] as const) {
      await openWithSave(page, unseen(kind), undefined, '#/sehrim');
      await page.getByTestId('milestone-card').waitFor();
      await page.waitForTimeout(400);
      await page.screenshot({
        path: `${OUT}/kilometre-tasi-${kind.replace('_', '-')}-${size}.png`,
      });
    }
  });

  test('shared market', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    const rich = milestonesSeen({
      ...newGame({ seed: 11, companyName: 'Piyasa Yapı A.Ş.' }),
      cash: 100_000_000_000_000n,
    });
    await openWithSave(page, rich, undefined, '#/piyasa');
    await page.getByTestId('feed-status').getByText('Canlı').waitFor();
    const ticket = page.getByTestId('order-ticket');
    // A position in gold and a large euro order, which makes market news.
    await page.getByTestId('quote-gold').click();
    await ticket.getByRole('textbox').fill('25000');
    await ticket.getByTestId('trade-submit').click();
    await ticket.getByRole('status').waitFor();
    await page.getByTestId('quote-eur_try').click();
    await ticket.getByRole('textbox').fill('250000');
    await ticket.getByTestId('trade-submit').click();
    await ticket.getByRole('status').waitFor();
    await page.getByTestId('market-news').getByText('euro aldı').first().waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/piyasa-doviz-alim-${size}.png` });
    await ticket.getByRole('radio', { name: 'Sat' }).click();
    await ticket.getByRole('textbox').fill('5000000');
    await ticket.getByText('Şu an en fazla', { exact: false }).waitFor();
    await ticket.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/piyasa-satis-sinir-${size}.png` });
    await page.getByTestId('market-news').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/piyasa-portfoy-haberler-${size}.png` });
    // Sell back so the shared market is left near equilibrium.
    await ticket.getByRole('textbox').fill('250000');
    await ticket.getByTestId('trade-submit').click();
    await ticket.getByText('satıldı', { exact: false }).waitFor();
    await page.goto('/#/piyasa/konut');
    await page.getByText('2+1 daire m² fiyatı').waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/piyasa-konut-${size}.png` });
    await page.goto('/#/sirketim');
    await page.getByText('Döviz ve emtia').first().waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-varliklar-${size}.png` });
  });

  test('account and offline', async ({ page, browser }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    await openWithSave(page, midGameState(), undefined, '#/sirketim/hesap');
    await page.getByTestId('account-card').waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-hesap-misafir-${size}.png` });
    const link = page.getByTestId('link-form');
    await link.getByLabel('E-posta').fill(`ekran-${info.project.name}-${Date.now()}@ornek.com`);
    await link.getByLabel('Şifre').fill('gizli-sifre-1');
    await link.getByRole('button', { name: 'Bağla' }).click();
    await page.getByTestId('account-status').getByText('E-posta:').waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/sirketim-hesap-bagli-${size}.png` });
    // A device that cannot reach the server shows the offline screen with a retry button.
    const offline = await browser.newContext({
      baseURL: info.project.use.baseURL!,
      viewport: info.project.use.viewport!,
    });
    const device = await offline.newPage();
    await device.route('**/api/**', (route) => route.abort());
    await device.goto('/');
    await device.getByRole('button', { name: 'Başla' }).click();
    await device.getByRole('button', { name: 'Tekrar dene' }).waitFor();
    await device.screenshot({ path: `${OUT}/cevrimdisi-${size}.png` });
    await offline.close();
  });

  test('city view', async ({ page }, info) => {
    test.setTimeout(90_000);
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    const state = cityState(40, 4);
    await openCity(page, state);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sehrim-sehir-${size}.png` });
    await tapLot(page, state, (l) => l.stage === 'finished' && !l.crane);
    await page.getByTestId('lot-card').waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sehrim-bina-karti-${size}.png` });
    await tapLot(page, state, (l) => l.crane && l.stage === 'frame');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sehrim-santiye-karti-${size}.png` });
    await page.getByRole('button', { name: 'Yakınlaştır' }).click();
    await page.getByRole('button', { name: 'Yakınlaştır' }).click();
    await page.getByRole('button', { name: 'Kartı kapat' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sehrim-yakin-${size}.png` });
    await page.getByRole('combobox', { name: 'İlçe' }).selectOption({ label: 'Üsküdar' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sehrim-bos-ilce-${size}.png` });

    const big = cityState(210);
    await openCity(page, big);
    await page.getByRole('button', { name: 'Tümünü göster' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sehrim-200-bina-${size}.png` });
  });

  test('coming back: the "sen yokken" card', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    await openWithSave(page, midGameState());
    await page.getByTestId('cash').waitFor();
    const visible = (v: boolean) =>
      page.evaluate((on) => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => (on ? 'visible' : 'hidden'),
        });
        document.dispatchEvent(new Event('visibilitychange'));
      }, v);
    await visible(false);
    await clock({ addMs: 30 * 60_000 });
    await visible(true);
    await page.getByTestId('away-card').waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/sen-yokken-${size}.png` });
  });
});
