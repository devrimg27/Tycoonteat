/**
 * Piyasa → Borsa: the fictional listed companies on the one shared stock market. Live prices with
 * their fair value, owners and control; an order ticket previewed with packages/economy's price
 * model; the company's share portfolio; the dividend payout for a controlled company.
 */
import { useState } from 'react';
import {
  STOCKS,
  STOCK_SYMBOLS,
  formatTL,
  formatTLFull,
  groupThousands,
  modelQuote,
  ownershipBp,
  stockModel,
  type StockSymbol,
} from '@tycoon/economy';
import type { GameServer, StockBoard, StockView } from '../game/api';
import { formatCountdown, useBoard, useNow } from '../game/boards';
import { useGame } from '../game/GameContext';
import { formatChangeBp } from '../game/exchange';
import { formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';
import { Sparkline } from './Sparkline';

function signedClass(value: bigint | number): string {
  return value > 0 ? 'good' : value < 0 ? 'bad' : '';
}

/** Whole shares typed by the player, or null. */
export function parseShares(text: string): bigint | null {
  return /^[1-9][0-9]{0,11}$/.test(text) ? BigInt(text) : null;
}

export function formatShares(n: bigint): string {
  return groupThousands(n.toString());
}

/** Ownership with two decimals: 5_100 → "%51,00". */
function ownershipText(symbol: StockSymbol, shares: bigint): string {
  const bp = ownershipBp(symbol, shares);
  return `%${Math.floor(bp / 100)},${String(bp % 100).padStart(2, '0')}`;
}

function CompanyList({
  board,
  selected,
  onSelect,
}: {
  board: StockBoard;
  selected: StockSymbol;
  onSelect: (symbol: StockSymbol) => void;
}) {
  const { state } = useGame();
  return (
    <article className="card quote-board">
      <h2>{tr.stocks.title}</h2>
      <ul>
        {board.companies.map((c) => {
          const first = c.history[0]?.[1] ?? c.price;
          const change = first === 0n ? 0 : Number(((c.price - first) * 10_000n) / first);
          const held = state.shares[c.symbol].quantity;
          return (
            <li key={c.symbol}>
              <button
                type="button"
                className={`quote${c.symbol === selected ? ' active' : ''}`}
                aria-pressed={c.symbol === selected}
                onClick={() => onSelect(c.symbol)}
                data-testid={`stock-${c.symbol}`}
              >
                <span className="quote-name">
                  <strong>
                    {c.symbol}
                    {c.controller?.you === true && (
                      <span className="tag tag-green">{tr.stocks.youControl}</span>
                    )}
                  </strong>
                  <span className="muted small">
                    {held > 0n
                      ? `${tr.stocks.yourShares}: ${formatShares(held)}`
                      : STOCKS[c.symbol].name}
                  </span>
                </span>
                <Sparkline values={[...c.history.map(([, p]) => p), c.price]} />
                <span className="quote-price">
                  <strong data-testid={`stock-price-${c.symbol}`}>{formatTLFull(c.price)}</strong>
                  <span className={`small ${signedClass(change)}`}>{formatChangeBp(change)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function CompanyCard({ company, serverNow }: { company: StockView; serverNow: number }) {
  const config = STOCKS[company.symbol];
  return (
    <article className="card" data-testid="stock-company">
      <div className="card-title">
        <h2>{config.name}</h2>
        <span className="tag tag-blue">{tr.stocks.sectors[config.sector]}</span>
      </div>
      <dl className="mini-stats">
        <div>
          <dt>{tr.stocks.price}</dt>
          <dd>{formatTLFull(company.price)}</dd>
        </div>
        <div>
          <dt>{tr.stocks.fair}</dt>
          <dd>{formatTLFull(company.fair)}</dd>
        </div>
        <div>
          <dt>{tr.stocks.marketCap}</dt>
          <dd>{formatTL(company.price * config.shares)}</dd>
        </div>
        <div>
          <dt>{tr.stocks.book}</dt>
          <dd>{formatTL(company.book)}</dd>
        </div>
        <div>
          <dt>{tr.stocks.lastProfit}</dt>
          <dd className={signedClass(company.lastProfit)}>{formatTL(company.lastProfit)}</dd>
        </div>
        <div>
          <dt>{tr.stocks.payout}</dt>
          <dd>{formatPercentBp(company.payoutBp)}</dd>
        </div>
      </dl>
      <p className="muted small">
        {tr.stocks.quarterEnds(formatCountdown(company.quarterEndsAtMs - serverNow))} ·{' '}
        {tr.stocks.freeFloat}: {formatShares(company.freeFloat)}
      </p>
      <h3 className="subhead">{tr.stocks.holders}</h3>
      <ul className="holder-list" data-testid="stock-holders">
        {company.holders.map((h, i) => (
          <li key={`${h.kind}-${h.id ?? h.name}-${i}`} className={h.you ? 'mine' : undefined}>
            <span className="holder-name">
              {h.name}
              {h.kind === 'rival' && <span className="tag">{tr.stocks.rivalTag}</span>}
              {h.you && <span className="tag tag-yellow">{tr.stocks.you}</span>}
            </span>
            <span className="holder-share">{ownershipText(company.symbol, h.shares)}</span>
          </li>
        ))}
      </ul>
      <p className="small" data-testid="stock-controller">
        <strong>{tr.stocks.controller}:</strong>{' '}
        {company.controller === null
          ? tr.stocks.noController
          : company.controller.you
            ? tr.stocks.youControl
            : company.controller.name}
      </p>
    </article>
  );
}

function StockTicket({ company, onFilled }: { company: StockView; onFilled: () => void }) {
  const { state, stockTrade } = useGame();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [text, setText] = useState('1000');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const symbol = company.symbol;
  const shares = parseShares(text);
  const held = state.shares[symbol].quantity;
  const quote =
    shares === null
      ? null
      : modelQuote(
          stockModel(company.fair),
          company.price,
          company.depth,
          side === 'buy' ? shares : -shares,
        );
  let blocked: string | null = null;
  if (shares === null) blocked = tr.stocks.quantity;
  else if (side === 'buy' && shares > company.freeFloat) blocked = tr.errors.FREE_FLOAT;
  else if (quote !== null && !quote.ok) blocked = tr.stocks.cap(formatShares(quote.maxQuantity));
  else if (side === 'sell' && shares > held) blocked = tr.errors.NOT_ENOUGH_HOLDINGS;
  else if (side === 'buy' && quote?.ok === true && quote.total > state.cash) {
    blocked = tr.errors.INSUFFICIENT_CASH;
  }
  const submit = async () => {
    if (shares === null) return;
    setBusy(true);
    const outcome = await stockTrade(symbol, side === 'buy' ? shares : -shares);
    setBusy(false);
    if (outcome.ok && outcome.fill !== null) {
      const filled = tr.stocks.filled(
        side === 'buy' ? tr.exchange.bought : tr.exchange.sold,
        formatShares(shares),
        formatTLFull(outcome.fill.total),
      );
      const control = outcome.fill.control
        ? ` ${side === 'buy' ? tr.stocks.tookControl(symbol) : tr.stocks.lostControl(symbol)}`
        : '';
      setResult({ ok: true, text: filled + control });
      onFilled();
    } else if (!outcome.ok && outcome.maxQuantity !== null) {
      setResult({ ok: false, text: tr.stocks.cap(formatShares(outcome.maxQuantity)) });
    } else {
      setResult(null);
    }
  };
  return (
    <article className="card order-ticket" data-testid="stock-ticket">
      <h2>
        {tr.stocks.trade} · {symbol}
      </h2>
      <div className="segmented" role="radiogroup" aria-label={tr.stocks.trade}>
        {(['buy', 'sell'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={side === s}
            className={side === s ? `active ${s}` : ''}
            onClick={() => {
              setSide(s);
              setResult(null);
            }}
          >
            {s === 'buy' ? tr.stocks.buy : tr.stocks.sell}
          </button>
        ))}
      </div>
      <label className="order-qty">
        {tr.stocks.quantity}
        <input
          inputMode="numeric"
          value={text}
          onChange={(e) => {
            setText(e.target.value.replace(/[^0-9]/g, ''));
            setResult(null);
          }}
        />
      </label>
      <dl className="order-preview" data-testid="stock-preview">
        <div>
          <dt>{tr.stocks.avgPrice}</dt>
          <dd>{quote?.ok === true ? formatTLFull(quote.avgPrice) : '—'}</dd>
        </div>
        <div>
          <dt>{side === 'buy' ? tr.stocks.youPay : tr.stocks.youGet}</dt>
          <dd data-testid="stock-total">{quote?.ok === true ? formatTLFull(quote.total) : '—'}</dd>
        </div>
        <div>
          <dt>{tr.stocks.impact}</dt>
          <dd>{quote?.ok === true ? formatChangeBp(quote.impactBp) : '—'}</dd>
        </div>
        <div>
          <dt>{tr.stocks.ownership}</dt>
          <dd>{ownershipText(symbol, held)}</dd>
        </div>
      </dl>
      {blocked !== null && shares !== null && <p className="small bad">{blocked}</p>}
      <button
        type="button"
        className={`primary${side === 'sell' ? ' sell' : ''}`}
        disabled={busy || blocked !== null}
        onClick={() => void submit()}
        data-testid="stock-submit"
      >
        {side === 'buy' ? tr.stocks.buy : tr.stocks.sell}
      </button>
      {result !== null && (
        <p className={`small ${result.ok ? 'good' : 'bad'}`} role="status">
          {result.text}
        </p>
      )}
      <p className="muted small">
        {side === 'buy'
          ? tr.stocks.floatLeft(formatShares(company.freeFloat))
          : tr.exchange.previewNote}
      </p>
    </article>
  );
}

/** Whole-percent payout control for the controlling shareholder. */
function PayoutCard({ company, onSaved }: { company: StockView; onSaved: () => void }) {
  const { server, token } = useGame();
  const [percent, setPercent] = useState(Math.round(company.payoutBp / 100));
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle');
  const save = async () => {
    try {
      await server.setPayout(token, company.symbol, percent * 100);
      setStatus('saved');
      onSaved();
    } catch {
      setStatus('failed');
    }
  };
  return (
    <article className="card" data-testid="payout-card">
      <h2>{tr.stocks.setPayout}</h2>
      <label className="order-qty">
        {tr.stocks.payout}: %{percent}
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={percent}
          onChange={(e) => {
            setPercent(Number(e.target.value));
            setStatus('idle');
          }}
        />
      </label>
      <p className="muted small">{tr.stocks.payoutHint}</p>
      <button type="button" className="primary" onClick={() => void save()}>
        {tr.stocks.savePayout}
      </button>
      {status !== 'idle' && (
        <p className={`small ${status === 'saved' ? 'good' : 'bad'}`} role="status">
          {status === 'saved' ? tr.stocks.payoutSaved : tr.errors.NOT_CONTROLLER}
        </p>
      )}
    </article>
  );
}

function SharePortfolio() {
  const { state } = useGame();
  const rows = STOCK_SYMBOLS.filter((s) => state.shares[s].quantity > 0n);
  return (
    <article className="card" data-testid="share-portfolio">
      <h2>{tr.stocks.portfolio}</h2>
      {rows.length === 0 ? (
        <p className="muted small">{tr.stocks.noShares}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{tr.stocks.company}</th>
                <th className="num">{tr.stocks.yourShares}</th>
                <th className="num">{tr.stocks.cost}</th>
                <th className="num">{tr.stocks.value}</th>
                <th className="num">{tr.stocks.profit}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((symbol) => {
                const h = state.shares[symbol];
                const value = h.quantity * state.stocks[symbol];
                const profit = value - h.cost;
                return (
                  <tr key={symbol}>
                    <td>{symbol}</td>
                    <td className="num">{formatShares(h.quantity)}</td>
                    <td className="num">{formatTL(h.cost)}</td>
                    <td className="num">{formatTL(value)}</td>
                    <td className={`num ${signedClass(profit)}`}>{formatTL(profit)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

const loadStocks = (server: GameServer, token: string) => server.stocks(token);

export function StocksView() {
  const board = useBoard(loadStocks);
  const now = useNow();
  const [symbol, setSymbol] = useState<StockSymbol>('MRCMT');
  if (board.data === null) {
    return (
      <p className="muted" data-testid="stocks-waiting">
        {board.failed ? tr.stocks.failed : tr.stocks.loading}
      </p>
    );
  }
  const company = board.data.companies.find((c) => c.symbol === symbol);
  if (company === undefined) return null;
  const serverNow = board.data.atMs + (now - board.fetchedAt);
  const refresh = () => void board.reload();
  return (
    <>
      <p className="muted small">{tr.stocks.intro}</p>
      <div className="exchange-grid">
        <CompanyList board={board.data} selected={symbol} onSelect={setSymbol} />
        <StockTicket key={symbol} company={company} onFilled={refresh} />
      </div>
      <div className="card-grid two">
        <CompanyCard company={company} serverNow={serverNow} />
        {company.controller?.you === true ? (
          <PayoutCard key={symbol} company={company} onSaved={refresh} />
        ) : (
          <SharePortfolio />
        )}
      </div>
      {company.controller?.you === true && <SharePortfolio />}
    </>
  );
}
