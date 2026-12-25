import { useEffect, useState } from 'react';
import { HOME_COUNTRY, UNIT_TYPES } from '@tycoon/economy';
import { ExchangeView } from '../components/ExchangeView';
import { Icon } from '../components/Icon';
import { StocksView } from '../components/StocksView';
import { TendersView } from '../components/TendersView';
import { useGame } from '../game/GameContext';
import { gameDistricts, openProvinces } from '../game/geo';
import { districtColor } from '../game/districts';
import { formatQuote } from '../game/exchange';
import { useMarket } from '../game/marketFeed';
import { districtMonthlyDemand } from '../game/plots';
import { listingsByDistrict } from '../game/ticker';
import { tr } from '../i18n/tr';
import { formatMoney, formatMoneyFull } from '../game/money';
import { modelNote } from '../game/countries';

/** Bar width in percent of the largest value (integer maths on bigint prices). */
export function barPercent(value: bigint, max: bigint): number {
  return max <= 0n ? 0 : Number((value * 1_000n) / max) / 10;
}

export const MARKET_TABS = {
  exchange: '#/piyasa',
  stocks: '#/piyasa/borsa',
  tenders: '#/piyasa/ihale',
  housing: '#/piyasa/konut',
} as const;

export type MarketTab = keyof typeof MARKET_TABS;

/** Piyasa tab for a location hash. */
export function marketTab(hash: string): MarketTab {
  if (hash.startsWith(MARKET_TABS.housing)) return 'housing';
  if (hash.startsWith(MARKET_TABS.stocks)) return 'stocks';
  if (hash.startsWith(MARKET_TABS.tenders)) return 'tenders';
  return 'exchange';
}

/** Tabs that trade on the shared market: closed in a challenge game, whose market is frozen. */
const SHARED_TABS: readonly MarketTab[] = ['exchange', 'stocks', 'tenders'];

function useMarketTab() {
  const [tab, setTab] = useState(() => marketTab(window.location.hash));
  useEffect(() => {
    const onHash = () => setTab(marketTab(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return tab;
}

export function MarketScreen() {
  const { state, slot } = useGame();
  const { snapshot } = useMarket();
  const tab = useMarketTab();
  // Abroad there is only the housing market: the shared ones trade from the main game.
  const abroad = state.country !== HOME_COUNTRY;
  const closed = slot === 'challenge' && SHARED_TABS.includes(tab);
  const usd = snapshot?.prices.usd_try ?? state.market.usd_try;
  return (
    <section className="screen" aria-labelledby="market-title">
      <div className="screen-head">
        <h1 id="market-title">{tr.market.title}</h1>
        <p className="rate">
          <Icon name="cash" size={16} />
          {tr.market.rate}: <strong data-testid="head-rate">{formatQuote('usd_try', usd)}</strong>
        </p>
      </div>
      {abroad ? (
        <p className="notice" data-testid="market-closed">
          {tr.world.marketClosed}
        </p>
      ) : (
        <nav className="chips tabs" aria-label={tr.market.title}>
          {(['exchange', 'stocks', 'tenders', 'housing'] as const).map((id) => (
            <a
              key={id}
              href={MARKET_TABS[id]}
              className={`chip${tab === id ? ' active' : ''}`}
              aria-current={tab === id ? 'page' : undefined}
            >
              {tr.market.tabs[id]}
            </a>
          ))}
        </nav>
      )}
      {closed ? (
        <p className="notice" data-testid="market-closed">
          {tr.challenge.marketClosed}
        </p>
      ) : abroad || tab === 'housing' ? (
        <HousingView />
      ) : tab === 'stocks' ? (
        <StocksView />
      ) : tab === 'tenders' ? (
        <TendersView />
      ) : (
        <ExchangeView />
      )}
    </section>
  );
}

function HousingView() {
  const { state } = useGame();
  const [provinceId, setProvinceId] = useState(state.provinces.start);
  const listings = listingsByDistrict(state);
  // One province at a time, dearest districts first.
  const districts = gameDistricts(state, provinceId).sort((a, b) =>
    a.demand['2+1'].pricePerM2 === b.demand['2+1'].pricePerM2
      ? a.name.localeCompare(b.name, 'tr')
      : a.demand['2+1'].pricePerM2 > b.demand['2+1'].pricePerM2
        ? -1
        : 1,
  );
  const provinces = openProvinces(state);
  const maxPrice = districts.reduce(
    (m, d) => (d.demand['2+1'].pricePerM2 > m ? d.demand['2+1'].pricePerM2 : m),
    0n,
  );
  const maxDemand = Math.max(0, ...districts.map((d) => districtMonthlyDemand(state, d.id)));
  return (
    <>
      <div className="housing-head">
        <label className="field inline">
          <span>{tr.plots.province}</span>
          <select value={provinceId} onChange={(e) => setProvinceId(e.target.value)}>
            {provinces.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">{modelNote(state.country)}</p>
      </div>
      <div className="card-grid two">
        <article className="card chart-card">
          <h2>{tr.market.priceChart}</h2>
          <ul className="bars">
            {districts.map((d) => (
              <li key={d.id}>
                <span className="bar-label">{d.name}</span>
                <div className="bar">
                  <div
                    style={{
                      width: `${barPercent(d.demand['2+1'].pricePerM2, maxPrice)}%`,
                      background: districtColor(d.id),
                    }}
                  />
                </div>
                <span className="bar-value">{formatMoney(d.demand['2+1'].pricePerM2)}</span>
              </li>
            ))}
          </ul>
        </article>
        <article className="card chart-card">
          <h2>{tr.market.demandChart}</h2>
          <ul className="bars">
            {districts.map((d) => {
              const demand = districtMonthlyDemand(state, d.id);
              return (
                <li key={d.id}>
                  <span className="bar-label">{d.name}</span>
                  <div className="bar">
                    <div
                      className="striped"
                      style={{
                        width: `${maxDemand === 0 ? 0 : (demand * 100) / maxDemand}%`,
                        background: districtColor(d.id),
                      }}
                    />
                  </div>
                  <span className="bar-value">{demand}</span>
                </li>
              );
            })}
          </ul>
        </article>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{tr.market.district}</th>
              <th className="num">{tr.market.landPrice}</th>
              {UNIT_TYPES.map((t) => (
                <th key={t} className="num">
                  {tr.market.pricePerM2(tr.unitType[t])}
                </th>
              ))}
              <th className="num">{tr.market.demand}</th>
              <th className="num">{tr.market.listings}</th>
            </tr>
          </thead>
          <tbody>
            {districts.map((d) => (
              <tr key={d.id}>
                <td>
                  <span className="dot" style={{ background: districtColor(d.id) }} />
                  {d.name}
                </td>
                <td className="num">{formatMoneyFull(d.landBasePricePerM2)}</td>
                {UNIT_TYPES.map((t) => (
                  <td key={t} className="num">
                    {formatMoneyFull(d.demand[t].pricePerM2)}
                  </td>
                ))}
                <td className="num">{districtMonthlyDemand(state, d.id)}</td>
                <td className="num">{listings[d.id] ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">{tr.market.housingNote}</p>
    </>
  );
}
