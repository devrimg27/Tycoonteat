/**
 * Zenginler: "Türkiye'nin En Zenginleri" — every player's company and the fictional rival
 * holdings, ranked by the server — and the weekly challenge with its own fair leaderboard.
 */
import { useEffect, useRef, useState } from 'react';
import { HOLDING, formatTL, formatUSD, type CosmeticId } from '@tycoon/economy';
import { nameHash } from '../components/OwnerAvatar';
import { districtName } from '../components/TendersView';
import type { ChallengeBoard, GameServer, RichEntry, RichList } from '../game/api';
import { formatCountdown, useBoard, useNow, type Board } from '../game/boards';
import { useGame } from '../game/GameContext';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';
import { RivalsPanel } from '../components/RivalsPanel';
import { SCREEN_META } from './routes';

const AVATAR_COLORS = ['#1f6fb2', '#2e9e6b', '#7b5ea7', '#d9542b', '#e0a800', '#3f4b5b'] as const;

/** Two-letter initials of a company name. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w))
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase('tr-TR'))
    .join('');
}

/** The crown of a company running a paid boost. */
function Crown() {
  return (
    <span className="crown" role="img" aria-label={tr.store.crown} title={tr.store.crown}>
      👑
    </span>
  );
}

function Avatar({
  name,
  player = false,
  frame = null,
}: {
  name: string;
  player?: boolean;
  frame?: CosmeticId | null;
}) {
  const color = player ? '#ffc21a' : AVATAR_COLORS[nameHash(name) % AVATAR_COLORS.length];
  const face = (
    <span className={`avatar${player ? ' player' : ''}`} style={{ background: color }}>
      {initials(name)}
    </span>
  );
  if (frame === null) return face;
  return (
    <span className={`avatar-ring frame-${frame}`} data-testid="rich-frame">
      {face}
    </span>
  );
}

const PODIUM_ORDER = [1, 0, 2] as const;

/** The viewer's entry: on the list, or the one the server added below it. */
export function myEntry(list: RichList): RichEntry | null {
  return list.entries.find((e) => e.you) ?? list.you;
}

/** The company just above the viewer and how close the viewer is to it (bp of its worth). */
export function nextRival(
  list: RichList,
): { name: string; gap: bigint; progressBp: number } | null {
  const me = myEntry(list);
  if (me === null) return null;
  const index = list.entries.findIndex((e) => e.you);
  const above = index === -1 ? list.entries[list.entries.length - 1] : list.entries[index - 1];
  if (above === undefined || above.netWorthUsdCents <= 0n) return null;
  return {
    name: above.name,
    gap: above.netWorthUsdCents - me.netWorthUsdCents,
    progressBp: Number((me.netWorthUsdCents * 10_000n) / above.netWorthUsdCents),
  };
}

export const RICH_TABS = {
  list: '#/zenginler',
  challenge: '#/zenginler/yarisma',
  rivals: '#/zenginler/rakipler',
} as const;

export type RichTab = keyof typeof RICH_TABS;

export function richTab(hash: string): RichTab {
  if (hash.startsWith(RICH_TABS.challenge)) return 'challenge';
  return hash.startsWith(RICH_TABS.rivals) ? 'rivals' : 'list';
}

function useRichTab() {
  const [tab, setTab] = useState(() => richTab(window.location.hash));
  useEffect(() => {
    const onHash = () => setTab(richTab(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return tab;
}

/** How often the rich list refreshes (real ms). */
export const RICH_LIST_MS = 30_000;

export const loadRichList = (server: GameServer, token: string) => server.richList(token);
export const loadChallenge = (server: GameServer, token: string) => server.challenge(token);

export function RichListScreen() {
  const tab = useRichTab();
  return (
    <section className="screen" aria-labelledby="rich-title">
      <div className="screen-head">
        <h1 id="rich-title">{tr.rich.title}</h1>
      </div>
      <nav className="chips tabs" aria-label={tr.rich.title}>
        {(['list', 'challenge', 'rivals'] as const).map((id) => (
          <a
            key={id}
            href={RICH_TABS[id]}
            className={`chip${tab === id ? ' active' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
          >
            {tr.rich.tabs[id]}
          </a>
        ))}
      </nav>
      {tab === 'challenge' ? (
        <ChallengeView />
      ) : tab === 'rivals' ? (
        <RivalsPanel />
      ) : (
        <RichListView />
      )}
    </section>
  );
}

function RichRow({
  e,
  rowRef,
}: {
  e: RichEntry;
  rowRef?: React.Ref<HTMLTableRowElement> | undefined;
}) {
  return (
    <tr
      ref={rowRef}
      className={e.you ? 'mine' : undefined}
      data-testid={e.you ? 'rich-player' : undefined}
    >
      <td className="num">
        <span className={`rank-badge${e.rank <= 3 ? ` medal-${e.rank}` : ''}`}>
          {formatCount(e.rank)}
        </span>
      </td>
      <td>
        <span className="rich-name">
          <Avatar name={e.name} player={e.you} frame={e.frame} />
          <span className="rich-name-text">
            {e.name}
            {e.title !== null && (
              <span className="rich-title" data-testid="rich-title">
                {tr.seasons.cosmetics[e.title]}
              </span>
            )}
          </span>
          {e.stars > 0 && (
            <span
              className="rich-stars"
              title={tr.research.holding.stars(e.stars, HOLDING.maxStars)}
              data-testid="rich-stars"
            >
              ★{e.stars}
            </span>
          )}
          {e.boosted && <Crown />}
          {e.you ? (
            <span className="tag tag-yellow">{tr.rich.you}</span>
          ) : e.kind === 'rival' ? (
            <span className="tag">{tr.rich.rival}</span>
          ) : null}
        </span>
      </td>
      <td className="num">{formatTL(e.netWorth)}</td>
      <td className="num">{formatUSD(e.netWorthUsdCents)}</td>
    </tr>
  );
}

function RichListView() {
  const board = useBoard(loadRichList, RICH_LIST_MS);
  const playerRow = useRef<HTMLTableRowElement>(null);
  const listBox = useRef<HTMLDivElement>(null);
  const loaded = board.data !== null;
  // Open the list with the player's own row centred in the list box (only the list scrolls, the
  // podium stays in view), after the web font has settled row heights.
  useEffect(() => {
    if (!loaded) return;
    let active = true;
    const fontsReady = 'fonts' in document ? document.fonts.ready : Promise.resolve();
    void fontsReady.then(() => {
      const row = playerRow.current;
      const box = listBox.current;
      if (!active || row === null || box === null) return;
      box.scrollTop = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
    });
    return () => {
      active = false;
    };
  }, [loaded]);
  const list = board.data;
  if (list === null) {
    return (
      <p className="muted" data-testid="rich-waiting">
        {board.failed ? tr.rich.failed : tr.rich.loading}
      </p>
    );
  }
  const podium = PODIUM_ORDER.map((i) => list.entries[i]).filter((e) => e !== undefined);
  const me = myEntry(list);
  const rival = nextRival(list);
  const total = list.entries.length + (list.you === null ? 0 : 1);
  return (
    <div className="rich-layout">
      <div className="rich-side">
        <div className="card podium" aria-hidden="true">
          {podium.map((e) => (
            <div key={`${e.rank}-${e.name}`} className={`podium-step rank-${e.rank}`}>
              <Avatar name={e.name} player={e.you} frame={e.frame} />
              <span className="podium-name">
                {e.name}
                {e.boosted && <Crown />}
              </span>
              <span className="podium-worth">{formatUSD(e.netWorthUsdCents)}</span>
              <div className="podium-block">{e.rank}</div>
            </div>
          ))}
        </div>
        {me !== null && (
          <article className="card my-place">
            <h2>{tr.rich.yourPlace}</h2>
            <div className="my-place-row">
              <Avatar name={me.name} player />
              <div>
                <strong data-testid="my-rank">
                  {tr.rich.rankOf(me.rank, Math.max(total, me.rank))}
                </strong>
                <span className="muted small">
                  {formatTL(me.netWorth)} · {formatUSD(me.netWorthUsdCents)}
                </span>
              </div>
            </div>
            {rival === null ? (
              <p className="small">{tr.rich.top}</p>
            ) : (
              <>
                <div className="meter">
                  <div style={{ width: `${Math.min(100, rival.progressBp / 100)}%` }} />
                </div>
                <p className="small">
                  {rival.gap > 0n
                    ? tr.rich.nextTarget(rival.name, formatUSD(rival.gap))
                    : tr.rich.tied(rival.name)}
                </p>
              </>
            )}
          </article>
        )}
        <p className="muted small">{tr.rich.note}</p>
      </div>
      <div className="table-wrap" ref={listBox}>
        <table className="table rich-table">
          <thead>
            <tr>
              <th className="num">{tr.rich.rank}</th>
              <th>{tr.rich.name}</th>
              <th className="num">{tr.rich.tl}</th>
              <th className="num">{tr.rich.usd}</th>
            </tr>
          </thead>
          <tbody>
            {list.entries.map((e) => (
              <RichRow key={`${e.rank}-${e.name}`} e={e} rowRef={e.you ? playerRow : undefined} />
            ))}
            {list.you !== null && (
              <>
                <tr className="gap-row" aria-hidden="true">
                  <td colSpan={4}>⋯</td>
                </tr>
                <RichRow e={list.you} rowRef={playerRow} />
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChallengeStatus({ board }: { board: Board<ChallengeBoard> }) {
  const { slot, switchSlot } = useGame();
  const now = useNow();
  const data = board.data as ChallengeBoard;
  const serverNow = data.atMs + (now - board.fetchedAt);
  const ends = data.yourEndsAtRealMs;
  const go = async (to: 'main' | 'challenge') => {
    const failed = await switchSlot(to);
    if (failed === null && to === 'challenge') window.location.hash = SCREEN_META.city.hash;
    void board.reload();
  };
  return (
    <article className="card challenge-card" data-testid="challenge-card">
      <h2>{tr.challenge.title(data.week)}</h2>
      <p>{tr.challenge.rules(formatTL(data.cash), districtName(data.districtId), data.days)}</p>
      <p className="muted small">{tr.challenge.fair}</p>
      {ends !== null && (
        <p className="small" data-testid="challenge-time">
          {ends > serverNow
            ? tr.challenge.timeLeft(formatCountdown(ends - serverNow))
            : tr.challenge.ended}
        </p>
      )}
      {slot === 'challenge' ? (
        <>
          <p className="small good">{tr.challenge.playing}</p>
          <button type="button" className="ghost" onClick={() => void go('main')}>
            {tr.challenge.backToMain}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="primary"
          onClick={() => void go('challenge')}
          data-testid="challenge-join"
        >
          {ends === null ? tr.challenge.join : tr.challenge.play}
        </button>
      )}
      {ends === null && <p className="muted small">{tr.challenge.notJoined}</p>}
    </article>
  );
}

function ChallengeView() {
  const board = useBoard(loadChallenge);
  const data = board.data;
  if (data === null) {
    return (
      <p className="muted" data-testid="challenge-waiting">
        {board.failed ? tr.rich.failed : tr.rich.loading}
      </p>
    );
  }
  const rows = data.you === null ? data.entries : [...data.entries, data.you];
  return (
    <div className="rich-layout">
      <div className="rich-side">
        <ChallengeStatus board={board} />
      </div>
      <div className="table-wrap">
        <table className="table rich-table" data-testid="challenge-board">
          <thead>
            <tr>
              <th className="num">{tr.rich.rank}</th>
              <th>{tr.rich.name}</th>
              <th className="num">{tr.challenge.score}</th>
              <th>{tr.plots.status}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  {tr.challenge.empty}
                </td>
              </tr>
            )}
            {rows.map((e) => (
              <tr key={`${e.rank}-${e.name}`} className={e.you ? 'mine' : undefined}>
                <td className="num">
                  <span className={`rank-badge${e.rank <= 3 ? ` medal-${e.rank}` : ''}`}>
                    {formatCount(e.rank)}
                  </span>
                </td>
                <td>
                  <span className="rich-name">
                    <Avatar name={e.name} player={e.you} />
                    <span className="rich-name-text">{e.name}</span>
                    {e.you && <span className="tag tag-yellow">{tr.rich.you}</span>}
                  </span>
                </td>
                <td className="num">{formatTL(e.score)}</td>
                <td>
                  <span className={`tag ${e.finished ? 'tag-green' : 'tag-blue'}`}>
                    {e.finished ? tr.challenge.finished : tr.challenge.running}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
