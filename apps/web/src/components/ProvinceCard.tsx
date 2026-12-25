/**
 * A province on the map: its facts, and for a closed province the two ways to open it: in-game
 * money (priced on the company's profit, with a reputation level) or the store.
 */
import { PRODUCTS, formatTL, provinceProductId } from '@tycoon/economy';
import { findProvince, provinceQuote } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatCount, formatPercentBp } from '../game/format';
import { provinceStatus } from '../game/geo';
import { formatMoney } from '../game/money';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';

export function ProvinceCard({
  provinceId,
  onOpenDistricts,
}: {
  provinceId: string;
  onOpenDistricts: () => void;
}) {
  const { state, act, slot } = useGame();
  const province = findProvince(provinceId);
  if (province === null) return null;
  const status = provinceStatus(state, province.id);
  const quote = provinceQuote(state, province.id);
  const product = PRODUCTS.find((p) => p.id === provinceProductId(province.size));
  const challenge = state.challenge !== null;
  return (
    <article className={`card province-card ${status}`} data-testid="province-card">
      <header className="card-title">
        <h2>
          <Icon name="plots" size={18} /> {province.name}
        </h2>
        <span className={`tag ${status === 'locked' ? 'tag-yellow' : 'tag-green'}`}>
          {status === 'start'
            ? tr.geo.start
            : status === 'open'
              ? tr.geo.open
              : tr.geo.sizes[province.size]}
        </span>
      </header>
      <dl className="rows">
        <div>
          <dt>{province.region === null ? tr.world.population : tr.geo.population}</dt>
          <dd>{formatCount(province.population)}</dd>
        </div>
        <div>
          <dt>{province.region === null ? tr.world.towns : tr.geo.districts}</dt>
          <dd>{province.districtIds.length}</dd>
        </div>
        {province.villages > 0 && (
          <div>
            <dt>{tr.geo.villages}</dt>
            <dd>{formatCount(province.villages)}</dd>
          </div>
        )}
        <div>
          <dt>{tr.geo.rail}</dt>
          <dd>{province.rail ? tr.geo.yes : tr.geo.no}</dd>
        </div>
        {province.region !== null && (
          <div>
            <dt>{tr.geo.region}</dt>
            <dd>{tr.geo.regions[province.region]}</dd>
          </div>
        )}
      </dl>
      {status === 'locked' ? (
        <>
          <div className="province-actions">
            <button
              type="button"
              className="primary"
              disabled={challenge || !quote.reputationOk || !quote.cashOk}
              onClick={() => act({ type: 'unlockProvince', provinceId: province.id })}
              data-testid="unlock-province"
            >
              {tr.geo.openWithCash(formatMoney(quote.price))}
            </button>
            {product !== undefined && slot !== 'challenge' && (
              <a className="button" href={`#/magaza/il/${province.id}`} data-testid="buy-province">
                <span className="gold-coin" aria-hidden="true" />
                {tr.geo.buyInStore(formatTL(product.priceKurus))}
              </a>
            )}
          </div>
          {!quote.reputationOk && (
            <p className="notice warning small" role="note">
              {tr.geo.needReputation(formatPercentBp(quote.minReputationBp))}
            </p>
          )}
          <p className="muted small">
            {tr.geo.reputationNote(formatPercentBp(quote.minReputationBp))} {tr.geo.priceNote}
          </p>
        </>
      ) : (
        <button type="button" className="primary" onClick={onOpenDistricts}>
          {tr.geo.goToProvince}
        </button>
      )}
    </article>
  );
}
