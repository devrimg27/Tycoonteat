/**
 * District development (Arsalar, one district selected): level and points, population now and
 * where it heads, luxury demand and the price effect, and the neighbourhood projects to pay for.
 */
import { DEVELOPMENT, MAX_DEVELOPMENT_LEVEL, developmentPriceBp } from '@tycoon/economy';
import { districtDevelopment } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { formatCount } from '../game/format';
import { dayNumber } from '../game/projects';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

/** Share (0–100) of the way from the current level's points to the next level's. */
export function levelProgress(points: number, level: number, next: number | null): number {
  if (next === null) return 100;
  const from = level === 0 ? 0 : (DEVELOPMENT.levelFromPoints[level - 1] ?? 0);
  return Math.max(0, Math.min(100, Math.floor(((points - from) * 100) / (next - from))));
}

export function DevelopmentCard({ districtId }: { districtId: string }) {
  const { state, act } = useGame();
  const district = state.districts[districtId];
  if (district === undefined) return null;
  const dev = districtDevelopment(state, districtId);
  const normal = (developmentPriceBp('2+1', dev.level) - 10_000) / 100;
  const luxury = (developmentPriceBp('luxury', dev.level) - 10_000) / 100;
  return (
    <article
      className="card development-card"
      style={{ '--accent': districtColor(districtId) } as React.CSSProperties}
      data-testid="development"
    >
      <header className="development-head">
        <h2>
          <Icon name="city" size={16} />
          {tr.development.title} · {district.name}
        </h2>
        <div className="development-level">
          <span className="level-pips" aria-hidden="true">
            {Array.from({ length: MAX_DEVELOPMENT_LEVEL }, (_, i) => (
              <span key={i} className={i < dev.level ? 'on' : ''} />
            ))}
          </span>
          <strong data-testid="dev-level">{tr.development.level(dev.level)}</strong>
          <span className="small muted">{tr.development.points(dev.points, dev.nextPoints)}</span>
        </div>
      </header>
      <div
        className="progress"
        role="progressbar"
        aria-label={tr.development.title}
        aria-valuenow={levelProgress(dev.points, dev.level, dev.nextPoints)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div style={{ width: `${levelProgress(dev.points, dev.level, dev.nextPoints)}%` }} />
      </div>
      <dl className="development-stats">
        <div>
          <dt>{tr.development.population}</dt>
          <dd data-testid="dev-population">
            {formatCount(dev.population)}
            {dev.longRunPopulation !== dev.population && (
              <span className="small muted">
                {' '}
                · {tr.development.longRun(formatCount(dev.longRunPopulation))}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>{tr.development.luxury}</dt>
          <dd>{tr.development.luxuryPerMonth(dev.market.luxury.monthlyDemand)}</dd>
        </div>
        <div>
          <dt>{tr.development.priceBonus}</dt>
          <dd>{tr.development.bonus(normal, luxury)}</dd>
        </div>
      </dl>
      <p className="small muted development-intro">{tr.development.intro}</p>
      <h3>{tr.development.projects}</h3>
      <ul className="improvements">
        {dev.improvements.map((item) => (
          <li key={item.kind} className={item.status} data-testid={`improvement-${item.kind}`}>
            <strong>{tr.development.kinds[item.kind]}</strong>
            <span className="small muted">{tr.development.meta(item.points, item.buildDays)}</span>
            {item.status === 'none' ? (
              <button
                type="button"
                className="primary"
                disabled={state.cash < item.cost}
                data-testid={`improve-${item.kind}`}
                onClick={() => act({ type: 'startImprovement', districtId, kind: item.kind })}
              >
                {tr.development.build(formatMoney(item.cost))}
              </button>
            ) : item.status === 'building' ? (
              <span className="tag tag-yellow">
                {tr.development.building(dayNumber(state, item.doneAtMs ?? state.nowMs))}
              </span>
            ) : (
              <span className="tag tag-green">{tr.development.done}</span>
            )}
          </li>
        ))}
      </ul>
    </article>
  );
}
