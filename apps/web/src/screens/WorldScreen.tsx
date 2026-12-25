/**
 * Dünya: the company's countries. A country opens with in-game money (paid from Türkiye's cash
 * box) or in the store, starts with its capital's province and an empty cash box in its own
 * currency, and is played as a game of its own; money moves between two open countries at the
 * live rate.
 */
import { useMemo, useState } from 'react';
import {
  COUNTRIES,
  COUNTRY_UNLOCK,
  HOME_COUNTRY,
  TRANSFER,
  formatMoneyOf,
  formatTL,
  fromUnits,
  transferQuote,
  type AbroadCountry,
  type CountryId,
} from '@tycoon/economy';
import { countryProvinces, findProvince, sendable } from '@tycoon/game-core';
import { Flag } from '../components/Flag';
import { Icon } from '../components/Icon';
import { ProvinceMap } from '../components/ProvinceMap';
import { countrySlot, type CountriesView } from '../game/api';
import { useBoard } from '../game/boards';
import {
  countriesOf,
  countryCharacter,
  countryName,
  countryRows,
  followsEuro,
  loadCountries,
  rateText,
  type CountryCharacter,
} from '../game/countries';
import { formatCount, formatPercentBp } from '../game/format';
import { useGame } from '../game/GameContext';
import { useCountryMap } from '../game/maps';
import { formatMoney, formatMoneyFull, moneyInput, symbolOf, wholeUnits } from '../game/money';
import { tr } from '../i18n/tr';

const CAPITALS: Record<CountryId, string> = {
  tr: 'ankara',
  ...(Object.fromEntries(
    Object.entries(COUNTRIES).map(([country, c]) => [country, c.capital]),
  ) as Record<AbroadCountry, string>),
};

/** How a closed country is opened, with the price of today. */
function OpenCountry({ country, view }: { country: AbroadCountry; view: CountriesView }) {
  const { slot, openCountry } = useGame();
  const [asking, setAsking] = useState(false);
  const { quote } = view;
  const text = tr.world;
  const home = slot === 'main';
  return (
    <>
      <p className="notice info small" role="note">
        {text.emptyCash(symbolOf(country))}
      </p>
      {asking ? (
        <div className="holding-confirm" data-testid="country-confirm">
          <p className="small warn">{text.confirm(countryName(country), formatTL(quote.price))}</p>
          <div className="row-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setAsking(false);
                void openCountry(country);
              }}
              data-testid="country-confirm-yes"
            >
              {text.confirmYes}
            </button>
            <button type="button" onClick={() => setAsking(false)}>
              {text.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="province-actions">
          <button
            type="button"
            className="primary"
            disabled={!home || !quote.reputationOk || !quote.cashOk}
            onClick={() => setAsking(true)}
            data-testid="open-country"
          >
            {tr.geo.openWithCash(formatTL(quote.price))}
          </button>
          <a className="button" href={`#/magaza/ulke/${country}`} data-testid="buy-country">
            <span className="gold-coin" aria-hidden="true" />
            {tr.geo.buyInStore(formatTL(COUNTRY_UNLOCK.priceKurus))}
          </a>
        </div>
      )}
      {!home ? (
        <p className="small warn">{text.openFromHome}</p>
      ) : !quote.reputationOk ? (
        <p className="small warn">
          {tr.geo.needReputation(formatPercentBp(quote.minReputationBp))}
        </p>
      ) : (
        !quote.cashOk && <p className="small warn">{tr.errors.INSUFFICIENT_CASH}</p>
      )}
      <p className="muted small">
        {tr.geo.reputationNote(formatPercentBp(quote.minReputationBp))} {text.priceNote}
      </p>
    </>
  );
}

/** What makes a country differ: its strong and weak side, and its rivals. */
function Character({ strength, weakness, rivals }: CountryCharacter) {
  const text = tr.world.character;
  return (
    <div className="country-character" data-testid="country-character">
      <div className="country-trait country-good" data-testid="country-strength">
        <strong>{text.strengthTitle}</strong>
        <span className="small">{strength}</span>
      </div>
      <div className="country-trait country-bad" data-testid="country-weakness">
        <strong>{text.weaknessTitle}</strong>
        <span className="small">{weakness}</span>
      </div>
      <p className="muted small">
        {text.rivals}: {rivals}
      </p>
    </div>
  );
}

function CountryCard({ country, view }: { country: CountryId; view: CountriesView }) {
  const { state, switchSlot } = useGame();
  const map = useCountryMap(country);
  const provinces = countryProvinces(country);
  const names = useMemo(
    () => Object.fromEntries(countryProvinces(country).map((p) => [p.id, p.name])),
    [country],
  );
  const capital = CAPITALS[country];
  const branch = country === HOME_COUNTRY ? undefined : view.abroad[country];
  const differs = country === HOME_COUNTRY ? null : countryCharacter(country);
  const here = state.country === country;
  const open = country === HOME_COUNTRY || branch !== undefined;
  const text = tr.world;
  return (
    <article className="card country-card" data-testid={`country-${country}`}>
      <div className="card-title">
        <h2>
          <Flag country={country} size={30} /> {countryName(country)}
        </h2>
        <span className={`tag ${open ? 'tag-green' : 'tag-yellow'}`}>
          {here ? text.here : open ? tr.geo.open : tr.geo.locked}
        </span>
      </div>
      <div className="country-body">
        <div className="country-map">
          {map === null ? (
            <div className="province-map map-loading muted small">{tr.plots.mapLoading}</div>
          ) : (
            <ProvinceMap
              map={map}
              status={{ [capital]: 'start' }}
              names={names}
              label={text.mapOf(countryName(country))}
            />
          )}
        </div>
        <dl className="rows country-facts">
          <div>
            <dt>{text.capital}</dt>
            <dd>{findProvince(capital)?.name}</dd>
          </div>
          <div>
            <dt>{text.provinces}</dt>
            <dd>{formatCount(provinces.length)}</dd>
          </div>
          <div>
            <dt>{text.population}</dt>
            <dd>{formatCount(provinces.reduce((sum, p) => sum + p.population, 0))}</dd>
          </div>
          {country !== HOME_COUNTRY && (
            <div>
              <dt>{text.rate}</dt>
              <dd data-testid="country-rate">{rateText(country, view.rates)}</dd>
            </div>
          )}
          {differs !== null && (
            <>
              <div>
                <dt>{text.character.homes}</dt>
                <dd data-testid="country-homes">{differs.homes}</dd>
              </div>
              <div>
                <dt>{text.character.building}</dt>
                <dd>{differs.building}</dd>
              </div>
              <div>
                <dt>{text.character.risk}</dt>
                <dd>{differs.risk}</dd>
              </div>
            </>
          )}
          {open && (
            <div>
              <dt>{text.worth}</dt>
              <dd data-testid="country-worth">
                {formatTL(branch === undefined ? view.homeWorth : branch.worth)}
              </dd>
            </div>
          )}
          {branch !== undefined && (
            <div>
              <dt>{text.dailyProfit}</dt>
              <dd>{formatTL(branch.dailyProfit)}</dd>
            </div>
          )}
        </dl>
      </div>
      {differs !== null && <Character {...differs} />}
      {country !== HOME_COUNTRY && (
        <p className="muted small">
          {followsEuro(country) ? text.followsEuro : text.followsDollar}
        </p>
      )}
      {open ? (
        !here && (
          <button
            type="button"
            className="primary"
            onClick={() => void switchSlot(countrySlot(country))}
            data-testid="go-country"
          >
            {text.goTo(countryName(country))}
          </button>
        )
      ) : (
        <OpenCountry country={country as AbroadCountry} view={view} />
      )}
    </article>
  );
}

const SHARES = [2_500, 5_000, 10_000] as const;

/** Sends money from the country on screen to another open one. */
function TransferCard({ view, onSent }: { view: CountriesView; onSent: () => void }) {
  const { state, transfer } = useGame();
  const text = tr.world.transfer;
  const from = state.country;
  const others = countryRows(view)
    .filter((r) => r.open && r.country !== from)
    .map((r) => r.country);
  const [picked, setPicked] = useState<CountryId | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const to = picked !== null && others.includes(picked) ? picked : (others[0] ?? null);
  const max = useMemo(() => sendable(state), [state]);
  if (to === null) return null;
  const amount = moneyInput(typed);
  const enough = amount !== null && amount >= TRANSFER.min;
  const quote = enough ? transferQuote(from, to, amount, state.market) : null;
  const tooMuch = amount !== null && amount > max;
  const share = (bp: number) => {
    // Whole units, rounded down so the bank never asks for more than there is.
    const part = (max * BigInt(bp)) / 10_000n;
    const units = wholeUnits(part);
    setTyped((fromUnits(from, units) > part ? units - 1n : units).toString());
    setDone(null);
  };
  const submit = async () => {
    if (amount === null) return;
    setBusy(true);
    const outcome = await transfer(to, amount);
    setBusy(false);
    if (!outcome.ok) return;
    setTyped('');
    setDone(
      text.done(
        countryName(to),
        outcome.quote === null ? '' : formatMoneyOf(to, outcome.quote.received),
      ),
    );
    onSent();
  };
  return (
    <article className="card transfer-card" data-testid="transfer">
      <h2>
        <Icon name="cash" size={18} /> {text.title}
      </h2>
      <div className="transfer-route">
        <span>
          <Flag country={from} /> {countryName(from)}
        </span>
        <span aria-hidden="true">→</span>
        <select
          aria-label={text.to}
          value={to}
          onChange={(e) => {
            setPicked(e.target.value as CountryId);
            setDone(null);
          }}
        >
          {others.map((c) => (
            <option key={c} value={c}>
              {countryName(c)}
            </option>
          ))}
        </select>
      </div>
      <label className="field">
        <span>{text.amount(symbolOf(from))}</span>
        <input
          inputMode="numeric"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value.replace(/[^0-9]/g, '').slice(0, 14));
            setDone(null);
          }}
          data-testid="transfer-amount"
        />
      </label>
      <div className="chips">
        {SHARES.map((bp) => (
          <button
            key={bp}
            type="button"
            className="chip"
            disabled={max < TRANSFER.min}
            onClick={() => share(bp)}
          >
            {bp === 10_000 ? text.all : formatPercentBp(bp)}
          </button>
        ))}
        <span className="muted small">{text.max(formatMoney(max))}</span>
      </div>
      <dl className="rows">
        <div>
          <dt>{text.fee(formatPercentBp(TRANSFER.feeBp))}</dt>
          <dd>{quote === null ? '—' : formatMoneyFull(quote.fee)}</dd>
        </div>
        <div>
          <dt>{text.received}</dt>
          <dd data-testid="transfer-received">
            {quote === null ? '—' : formatMoneyOf(to, quote.received)}
          </dd>
        </div>
      </dl>
      {tooMuch ? (
        <p className="small warn">
          {amount > state.cash ? tr.errors.INSUFFICIENT_CASH : tr.errors.BACKS_LOANS}
        </p>
      ) : amount !== null && !enough ? (
        <p className="small warn">{text.min(formatMoney(TRANSFER.min))}</p>
      ) : (
        max < state.cash && <p className="muted small">{tr.errors.BACKS_LOANS}</p>
      )}
      <button
        type="button"
        className="primary"
        disabled={busy || quote === null || tooMuch}
        onClick={() => void submit()}
        data-testid="transfer-send"
      >
        {text.send}
      </button>
      {done !== null && (
        <p className="notice info small" role="status">
          {done}
        </p>
      )}
      <p className="muted small">{text.note}</p>
    </article>
  );
}

export function WorldScreen() {
  const { state, slot } = useGame();
  const board = useBoard(loadCountries);
  // The main game knows its countries itself; from abroad the server tells.
  const view = slot === 'main' ? countriesOf(state) : board.data;
  const [chosen, setChosen] = useState<CountryId | null>(null);
  const text = tr.world;
  if (slot === 'challenge') {
    return (
      <section className="screen" aria-labelledby="world-title">
        <h1 id="world-title">{text.title}</h1>
        <p className="notice info" role="note">
          {tr.errors.MAIN_GAME_ONLY}
        </p>
      </section>
    );
  }
  const selected = chosen ?? (slot === 'main' ? 'us' : state.country);
  return (
    <section className="screen world-screen" aria-labelledby="world-title">
      <div className="screen-head">
        <h1 id="world-title">{text.title}</h1>
        <p className="muted small">{text.intro}</p>
      </div>
      {view === null ? (
        <p className="muted">{board.failed ? tr.errors.NETWORK : tr.loading}</p>
      ) : (
        <div className="world-layout">
          <ul className="country-list">
            {countryRows(view).map((row) => (
              <li key={row.country}>
                <button
                  type="button"
                  className={`country-row${row.country === selected ? ' active' : ''}${row.open ? ' open' : ''}`}
                  aria-pressed={row.country === selected}
                  onClick={() => setChosen(row.country)}
                  data-testid={`pick-${row.country}`}
                >
                  <Flag country={row.country} size={30} />
                  <span className="country-row-text">
                    <strong>{countryName(row.country)}</strong>
                    <span className="small">
                      {row.country === state.country
                        ? text.here
                        : row.worth === null
                          ? tr.geo.locked
                          : formatTL(row.worth)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="world-side">
            <CountryCard key={selected} country={selected} view={view} />
            <TransferCard view={view} onSent={() => void board.reload()} />
          </div>
        </div>
      )}
      <p className="muted small">{text.sources}</p>
    </section>
  );
}
