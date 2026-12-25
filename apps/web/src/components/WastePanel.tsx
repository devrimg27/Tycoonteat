/**
 * Şirketim → Atık işi: opening the business (game money or the store), building the recycling
 * centre, and then the centre, its yard with prices and sales, and the municipal contracts. Every
 * figure comes from the game state.
 */
import { useState } from 'react';
import {
  BP_ONE,
  HOME_COUNTRY,
  WASTE,
  WASTE_MAX_LEVEL,
  WASTE_TERMS,
  formatTL,
  wasteCapacity,
  wasteDailyUpkeep,
  type WasteTerm,
} from '@tycoon/economy';
import {
  dayNumber,
  wasteCosts,
  wasteQuote,
  type GameState,
  type WasteCentre,
  type WastePart,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatCount, formatPercentBp } from '../game/format';
import { formatMoney } from '../game/money';
import {
  centrePlaces,
  centreView,
  crowdOf,
  feeFor,
  targetChoices,
  tonnesText,
  townChoices,
  yardRows,
  type YardRow,
} from '../game/waste';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { Sparkline } from './Sparkline';

const text = tr.waste;

function OpenCard() {
  const { state, act } = useGame();
  const quote = wasteQuote(state);
  return (
    <article className="card waste-open" data-testid="waste-open">
      <h2>
        <Icon name="recycle" size={18} /> {text.open}
      </h2>
      <p className="muted small">{text.intro}</p>
      <ul className="waste-points small">
        {text.opens.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <dl className="mini-stats">
        <div>
          <dt>{text.price}</dt>
          <dd className={quote.cashOk ? '' : 'bad'}>{formatMoney(quote.price)}</dd>
        </div>
        <div>
          <dt>{text.reputation}</dt>
          <dd className={quote.reputationOk ? 'good' : 'bad'}>
            {formatPercentBp(quote.minReputationBp)}
          </dd>
        </div>
      </dl>
      <div className="row-actions">
        <button
          type="button"
          className="primary"
          disabled={!quote.cashOk || !quote.reputationOk}
          onClick={() => act({ type: 'openWaste' })}
          data-testid="waste-open-cash"
        >
          {text.openCash}
        </button>
        <a className="button ghost" href="#/magaza" data-testid="waste-open-store">
          {text.openStore(formatTL(WASTE.unlock.priceKurus))}
        </a>
      </div>
      <p className="muted small">{text.sameBusiness}</p>
    </article>
  );
}

function BuildCard() {
  const { state, act } = useGame();
  const places = centrePlaces(state);
  const [picked, setPicked] = useState<string | null>(null);
  const place = places.find((p) => p.id === picked) ?? places[0];
  if (place === undefined) return null;
  const cost = wasteCosts(state).level as bigint;
  const crowd = crowdOf(place.density);
  return (
    <article className="card waste-build" data-testid="waste-build">
      <h2>
        <Icon name="crane" size={18} /> {text.build}
      </h2>
      <p className="muted small">{text.buildIntro}</p>
      <label className="waste-field small">
        {text.where}
        <select
          value={place.id}
          onChange={(e) => setPicked(e.target.value)}
          data-testid="waste-place"
        >
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className={`small waste-crowd-${crowd}`} data-testid="waste-crowd">
        {text.crowds[crowd]} ({text.crowd(formatCount(place.density))})
      </p>
      <dl className="mini-stats">
        <div>
          <dt>{text.capacity}</dt>
          <dd>{text.tonnes(formatCount(wasteCapacity(1)))}</dd>
        </div>
        <div>
          <dt>{text.buildTime}</dt>
          <dd>{text.days(WASTE.buildDays)}</dd>
        </div>
        <div>
          <dt>{text.cost}</dt>
          <dd className={state.cash >= cost ? '' : 'bad'}>{formatMoney(cost)}</dd>
        </div>
      </dl>
      <div className="row-actions">
        <button
          type="button"
          className="primary"
          disabled={state.cash < cost}
          onClick={() => act({ type: 'buildWasteCentre', districtId: place.id })}
          data-testid="waste-start"
        >
          {text.start}
        </button>
      </div>
    </article>
  );
}

function Gauge({
  label,
  value,
  bp,
  tone,
  testId,
}: {
  label: string;
  value: string;
  bp: number;
  tone: 'good' | 'bad' | 'plain';
  testId: string;
}) {
  return (
    <div className="waste-gauge" data-testid={testId}>
      <span className="muted small">{label}</span>
      <strong className={`small waste-${tone}`}>{value}</strong>
      <div className={`waste-bar waste-bar-${tone}`} aria-hidden="true">
        <div style={{ width: `${bp / 100}%` }} />
      </div>
    </div>
  );
}

function daysLeft(state: GameState, day: number): number {
  return Math.max(0, day - dayNumber(state.nowMs, state.msPerGameDay));
}

function CentreCard({ centre }: { centre: WasteCentre }) {
  const { state, act } = useGame();
  const view = centreView(centre);
  const costs = wasteCosts(state);
  const place = state.districts[centre.districtId]?.name ?? centre.districtId;
  const improve = (part: WastePart, label: string, cost: bigint | null, waiting = false) => (
    <button
      key={part}
      type="button"
      className="ghost"
      disabled={cost === null || waiting || state.cash < cost}
      onClick={() => act({ type: 'improveWaste', part })}
      data-testid={`waste-improve-${part}`}
    >
      {label} · {cost === null ? text.done : formatMoney(cost)}
    </button>
  );
  const nextLevel = Math.min(WASTE_MAX_LEVEL, centre.level + 1);
  const nextYard = WASTE.yard.days[Math.min(WASTE.yard.days.length - 1, centre.yard + 1)] as number;
  const worn = centre.conditionBp < WASTE.inspection.fineBelowBp;
  return (
    <article className="card waste-centre" data-testid="waste-centre">
      <div className="card-title">
        <h2>
          <Icon name="recycle" size={18} /> {text.centre}
        </h2>
        <span className="tag" data-testid="waste-level">
          {place} · {text.level(centre.level, WASTE_MAX_LEVEL)}
        </span>
      </div>
      {centre.building !== null && (
        <p className="small waste-plain" data-testid="waste-enlarging">
          {text.enlarging(centre.building.level, daysLeft(state, centre.building.doneDay))}
        </p>
      )}
      <div className="waste-gauges">
        <Gauge
          label={text.load}
          value={`${formatCount(view.intake)} / ${text.tonnes(formatCount(view.capacity))}`}
          bp={view.loadBp}
          tone="plain"
          testId="waste-load"
        />
        <Gauge
          label={text.condition}
          value={formatPercentBp(centre.conditionBp)}
          bp={centre.conditionBp}
          tone={worn ? 'bad' : 'good'}
          testId="waste-condition"
        />
        <Gauge
          label={text.smell}
          value={`${formatPercentBp(view.smellBp)} · ${view.smelly ? text.smells.bad : text.smells.ok}`}
          bp={view.smellBp}
          tone={view.smelly ? 'bad' : 'good'}
          testId="waste-smell"
        />
      </div>
      <dl className="mini-stats">
        <div>
          <dt>{text.dailyFees}</dt>
          <dd className="good">{formatMoney(view.fees)}</dd>
        </div>
        <div>
          <dt>{text.dailySales}</dt>
          <dd className="good">{formatMoney(view.materials)}</dd>
        </div>
        <div>
          <dt>{text.dailyCosts}</dt>
          <dd className="bad">{formatMoney(view.costs)}</dd>
        </div>
      </dl>
      <label className="waste-check small">
        <input
          type="checkbox"
          checked={centre.upkeep}
          onChange={(e) => act({ type: 'setWasteUpkeep', on: e.target.checked })}
          data-testid="waste-upkeep"
        />
        {text.upkeep(formatMoney(wasteDailyUpkeep(centre.value)))}
      </label>
      {!centre.upkeep && <p className="small waste-bad">{text.upkeepOff}</p>}
      <div className="row-actions">
        {improve(
          'level',
          text.grow(formatCount(wasteCapacity(nextLevel))),
          costs.level,
          centre.building !== null,
        )}
        {improve('filter', text.filter(centre.filter, WASTE.filter.levels), costs.filter)}
        {improve('yard', text.yardUp(nextYard), costs.yard)}
      </div>
      <p className="muted small" data-testid="waste-finding">
        {centre.lastFinding === null ? text.noFinding : text.findings[centre.lastFinding]}
      </p>
    </article>
  );
}

function YardLine({ row }: { row: YardRow }) {
  const { act } = useGame();
  const { material } = row;
  return (
    <li className="waste-row" data-testid={`waste-yard-${material}`}>
      <div className="waste-row-name">
        <strong>{row.name}</strong>
        <span className="muted small">
          {tonnesText(row.stock)} · {formatPercentBp(row.fillBp)}
        </span>
        <div className="waste-bar waste-bar-plain" aria-hidden="true">
          <div style={{ width: `${row.fillBp / 100}%` }} />
        </div>
      </div>
      <div className="waste-row-price">
        <span>
          <strong>{formatMoney(row.pricePerTonne)}</strong>
          <span className="muted small">/{text.perTonne}</span>
        </span>
        <span className={`small ${row.ofAverageBp >= BP_ONE ? 'waste-good' : 'waste-bad'}`}>
          {text.ofAverage(formatPercentBp(row.ofAverageBp))}
        </span>
      </div>
      <Sparkline values={row.history} width={84} height={30} />
      <label className="waste-auto small">
        <span className="muted">{text.auto}</span>
        <select
          value={row.targetBp === null ? '' : String(row.targetBp)}
          onChange={(e) =>
            act({
              type: 'setWasteTarget',
              material,
              targetBp: e.target.value === '' ? null : Number(e.target.value),
            })
          }
          data-testid={`waste-target-${material}`}
        >
          <option value="">{text.autoOff}</option>
          {targetChoices(material).map((t) => (
            <option key={t.bp} value={t.bp}>
              {text.autoFrom(formatPercentBp(t.bp), formatMoney(t.pricePerTonne))}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="primary"
        disabled={row.stock === 0}
        onClick={() => act({ type: 'sellWaste', material })}
        data-testid={`waste-sell-${material}`}
      >
        {row.stock === 0 ? text.empty : text.sell(formatMoney(row.worth))}
      </button>
    </li>
  );
}

function YardCard({ centre }: { centre: WasteCentre }) {
  const { state } = useGame();
  return (
    <article className="card waste-yard" data-testid="waste-yard">
      <h2>
        <Icon name="market" size={18} /> {text.yard}
      </h2>
      <p className="muted small">{text.yardIntro}</p>
      <ul className="waste-rows">
        {yardRows(state, centre).map((row) => (
          <YardLine key={row.material} row={row} />
        ))}
      </ul>
    </article>
  );
}

function TownCard({ centre }: { centre: WasteCentre }) {
  const { state, act } = useGame();
  const choices = townChoices(state);
  const [picked, setPicked] = useState<string | null>(null);
  const [term, setTerm] = useState<WasteTerm>(720);
  const town = choices.find((c) => c.districtId === picked) ?? choices[0];
  const lowReputation = state.reputationBp < WASTE.contract.reputationBp;
  const full = town !== undefined && town.tonnes === 0;
  return (
    <article className="card waste-towns" data-testid="waste-towns">
      <h2>
        <Icon name="handshake" size={18} /> {text.town}
      </h2>
      <p className="muted small">{text.townIntro}</p>
      {centre.contracts.length === 0 ? (
        <p className="small">{text.noContracts}</p>
      ) : (
        <ul className="waste-contracts">
          {centre.contracts.map((c) => (
            <li key={c.districtId} data-testid={`waste-contract-${c.districtId}`}>
              <div>
                <strong>{state.districts[c.districtId]?.name ?? c.districtId}</strong>
                <span className="small">
                  {text.contract(formatCount(c.tonnes), formatMoney(c.feePerDay))}
                </span>
                <span className="muted small">{text.left(daysLeft(state, c.endsDay))}</span>
              </div>
              <button
                type="button"
                className="ghost"
                onClick={() => act({ type: 'endWasteContract', districtId: c.districtId })}
                data-testid={`waste-end-${c.districtId}`}
              >
                {text.end}
              </button>
            </li>
          ))}
        </ul>
      )}
      {town === undefined ? (
        <p className="small">{text.allSigned}</p>
      ) : (
        <div className="waste-sign">
          <div className="waste-sign-fields">
            <label className="waste-field small">
              {text.where}
              <select
                value={town.districtId}
                onChange={(e) => setPicked(e.target.value)}
                data-testid="waste-town"
              >
                {choices.map((c) => (
                  <option key={c.districtId} value={c.districtId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="waste-field small">
              {text.term}
              <select
                value={String(term)}
                onChange={(e) => setTerm(Number(e.target.value) as WasteTerm)}
                data-testid="waste-term"
              >
                {WASTE_TERMS.map((t) => (
                  <option key={t} value={t}>
                    {text.days(t)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <dl className="mini-stats">
            <div>
              <dt>{text.waste}</dt>
              <dd>{text.tonnes(formatCount(town.waste))}</dd>
            </div>
            <div>
              <dt>{text.take}</dt>
              <dd>{text.tonnes(formatCount(town.tonnes))}</dd>
            </div>
            <div>
              <dt>{text.fee}</dt>
              <dd className="good">{formatMoney(feeFor(town.tonnes, term))}</dd>
            </div>
          </dl>
          {full && <p className="small waste-bad">{text.full}</p>}
          {lowReputation && (
            <p className="small waste-bad">
              {text.lowReputation(formatPercentBp(WASTE.contract.reputationBp))}
            </p>
          )}
          <div className="row-actions">
            <button
              type="button"
              className="primary"
              disabled={full || lowReputation}
              onClick={() => act({ type: 'signWaste', districtId: town.districtId, term })}
              data-testid="waste-sign"
            >
              {text.sign}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export function WastePanel() {
  const { state } = useGame();
  const { openedAtMs, centre } = state.waste;
  if (state.country !== HOME_COUNTRY || state.challenge !== null) {
    return (
      <p className="notice info" role="note" data-testid="waste-home-only">
        {text.homeOnly}
      </p>
    );
  }
  if (openedAtMs === null) return <OpenCard />;
  if (centre === null) return <BuildCard />;
  if (centre.level === 0) {
    const left = daysLeft(state, centre.building?.doneDay ?? 0);
    return (
      <article className="card" data-testid="waste-underway">
        <h2>
          <Icon name="crane" size={18} /> {text.centre}
        </h2>
        <p>{state.districts[centre.districtId]?.name ?? centre.districtId}</p>
        <p className="waste-plain">{text.underway(left)}</p>
      </article>
    );
  }
  return (
    <div className="waste-grid">
      <CentreCard centre={centre} />
      <TownCard centre={centre} />
      <YardCard centre={centre} />
    </div>
  );
}
