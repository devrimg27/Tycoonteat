import { useGame } from '../game/GameContext';
import { useMarket } from '../game/marketFeed';
import { tickerItems } from '../game/ticker';
import { tr } from '../i18n/tr';

/** Bottom news ticker. The track is duplicated so the scroll loops seamlessly. */
export function NewsTicker() {
  const { state } = useGame();
  const { snapshot } = useMarket();
  const track = tickerItems(state, snapshot?.news ?? []).join('   •   ');
  return (
    <footer className="ticker" aria-label={tr.ticker.label}>
      <span className="ticker-label">{tr.ticker.label}</span>
      <div className="ticker-window">
        <div className="ticker-track" data-testid="ticker">
          <span>{track}</span>
          <span aria-hidden="true">{track}</span>
        </div>
      </div>
    </footer>
  );
}
