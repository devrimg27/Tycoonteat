/** Shown while the weekly challenge is on screen: time left and the way back to the main game. */
import { formatMinutesLeft } from '../game/boards';
import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';

export function ChallengeBanner() {
  const { state, slot, switchSlot } = useGame();
  if (slot !== 'challenge' || state.challenge === null) return null;
  // The game clock is real time in a challenge: what is left of it is real time too.
  const left = state.challenge.endsAtMs - state.nowMs;
  return (
    <div className="notice challenge-banner" role="status" data-testid="challenge-banner">
      <span>
        <strong>{tr.challenge.banner(state.challenge.week)}</strong> ·{' '}
        {left > 0 ? tr.challenge.timeLeft(formatMinutesLeft(left)) : tr.challenge.ended}
      </span>
      <button type="button" className="ghost" onClick={() => void switchSlot('main')}>
        {tr.challenge.backToMain}
      </button>
    </div>
  );
}
