/**
 * Piyasa → İhaleler → konsorsiyum: consortium tenders run by the server. Too big for one company,
 * they are bid for by 2-4 real players together: one opens a consortium and hands out its invite
 * code, the others join with the share they want, and the leader bids for all. Cost and payment
 * are split by the shares.
 */
import { useState } from 'react';
import { applyBp, formatTL, formatTLFull, marginBp } from '@tycoon/economy';
import { ApiError, type ConsortiumBoard, type GameServer, type MegaTenderView } from '../game/api';
import { formatCountdown, useBoard, useNow } from '../game/boards';
import { formatChangeBp } from '../game/exchange';
import { formatArea, formatPercentBp } from '../game/format';
import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';
import { errorText } from './ErrorNotice';
import { Icon } from './Icon';
import { districtName, parseLira } from './TendersView';

type Result = { ok: boolean; text: string } | null;

function useCall(after: () => void) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const run = async (call: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await call();
      setResult({ ok: true, text: ok });
      after();
    } catch (e) {
      setResult({ ok: false, text: errorText(e instanceof ApiError ? e.code : 'NETWORK') });
    } finally {
      setBusy(false);
    }
  };
  return { busy, result, run, clear: () => setResult(null) };
}

function MegaTender({
  tender,
  board,
  serverNow,
  onChange,
}: {
  tender: MegaTenderView;
  board: ConsortiumBoard;
  serverNow: number;
  onChange: () => void;
}) {
  const { server, token } = useGame();
  const text = tr.tenders.consortium;
  const [code, setCode] = useState('');
  const [share, setShare] = useState('25');
  const [bid, setBid] = useState(() => (tender.estimate / 100n).toString());
  const call = useCall(onChange);
  const c = tender.consortium;
  const amount = parseLira(bid);
  const shareBp = /^[0-9]{1,2}$/.test(share) ? Number(share) * 100 : null;
  const me = c?.members.find((m) => m.you);
  return (
    <article className="card tender-card mega" data-testid="mega-tender">
      <div className="card-title">
        <h2>{tr.tenders.work(tr.tenders.kinds[tender.kind], districtName(tender.districtId))}</h2>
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
          <dd>{formatTL(tender.estimate)}</dd>
        </div>
        <div>
          <dt>{tr.tenders.range}</dt>
          <dd>{tr.tenders.rangeValue(formatTL(tender.floor), formatTL(tender.ceiling))}</dd>
        </div>
      </dl>
      {c === null ? (
        <div className="consortium-actions">
          <button
            type="button"
            className="primary"
            disabled={call.busy}
            onClick={() =>
              void call.run(() => server.createConsortium(token, tender.id), text.created)
            }
            data-testid="consortium-create"
          >
            <Icon name="handshake" size={14} /> {text.create}
          </button>
          <div className="consortium-join">
            <label>
              {text.joinCode}
              <input
                value={code}
                maxLength={6}
                autoCapitalize="characters"
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                data-testid="consortium-code"
              />
            </label>
            <label>
              {text.joinShare}
              <input
                inputMode="numeric"
                value={share}
                onChange={(e) => setShare(e.target.value.replace(/[^0-9]/g, ''))}
                data-testid="consortium-share"
              />
            </label>
            <button
              type="button"
              disabled={call.busy || code.length !== 6 || shareBp === null}
              onClick={() =>
                void call.run(() => server.joinConsortium(token, code, shareBp ?? 0), text.joined)
              }
              data-testid="consortium-join"
            >
              {text.join}
            </button>
          </div>
        </div>
      ) : (
        <div className="consortium" data-testid="consortium">
          <p className="small">
            {text.code}:{' '}
            <strong className="invite-code" data-testid="consortium-code-shown">
              {c.code}
            </strong>{' '}
            <span className="muted">· {c.status === 'bid' ? text.bidDone : text.forming}</span>
          </p>
          {c.status === 'forming' && c.youLead && <p className="muted small">{text.codeHint}</p>}
          <h3 className="small">{text.members(c.members.length, board.members[1])}</h3>
          <ul className="consortium-members">
            {c.members.map((m) => (
              <li key={m.name} className={m.you ? 'mine' : undefined}>
                <span>
                  {m.name}
                  {m.leader && <span className="tag tag-yellow">{text.leader}</span>}
                  {m.you && <span className="tag tag-blue">{text.you}</span>}
                </span>
                <strong>{formatPercentBp(m.shareBp)}</strong>
              </li>
            ))}
          </ul>
          {me !== undefined && (
            <p className="small muted">
              {text.yourCost(formatTL(applyBp(tender.estimate, me.shareBp)))}
            </p>
          )}
          {c.bid !== null ? (
            <p className="small good" data-testid="consortium-bid">
              {tr.tenders.yourBid}: <strong>{formatTLFull(c.bid)}</strong> ·{' '}
              {tr.tenders.margin(formatChangeBp(marginBp(c.bid, tender.estimate)))}
            </p>
          ) : c.youLead ? (
            c.members.length < board.members[0] ? (
              <p className="small muted">{text.needMembers(board.members[0])}</p>
            ) : (
              <div className="bid-form">
                <label className="order-qty">
                  {tr.tenders.bidLabel}
                  <input
                    inputMode="numeric"
                    value={bid}
                    onChange={(e) => setBid(e.target.value.replace(/[^0-9]/g, ''))}
                    data-testid="consortium-amount"
                  />
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={
                    call.busy || amount === null || amount < tender.floor || amount > tender.ceiling
                  }
                  onClick={() =>
                    void call.run(
                      () => server.bidConsortium(token, c.code, amount ?? 0n),
                      text.bidPlaced,
                    )
                  }
                  data-testid="consortium-submit"
                >
                  {tr.tenders.submit}
                </button>
              </div>
            )
          ) : (
            <p className="small muted">{text.leaderBids}</p>
          )}
          {c.status === 'forming' && (
            <button
              type="button"
              className="ghost"
              disabled={call.busy}
              onClick={() => void call.run(() => server.leaveConsortium(token, c.code), text.left)}
              data-testid="consortium-leave"
            >
              {c.youLead ? text.dissolve : text.leave}
            </button>
          )}
        </div>
      )}
      {call.result !== null && (
        <p className={`small ${call.result.ok ? 'good' : 'bad'}`} role="status">
          {call.result.text}
        </p>
      )}
    </article>
  );
}

const loadConsortium = (server: GameServer, token: string) => server.consortium(token);

export function ConsortiumView() {
  const board = useBoard(loadConsortium);
  const now = useNow();
  const text = tr.tenders.consortium;
  if (board.data === null) {
    return <p className="muted small">{board.failed ? text.failed : text.loading}</p>;
  }
  const data = board.data;
  const serverNow = data.atMs + (now - board.fetchedAt);
  const open = data.tenders.filter((t) => t.status === 'open' && t.closesAtMs > serverNow);
  return (
    <section className="consortium-section" data-testid="consortium-section">
      <h2 className="section-title">
        <Icon name="handshake" size={18} /> {text.title}
      </h2>
      <p className="muted small">
        {text.intro(data.intervalMs / 60_000, data.members[0], data.members[1])}
      </p>
      {open.length === 0 ? (
        <p className="muted small">{text.none}</p>
      ) : (
        <div className="card-grid two">
          {open.map((t) => (
            <MegaTender
              key={t.id}
              tender={t}
              board={data}
              serverNow={serverNow}
              onChange={() => void board.reload()}
            />
          ))}
        </div>
      )}
    </section>
  );
}
