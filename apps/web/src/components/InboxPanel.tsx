import { type InboxKind } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { messageText } from '../game/messages';
import { tr } from '../i18n/tr';
import { Icon, type IconName } from './Icon';

export const KIND_ICON: Record<InboxKind, IconName> = {
  welcome: 'city',
  plot_bought: 'key',
  survey_done: 'soil',
  construction_started: 'crane',
  site_event: 'alert',
  construction_done: 'floors',
  defects_found: 'wrench',
  complaint: 'alert',
  unit_sold: 'cash',
  rent_collected: 'cash',
  reputation: 'rich',
  office_closed: 'company',
  loan_taken: 'cash',
  loan_repaid: 'cash',
  loan_late: 'alert',
  manager_report: 'people',
  manager_level: 'rich',
  rival_bought: 'plots',
  contract_won: 'handshake',
  contract_done: 'building',
  contract_late: 'alert',
  order_delayed: 'alert',
  card_earned: 'star',
  set_done: 'star',
  achievement: 'rich',
  state_offer: 'handshake',
  dividend: 'worth',
  tier_opened: 'rich',
  facility_started: 'crane',
  facility_opened: 'building',
  purchase: 'store',
  task_done: 'tasks',
  season_tier: 'star',
  season_pass: 'star',
  research_done: 'research',
  holding_founded: 'rich',
  boost_ended: 'boost',
  ad_reward: 'cash',
  province_opened: 'plots',
  country_opened: 'world',
  money_sent: 'cash',
  money_received: 'cash',
  protest_started: 'alert',
  protest_settled: 'handshake',
  protest_court: 'title',
  protest_cheated: 'alert',
  court_verdict: 'title',
  inspection_clean: 'title',
  cheat_caught: 'alert',
  facility_unsealed: 'building',
  ban_appeal: 'title',
  ban_compensation: 'heart',
  improvement_started: 'crane',
  improvement_done: 'city',
  district_level: 'people',
  crisis: 'alert',
  quake: 'alert',
  insurance_paid: 'heart',
  auction_open: 'plots',
  auction_won: 'key',
  auction_lost: 'plots',
  rival_bankrupt: 'alert',
  rival_refounded: 'company',
  poach_offer: 'people',
  manager_kept: 'handshake',
  manager_poached: 'people',
  waste_opened: 'recycle',
  waste_built: 'recycle',
  waste_ended: 'title',
  waste_fine: 'alert',
  waste_complaint: 'people',
  gift: 'star',
  support: 'heart',
  renamed: 'company',
};

/** Docked side panel with every notification, newest first. Never covers the screen. */
export function InboxPanel({ onClose }: { onClose: () => void }) {
  const { state, act } = useGame();
  const messages = [...state.inbox].reverse();
  return (
    <aside className="inbox" aria-label={tr.inbox.title}>
      <div className="inbox-head">
        <h2>{tr.inbox.title}</h2>
        <button type="button" className="link" onClick={() => act({ type: 'markAllRead' })}>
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
              <button type="button" onClick={() => act({ type: 'markRead', messageId: m.id })}>
                <span className="inbox-icon">
                  <Icon name={KIND_ICON[m.kind]} size={15} />
                </span>
                <span className="inbox-body">
                  <span className="inbox-day">
                    {tr.inbox.day(Math.floor(m.atMs / state.msPerGameDay) + 1)}
                  </span>
                  <span className="inbox-text">{messageText(state, m)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
