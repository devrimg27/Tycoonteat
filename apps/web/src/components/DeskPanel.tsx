/**
 * Projeler → İş masası: private clients' orders at a fixed price with a due date, and the private
 * jobs being built. Accepting pays the cost now; the client pays on delivery.
 */
import { DESK } from '@tycoon/economy';
import { deskView, ownMaterialSavingBp, type OrderView } from '../game/desk';
import { useGame } from '../game/GameContext';
import { formatChangeBp } from '../game/exchange';
import { formatArea, formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { RunningContracts } from './RunningContracts';
import { districtName } from './TendersView';
import { formatMoney } from '../game/money';

function OrderCard({ order, full }: { order: OrderView; full: boolean }) {
  const { act } = useGame();
  const text = tr.desk;
  return (
    <article className="card order-card" data-testid={order.id}>
      <div className="card-title">
        <h3>{tr.tenders.work(tr.tenders.kinds[order.kind], districtName(order.districtId))}</h3>
        <span className="tag tag-yellow">{tr.stateWork.answer(order.daysLeft)}</span>
      </div>
      <p className="muted small">
        {text.client(order.client)} · {formatArea(order.m2)}
      </p>
      <dl className="mini-stats">
        <div>
          <dt>{tr.stateWork.duration}</dt>
          <dd>{text.days(order.durationDays)}</dd>
        </div>
        <div>
          <dt>{tr.stateWork.cost}</dt>
          <dd>{formatMoney(order.cost)}</dd>
        </div>
        <div>
          <dt>{text.price}</dt>
          <dd>{formatMoney(order.price)}</dd>
        </div>
        <div>
          <dt>{tr.stateWork.profit}</dt>
          <dd className="good">{formatChangeBp(order.profitBp)}</dd>
        </div>
        <div>
          <dt>{text.bonus}</dt>
          <dd className="good">+{formatMoney(order.bonus)}</dd>
        </div>
      </dl>
      {!order.affordable && <p className="small bad">{tr.stateWork.noCash}</p>}
      <div className="button-row">
        <button
          type="button"
          className="primary"
          disabled={full || !order.affordable}
          onClick={() => void act({ type: 'acceptOrder', orderId: order.id })}
          data-testid="order-accept"
        >
          {tr.stateWork.accept}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => void act({ type: 'declineOrder', orderId: order.id })}
          data-testid="order-decline"
        >
          {tr.stateWork.decline}
        </button>
      </div>
    </article>
  );
}

export function DeskPanel() {
  const { state } = useGame();
  const view = deskView(state);
  const saving = ownMaterialSavingBp(state);
  const text = tr.desk;
  return (
    <div className="desk" data-testid="desk">
      <p className="small">{text.intro}</p>
      <p className="muted small">
        {text.rules(
          formatPercentBp(DESK.bonusBp),
          formatPercentBp(DESK.lateBpPerDay),
          formatPercentBp(DESK.lateCapBp),
        )}
      </p>
      {saving > 0 && (
        <p className="small good" data-testid="own-material">
          <Icon name="building" size={13} /> {text.ownMaterial(formatPercentBp(saving))}
        </p>
      )}
      <h2>{text.offers}</h2>
      {view.full && <p className="small bad">{text.full(DESK.maxRunning)}</p>}
      {view.offers.length === 0 ? (
        <p className="muted small" data-testid="no-orders">
          {text.noOffers}
        </p>
      ) : (
        <div className="card-grid two">
          {view.offers.map((o) => (
            <OrderCard key={o.id} order={o} full={view.full} />
          ))}
        </div>
      )}
      <p className="muted small">{text.moreWithReputation}</p>
      <RunningContracts
        contracts={view.running}
        title={text.running(view.running.length, DESK.maxRunning)}
        empty={text.noRunning}
      />
    </div>
  );
}
