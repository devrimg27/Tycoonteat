/**
 * Piyasa → Döviz ve emtia: the shared market. Live quotes with a one-hour line, an order ticket
 * with a preview of the fill (packages/economy's formula on the live price and depth), the
 * company's positions and the market news.
 */
import { useState } from 'react';
import {
  MARKET_ASSETS,
  constructionCostIndexBp,
  formatTL,
  formatTLFull,
  positionLimit,
  quoteOrder,
  type MarketAsset,
} from '@tycoon/economy';
import { useGame } from '../game/GameContext';
import { changeBp, formatChangeBp, formatLots, formatQuote, newsText } from '../game/exchange';
import { useMarket, type MarketSnapshot } from '../game/marketFeed';
import { tr } from '../i18n/tr';
import { Sparkline } from './Sparkline';

function clock(atMs: number): string {
  const d = new Date(atMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function signedClass(value: bigint | number): string {
  return value > 0 ? 'good' : value < 0 ? 'bad' : '';
}

/** Whole lots typed by the player, or null. */
function parseLots(text: string): bigint | null {
  return /^[1-9][0-9]{0,11}$/.test(text) ? BigInt(text) : null;
}

function QuoteBoard({
  snapshot,
  selected,
  onSelect,
}: {
  snapshot: MarketSnapshot;
  selected: MarketAsset;
  onSelect: (asset: MarketAsset) => void;
}) {
  const { state } = useGame();
  return (
    <article className="card quote-board">
      <h2>{tr.exchange.title}</h2>
      <ul>
        {MARKET_ASSETS.map((asset) => {
          const price = snapshot.prices[asset];
          const history = snapshot.history[asset];
          const change = changeBp(history, price);
          const held = state.holdings[asset].quantity;
          return (
            <li key={asset}>
              <button
                type="button"
                className={`quote${asset === selected ? ' active' : ''}`}
                aria-pressed={asset === selected}
                onClick={() => onSelect(asset)}
                data-testid={`quote-${asset}`}
              >
                <span className="quote-name">
                  <strong>{tr.exchange.pairs[asset]}</strong>
                  <span className="muted small">
                    {held > 0n
                      ? `${tr.exchange.held}: ${formatLots(asset, held)}`
                      : tr.exchange.assets[asset]}
                  </span>
                </span>
                <Sparkline values={[...history.map(([, p]) => p), price]} />
                <span className="quote-price">
                  <strong data-testid={`price-${asset}`}>{formatQuote(asset, price)}</strong>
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

function OrderTicket({ snapshot, asset }: { snapshot: MarketSnapshot; asset: MarketAsset }) {
  const { state, trade } = useGame();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [text, setText] = useState('10');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const lots = parseLots(text);
  const held = state.holdings[asset].quantity;
  const price = snapshot.prices[asset];
  const depth = snapshot.depths[asset];
  const quote =
    lots === null ? null : quoteOrder(asset, price, depth, side === 'buy' ? lots : -lots);
  const limitLeft = positionLimit(asset) - held;
  let blocked: string | null = null;
  if (lots === null) blocked = tr.exchange.quantity(tr.exchange.lot[asset]);
  else if (quote !== null && !quote.ok)
    blocked = tr.exchange.cap(formatLots(asset, quote.maxQuantity));
  else if (side === 'sell' && lots > held) blocked = tr.errors.NOT_ENOUGH_HOLDINGS;
  else if (side === 'buy' && lots > limitLeft) blocked = tr.errors.POSITION_LIMIT;
  else if (side === 'buy' && quote?.ok === true && quote.total > state.cash) {
    blocked = tr.errors.INSUFFICIENT_CASH;
  }
  const submit = async () => {
    if (lots === null) return;
    setBusy(true);
    const outcome = await trade(asset, side === 'buy' ? lots : -lots);
    setBusy(false);
    if (outcome.ok && outcome.fill !== null) {
      setResult({
        ok: true,
        text: tr.exchange.filled(
          side === 'buy' ? tr.exchange.bought : tr.exchange.sold,
          formatLots(asset, lots),
          formatTLFull(outcome.fill.total),
        ),
      });
    } else if (!outcome.ok && outcome.maxQuantity !== null) {
      setResult({ ok: false, text: tr.exchange.cap(formatLots(asset, outcome.maxQuantity)) });
    } else {
      setResult(null);
    }
  };
  return (
    <article className="card order-ticket" data-testid="order-ticket">
      <h2>
        {tr.exchange.trade} · {tr.exchange.pairs[asset]}
      </h2>
      <div className="segmented" role="radiogroup" aria-label={tr.exchange.trade}>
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
            {s === 'buy' ? tr.exchange.buy : tr.exchange.sell}
          </button>
        ))}
      </div>
      <label className="order-qty">
        {tr.exchange.quantity(tr.exchange.lot[asset])}
        <input
          inputMode="numeric"
          value={text}
          onChange={(e) => {
            setText(e.target.value.replace(/[^0-9]/g, ''));
            setResult(null);
          }}
        />
      </label>
      <dl className="order-preview" data-testid="order-preview">
        <div>
          <dt>{tr.exchange.avgPrice}</dt>
          <dd>{quote?.ok === true ? formatQuote(asset, quote.avgPrice) : '—'}</dd>
        </div>
        <div>
          <dt>{side === 'buy' ? tr.exchange.youPay : tr.exchange.youGet}</dt>
          <dd data-testid="order-total">{quote?.ok === true ? formatTLFull(quote.total) : '—'}</dd>
        </div>
        <div>
          <dt>{tr.exchange.impact}</dt>
          <dd>{quote?.ok === true ? formatChangeBp(quote.impactBp) : '—'}</dd>
        </div>
        <div>
          <dt>{tr.exchange.held}</dt>
          <dd>{formatLots(asset, held)}</dd>
        </div>
      </dl>
      {blocked !== null && lots !== null && <p className="small bad">{blocked}</p>}
      <button
        type="button"
        className={`primary${side === 'sell' ? ' sell' : ''}`}
        disabled={busy || blocked !== null}
        onClick={() => void submit()}
        data-testid="trade-submit"
      >
        {side === 'buy' ? tr.exchange.buy : tr.exchange.sell}
      </button>
      {result !== null && (
        <p className={`small ${result.ok ? 'good' : 'bad'}`} role="status">
          {result.text}
        </p>
      )}
      <p className="muted small">
        {side === 'buy'
          ? tr.exchange.limitLeft(formatLots(asset, limitLeft))
          : tr.exchange.previewNote}
      </p>
    </article>
  );
}

function Portfolio({ snapshot }: { snapshot: MarketSnapshot }) {
  const { state } = useGame();
  const rows = MARKET_ASSETS.filter((a) => state.holdings[a].quantity > 0n);
  return (
    <article className="card" data-testid="portfolio">
      <h2>{tr.exchange.portfolio}</h2>
      {rows.length === 0 ? (
        <p className="muted small">{tr.exchange.noHoldings}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{tr.exchange.asset}</th>
                <th className="num">{tr.exchange.amount}</th>
                <th className="num">{tr.exchange.cost}</th>
                <th className="num">{tr.exchange.value}</th>
                <th className="num">{tr.exchange.profit}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((asset) => {
                const h = state.holdings[asset];
                const value = h.quantity * snapshot.prices[asset];
                const profit = value - h.cost;
                return (
                  <tr key={asset}>
                    <td>{tr.exchange.assets[asset]}</td>
                    <td className="num">{formatLots(asset, h.quantity)}</td>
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

function News({ snapshot }: { snapshot: MarketSnapshot }) {
  return (
    <article className="card" data-testid="market-news">
      <h2>{tr.exchange.news}</h2>
      {snapshot.news.length === 0 ? (
        <p className="muted small">{tr.exchange.noNews}</p>
      ) : (
        <ul className="news-list">
          {snapshot.news.slice(0, 6).map((item) => (
            <li key={item.id}>
              <span className="muted small">{clock(item.atMs)}</span> {newsText(item)}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function ExchangeView() {
  const { snapshot, status } = useMarket();
  const [asset, setAsset] = useState<MarketAsset>('usd_try');
  if (snapshot === null) {
    return (
      <p className="muted" data-testid="market-waiting">
        {tr.exchange.waiting}
      </p>
    );
  }
  const index = constructionCostIndexBp(snapshot.prices);
  return (
    <>
      <div className="exchange-head">
        <span className={`live-dot ${status}`} data-testid="feed-status">
          {status === 'live'
            ? tr.exchange.live
            : status === 'offline'
              ? tr.exchange.offline
              : tr.exchange.connecting}
        </span>
        <span className="muted small">{tr.exchange.players(snapshot.activePlayers)}</span>
        <span className="chip" title={tr.exchange.costIndexHint} data-testid="cost-index">
          {tr.exchange.costIndex}: {formatChangeBp(index - 10_000)}
        </span>
      </div>
      <p className="muted small">{tr.exchange.intro}</p>
      <div className="exchange-grid">
        <QuoteBoard snapshot={snapshot} selected={asset} onSelect={setAsset} />
        <OrderTicket key={asset} snapshot={snapshot} asset={asset} />
      </div>
      <div className="card-grid two">
        <Portfolio snapshot={snapshot} />
        <News snapshot={snapshot} />
      </div>
    </>
  );
}
