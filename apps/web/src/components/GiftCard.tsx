import type { InboxMessage } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatMoneyFull } from '../game/money';
import { tr } from '../i18n/tr';
import { useBackLayer } from '../native/back';
import { Icon } from './Icon';

function Card({ message, onClose }: { message: InboxMessage; onClose: () => void }) {
  useBackLayer(true, onClose);
  const gold = Number(message.detail ?? 0);
  return (
    <div className="milestone-backdrop">
      <div
        className="away-card gift-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gift-title"
        data-testid="gift-card"
      >
        <header>
          <Icon name="star" size={20} />
          <h2 id="gift-title">{message.refId ?? tr.gift.support}</h2>
        </header>
        <div className="gift-lines">
          {gold > 0 && <strong>{tr.gift.gold(gold)}</strong>}
          {message.amount !== null && <strong>{formatMoneyFull(message.amount)}</strong>}
        </div>
        <p className="muted">{tr.gift.added}</p>
        <button type="button" className="primary" onClick={onClose}>
          {tr.gift.close}
        </button>
      </div>
    </div>
  );
}

/** A gift or help from the game's owner that has just arrived: shown until the player takes note. */
export function GiftCard() {
  const { state, act } = useGame();
  const message = state.inbox.find((m) => !m.read && (m.kind === 'gift' || m.kind === 'support'));
  if (message === undefined) return null;
  return (
    <Card
      key={message.id}
      message={message}
      onClose={() => void act({ type: 'markRead', messageId: message.id })}
    />
  );
}
