/**
 * Piyasa → İhaleler: the state's trust in the company and its direct offer. A trusted company is
 * offered big, long public work at a fixed profit; it accepts (paying the cost now) or declines.
 */
import { useGame } from '../game/GameContext';
import { formatArea, formatPercentBp } from '../game/format';
import { formatChangeBp } from '../game/exchange';
import { stateWorkView, yearsAndDays } from '../game/stateWork';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { districtName } from './TendersView';
import { formatMoney } from '../game/money';

export function durationText(days: number): string {
  const d = yearsAndDays(days);
  return tr.stateWork.years(d.years, d.days);
}

export function StateWorkCard() {
  const { state, act } = useGame();
  const view = stateWorkView(state);
  const text = tr.stateWork;
  const offer = view.offer;
  return (
    <article className="card state-work" data-testid="state-work">
      <div className="card-title">
        <h2>
          <Icon name="handshake" size={18} /> {text.title}
        </h2>
        <span className={`tag ${view.level > 0 ? 'tag-green' : 'tag-yellow'}`} data-testid="trust">
          {text.score(view.trust)}
        </span>
      </div>
      <div className="meter trust-meter">
        <div style={{ width: `${view.trust}%` }} />
      </div>
      <p className="small" data-testid="trust-level">
        {view.banned ? text.banned : text.levels[view.level]}
      </p>
      <p className="muted small">
        {text.record(formatPercentBp(state.reputationBp), view.onTime, view.late)} ·{' '}
        <span className={view.offences > 0 ? 'bad' : 'good'}>
          {view.offences > 0 ? text.offences(view.offences) : text.clean}
        </span>
      </p>
      {offer === null ? (
        <p className="muted small">{text.hint}</p>
      ) : (
        <div className="state-offer" data-testid="state-offer">
          <div className="card-title">
            <strong>{text.offerTitle}</strong>
            <span className="tag tag-yellow">{text.answer(offer.daysLeft)}</span>
          </div>
          <p>
            {text.offerWork(
              tr.tenders.work(tr.tenders.kinds[offer.kind], districtName(offer.districtId)),
              formatArea(offer.m2),
            )}
          </p>
          <dl className="mini-stats">
            <div>
              <dt>{text.duration}</dt>
              <dd>{durationText(offer.durationDays)}</dd>
            </div>
            <div>
              <dt>{text.cost}</dt>
              <dd>{formatMoney(offer.cost)}</dd>
            </div>
            <div>
              <dt>{text.price}</dt>
              <dd data-testid="state-offer-price">{formatMoney(offer.price)}</dd>
            </div>
            <div>
              <dt>{text.profit}</dt>
              <dd className="good">{formatChangeBp(offer.profitBp)}</dd>
            </div>
          </dl>
          <p className="muted small">{text.lateNote}</p>
          {!offer.affordable && <p className="small bad">{text.noCash}</p>}
          <div className="button-row">
            <button
              type="button"
              className="primary"
              disabled={!offer.affordable}
              onClick={() => void act({ type: 'acceptStateOffer' })}
              data-testid="state-accept"
            >
              {text.accept}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => void act({ type: 'declineStateOffer' })}
              data-testid="state-decline"
            >
              {text.decline}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
