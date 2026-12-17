import { markRead, type GameState } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { messageText } from '../game/messages';
import { tr } from '../i18n/tr';

function markAllRead(state: GameState): GameState {
  return { ...state, inbox: state.inbox.map((m) => (m.read ? m : { ...m, read: true })) };
}

/** Docked side panel with every notification, newest first. Never covers the screen. */
export function InboxPanel({ onClose }: { onClose: () => void }) {
  const { state, act } = useGame();
  const messages = [...state.inbox].reverse();
  return (
    <aside className="inbox" aria-label={tr.inbox.title}>
      <div className="inbox-head">
        <h2>{tr.inbox.title}</h2>
        <button type="button" className="link" onClick={() => act(markAllRead)}>
          {tr.inbox.markAllRead}
        </button>
        <button type="button" className="icon-button" onClick={onClose} aria-label={tr.inbox.close}>
          ×
        </button>
      </div>
      {messages.length === 0 ? (
        <p className="muted">{tr.inbox.empty}</p>
      ) : (
        <ul className="inbox-list">
          {messages.map((m) => (
            <li key={m.id} className={m.read ? 'read' : 'unread'}>
              <button type="button" onClick={() => act((s) => markRead(s, m.id))}>
                <span className="inbox-day">
                  {tr.inbox.day(Math.floor(m.atMs / state.msPerGameDay) + 1)}
                </span>
                <span className="inbox-text">{messageText(state, m)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
