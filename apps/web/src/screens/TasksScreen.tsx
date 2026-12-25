/**
 * Görevler: today's, this week's and this weekend's tasks, the season track with its free and
 * Sezon Kartı rewards, and the looks (frames, titles) a company owns, wears or buys for gold.
 * The Koleksiyon and Başarımlar tabs show the collection sets and the achievements.
 * Every figure comes from the game state; claiming and buying go to the server as intents.
 */
import {
  COSMETIC_IDS,
  SEASON,
  adCashReward,
  cosmeticGoldPrice,
  cosmeticKind,
  type CosmeticId,
  type CosmeticKind,
} from '@tycoon/economy';
import { netWorth, type GameState, isSideGame } from '@tycoon/game-core';
import { useEffect, useMemo, useState } from 'react';
import { AchievementsPanel } from '../components/AchievementsPanel';
import { CollectionPanel } from '../components/CollectionPanel';
import { Icon } from '../components/Icon';
import { claimableAchievements, claimableSets, lookSource } from '../game/collections';
import { useGame } from '../game/GameContext';
import { formatCount } from '../game/format';
import {
  eventView,
  formatLeft,
  renewLeftMs,
  rewardText,
  seasonLeftMs,
  taskName,
  taskReward,
  claimableTasks,
  taskRows,
  tierProgress,
  trackTiers,
  type TaskRow,
} from '../game/seasons';
import { tr } from '../i18n/tr';

function TaskItem({ row, cash }: { row: TaskRow; cash: bigint }) {
  const { act } = useGame();
  const { task, progress, done, period, index } = row;
  const pct = Math.round((progress / task.target) * 100);
  return (
    <li
      className={`task${done ? ' done' : ''}${task.claimed ? ' claimed' : ''}`}
      data-testid={`task-${period}-${index}`}
    >
      <div className="task-main">
        <strong>{taskName(task.stat, task.target)}</strong>
        <span className="muted small">
          {tr.seasons.taskReward(taskReward(period, cash), task.xp)}
        </span>
        <div
          className="task-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={task.target}
          aria-valuenow={progress}
          aria-label={taskName(task.stat, task.target)}
        >
          <span style={{ width: `${pct}%` }} />
        </div>
      </div>
      <span className="task-count">
        {formatCount(progress)}/{formatCount(task.target)}
      </span>
      {task.claimed ? (
        <span className="tag tag-green">{tr.seasons.claimed}</span>
      ) : (
        <button
          type="button"
          className={done ? 'primary' : ''}
          disabled={!done}
          onClick={() => act({ type: 'claimTask', period, index })}
          data-testid={`claim-${period}-${index}`}
        >
          {tr.seasons.claim}
        </button>
      )}
    </li>
  );
}

function TaskList({
  title,
  rows,
  renew,
  cash,
}: {
  title: string;
  rows: TaskRow[];
  renew: string | null;
  cash: bigint;
}) {
  return (
    <article className="card tasks-card">
      <div className="card-title">
        <h2>
          <Icon name="tasks" size={18} /> {title}
        </h2>
        {renew !== null && <span className="muted small">{tr.seasons.renews(renew)}</span>}
      </div>
      {rows.length === 0 ? (
        <p className="muted small">{tr.seasons.noTasks}</p>
      ) : (
        <ul className="task-list">
          {rows.map((row) => (
            <TaskItem key={`${row.period}-${row.index}`} row={row} cash={cash} />
          ))}
        </ul>
      )}
    </article>
  );
}

function EventCard({ state, cash }: { state: GameState; cash: bigint }) {
  const event = eventView(state);
  const info = tr.seasons.events[event.kind];
  const rows = taskRows(state).filter((r) => r.period === 'event');
  return (
    <article
      className={`card event-card event-${event.kind}${event.live ? ' live' : ''}`}
      data-testid="event-card"
    >
      <div className="card-title">
        <h2>
          <Icon name="star" size={18} /> {info.name}
        </h2>
        <span className={`tag ${event.live ? 'tag-green' : ''}`} data-testid="event-status">
          {event.live
            ? `${tr.seasons.eventLive} · ${tr.seasons.eventEnds(formatLeft(event.leftMs))}`
            : tr.seasons.eventSoon(formatLeft(event.leftMs))}
        </span>
      </div>
      <p className="small">{info.text}</p>
      {rows.length > 0 && (
        <ul className="task-list">
          {rows.map((row) => (
            <TaskItem key={row.index} row={row} cash={cash} />
          ))}
        </ul>
      )}
    </article>
  );
}

function SeasonTrack({ state }: { state: GameState }) {
  const { season } = state;
  const progress = tierProgress(season.xp);
  const tiers = trackTiers(state);
  return (
    <article className="card season-card" data-testid="season-track">
      <div className="card-title">
        <h2>
          <Icon name="rich" size={18} /> {tr.seasons.track}
        </h2>
        {season.pass ? (
          <span className="tag tag-green" data-testid="pass-owned">
            {tr.seasons.passOwned}
          </span>
        ) : (
          <a className="button primary" href="#/magaza" data-testid="pass-buy">
            {tr.seasons.passBuy}
          </a>
        )}
      </div>
      <div className="season-progress">
        <strong data-testid="season-tier">{tr.seasons.tier(progress.tier, SEASON.tiers)}</strong>
        <div className="task-bar season-bar" aria-hidden="true">
          <span
            style={{
              width: `${progress.next === null ? 100 : Math.round((progress.inTier / progress.next) * 100)}%`,
            }}
          />
        </div>
        <span className="muted small">
          {progress.next === null
            ? tr.seasons.maxed
            : tr.seasons.xp(progress.inTier, progress.next)}
        </span>
      </div>
      <div className="track" role="list">
        <div className="track-labels" aria-hidden="true">
          <span>{tr.seasons.free}</span>
          <span>{tr.seasons.premium}</span>
        </div>
        {tiers.map((t) => {
          const reached = t.tier <= progress.tier;
          return (
            <div
              key={t.tier}
              role="listitem"
              className={`track-tier${reached ? ' reached' : ''}${t.tier === progress.tier + 1 ? ' next' : ''}`}
              data-testid={`tier-${t.tier}`}
            >
              <span className="track-no">{t.tier}</span>
              <span className={`track-reward free reward-${t.free.kind}`}>
                {rewardText(t.free)}
              </span>
              <span
                className={`track-reward premium reward-${t.premium.kind}${season.pass ? '' : ' locked'}`}
              >
                {rewardText(t.premium)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="muted small">{tr.seasons.trackNote}</p>
    </article>
  );
}

function LookList({ kind, state }: { kind: CosmeticKind; state: GameState }) {
  const { act } = useGame();
  const worn = state.cosmetics[kind];
  const ids = COSMETIC_IDS.filter((id) => cosmeticKind(id) === kind);
  return (
    <ul className="look-list">
      {ids.map((id: CosmeticId) => {
        const owned = state.cosmetics.owned.includes(id);
        const price = cosmeticGoldPrice(id);
        return (
          <li key={id} className={`look${owned ? ' owned' : ''}`} data-testid={`look-${id}`}>
            {kind === 'frame' ? (
              <span className={`look-swatch frame-${id}`} aria-hidden="true" />
            ) : (
              <span className="look-title-chip">{tr.seasons.cosmetics[id]}</span>
            )}
            {kind === 'frame' && <span className="small">{tr.seasons.cosmetics[id]}</span>}
            {owned ? (
              worn === id ? (
                <button
                  type="button"
                  onClick={() => act({ type: 'wearCosmetic', kind, id: null })}
                  data-testid={`takeoff-${id}`}
                >
                  {tr.seasons.takeOff}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => act({ type: 'wearCosmetic', kind, id })}
                  data-testid={`wear-${id}`}
                >
                  {tr.seasons.wear}
                </button>
              )
            ) : price === null ? (
              <span className="muted small">{lookSource(id)}</span>
            ) : (
              <button
                type="button"
                disabled={state.premium.gold < price}
                onClick={() => act({ type: 'buyCosmetic', id })}
                data-testid={`buy-look-${id}`}
              >
                <span className="gold-coin" aria-hidden="true" /> {tr.seasons.buyFor(price)}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Hash routes of the Görevler tabs. */
export const TASK_TABS = {
  tasks: '#/gorevler',
  collection: '#/gorevler/koleksiyon',
  achievements: '#/gorevler/basarimlar',
} as const;

export type TaskTab = keyof typeof TASK_TABS;

export function taskTab(hash: string): TaskTab {
  if (hash.startsWith(TASK_TABS.collection)) return 'collection';
  if (hash.startsWith(TASK_TABS.achievements)) return 'achievements';
  return 'tasks';
}

function Tabs({ tab, state }: { tab: TaskTab; state: GameState }) {
  const ready: Record<TaskTab, number> = {
    tasks: claimableTasks(state),
    collection: claimableSets(state),
    achievements: claimableAchievements(state),
  };
  return (
    <nav className="chips tabs" aria-label={tr.seasons.title}>
      {(['tasks', 'collection', 'achievements'] as const).map((id) => (
        <a
          key={id}
          href={TASK_TABS[id]}
          className={`chip${tab === id ? ' active' : ''}`}
          aria-current={tab === id ? 'page' : undefined}
        >
          {tr.seasons.tabs[id]}
          {ready[id] > 0 && (
            <span className="tab-count" aria-label={tr.seasons.claimable(ready[id])}>
              {ready[id]}
            </span>
          )}
        </a>
      ))}
    </nav>
  );
}

export function TasksScreen() {
  const { state } = useGame();
  const [tab, setTab] = useState(() => taskTab(window.location.hash));
  useEffect(() => {
    const onHash = () => setTab(taskTab(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const cash = useMemo(() => adCashReward(netWorth(state).total), [state]);
  const rows = taskRows(state);
  const renew = renewLeftMs(state);
  return (
    <section className="screen tasks-screen" aria-labelledby="tasks-title">
      <div className="screen-head">
        <h1 id="tasks-title">{tr.seasons.title}</h1>
        <p className="muted">
          {!isSideGame(state)
            ? `${tr.seasons.season(state.season.index + 1)} · ${tr.seasons.endsIn(formatLeft(seasonLeftMs(state)))}`
            : tr.seasons.subtitle}
        </p>
      </div>
      {!isSideGame(state) && <Tabs tab={tab} state={state} />}
      {isSideGame(state) ? (
        <p className="notice info" role="note" data-testid="tasks-challenge">
          {state.challenge !== null ? tr.seasons.challenge : tr.world.tasksClosed}
        </p>
      ) : tab === 'collection' ? (
        <CollectionPanel />
      ) : tab === 'achievements' ? (
        <AchievementsPanel />
      ) : (
        <>
          <div className="card-grid two">
            <TaskList
              title={tr.seasons.daily}
              rows={rows.filter((r) => r.period === 'daily')}
              renew={formatLeft(renew.daily)}
              cash={cash}
            />
            <TaskList
              title={tr.seasons.weekly}
              rows={rows.filter((r) => r.period === 'weekly')}
              renew={formatLeft(renew.weekly)}
              cash={cash}
            />
          </div>
          <EventCard state={state} cash={cash} />
          <SeasonTrack state={state} />
          <article className="card looks-card" data-testid="looks">
            <h2>{tr.seasons.looks}</h2>
            <p className="muted small">{tr.seasons.looksNote}</p>
            <h3>{tr.seasons.frames}</h3>
            <LookList kind="frame" state={state} />
            <h3>{tr.seasons.titles}</h3>
            <LookList kind="title" state={state} />
          </article>
        </>
      )}
    </section>
  );
}
