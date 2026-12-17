import { useEffect, useRef } from 'react';
import { formatUSD } from '@tycoon/economy';
import { richList } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';

export function RichListScreen() {
  const { state } = useGame();
  const list = richList(state);
  const playerRow = useRef<HTMLTableRowElement>(null);
  // Open the list with the player's own row in view, after the web font has settled row heights.
  useEffect(() => {
    let active = true;
    const fontsReady = 'fonts' in document ? document.fonts.ready : Promise.resolve();
    void fontsReady.then(() => {
      if (active) playerRow.current?.scrollIntoView({ block: 'center' });
    });
    return () => {
      active = false;
    };
  }, []);
  return (
    <section className="screen" aria-labelledby="rich-title">
      <div className="screen-head">
        <h1 id="rich-title">{tr.rich.title}</h1>
      </div>
      <div className="table-wrap">
        <table className="table">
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
                <td className="num">{e.rank}</td>
                <td>
                  {e.name}
                  {e.isPlayer && <span className="tag tag-yellow">{tr.rich.you}</span>}
                </td>
                <td className="num">{formatUSD(e.netWorthUsdCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
