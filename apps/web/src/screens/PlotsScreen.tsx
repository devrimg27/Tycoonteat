import { useMemo, useState } from 'react';
import type { SurveyKind } from '@tycoon/economy';
import {
  auctionTotal as auctionTotalOf,
  surveyPrice,
  countryProvinces,
  idNumber,
  marketDistrict,
  type GameState,
  type Plot,
} from '@tycoon/game-core';
import { Icon, type IconName } from '../components/Icon';
import { DevelopmentCard } from '../components/DevelopmentCard';
import { DistrictPicker } from '../components/DistrictPicker';
import { ProvinceCard } from '../components/ProvinceCard';
import { ProvinceMap } from '../components/ProvinceMap';
import { useCountryMap } from '../game/maps';
import { SCREEN_META } from './routes';
import { NegotiationPanel } from '../components/NegotiationPanel';
import { OwnerAvatar, moodFor } from '../components/OwnerAvatar';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { modelNote } from '../game/countries';
import { byTurkishName, featuredDistricts, provinceStatus, type ProvinceStatus } from '../game/geo';
import { formatArea, formatDistance, formatEmsal, formatPercentBp } from '../game/format';
import {
  districtMonthlyDemand,
  mapDistricts,
  refusalDaysLeft,
  rivalInterest,
  rivalName,
  sellerNow,
} from '../game/plots';
import { projectHash } from '../game/projects';
import { auctionView, suggestedBid } from '../game/rivalry';
import { traitName } from '../i18n/dialogue.tr';
import { tr } from '../i18n/tr';
import { formatMoney, moneyInput, wholeUnits } from '../game/money';

function soilText(plot: Plot): string {
  if (plot.survey === null) return tr.plots.noSurvey;
  if (plot.survey.status === 'pending' || plot.survey.reported === null)
    return tr.plots.surveyPending;
  const source =
    plot.survey.kind === 'cheap' ? tr.plots.surveyDoneCheap : tr.plots.surveyDoneDetailed;
  return `${tr.soil[plot.survey.reported]} (${source})`;
}

function Fact({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <div className="fact">
      <Icon name={icon} size={14} />
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Game time left: "2 gün 6 sa", "5 sa". */
export function gameTimeLeft(ms: number, msPerGameDay: number): string {
  const days = Math.floor(ms / msPerGameDay);
  const hours = Math.floor(((ms % msPerGameDay) * 24) / msPerGameDay);
  return tr.auction.left(days, hours);
}

/** An open auction on a market plot: who leads, the time left, and a bid. */
function AuctionBox({ state, plot }: { state: GameState; plot: Plot }) {
  const { act } = useGame();
  const view = auctionView(state, plot);
  const [text, setText] = useState('');
  if (view === null) return null;
  const typed = moneyInput(text);
  const amount = typed ?? suggestedBid(view);
  const tooLow = typed !== null && typed < view.minBid;
  const total = auctionTotalOf(amount, state.country);
  const noCash = total > state.cash;
  const text_ = tr.auction;
  return (
    <div
      className={`auction-box${view.leader === 'player' ? ' leading' : ''}`}
      data-testid="auction"
    >
      <div className="auction-head">
        <strong>
          <Icon name="title" size={14} />{' '}
          {view.kind === 'liquidation' ? text_.liquidation : text_.title}
        </strong>
        <span className={`tag ${view.lastDay ? 'tag-red' : 'tag-yellow'}`}>
          {text_.ends(gameTimeLeft(view.leftMs, state.msPerGameDay))}
        </span>
      </div>
      <p className="small auction-leader" data-testid="auction-leader">
        {view.leader === 'player'
          ? text_.you
          : view.leader === 'rival'
            ? `${text_.leader}: ${view.rivalName}`
            : text_.nobody}
        {' · '}
        {view.leader === null ? text_.opening : text_.leading}{' '}
        <strong data-testid="auction-leading">{formatMoney(view.leading)}</strong>
      </p>
      {view.leader !== 'player' && (
        <div className="auction-bid">
          <input
            inputMode="numeric"
            aria-label={text_.amount}
            placeholder={wholeUnits(view.minBid).toString()}
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
            data-testid="auction-amount"
          />
          <button
            type="button"
            className="primary"
            disabled={tooLow || noCash}
            onClick={() => {
              void act({ type: 'bidPlot', plotId: plot.id, amount }).then((next) => {
                if (next !== null) setText('');
              });
            }}
            data-testid="auction-submit"
          >
            {typed === null ? text_.bidMin : text_.bid}
          </button>
        </div>
      )}
      <p className={`small ${tooLow || noCash ? 'bad' : 'muted'}`}>
        {tooLow
          ? text_.minBid(formatMoney(view.minBid))
          : noCash
            ? text_.noCash
            : view.lastDay
              ? text_.endsSoon
              : text_.total(formatMoney(total))}
      </p>
    </div>
  );
}

function PlotCard({
  state,
  plot,
  maxDemand,
  onNegotiate,
  onSurvey,
}: {
  state: GameState;
  plot: Plot;
  maxDemand: number;
  onNegotiate: () => void;
  onSurvey: (kind: SurveyKind) => void;
}) {
  const district = state.districts[plot.districtId];
  const seller = sellerNow(state, plot);
  const demand = districtMonthlyDemand(state, plot.districtId);
  const mine = plot.owner === 'player';
  const rivalOwned = plot.owner === 'rival';
  const interest = rivalInterest(state, plot);
  const refusing = seller === null ? 0 : refusalDaysLeft(state, seller);
  const surveyBusy = plot.survey?.status === 'pending';
  return (
    <article
      className={`card plot-card${mine ? ' mine' : ''}${rivalOwned ? ' rival' : ''}`}
      style={{ '--accent': districtColor(plot.districtId) } as React.CSSProperties}
      data-testid={`plot-${plot.id}`}
    >
      <header className="plot-card-head">
        <div>
          <h2>{tr.plots.number(idNumber(plot.id))}</h2>
          <span className="plot-district">{district?.name}</span>
        </div>
        {mine ? (
          <span className="tag tag-blue">
            {plot.landShareBp > 0
              ? tr.plots.floorForLandTag(formatPercentBp(plot.landShareBp))
              : tr.plots.owned}
          </span>
        ) : rivalOwned ? (
          <span className="tag tag-red" data-testid="rival-owned">
            {tr.plots.rivalOwned(rivalName(plot.rival?.rivalId ?? ''))}
          </span>
        ) : (
          <span className="tag tag-yellow">{tr.plots.forSale}</span>
        )}
      </header>
      <AuctionBox state={state} plot={plot} />
      {interest !== null && plot.auction === null && (
        <p className="rival-interest small" data-testid="rival-interest">
          <Icon name="alert" size={13} />
          {tr.plots.rivalWants(interest.name, interest.daysLeft)}
        </p>
      )}
      {plot.auction === null && (
        <div className="plot-price">
          <span className="muted small">
            {mine ? tr.plots.paid : rivalOwned ? tr.plots.rivalPrice : tr.plots.ask}
          </span>
          <strong>
            {formatMoney(
              mine
                ? (plot.purchasePrice ?? 0n)
                : rivalOwned
                  ? plot.askingPrice
                  : (seller?.negotiator.currentAsk ?? 0n),
            )}
          </strong>
        </div>
      )}
      <dl className="facts">
        <Fact icon="area" label={tr.plots.area} value={formatArea(plot.spec.areaM2)} />
        <Fact icon="emsal" label={tr.plots.emsal} value={formatEmsal(plot.spec.emsalBp)} />
        <Fact icon="floors" label={tr.plots.floors} value={String(plot.spec.floorLimit)} />
        <Fact
          icon="metro"
          label={tr.plots.metro}
          value={formatDistance(plot.spec.metroDistanceM)}
        />
        <Fact
          icon="title"
          label={tr.plots.titleDeed}
          value={tr.plots.titleStatus[plot.titleStatus]}
        />
        <Fact
          icon="corner"
          label={tr.plots.corner}
          value={plot.spec.isCorner ? tr.plots.yes : tr.plots.no}
        />
      </dl>
      <div className="demand-row" title={tr.plots.demandLevel(demand)}>
        <Icon name="demand" size={14} />
        <span>{tr.plots.demand}</span>
        <div className="meter">
          <div style={{ width: `${maxDemand === 0 ? 0 : (demand * 100) / maxDemand}%` }} />
        </div>
        <span className="small">{tr.plots.demandLevel(demand)}</span>
      </div>
      <div className="soil-row">
        <Icon name="soil" size={14} />
        <span className="soil-text">
          {tr.plots.soil}: <strong>{soilText(plot)}</strong>
        </span>
      </div>
      {!surveyBusy && !rivalOwned && plot.projectId === null && (
        <div className="survey-buttons" title={tr.plots.surveyHint}>
          {(['cheap', 'detailed'] as const).map((kind) => (
            <button key={kind} type="button" className="ghost" onClick={() => onSurvey(kind)}>
              {kind === 'cheap' ? tr.plots.surveyCheapShort : tr.plots.surveyDetailedShort}{' '}
              <span className="muted">{formatMoney(surveyPrice(state, plot, kind))}</span>
            </button>
          ))}
        </div>
      )}
      {surveyBusy && plot.survey !== null && (
        <p className="muted small">
          {tr.plots.surveyUntil(Math.floor(plot.survey.completesAtMs / state.msPerGameDay) + 1)}
        </p>
      )}
      {mine && (
        <footer className="owner-row">
          <a
            className="button primary"
            href={
              plot.projectId === null
                ? projectHash.design(plot.id)
                : projectHash.detail(plot.projectId)
            }
          >
            <Icon name="crane" size={14} />
            {plot.projectId === null ? tr.plots.design : tr.plots.openProject}
          </a>
        </footer>
      )}
      {seller !== null && plot.auction === null && (
        <footer className="owner-row">
          <OwnerAvatar
            name={seller.name}
            trait={seller.negotiator.trait}
            mood={moodFor(seller.negotiator.patience, seller.negotiator.maxPatience)}
            size={34}
          />
          <div className="owner-name">
            <span>{seller.name}</span>
            <span className="trait">{traitName[seller.negotiator.trait]}</span>
          </div>
          <button type="button" className="primary" disabled={refusing > 0} onClick={onNegotiate}>
            {refusing > 0 ? tr.plots.refusing(refusing) : tr.plots.negotiate}
          </button>
        </footer>
      )}
    </article>
  );
}

/** Summary of the selected district under the map. */
function DistrictInfo({ state, districtId }: { state: GameState; districtId: string }) {
  const raw = state.districts[districtId];
  const map = mapDistricts(state).find((d) => d.id === districtId);
  if (raw === undefined || map === undefined) return null;
  const district = marketDistrict(state, districtId);
  return (
    <article
      className="card district-info"
      style={{ '--accent': districtColor(districtId) } as React.CSSProperties}
    >
      <h2>
        <span className="dot" />
        {district.name}
      </h2>
      <dl className="rows">
        <div>
          <dt>{tr.market.landPrice}</dt>
          <dd>{formatMoney(district.landBasePricePerM2)}</dd>
        </div>
        <div>
          <dt>{tr.market.pricePerM2(tr.unitType['2+1'])}</dt>
          <dd>{formatMoney(district.demand['2+1'].pricePerM2)}</dd>
        </div>
        <div>
          <dt>{tr.plots.demand}</dt>
          <dd>{tr.plots.demandLevel(districtMonthlyDemand(state, districtId))}</dd>
        </div>
        <div>
          <dt>{tr.plots.forSale}</dt>
          <dd>{map.marketPlots}</dd>
        </div>
        <div>
          <dt>{tr.plots.owned}</dt>
          <dd>{map.ownedPlots}</dd>
        </div>
      </dl>
    </article>
  );
}

/** Plots shown at first; more on request, so a big province does not draw hundreds of cards. */
const PAGE = 24;

export function PlotsScreen() {
  const { state, act } = useGame();
  const map = useCountryMap(state.country);
  const provinces = useMemo(
    () => [...countryProvinces(state.country)].sort(byTurkishName),
    [state.country],
  );
  const names = useMemo(
    () => Object.fromEntries(provinces.map((p) => [p.id, p.name])),
    [provinces],
  );
  const [province, setProvince] = useState(() => {
    const first = featuredDistricts(state)[0];
    return (
      (first === undefined ? null : state.districts[first]?.provinceId) ?? state.provinces.start
    );
  });
  /** The map shows one province's districts, or the whole country (null). */
  const [focus, setFocus] = useState<string | null>(province);
  const [district, setDistrict] = useState<string | null>(null);
  const [dealPlot, setDealPlot] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const status: Record<string, ProvinceStatus> = Object.fromEntries(
    provinces.map((p) => [p.id, provinceStatus(state, p.id)]),
  );
  const open = status[province] !== 'locked';
  const districts = mapDistricts(state).filter((d) => state.districts[d.id]?.provinceId === focus);
  const maxDemand = Math.max(
    0,
    ...Object.keys(state.districts).map((id) => districtMonthlyDemand(state, id)),
  );
  // Market plots first, then the company's own, then those rivals bought.
  const order = { market: 0, player: 1, rival: 2 } as const;
  const plots = Object.values(state.plots)
    .filter((p) =>
      district === null
        ? state.districts[p.districtId]?.provinceId === province
        : p.districtId === district,
    )
    .sort((a, b) => order[a.owner] - order[b.owner]);
  const shown = plots.slice(0, limit);
  const deal = dealPlot === null ? undefined : state.plots[dealPlot];
  const chooseProvince = (id: string) => {
    setProvince(id);
    setDistrict(null);
    setLimit(PAGE);
    // An open province opens to its districts; a closed one shows how to open it.
    if (status[id] !== 'locked') setFocus(id);
  };
  const chooseDistrict = (id: string | null) => {
    setDistrict((cur) => (cur === id ? null : id));
    setLimit(PAGE);
    const p = id === null ? undefined : state.districts[id]?.provinceId;
    if (p !== undefined) {
      setProvince(p);
      setFocus(p);
    }
  };
  const provinceName = names[province] ?? '';
  return (
    <section className="screen" aria-labelledby="plots-title">
      <div className="screen-head">
        <h1 id="plots-title">{tr.plots.title}</h1>
        {open && (
          <DistrictPicker
            value={district}
            onChange={chooseDistrict}
            label={tr.plots.district}
            allowAll
            provinceId={province}
          />
        )}
      </div>
      {deal !== undefined ? (
        <NegotiationPanel plot={deal} onClose={() => setDealPlot(null)} />
      ) : (
        <div className="plots-layout">
          <div className="plots-side">
            <div className="card map-card">
              <div className="map-head">
                <button
                  type="button"
                  className={`chip${focus === null ? ' active' : ''}`}
                  onClick={() => setFocus(null)}
                  data-testid="map-country"
                >
                  {tr.world.countries[state.country]}
                </button>
                <select
                  aria-label={tr.plots.province}
                  value={province}
                  onChange={(e) => chooseProvince(e.target.value)}
                >
                  {provinces.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {status[p.id] === 'locked' ? ' 🔒' : ''}
                    </option>
                  ))}
                </select>
                {state.challenge === null && (
                  <a
                    className="chip world-link"
                    href={SCREEN_META.world.hash}
                    data-testid="open-world"
                  >
                    <Icon name="world" size={14} /> {tr.world.title}
                  </a>
                )}
              </div>
              {map === null ? (
                <div className="province-map map-loading muted small">{tr.plots.mapLoading}</div>
              ) : (
                <ProvinceMap
                  map={map}
                  status={status}
                  names={names}
                  label={
                    focus === null
                      ? tr.plots.mapLabel(tr.world.countries[state.country])
                      : tr.plots.provinceMapLabel(names[focus] ?? '')
                  }
                  selectedProvince={province}
                  onSelectProvince={chooseProvince}
                  focus={focus}
                  districts={districts}
                  selectedDistrict={district}
                  onSelectDistrict={(id) => chooseDistrict(id)}
                />
              )}
              <p className="muted small map-note">
                {open
                  ? tr.plots.showing(
                      plots.length,
                      district === null ? provinceName : (state.districts[district]?.name ?? ''),
                    )
                  : modelNote(state.country)}
              </p>
            </div>
            {district !== null && <DistrictInfo state={state} districtId={district} />}
            {district === null && focus === null && open && (
              <ProvinceCard provinceId={province} onOpenDistricts={() => setFocus(province)} />
            )}
          </div>
          {open ? (
            <div className="plot-list">
              {district !== null && <DevelopmentCard districtId={district} />}
              <div className="plot-grid">
                {plots.length === 0 && <p className="empty">{tr.plots.empty}</p>}
                {shown.map((p) => (
                  <PlotCard
                    key={p.id}
                    state={state}
                    plot={p}
                    maxDemand={maxDemand}
                    onNegotiate={() => setDealPlot(p.id)}
                    onSurvey={(kind) => act({ type: 'commissionSurvey', plotId: p.id, kind })}
                  />
                ))}
              </div>
              {plots.length > shown.length && (
                <div className="more-row">
                  <span className="muted small">
                    {tr.plots.moreTitle(shown.length, plots.length)}
                  </span>
                  <button type="button" onClick={() => setLimit((n) => n + PAGE)}>
                    {tr.plots.more}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="plot-list locked-province">
              <p className="empty">
                {tr.geo.locked}: {provinceName}
              </p>
              <ProvinceCard provinceId={province} onOpenDistricts={() => setFocus(province)} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
