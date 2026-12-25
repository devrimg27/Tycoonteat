import { useGame } from '../game/GameContext';
import { useMarket, type Announcement } from '../game/marketFeed';
import { tickerItems } from '../game/ticker';
import { tr } from '../i18n/tr';

const GAP = '   •   ';

function Track({ announcements, items }: { announcements: Announcement[]; items: string[] }) {
  return (
    <>
      {announcements.map((a) => (
        <b key={a.id} className="ticker-announcement">
          {tr.ticker.announcement(a.text)}
          {GAP}
        </b>
      ))}
      {items.join(GAP)}
    </>
  );
}

/**
 * Bottom news ticker, the owner's announcements first. The track is duplicated so the scroll
 * loops seamlessly.
 */
export function NewsTicker() {
  const { state } = useGame();
  const { snapshot } = useMarket();
  // The market ticks every few seconds, so an announcement goes soon after it ends.
  const announcements = (snapshot?.announcements ?? []).filter(
    (a) => a.endsAtMs > (snapshot?.atMs ?? 0),
  );
  const items = tickerItems(state, snapshot?.news ?? []);
  return (
    <footer className="ticker" aria-label={tr.ticker.label}>
      <span className="ticker-label">{tr.ticker.label}</span>
      <div className="ticker-window">
        <div className="ticker-track" data-testid="ticker">
          <span>
            <Track announcements={announcements} items={items} />
          </span>
          <span aria-hidden="true">
            <Track announcements={announcements} items={items} />
          </span>
        </div>
      </div>
    </footer>
  );
}
