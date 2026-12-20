/**
 * Piyasa → İhaleler: public tenders run by the server for everyone. The open tender with its
 * estimate and accepted range, a sealed bid with its margin preview, recent results against the
 * rival holdings and the company's contracts in progress.
 */
import { useState } from 'react';
import { formatTL, formatTLFull, marginBp } from '@tycoon/economy';
import { banLeftMs, findDistrict, findProvince, idNumber, isBanned } from '@tycoon/game-core';
import { ApiError, type GameServer, type TenderView } from '../game/api';
import { formatCountdown, useBoard, useNow } from '../game/boards';
import { useGame } from '../game/GameContext';
import { formatChangeBp } from '../game/exchange';
import { formatArea, formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';
import { errorText } from './ErrorNotice';
import { Icon } from './Icon';
import { ConsortiumView } from './ConsortiumView';
import { StateWorkCard } from './StateWorkCard';
import { contractDelay } from '../game/stateWork';

/** "Kadıköy (İstanbul)": tenders come from all over Turkey. */
export function districtName(id: string): string {
  const district = findDistrict(id);
  if (district === null) return id;
  return `${district.name} (${findProvince(district.provinceId)?.name ?? ''})`;
}

function tenderTitle(t: Pick<TenderView, 'kind' | 'districtId'>): string {
  return tr.tenders.work(tr.tenders.kinds[t.kind], districtName(t.districtId));
}

/** Whole lira typed by the player, as kuruş, or null. */
export function parseLira(text: string): bigint | null {
  return /^[1-9][0-9]{0,13}$/.test(text) ? BigInt(text) * 100n : null;
}

function OpenTender({
  tender,
  serverNow,
  minReputationBp,
  onBid,
}: {
  tender: TenderView;
  serverNow: number;
  minReputationBp: number;
  onBid: () => void;
}) {
  const { state, server, token } = useGame();
  const [text, setText] = useState(() => (tender.estimate / 100n).toString());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const amount = parseLira(text);
  const lowReputation = state.reputationBp < minReputationBp;
  let blocked: string | null = null;
  if (amount === null) blocked = tr.tenders.bidLabel;
  else if (amount < tender.floor || amount > tender.ceiling) blocked = tr.errors.BID_OUT_OF_RANGE;
  const submit = async () => {
    if (amount === null) return;
    setBusy(true);
    try {
      await server.bid(token, tender.id, amount);
      setMessage({ ok: true, text: tr.tenders.placed });
      onBid();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e instanceof ApiError ? e.code : 'NETWORK') });
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="card tender-card" data-testid="open-tender" data-tender-id={tender.id}>
      <div className="card-title">
        <h2>{tenderTitle(tender)}</h2>
        <span className="tag tag-yellow">
          {tr.tenders.closesIn(formatCountdown(tender.closesAtMs - serverNow))}
        </span>
      </div>
      <dl className="mini-stats">
        <div>
          <dt>{tr.tenders.size}</dt>
          <dd>{formatArea(tender.m2)}</dd>
        </div>
        <div>
          <dt>{tr.tenders.duration}</dt>
          <dd>{tr.tenders.days(tender.durationDays)}</dd>
        </div>
        <div>
          <dt>{tr.tenders.estimate}</dt>
          <dd data-testid="tender-estimate">{formatTL(tender.estimate)}</dd>
        </div>
        <div>
          <dt>{tr.tenders.range}</dt>
          <dd>{tr.tenders.rangeValue(formatTL(tender.floor), formatTL(tender.ceiling))}</dd>
        </div>
      </dl>
      <p className="muted small">
        <Icon name="people" size={13} /> {tr.tenders.bidders(tender.bidders)}
      </p>
      {tender.targetedBy !== null && (
        <p className="small bad" data-testid="tender-targeted">
          <Icon name="alert" size={13} /> {tr.tenders.targeted(tender.targetedBy)}
        </p>
      )}
      {tender.yourBid !== null ? (
        <p className="small good" data-testid="your-bid">
          {tr.tenders.yourBid}: <strong>{formatTLFull(tender.yourBid)}</strong> ·{' '}
          {tr.tenders.margin(formatChangeBp(marginBp(tender.yourBid, tender.estimate)))}
        </p>
      ) : isBanned(state) ? (
        <p className="small bad" data-testid="tender-banned">
          {tr.tenders.bannedShort}
        </p>
      ) : lowReputation ? (
        <p className="small bad">{tr.tenders.reputation(formatPercentBp(minReputationBp))}</p>
      ) : (
        <div className="bid-form">
          <label className="order-qty">
            {tr.tenders.bidLabel}
            <input
              inputMode="numeric"
              value={text}
              onChange={(e) => {
                setText(e.target.value.replace(/[^0-9]/g, ''));
                setMessage(null);
              }}
              data-testid="bid-amount"
            />
          </label>
          <p className="small">
            {amount !== null &&
              tr.tenders.margin(formatChangeBp(marginBp(amount, tender.estimate)))}{' '}
            · {tr.tenders.cost(formatTL(tender.estimate))}
          </p>
          {blocked !== null && amount !== null && <p className="small bad">{blocked}</p>}
          <button
            type="button"
            className="primary"
            disabled={busy || blocked !== null}
            onClick={() => void submit()}
            data-testid="bid-submit"
          >
            {tr.tenders.submit}
          </button>
        </div>
      )}
      {message !== null && (
        <p className={`small ${message.ok ? 'good' : 'bad'}`} role="status">
          {message.text}
        </p>
      )}
    </article>
  );
}

function RecentTenders({ tenders }: { tenders: TenderView[] }) {
  return (
    <article className="card" data-testid="recent-tenders">
      <h2>{tr.tenders.recent}</h2>
      {tenders.length === 0 ? (
        <p className="muted small">{tr.tenders.noRecent}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{tr.tenders.tender}</th>
                <th>{tr.tenders.winner}</th>
                <th className="num">{tr.tenders.yourBid}</th>
              </tr>
            </thead>
            <tbody>
              {tenders.map((t) => (
                <tr key={t.id} className={t.winner?.you === true ? 'mine' : undefined}>
                  <td>{tenderTitle(t)}</td>
                  <td>
                    {t.winner === null ? (
                      <span className="muted">{tr.tenders.void}</span>
                    ) : (
                      <>
                        {t.winner.consortium
                          ? tr.tenders.consortiumWinner(t.winner.name)
                          : t.winner.name}
                        {t.winner.you && <span className="tag tag-yellow">{tr.tenders.you}</span>}
                        {t.winningBid !== null && (
                          <span className="muted small"> · {formatTL(t.winningBid)}</span>
                        )}
                      </>
                    )}
                  </td>
                  <td className="num">{t.yourBid === null ? '—' : formatTL(t.yourBid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

function Contracts() {
  const { state, act } = useGame();
  const running = Object.values(state.contracts)
    .filter((c) => c.status === 'running')
    .sort((a, b) => a.finishAtMs - b.finishAtMs);
  return (
    <article className="card" data-testid="contracts">
      <h2>{tr.tenders.contracts}</h2>
      {running.length === 0 ? (
        <p className="muted small">{tr.tenders.noContracts}</p>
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
                    #{idNumber(c.id)} {tenderTitle(c)}
                  </strong>
                  <span className="muted small">
                    {tr.tenders.finishes(Math.floor(c.finishAtMs / state.msPerGameDay) + 1)}
                  </span>
                </div>
                <div className="meter">
                  <div style={{ width: `${Math.round(done * 100)}%` }} />
                </div>
                <span className="small">
                  {formatTL(c.bid)} · {tr.tenders.margin(formatChangeBp(marginBp(c.bid, c.cost)))}
                  {c.shareBp < 10_000 && ` · ${tr.tenders.share(formatPercentBp(c.shareBp))}`}
                  {c.tenderId.startsWith('state:') && (
                    <span className="tag tag-green state-tag">{tr.stateWork.stateTag}</span>
                  )}
                </span>
                {delay !== null && (
                  <div className="contract-delay" data-testid="contract-delay">
                    <span className="small bad">
                      <Icon name="alert" size={13} /> {tr.stateWork.delayed(delay.days)} ·{' '}
                      {tr.stateWork.lateFee(formatTL(delay.fee))}
                    </span>
                    <button
                      type="button"
                      className="ghost small-button"
                      disabled={state.cash < delay.rush}
                      onClick={() => void act({ type: 'rushContract', contractId: c.id })}
                      data-testid="contract-rush"
                    >
                      {tr.stateWork.rush(formatTL(delay.rush))}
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

const loadTenders = (server: GameServer, token: string) => server.tenders(token);

export function TendersView() {
  const { state } = useGame();
  const board = useBoard(loadTenders);
  const now = useNow();
  if (board.data === null) {
    return (
      <p className="muted" data-testid="tenders-waiting">
        {board.failed ? tr.tenders.failed : tr.tenders.loading}
      </p>
    );
  }
  const serverNow = board.data.atMs + (now - board.fetchedAt);
  const open = board.data.tenders.filter((t) => t.status === 'open' && t.closesAtMs > serverNow);
  const closed = board.data.tenders.filter((t) => t.status !== 'open');
  return (
    <>
      <p className="muted small">{tr.tenders.intro(board.data.intervalMs / 60_000)}</p>
      {isBanned(state) && (
        <p className="small bad ban-note" data-testid="tenders-ban">
          <Icon name="alert" size={13} />{' '}
          {tr.tenders.banned(Math.ceil(banLeftMs(state) / state.msPerGameDay))}
        </p>
      )}
      <StateWorkCard />
      <div className="card-grid two">
        {open.length === 0 ? (
          <article className="card">
            <h2>{tr.tenders.open}</h2>
            <p className="muted small">{tr.tenders.none}</p>
          </article>
        ) : (
          open.map((t) => (
            <OpenTender
              key={t.id}
              tender={t}
              serverNow={serverNow}
              minReputationBp={board.data?.minReputationBp ?? 0}
              onBid={() => void board.reload()}
            />
          ))
        )}
        <Contracts />
      </div>
      <RecentTenders tenders={closed} />
      <ConsortiumView />
    </>
  );
}
