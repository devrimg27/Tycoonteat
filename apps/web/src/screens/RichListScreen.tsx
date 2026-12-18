import { useEffect, useRef } from 'react';
import { formatUSD } from '@tycoon/economy';
import { richList, type RichListEntry } from '@tycoon/game-core';
import { nameHash } from '../components/OwnerAvatar';
import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';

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

function Avatar({ name, player = false }: { name: string; player?: boolean }) {
  const color = player ? '#ffc21a' : AVATAR_COLORS[nameHash(name) % AVATAR_COLORS.length];
  return (
    <span className={`avatar${player ? ' player' : ''}`} style={{ background: color }}>
      {initials(name)}
    </span>
  );
}

const PODIUM_ORDER = [1, 0, 2] as const;

/** The company just above the player and how close the player is to it (bp of its worth). */
export function nextRival(
  list: readonly RichListEntry[],
): { name: string; gap: bigint; progressBp: number } | null {
  const me = list.findIndex((e) => e.isPlayer);
  const above = list[me - 1];
  const player = list[me];
  if (above === undefined || player === undefined) return null;
  return {
    name: above.name,
    gap: above.netWorthUsdCents - player.netWorthUsdCents,
    progressBp: Number((player.netWorthUsdCents * 10_000n) / above.netWorthUsdCents),
  };
}

export function RichListScreen() {
  const { state } = useGame();
  const list = richList(state);
  const playerRow = useRef<HTMLTableRowElement>(null);
  const listBox = useRef<HTMLDivElement>(null);
  // Open the list with the player's own row centred in the list box (only the list scrolls, the
  // podium stays in view), after the web font has settled row heights.
  useEffect(() => {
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
  }, []);
  const podium = PODIUM_ORDER.map((i) => list[i]).filter((e) => e !== undefined);
  const me = list.find((e) => e.isPlayer);
  const rival = nextRival(list);
  return (
    <section className="screen" aria-labelledby="rich-title">
      <div className="screen-head">
        <h1 id="rich-title">{tr.rich.title}</h1>
      </div>
      <div className="rich-layout">
        <div className="rich-side">
          <div className="card podium" aria-hidden="true">
            {podium.map((e) => (
              <div key={e.id} className={`podium-step rank-${e.rank}`}>
                <Avatar name={e.name} player={e.isPlayer} />
                <span className="podium-name">{e.name}</span>
                <span className="podium-worth">{formatUSD(e.netWorthUsdCents)}</span>
                <div className="podium-block">{e.rank}</div>
              </div>
            ))}
          </div>
          {me !== undefined && (
            <article className="card my-place">
              <h2>{tr.rich.yourPlace}</h2>
              <div className="my-place-row">
                <Avatar name={me.name} player />
                <div>
                  <strong>{tr.rich.rankOf(me.rank, list.length)}</strong>
                  <span className="muted small">{formatUSD(me.netWorthUsdCents)}</span>
                </div>
              </div>
              {rival === null ? (
                <p className="small">{tr.rich.top}</p>
              ) : (
                <>
                  <div className="meter">
                    <div style={{ width: `${rival.progressBp / 100}%` }} />
                  </div>
                  <p className="small">{tr.rich.nextTarget(rival.name, formatUSD(rival.gap))}</p>
                </>
              )}
            </article>
          )}
        </div>
        <div className="table-wrap" ref={listBox}>
          <table className="table rich-table">
            <thead>
              <tr>
                <th className="num">{tr.rich.rank}</th>
                <th>{tr.rich.name}</th>
                <th className="num">{tr.rich.netWorth}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr
                  key={e.id}
                  ref={e.isPlayer ? playerRow : undefined}
                  className={e.isPlayer ? 'mine' : undefined}
                  data-testid={e.isPlayer ? 'rich-player' : undefined}
                >
                  <td className="num">
                    <span className={`rank-badge${e.rank <= 3 ? ` medal-${e.rank}` : ''}`}>
                      {e.rank}
                    </span>
                  </td>
                  <td>
                    <span className="rich-name">
                      <Avatar name={e.name} player={e.isPlayer} />
                      {e.name}
                      {e.isPlayer && <span className="tag tag-yellow">{tr.rich.you}</span>}
                    </span>
                  </td>
                  <td className="num">{formatUSD(e.netWorthUsdCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
