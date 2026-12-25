/**
 * Negotiation with a plot owner: the owner's portrait, patience and dialogue on the left, the offer
 * slider and actions on the right. All maths comes from packages/economy via game-core reducers.
 */
import { useState } from 'react';
import { NEGOTIATION, titleDeedFee } from '@tycoon/economy';
import { idNumber, type GameState, type Intent, type Plot } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { formatArea, formatEmsal, formatPercentBp } from '../game/format';
import { offerForBp, refusalDaysLeft, sellerNow } from '../game/plots';
import { dialogue, pickLine, traitHint, traitName } from '../i18n/dialogue.tr';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { OwnerAvatar, moodFor } from './OwnerAvatar';
import { formatMoney, formatMoneyFull } from '../game/money';

type Topic = 'greeting' | 'offer' | 'floor';
type Closed = { kind: 'cash'; price: bigint } | { kind: 'floor'; shareBp: number };

const SLIDER_MIN_BP = NEGOTIATION.minOfferShareBp;
const SLIDER_STEP_BP = 50;

/** What the owner says now. */
function ownerLine(state: GameState, plot: Plot, topic: Topic): string {
  const seller = sellerNow(state, plot);
  if (seller === null) return '';
  const lines = dialogue[seller.negotiator.trait];
  const seed = idNumber(plot.id) + seller.negotiator.patience;
  const ask = formatMoney(seller.negotiator.currentAsk);
  const daysLeft = refusalDaysLeft(state, seller);
  if (daysLeft > 0) {
    if (seller.lastOutcome?.kind === 'refused') return pickLine(lines.refused, seed)(ask);
    return pickLine(lines.refusing, seed)(`${daysLeft} gün`);
  }
  if (topic === 'floor' && seller.floorForLandShareBp !== null) {
    return pickLine(lines.floorForLand, seed)(formatPercentBp(seller.floorForLandShareBp));
  }
  const outcome = topic === 'offer' ? seller.lastOutcome : null;
  if (outcome?.kind === 'counter') return pickLine(lines.counter, seed)(ask);
  if (outcome?.kind === 'insulted') return pickLine(lines.insulted, seed)(ask);
  return pickLine(lines.greeting, seed)(ask);
}

export function NegotiationPanel({ plot, onClose }: { plot: Plot; onClose: () => void }) {
  const { state, act } = useGame();
  const [bp, setBp] = useState(9_000);
  const [topic, setTopic] = useState<Topic>('greeting');
  const [closed, setClosed] = useState<Closed | null>(null);
  /** An offer is on its way to the server: the owner answers before the next one. */
  const [sending, setSending] = useState(false);
  const seller = sellerNow(state, plot);
  const district = state.districts[plot.districtId];
  const heading = tr.deal.title(tr.plots.number(idNumber(plot.id)), district?.name ?? '');
  const accent = { '--accent': districtColor(plot.districtId) } as React.CSSProperties;

  if (seller === null || closed !== null) {
    const done = closed ?? { kind: 'floor' as const, shareBp: plot.landShareBp };
    return (
      <div className="deal" style={accent}>
        <div className="card deal-closed" data-testid="deal-closed">
          <Icon name="key" size={40} />
          <h2>{tr.deal.boughtTitle}</h2>
          <p className="muted">{heading}</p>
          <p data-testid="deal-price">
            {done.kind === 'cash'
              ? tr.deal.bought(formatMoney(done.price))
              : tr.deal.boughtFloor(formatPercentBp(done.shareBp))}
          </p>
          <button type="button" className="primary" onClick={onClose}>
            {tr.deal.back}
          </button>
        </div>
      </div>
    );
  }

  const negotiator = seller.negotiator;
  const ask = negotiator.currentAsk;
  const offer = offerForBp(ask, bp);
  const fee = titleDeedFee(offer, state.country).buyer;
  const daysLeft = refusalDaysLeft(state, seller);
  const talking = daysLeft === 0;
  const canAct = talking && !sending;
  const mood = moodFor(negotiator.patience, negotiator.maxPatience);
  const share = seller.floorForLandShareBp;
  /** Cash a cash price needs: the price plus the buyer's title deed fee. */
  const needs = (price: bigint) => price + titleDeedFee(price, state.country).buyer;
  const offerShort = state.cash < needs(offer);
  const askShort = state.cash < needs(ask);

  const send = async (intent: Intent) => {
    setSending(true);
    try {
      return await act(intent);
    } finally {
      setSending(false);
    }
  };

  const offerAt = async (amount: bigint) => {
    const next = await send({ type: 'makeOffer', plotId: plot.id, offer: amount });
    // Offers never exceed the ask, so an accepted offer is bought at exactly the amount offered.
    if (next?.plots[plot.id]?.owner === 'player') setClosed({ kind: 'cash', price: amount });
  };

  return (
    <div className="deal" style={accent} aria-busy={sending}>
      <div className="card deal-owner">
        <button type="button" className="link back" onClick={onClose}>
          ← {tr.deal.back}
        </button>
        <div className="owner-head">
          <OwnerAvatar name={seller.name} trait={negotiator.trait} mood={mood} size={72} />
          <div>
            <h2>{seller.name}</h2>
            <p className="muted small">{heading}</p>
            <span className="trait">{traitName[negotiator.trait]}</span>
            <span className="muted small"> {traitHint[negotiator.trait]}</span>
          </div>
        </div>
        <div
          className="patience"
          aria-label={`${tr.deal.patience}: ${negotiator.patience}/${negotiator.maxPatience}`}
        >
          <span className="small">{tr.deal.patience}</span>
          {Array.from({ length: negotiator.maxPatience }, (_, i) => (
            <span key={i} className={`heart${i < negotiator.patience ? ' full' : ''}`}>
              <Icon name="heart" size={14} />
            </span>
          ))}
        </div>
        <p className={`bubble mood-${mood}`} data-testid="owner-line" aria-live="polite">
          {ownerLine(state, plot, topic)}
        </p>
        {seller.lastOffer !== null && talking && (
          <p className="muted small">{tr.deal.lastOffer(formatMoney(seller.lastOffer))}</p>
        )}
        {!talking && <p className="muted small">{tr.deal.refusingNote}</p>}
        <dl className="facts deal-facts">
          <div className="fact">
            <Icon name="area" size={14} />
            <dt>{tr.plots.area}</dt>
            <dd>{formatArea(plot.spec.areaM2)}</dd>
          </div>
          <div className="fact">
            <Icon name="emsal" size={14} />
            <dt>{tr.plots.emsal}</dt>
            <dd>{formatEmsal(plot.spec.emsalBp)}</dd>
          </div>
          <div className="fact">
            <Icon name="floors" size={14} />
            <dt>{tr.plots.floors}</dt>
            <dd>{plot.spec.floorLimit}</dd>
          </div>
          <div className="fact">
            <Icon name="title" size={14} />
            <dt>{tr.plots.titleDeed}</dt>
            <dd>{tr.plots.titleStatus[plot.titleStatus]}</dd>
          </div>
        </dl>
      </div>
      <div className="card deal-offer">
        <div className="ask-row">
          <span className="muted small">{tr.deal.ask}</span>
          <strong data-testid="deal-ask">{formatMoney(ask)}</strong>
        </div>
        <label className="offer-label" htmlFor="offer-slider">
          <span className="muted small">{tr.deal.yourOffer}</span>
          <strong data-testid="deal-offer">{formatMoneyFull(offer)}</strong>
          <span className="muted small">
            {tr.deal.ofAsk(formatPercentBp(bp))} · {tr.deal.fee(formatMoney(fee))}
          </span>
        </label>
        <input
          id="offer-slider"
          type="range"
          aria-label={tr.deal.slider}
          min={SLIDER_MIN_BP}
          max={10_000}
          step={SLIDER_STEP_BP}
          value={bp}
          disabled={!canAct}
          onChange={(e) => setBp(Number(e.target.value))}
        />
        <div className="deal-actions">
          <button
            type="button"
            className="primary"
            disabled={!canAct || offerShort}
            onClick={() => {
              setTopic('offer');
              void offerAt(offer);
            }}
          >
            <Icon name="handshake" size={16} /> {tr.deal.offer}
          </button>
          <button
            type="button"
            disabled={!canAct || askShort}
            onClick={() => {
              setTopic('offer');
              void offerAt(ask);
            }}
          >
            {tr.deal.acceptAsk}
          </button>
          <button
            type="button"
            className="link walk"
            onClick={() => {
              void act({ type: 'walkAway', plotId: plot.id });
              onClose();
            }}
          >
            {tr.deal.walkAway}
          </button>
        </div>
        {talking && (offerShort || askShort) && (
          <div className="deal-short" role="note" data-testid="deal-short">
            <p className="small">
              {tr.deal.shortOfCash(
                formatMoney(needs(offerShort ? offer : ask)),
                formatMoney(state.cash),
              )}
            </p>
            <p className="muted small">{tr.deal.shortOfCashHint}</p>
          </div>
        )}
        <div className="floor-box">
          {share === null ? (
            <button
              type="button"
              className="ghost"
              disabled={!canAct}
              onClick={() => {
                setTopic('floor');
                void send({ type: 'requestFloorForLand', plotId: plot.id });
              }}
            >
              <Icon name="floors" size={16} /> {tr.deal.askFloor}
            </button>
          ) : (
            <>
              <p className="small">{tr.deal.floorNote(formatPercentBp(share))}</p>
              <button
                type="button"
                className="ghost"
                disabled={!canAct}
                onClick={async () => {
                  const next = await send({ type: 'acceptFloorForLand', plotId: plot.id });
                  if (next !== null) setClosed({ kind: 'floor', shareBp: share });
                }}
              >
                <Icon name="floors" size={16} /> {tr.deal.acceptFloor(formatPercentBp(share))}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
