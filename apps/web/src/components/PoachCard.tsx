/**
 * A rival's offer to one of the company's managers: match the salary to keep the manager (the
 * rival's grudge grows), or let the manager go now. With no answer the manager leaves when the
 * offer runs out.
 */
import { useGame } from '../game/GameContext';
import { poachView, raisePercent } from '../game/rivalry';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

export function PoachCard() {
  const { state, act } = useGame();
  const view = poachView(state);
  if (view === null) return null;
  const text = tr.poach;
  return (
    <article className="card poach-card" data-testid="poach-card" role="alert">
      <div className="card-title">
        <h2>
          <Icon name="people" size={18} /> {text.title}
        </h2>
        <span className="tag tag-red">{text.deadline(view.daysLeft)}</span>
      </div>
      <p>
        {text.body(
          view.rivalName,
          view.managerName,
          formatMoney(view.salary),
          raisePercent(view.raiseBp),
        )}
      </p>
      <p className="muted small">{text.matchHint}</p>
      <div className="button-row">
        <button
          type="button"
          className="primary"
          onClick={() => void act({ type: 'matchPoach' })}
          data-testid="poach-match"
        >
          {text.match}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => void act({ type: 'declinePoach' })}
          data-testid="poach-decline"
        >
          {text.decline}
        </button>
      </div>
    </article>
  );
}
