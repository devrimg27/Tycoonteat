/**
 * Şirketim → Ar-Ge ve Holding: the holding card (stars, their bonus, the next threshold, the
 * reset with an inline confirmation) and the Ar-Ge tree (one card per branch, the research
 * running with its gold speed-up). Every figure comes from the game state.
 */
import { useState } from 'react';
import { HOLDING, RESEARCH } from '@tycoon/economy';
import { useGame } from '../game/GameContext';
import { formatLeft } from '../game/seasons';
import {
  activeView,
  centresText,
  holdingView,
  researchRows,
  type ResearchRow,
} from '../game/research';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

function Stars({ stars }: { stars: number }) {
  return (
    <span className="holding-stars" aria-label={tr.research.holding.stars(stars, HOLDING.maxStars)}>
      {Array.from({ length: HOLDING.maxStars }, (_, i) => (
        <span key={i} className={i < stars ? 'on' : ''} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  );
}

function HoldingCard() {
  const { state, act } = useGame();
  const [asking, setAsking] = useState(false);
  const view = holdingView(state);
  const { quote } = view;
  const ready = quote.blockers.length === 0;
  const text = tr.research.holding;
  return (
    <article className="card holding-card" data-testid="holding-card">
      <div className="card-title">
        <h2>
          <Icon name="rich" size={18} /> {text.title}
        </h2>
        <span className="tag" data-testid="holding-stars">
          {text.stars(quote.stars, HOLDING.maxStars)}
        </span>
      </div>
      <Stars stars={quote.stars} />
      <p className="muted small">{text.intro}</p>
      <p className="small">{view.bonus ?? text.noBonus}</p>
      {quote.threshold === null ? (
        <p className="small">{text.maxStars}</p>
      ) : (
        <>
          <p className="small" data-testid="holding-threshold">
            {text.nextStar(formatMoney(quote.threshold))}
          </p>
          <div
            className="task-bar holding-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={view.pct}
            aria-label={text.progress(`%${view.pct}`)}
          >
            <span style={{ width: `${view.pct}%` }} />
          </div>
        </>
      )}
      <p className="muted small">{text.keeps}</p>
      {quote.blockers
        .filter((b) => b !== 'max_stars')
        .map((b) => (
          <p key={b} className="small warn" data-testid={`holding-blocker-${b}`}>
            {text.blockers[b]}
          </p>
        ))}
      {asking ? (
        <div className="holding-confirm" data-testid="holding-confirm">
          <p className="small warn">{text.warning}</p>
          <div className="row-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setAsking(false);
                void act({ type: 'foundHolding' });
              }}
              data-testid="holding-confirm-yes"
            >
              {text.confirm}
            </button>
            <button type="button" className="ghost" onClick={() => setAsking(false)}>
              {text.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="primary"
          disabled={!ready}
          onClick={() => setAsking(true)}
          data-testid="holding-found"
        >
          {text.found}
        </button>
      )}
    </article>
  );
}

function Branch({ row }: { row: ResearchRow }) {
  const { act } = useGame();
  const { quote } = row;
  const canStart = quote.level !== null && row.blocked === null && quote.cashOk;
  return (
    <li
      className={`research${row.running ? ' running' : ''}${quote.level === null ? ' done' : ''}`}
      data-testid={`research-${row.id}`}
    >
      <div className="research-head">
        <strong>{row.name}</strong>
        <span className="tag" data-testid={`research-level-${row.id}`}>
          {tr.research.level(row.level, RESEARCH.maxLevel)}
        </span>
      </div>
      <div className="research-pips" aria-hidden="true">
        {Array.from({ length: RESEARCH.maxLevel }, (_, i) => (
          <span key={i} className={i < row.level ? 'on' : ''} />
        ))}
      </div>
      <p className="small">
        <span className="muted">{tr.research.now}: </span>
        {row.now ?? tr.research.none}
      </p>
      {row.next !== null && (
        <p className="small">
          <span className="muted">{tr.research.next}: </span>
          {row.next}
        </p>
      )}
      {quote.level === null ? (
        <span className="tag tag-green">{tr.research.maxed}</span>
      ) : row.running ? null : row.blocked !== null ? (
        <p className="small muted">{row.blocked}</p>
      ) : (
        <button
          type="button"
          className="primary"
          disabled={!canStart}
          onClick={() => act({ type: 'startResearch', id: row.id })}
          data-testid={`research-start-${row.id}`}
        >
          {tr.research.start(formatMoney(quote.cost), quote.days)}
        </button>
      )}
    </li>
  );
}

function Running() {
  const { state, act } = useGame();
  const active = activeView(state);
  if (active === null) return null;
  return (
    <div className="research-running" data-testid="research-running">
      <div className="task-main">
        <strong>{tr.research.running(active.name, active.level)}</strong>
        <span className="muted small">{tr.research.left(formatLeft(active.leftMs))}</span>
        <div
          className="task-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={active.pct}
          aria-label={tr.research.running(active.name, active.level)}
        >
          <span style={{ width: `${active.pct}%` }} />
        </div>
      </div>
      <button
        type="button"
        disabled={state.premium.gold < active.gold}
        onClick={() => act({ type: 'speedUpResearch' })}
        data-testid="research-speed-up"
      >
        {tr.research.speedUp(active.gold)}
      </button>
    </div>
  );
}

export function ResearchPanel() {
  const { state } = useGame();
  return (
    <div className="research-panel">
      <HoldingCard />
      <article className="card research-card" data-testid="research-tree">
        <div className="card-title">
          <h2>
            <Icon name="research" size={18} /> {tr.research.title}
          </h2>
          <span className="muted small">{centresText(state)}</span>
        </div>
        <p className="muted small">{tr.research.intro}</p>
        <Running />
        <ul className="research-list">
          {researchRows(state).map((row) => (
            <Branch key={row.id} row={row} />
          ))}
        </ul>
      </article>
    </div>
  );
}
