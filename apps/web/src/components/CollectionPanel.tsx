/**
 * Görevler → Koleksiyon: the bonuses of the claimed sets, the landmark cards of every region and
 * the luxury goods for sale. Claiming and buying go to the server as intents.
 */
import { formatTL } from '@tycoon/economy';
import type { LuxuryId } from '@tycoon/economy';
import { useState, type ReactNode } from 'react';
import {
  bonusView,
  landmarkName,
  landmarkSets,
  luxurySets,
  setName,
  type SetView,
} from '../game/collections';
import { formatPercentBp } from '../game/format';
import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';
import { LandmarkArt, LuxuryArt } from './CollectionArt';
import { Icon } from './Icon';

function BonusCard() {
  const { state } = useGame();
  const bonus = bonusView(state);
  return (
    <article className="card collection-bonus" data-testid="collection-bonus">
      <div className="card-title">
        <h2>
          <Icon name="star" size={18} /> {tr.collections.bonus}
        </h2>
        <span className="tag tag-green" data-testid="collection-total">
          {tr.collections.total(formatPercentBp(bonus.total), formatPercentBp(bonus.max))}
        </span>
      </div>
      <dl className="mini-stats">
        {bonus.effects.map(({ effect, bp }) => (
          <div key={effect}>
            <dt>{tr.collections.effects[effect]}</dt>
            <dd className={bp > 0 ? 'good' : undefined}>
              {bp === 0
                ? formatPercentBp(0)
                : `${effect === 'cost' ? '−' : '+'}${formatPercentBp(bp)}`}
            </dd>
          </div>
        ))}
      </dl>
      <p className="muted small">{tr.collections.intro}</p>
    </article>
  );
}

function SetCard({ view, note, children }: { view: SetView; note: string; children: ReactNode }) {
  const { act } = useGame();
  const { set, have, need, reward, ready, claimed } = view;
  return (
    <article className={`card set-card${claimed ? ' claimed' : ''}`} data-testid={`set-${set}`}>
      <div className="card-title">
        <h3>{setName(set)}</h3>
        <span className={`tag ${have === need ? 'tag-green' : ''}`}>
          {have}/{need}
        </span>
      </div>
      {children}
      <div className="set-foot">
        <span className="small muted">
          {note}
          <br />
          {tr.collections.reward(
            reward.bonusBp === 0
              ? null
              : `${tr.collections.effects[view.effect]} ${view.effect === 'cost' ? '−' : '+'}${formatPercentBp(reward.bonusBp)}`,
            reward.gold,
          )}
        </span>
        {claimed ? (
          <span className="tag tag-green">{tr.seasons.claimed}</span>
        ) : (
          <button
            type="button"
            className={ready ? 'primary' : ''}
            disabled={!ready}
            onClick={() => act({ type: 'claimSet', id: set })}
            data-testid={`claim-set-${set}`}
          >
            {tr.seasons.claim}
          </button>
        )}
      </div>
    </article>
  );
}

export function CollectionPanel() {
  const { state, act } = useGame();
  const [asked, setAsked] = useState<LuxuryId | null>(null);
  return (
    <div className="collection">
      <BonusCard />
      <h2>{tr.collections.landmarksTitle}</h2>
      <p className="muted small">{tr.collections.landmarksNote}</p>
      <div className="set-grid">
        {landmarkSets(state).map((view) => (
          <SetCard
            key={view.set}
            view={view}
            note={tr.collections.builds(view.builds, view.nextAt)}
          >
            <ul className="collection-cards">
              {view.cards.map((c) => (
                <li
                  key={c.id}
                  className={c.earned ? 'earned' : 'locked'}
                  data-testid={`card-${c.id}`}
                >
                  <LandmarkArt id={c.id} />
                  <span className="collection-name">{landmarkName(c.id)}</span>
                  {!c.earned && <span className="collection-at">{tr.collections.at(c.at)}</span>}
                </li>
              ))}
            </ul>
          </SetCard>
        ))}
      </div>
      <h2>{tr.collections.luxuryTitle}</h2>
      <p className="muted small">{tr.collections.luxuryNote}</p>
      <div className="set-grid">
        {luxurySets(state).map((view) => (
          <SetCard key={view.set} view={view} note={tr.collections.owned(view.have, view.need)}>
            <ul className="collection-goods">
              {view.goods.map((g) => (
                <li key={g.id} className={g.owned ? 'earned' : ''} data-testid={`luxury-${g.id}`}>
                  <LuxuryArt id={g.id} />
                  <span className="collection-name">{tr.collections.luxuries[g.id]}</span>
                  {g.owned ? (
                    <span className="tag tag-green">{tr.collections.yours}</span>
                  ) : (
                    <button
                      type="button"
                      className={asked === g.id ? 'primary' : ''}
                      disabled={!g.affordable}
                      onClick={() => {
                        if (asked !== g.id) return setAsked(g.id);
                        setAsked(null);
                        void act({ type: 'buyLuxury', id: g.id });
                      }}
                      data-testid={`buy-${g.id}`}
                    >
                      {asked === g.id ? tr.collections.confirm : formatTL(g.price)}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </SetCard>
        ))}
      </div>
    </div>
  );
}
