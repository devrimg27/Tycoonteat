/** Contracts being built: progress, margin and, when one is late, its fee and the extra crews. */
import { marginBp } from '@tycoon/economy';
import { idNumber, type Contract } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatChangeBp } from '../game/exchange';
import { formatPercentBp } from '../game/format';
import { contractDelay } from '../game/stateWork';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { districtName } from './TendersView';
import { formatMoney } from '../game/money';

export function RunningContracts({
  contracts,
  title,
  empty,
}: {
  contracts: readonly Contract[];
  title: string;
  empty: string;
}) {
  const { state, act } = useGame();
  const running = contracts
    .filter((c) => c.status === 'running')
    .sort((a, b) => a.finishAtMs - b.finishAtMs);
  return (
    <article className="card" data-testid="contracts">
      <h2>{title}</h2>
      {running.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ul className="contract-list">
          {running.map((c) => {
            const total = c.finishAtMs - c.startedAtMs;
            const done = Math.min(1, (state.nowMs - c.startedAtMs) / total);
            const delay = contractDelay(state, c);
            return (
              <li key={c.id}>
                <div className="card-title">
                  <strong>
                    #{idNumber(c.id)}{' '}
                    {tr.tenders.work(tr.tenders.kinds[c.kind], districtName(c.districtId))}
                  </strong>
                  <span className="muted small">
                    {tr.tenders.finishes(Math.floor(c.finishAtMs / state.msPerGameDay) + 1)}
                  </span>
                </div>
                <div className="meter">
                  <div style={{ width: `${Math.round(done * 100)}%` }} />
                </div>
                <span className="small">
                  {formatMoney(c.bid)} ·{' '}
                  {tr.tenders.margin(formatChangeBp(marginBp(c.bid, c.cost)))}
                  {c.shareBp < 10_000 && ` · ${tr.tenders.share(formatPercentBp(c.shareBp))}`}
                  {c.tenderId.startsWith('state:') && (
                    <span className="tag tag-green state-tag">{tr.stateWork.stateTag}</span>
                  )}
                </span>
                {c.client !== null && (
                  <span className="muted small">{tr.desk.client(c.client)}</span>
                )}
                {delay !== null && (
                  <div className="contract-delay" data-testid="contract-delay">
                    <span className="small bad">
                      <Icon name="alert" size={13} /> {tr.stateWork.delayed(delay.days)} ·{' '}
                      {tr.stateWork.lateFee(formatMoney(delay.fee))}
                    </span>
                    <button
                      type="button"
                      className="ghost small-button"
                      disabled={state.cash < delay.rush}
                      onClick={() => void act({ type: 'rushContract', contractId: c.id })}
                      data-testid="contract-rush"
                    >
                      {tr.stateWork.rush(formatMoney(delay.rush))}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
