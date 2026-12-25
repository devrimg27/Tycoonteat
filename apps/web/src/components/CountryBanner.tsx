/** Shown while a country abroad is on screen: where the player is, and the way back home. */
import { HOME_COUNTRY } from '@tycoon/economy';
import { useGame } from '../game/GameContext';
import { countryName } from '../game/countries';
import { tr } from '../i18n/tr';
import { SCREEN_META, type ScreenId } from '../screens/routes';
import { Flag } from './Flag';

export function CountryBanner({ screen }: { screen: ScreenId }) {
  const { state, switchSlot } = useGame();
  if (state.country === HOME_COUNTRY) return null;
  return (
    <div className="notice country-banner" role="status" data-testid="country-banner">
      <span className="country-banner-name">
        <Flag country={state.country} /> <strong>{countryName(state.country)}</strong>
        <span className="small">{tr.world.ownCash}</span>
      </span>
      <span className="country-banner-actions">
        {screen !== 'world' && (
          <a className="button ghost" href={SCREEN_META.world.hash}>
            {tr.world.title}
          </a>
        )}
        <button type="button" className="ghost" onClick={() => void switchSlot('main')}>
          {tr.world.backHome}
        </button>
      </span>
    </div>
  );
}
