/**
 * Mağaza: paid boosts in timed tiers, gold packs, the one-time starter pack and opt-in rewarded
 * ads. Nothing here grants anything on the device: purchases go to the server, which checks them
 * with the store; ad rewards arrive when the ad network's signed callback reaches the server.
 * In a browser (and the preview build) the prices are shown and the buttons are off.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ADS,
  BOOST_KINDS,
  COUNTRY_UNLOCK,
  HOME_COUNTRY,
  GOLD,
  PRODUCTS,
  adCashReward,
  PROVINCE_SIZES,
  REGIONS,
  SEASON,
  WASTE,
  formatTL,
  provinceProductId,
  regionProductId,
  type BoostKind,
  type ProvinceSize,
} from '@tycoon/economy';
import { adsLeft, findProvince, netWorth, regionProvinces } from '@tycoon/game-core';
import { closedProvinces } from '../game/geo';
import { errorText } from '../components/ErrorNotice';
import { Icon } from '../components/Icon';
import { formatMinutesLeft, useBoard, useNow } from '../game/boards';
import { countriesOf, countryName, countryRows, loadCountries } from '../game/countries';
import { useGame, type ErrorCode } from '../game/GameContext';
import { formatCount } from '../game/format';
import {
  boostEffect,
  boostTiers,
  forgetTarget,
  productName,
  rememberTarget,
  runningBoosts,
  withTarget,
} from '../game/store';
import { tr } from '../i18n/tr';
import { useBridge } from '../native/BridgeContext';

/** Seconds to wait for an ad reward to arrive from the server after the ad was watched. */
const REWARD_POLLS_MS = [2_000, 4_000, 8_000];

type Notice = { kind: 'good' | 'bad' | 'info'; text: string } | null;

function useStoreOn(): boolean | null {
  const { server } = useGame();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    server.config().then(
      (c) => live && setOn(c.store),
      () => live && setOn(false),
    );
    return () => {
      live = false;
    };
  }, [server]);
  return on;
}

function BoostCard({
  kind,
  prices,
  canBuy,
  busy,
  onBuy,
}: {
  kind: BoostKind;
  prices: Record<string, string>;
  canBuy: boolean;
  busy: string | null;
  onBuy: (productId: string) => void;
}) {
  const { state } = useGame();
  const forever = state.premium.boosts[kind]?.untilMs === null;
  return (
    <article className={`card boost-card boost-${kind}`} data-testid={`boost-${kind}`}>
      <div className="card-title">
        <h2>
          <Icon name="boost" size={18} /> {tr.store.boostNames[kind]}
        </h2>
        {forever && <span className="tag tag-green">{tr.store.owned}</span>}
      </div>
      <p className="small boost-effect">{boostEffect(kind)}</p>
      <div className="tier-buttons">
        {boostTiers(kind).map((t) => (
          <button
            key={t.productId}
            type="button"
            className={t.days === null ? 'primary tier-forever' : 'tier'}
            disabled={!canBuy || forever || busy !== null}
            onClick={() => onBuy(t.productId)}
            title={tr.store.tierDays(t.days)}
            data-testid={`buy-${t.productId}`}
          >
            <span className="tier-len">{tr.store.tier(t.days)}</span>
            <span className="tier-price">{prices[t.productId] ?? t.price}</span>
          </button>
        ))}
      </div>
    </article>
  );
}

/** Example provinces of a size, for the pack's description. */
const EXAMPLES: Record<ProvinceSize, string> = {
  small: 'Bayburt, Tunceli, Ağrı',
  medium: 'Samsun, Eskişehir, Trabzon',
  large: 'Ankara, İzmir, Antalya',
};

function ProvincePacks({
  prices,
  canBuy,
  busy,
  preselect,
  onBuy,
}: {
  prices: Record<string, string>;
  canBuy: boolean;
  busy: string | null;
  preselect: string | null;
  onBuy: (productId: string, target?: string) => void;
}) {
  const { state } = useGame();
  const closed = closedProvinces(state);
  const initial = (size: ProvinceSize) =>
    findProvince(preselect)?.size === size && closed.some((p) => p.id === preselect)
      ? (preselect as string)
      : (closed.find((p) => p.size === size)?.id ?? '');
  const [targets, setTargets] = useState<Record<ProvinceSize, string>>(() => ({
    small: initial('small'),
    medium: initial('medium'),
    large: initial('large'),
  }));
  return (
    <>
      <h2 className="section-title">{tr.geo.storeProvinces}</h2>
      <p className="muted small">
        {state.country === HOME_COUNTRY ? tr.geo.storeProvincesNote : tr.world.storeProvincesNote}
      </p>
      <div className="card-grid three">
        {PROVINCE_SIZES.map((size) => {
          const id = provinceProductId(size);
          const options = closed.filter((p) => p.size === size);
          const target = options.some((p) => p.id === targets[size]) ? targets[size] : '';
          const product = PRODUCTS.find((p) => p.id === id);
          return (
            <article
              key={size}
              className={`card province-pack${preselect !== null && findProvince(preselect)?.size === size ? ' highlight' : ''}`}
              data-testid={`pack-${id}`}
            >
              <h2>
                <Icon name="plots" size={18} /> {tr.geo.provincePack(tr.geo.sizes[size])}
              </h2>
              <p className="muted small">
                {state.country === HOME_COUNTRY
                  ? tr.geo.provincePackText(EXAMPLES[size])
                  : tr.world.provincePackText(countryName(state.country))}
              </p>
              {options.length === 0 ? (
                <p className="small">{tr.geo.allOpen}</p>
              ) : (
                <label className="field">
                  <span>{tr.geo.chooseProvince}</span>
                  <select
                    value={target}
                    onChange={(e) => setTargets((t) => ({ ...t, [size]: e.target.value }))}
                  >
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className="primary"
                disabled={!canBuy || busy !== null || target === ''}
                onClick={() => onBuy(id, target)}
                data-testid={`buy-${id}`}
              >
                {prices[id] ?? formatTL(product?.priceKurus ?? 0n)}
              </button>
            </article>
          );
        })}
      </div>
      <div className="region-grid">
        {state.country === HOME_COUNTRY &&
          REGIONS.map((region) => {
            const id = regionProductId(region);
            const left = regionProvinces(region).filter(
              (p) => !state.provinces.unlocked.includes(p.id),
            ).length;
            const product = PRODUCTS.find((p) => p.id === id);
            return (
              <div key={region} className="card region-pack" data-testid={`pack-${id}`}>
                <div>
                  <strong>{tr.geo.regionPack(tr.geo.regions[region])}</strong>
                  <p className="muted small">{tr.geo.regionPackText(left)}</p>
                </div>
                <button
                  type="button"
                  disabled={!canBuy || busy !== null || left === 0}
                  onClick={() => onBuy(id)}
                  data-testid={`buy-${id}`}
                >
                  {prices[id] ?? formatTL(product?.priceKurus ?? 0n)}
                </button>
              </div>
            );
          })}
      </div>
    </>
  );
}

/** One pack: opens the country the player picks. */
function CountryPack({
  prices,
  canBuy,
  busy,
  preselect,
  onBuy,
}: {
  prices: Record<string, string>;
  canBuy: boolean;
  busy: string | null;
  preselect: string | null;
  onBuy: (productId: string, target?: string) => void;
}) {
  const { state, slot } = useGame();
  const board = useBoard(loadCountries);
  const view = slot === 'main' ? countriesOf(state) : board.data;
  const [picked, setPicked] = useState(preselect);
  if (view === null) return null;
  const closed = countryRows(view).filter((r) => !r.open);
  const target = closed.find((r) => r.country === picked)?.country ?? closed[0]?.country ?? '';
  return (
    <article
      className={`card country-pack${preselect === null ? '' : ' highlight'}`}
      data-testid="pack-country"
    >
      <h2>
        <Icon name="world" size={18} /> {tr.world.pack}
      </h2>
      <p className="muted small">{tr.world.packText}</p>
      {closed.length === 0 ? (
        <p className="small">{tr.world.allOpen}</p>
      ) : (
        <label className="field">
          <span>{tr.world.chooseCountry}</span>
          <select value={target} onChange={(e) => setPicked(e.target.value)}>
            {closed.map((r) => (
              <option key={r.country} value={r.country}>
                {countryName(r.country)}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="primary"
        disabled={!canBuy || busy !== null || target === ''}
        onClick={() => onBuy('country', target)}
        data-testid="buy-country"
      >
        {prices['country'] ?? formatTL(COUNTRY_UNLOCK.priceKurus)}
      </button>
    </article>
  );
}

/** The province a store link asked for (#/magaza/il/<id>), or null. */
export function storeTarget(hash: string): string | null {
  const match = /^#\/magaza\/il\/([a-z0-9-]+)$/.exec(hash);
  return match === null ? null : (match[1] as string);
}

/** The country a store link asked for (#/magaza/ulke/<id>), or null. */
export function storeCountry(hash: string): string | null {
  const match = /^#\/magaza\/ulke\/([a-z]{2})$/.exec(hash);
  return match === null ? null : (match[1] as string);
}

export function StoreScreen() {
  const { state, account, slot, redeem, refresh } = useGame();
  const store = useBridge().store;
  const storeOn = useStoreOn();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  // Provinces and countries can be bought from any country; the rest belongs to the main game.
  const live = store !== null && storeOn === true && slot !== 'challenge';
  const home = slot === 'main';
  // Ad allowances reset at midnight (Turkey time) and on Mondays.
  const now = useNow(60_000);

  // Store prices in the player's currency, when the store answers.
  useEffect(() => {
    if (!live) return;
    let on = true;
    store.prices(PRODUCTS.map((p) => p.id)).then(
      (found) => on && setPrices(found),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [live, store]);

  // Purchases the store still holds undelivered (the app closed mid-purchase) are sent again.
  useEffect(() => {
    if (!live) return;
    void store.pending().then(
      async (list) => {
        for (const p of list) {
          if ((await redeem(withTarget(localStorage, p))) === null) {
            forgetTarget(localStorage, p.productId);
          }
        }
      },
      () => undefined,
    );
  }, [live, store, redeem]);

  // A refusal is shown by the screen-wide error notice; only a grant is said here.
  const show = useCallback((code: ErrorCode | null, productId: string) => {
    setNotice(
      code === null ? { kind: 'good', text: tr.store.bought(productName(productId)) } : null,
    );
  }, []);

  const buy = useCallback(
    async (productId: string, target?: string) => {
      if (!live) return;
      setBusy(productId);
      setNotice({ kind: 'info', text: tr.store.buying });
      try {
        // Kept until delivered, so an interrupted purchase opens the same place later.
        if (target !== undefined) rememberTarget(localStorage, productId, target);
        const purchase = await store.buy(productId, account.accountId);
        if (purchase === null) setNotice(null);
        else {
          const code = await redeem(target === undefined ? purchase : { ...purchase, target });
          if (code === null) forgetTarget(localStorage, productId);
          show(code, productId);
        }
      } catch {
        setNotice({ kind: 'bad', text: errorText('STORE_FAILED') });
      } finally {
        setBusy(null);
      }
    },
    [live, store, account.accountId, redeem, show],
  );

  const watch = useCallback(
    async (kind: 'cash' | 'patron') => {
      if (!live) return;
      setBusy(`ad-${kind}`);
      setNotice({ kind: 'info', text: tr.store.watching });
      try {
        const watched = await store.rewardedAd(kind, account.accountId);
        if (!watched) {
          setNotice(null);
          return;
        }
        setNotice({ kind: 'info', text: tr.store.pendingReward });
        // The reward is paid by the server on the ad network's callback: fetch the game a few times.
        for (const ms of REWARD_POLLS_MS) {
          await new Promise((resolve) => setTimeout(resolve, ms));
          await refresh();
        }
        setNotice(null);
      } catch {
        setNotice({ kind: 'bad', text: errorText('AD_FAILED') });
      } finally {
        setBusy(null);
      }
    },
    [live, store, account.accountId, refresh],
  );

  const running = runningBoosts(state);
  const left = adsLeft(state.premium, now);
  const cashReward = useMemo(() => adCashReward(netWorth(state).total), [state]);
  const patronWatched = ADS.patronAdsPerWeek - left.patron;
  const patronForever = state.premium.boosts.patron?.untilMs === null;
  const goldPacks = PRODUCTS.filter((p) => p.type === 'gold');

  return (
    <section className="screen store" aria-labelledby="store-title">
      <div className="screen-head">
        <h1 id="store-title">{tr.store.title}</h1>
        <p className="muted">
          <span className="gold-balance" data-testid="store-gold">
            <span className="gold-coin" aria-hidden="true" />
            {formatCount(state.premium.gold)} {tr.store.gold}
          </span>
        </p>
      </div>
      {/* Said once the server has answered, so the notice does not flash on open. */}
      {!live && (store === null || storeOn !== null) && (
        <p className="notice info" role="note" data-testid="store-off">
          {store === null
            ? tr.store.mobileOnly
            : slot === 'challenge'
              ? tr.errors.MAIN_GAME_ONLY
              : tr.store.storeOff}
        </p>
      )}
      {notice !== null && (
        <p className={`notice ${notice.kind === 'bad' ? 'warning' : 'info'}`} role="status">
          {notice.text}
        </p>
      )}
      {home ? (
        <>
          <article className="card active-boosts" data-testid="active-boosts">
            <h2>{tr.store.active}</h2>
            {running.length === 0 ? (
              <p className="muted small">{tr.store.none}</p>
            ) : (
              <ul className="boost-chips">
                {running.map((b) => (
                  <li key={b.kind} className={`boost-chip boost-${b.kind}`}>
                    <Icon name="boost" size={14} />
                    <strong>{tr.store.boostNames[b.kind]}</strong>
                    <span>
                      {b.leftMs === null
                        ? tr.store.forever
                        : tr.store.activeFor(formatMinutesLeft(b.leftMs))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted small">{tr.store.extend}</p>
          </article>
          <h2 className="section-title">{tr.store.boosts}</h2>
          <div className="card-grid three">
            {BOOST_KINDS.map((kind) => (
              <BoostCard
                key={kind}
                kind={kind}
                prices={prices}
                canBuy={live}
                busy={busy}
                onBuy={(id) => void buy(id)}
              />
            ))}
          </div>
          <div className="card-grid two">
            <article className="card" data-testid="ads">
              <h2>{tr.store.ads}</h2>
              <p className="muted small">{tr.store.adsNote}</p>
              <div className="ad-row">
                <div>
                  <strong>{tr.store.cashAd}</strong>
                  <p className="small">{tr.store.cashAdText(formatTL(cashReward))}</p>
                  <p className="muted small" data-testid="cash-ads-left">
                    {tr.store.cashAdsLeft(left.cash, ADS.cashPerDay)}
                  </p>
                </div>
                <button
                  type="button"
                  className="ghost"
                  disabled={!live || left.cash <= 0 || busy !== null}
                  onClick={() => void watch('cash')}
                  data-testid="watch-cash"
                >
                  {tr.store.watch}
                </button>
              </div>
              <div className="ad-row">
                <div>
                  <strong>{tr.store.patronAd}</strong>
                  <p className="small">
                    {patronForever
                      ? tr.store.patronAdForever
                      : left.patron <= 0
                        ? tr.store.patronAdDone
                        : tr.store.patronAdText(ADS.patronAdsPerWeek, ADS.patronDays)}
                  </p>
                  <div
                    className="ad-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={ADS.patronAdsPerWeek}
                    aria-valuenow={patronWatched}
                    aria-label={tr.store.patronAd}
                  >
                    <div style={{ width: `${(patronWatched / ADS.patronAdsPerWeek) * 100}%` }} />
                  </div>
                  <p className="muted small" data-testid="patron-ads">
                    {tr.store.patronAdProgress(patronWatched, ADS.patronAdsPerWeek)}
                  </p>
                </div>
                <button
                  type="button"
                  className="ghost"
                  disabled={!live || left.patron <= 0 || busy !== null}
                  onClick={() => void watch('patron')}
                  data-testid="watch-patron"
                >
                  {tr.store.watch}
                </button>
              </div>
            </article>
            <article className="card" data-testid="gold-packs">
              <h2>{tr.store.packs}</h2>
              <p className="muted small">{tr.store.goldNote}</p>
              <div className="pack-grid">
                {goldPacks.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="pack"
                    disabled={!live || busy !== null}
                    onClick={() => void buy(p.id)}
                    data-testid={`buy-${p.id}`}
                  >
                    <span className="gold-coin" aria-hidden="true" />
                    <span className="pack-gold">{productName(p.id)}</span>
                    <span className="pack-price">{prices[p.id] ?? formatTL(p.priceKurus)}</span>
                  </button>
                ))}
              </div>
              <div className="ad-row starter">
                <div>
                  <strong>{tr.store.starter}</strong>
                  <p className="small">
                    {state.premium.starterBought
                      ? tr.store.starterOwned
                      : tr.store.starterText(GOLD.starter.gold, GOLD.starter.patronDays)}
                  </p>
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={!live || state.premium.starterBought || busy !== null}
                  onClick={() => void buy('starter_pack')}
                  data-testid="buy-starter_pack"
                >
                  {prices['starter_pack'] ?? formatTL(GOLD.starter.priceKurus)}
                </button>
              </div>
              <div className="ad-row starter" data-testid="waste-pack">
                <div>
                  <strong>{tr.waste.pack}</strong>
                  <p className="small">
                    {state.waste.openedAtMs === null ? tr.waste.packText : tr.waste.packOwned}
                  </p>
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={!live || state.waste.openedAtMs !== null || busy !== null}
                  onClick={() => void buy('waste')}
                  data-testid="buy-waste"
                >
                  {prices['waste'] ?? formatTL(WASTE.unlock.priceKurus)}
                </button>
              </div>
              <div className="ad-row starter" data-testid="season-pass">
                <div>
                  <strong>{tr.store.seasonPass}</strong>
                  <p className="small">
                    {state.season.pass
                      ? tr.store.seasonPassOwned(state.season.index + 1)
                      : tr.store.seasonPassText(state.season.index + 1)}
                  </p>
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={!live || state.season.pass || busy !== null}
                  onClick={() => void buy('season_pass')}
                  data-testid="buy-season_pass"
                >
                  {prices['season_pass'] ?? formatTL(SEASON.passPriceKurus)}
                </button>
              </div>
            </article>
          </div>
        </>
      ) : (
        slot !== 'challenge' && (
          <p className="notice info" role="note" data-testid="store-abroad">
            {tr.world.storeAbroad}
          </p>
        )
      )}
      <ProvincePacks
        prices={prices}
        canBuy={live}
        busy={busy}
        preselect={storeTarget(window.location.hash)}
        onBuy={(id, target) => void buy(id, target)}
      />
      <h2 className="section-title">{tr.world.storeTitle}</h2>
      <CountryPack
        prices={prices}
        canBuy={live}
        busy={busy}
        preselect={storeCountry(window.location.hash)}
        onBuy={(id, target) => void buy(id, target)}
      />
      <p className="muted small fair-note">{tr.store.fair}</p>
    </section>
  );
}
