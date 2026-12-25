/**
 * Görevler → Başarımlar: every achievement with its bronze, silver and gold tier, its reward, and
 * the title its silver tier gives, worn from here.
 */
import { useGame } from '../game/GameContext';
import { achievementFigure, achievementViews, type AchievementView } from '../game/collections';
import { tr } from '../i18n/tr';

const TIERS = ['bronze', 'silver', 'gold'] as const;

function Medals({ claimed }: { claimed: number }) {
  return (
    <span className="ach-medals" aria-label={tr.achievements.medals(claimed)} role="img">
      {TIERS.map((t, i) => (
        <span key={t} className={`ach-medal ach-medal-${t}${i < claimed ? '' : ' empty'}`} />
      ))}
    </span>
  );
}

function AchievementCard({ view }: { view: AchievementView }) {
  const { state, act } = useGame();
  const { id, next, title } = view;
  const text = tr.achievements.items[id];
  const worn = state.cosmetics.title === title;
  return (
    <li className={`card achievement${view.ready ? ' ready' : ''}`} data-testid={`ach-${id}`}>
      <div className="card-title">
        <h3>{text.name}</h3>
        <Medals claimed={view.claimed} />
      </div>
      <p className="small muted">{text.text}</p>
      <div className="ach-progress">
        <div
          className="task-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={view.pct}
          aria-label={text.name}
        >
          <span style={{ width: `${view.pct}%` }} />
        </div>
        <span className="small">
          {achievementFigure(id, view.value)}
          {next !== null && ` / ${achievementFigure(id, next.target)}`}
        </span>
      </div>
      <div className="set-foot">
        <span className="small muted">
          {next === null
            ? tr.achievements.complete
            : tr.achievements.reward(tr.achievements.tiers[next.tier - 1] as string, next.gold)}
          <br />
          <span className={`look-title-chip${view.titleOwned ? '' : ' locked'}`}>
            {tr.seasons.cosmetics[title]}
          </span>
        </span>
        <span className="ach-actions">
          {view.titleOwned && (
            <button
              type="button"
              onClick={() => act({ type: 'wearCosmetic', kind: 'title', id: worn ? null : title })}
              data-testid={`title-${id}`}
            >
              {worn ? tr.seasons.takeOff : tr.seasons.wear}
            </button>
          )}
          {next !== null && (
            <button
              type="button"
              className={view.ready ? 'primary' : ''}
              disabled={!view.ready}
              onClick={() => act({ type: 'claimAchievement', id })}
              data-testid={`claim-ach-${id}`}
            >
              {tr.seasons.claim}
            </button>
          )}
        </span>
      </div>
    </li>
  );
}

export function AchievementsPanel() {
  const { state } = useGame();
  return (
    <>
      <p className="muted small">{tr.achievements.intro}</p>
      <ul className="achievements">
        {achievementViews(state).map((view) => (
          <AchievementCard key={view.id} view={view} />
        ))}
      </ul>
    </>
  );
}
