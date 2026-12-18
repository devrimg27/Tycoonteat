import { useState } from 'react';
import { formatTL, surveyCost, type SurveyKind } from '@tycoon/economy';
import { idNumber, type GameState, type Plot } from '@tycoon/game-core';
import { Icon, type IconName } from '../components/Icon';
import { IstanbulMap } from '../components/IstanbulMap';
import { NegotiationPanel } from '../components/NegotiationPanel';
import { OwnerAvatar, moodFor } from '../components/OwnerAvatar';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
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
import { traitName } from '../i18n/dialogue.tr';
import { tr } from '../i18n/tr';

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
      {interest !== null && (
        <p className="rival-interest small" data-testid="rival-interest">
          <Icon name="alert" size={13} />
          {tr.plots.rivalWants(interest.name, interest.daysLeft)}
        </p>
      )}
      <div className="plot-price">
        <span className="muted small">
          {mine ? tr.plots.paid : rivalOwned ? tr.plots.rivalPrice : tr.plots.ask}
        </span>
        <strong>
          {formatTL(
            mine
              ? (plot.purchasePrice ?? 0n)
              : rivalOwned
                ? plot.askingPrice
                : (seller?.negotiator.currentAsk ?? 0n),
          )}
        </strong>
      </div>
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
              <span className="muted">{formatTL(surveyCost(kind, plot.spec.areaM2))}</span>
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
      {seller !== null && (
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
  const district = state.districts[districtId];
  const map = mapDistricts(state).find((d) => d.id === districtId);
  if (district === undefined || map === undefined) return null;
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
          <dd>{formatTL(district.landBasePricePerM2)}</dd>
        </div>
        <div>
          <dt>{tr.market.pricePerM2(tr.unitType['2+1'])}</dt>
          <dd>{formatTL(district.demand['2+1'].pricePerM2)}</dd>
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

export function PlotsScreen() {
  const { state, act } = useGame();
  const [district, setDistrict] = useState<string | null>(null);
  const [dealPlot, setDealPlot] = useState<string | null>(null);
  const districts = mapDistricts(state);
  const maxDemand = Math.max(
    0,
    ...Object.keys(state.districts).map((id) => districtMonthlyDemand(state, id)),
  );
  // Market plots first, then the company's own, then those rivals bought.
  const order = { market: 0, player: 1, rival: 2 } as const;
  const plots = Object.values(state.plots)
    .filter((p) => district === null || p.districtId === district)
    .sort((a, b) => order[a.owner] - order[b.owner]);
  const deal = dealPlot === null ? undefined : state.plots[dealPlot];
  return (
    <section className="screen" aria-labelledby="plots-title">
      <div className="screen-head">
        <h1 id="plots-title">{tr.plots.title}</h1>
        <div className="chips" role="group">
          <button
            type="button"
            className={`chip${district === null ? ' active' : ''}`}
            onClick={() => setDistrict(null)}
          >
            {tr.plots.all}
          </button>
          {Object.values(state.districts).map((d) => (
            <button
              key={d.id}
              type="button"
              className={`chip${district === d.id ? ' active' : ''}`}
              onClick={() => setDistrict(d.id)}
            >
              <span className="dot" style={{ background: districtColor(d.id) }} />
              {d.name}
            </button>
          ))}
        </div>
      </div>
      {deal !== undefined ? (
        <NegotiationPanel plot={deal} onClose={() => setDealPlot(null)} />
      ) : (
        <div className="plots-layout">
          <div className="plots-side">
            <div className="card map-card">
              <IstanbulMap
                districts={districts}
                selected={district}
                onSelect={(id) => setDistrict((cur) => (cur === id ? null : id))}
                label={tr.plots.mapLabel}
                caption={(d) => tr.plots.forSaleCount(d.marketPlots)}
              />
              <p className="muted small map-note">
                {tr.plots.showing(
                  plots.length,
                  district === null ? tr.plots.all : (state.districts[district]?.name ?? ''),
                )}
              </p>
            </div>
            {district !== null && <DistrictInfo state={state} districtId={district} />}
          </div>
          <div className="plot-grid">
            {plots.length === 0 && <p className="empty">{tr.plots.empty}</p>}
            {plots.map((p) => (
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
        </div>
      )}
    </section>
  );
}
