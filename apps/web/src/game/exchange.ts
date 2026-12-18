/** Display helpers for the shared market: quotes, amounts, changes and news sentences. */
import { MARKET, formatTLFull, groupThousands, type MarketAsset } from '@tycoon/economy';
import { tr } from '../i18n/tr';
import type { MarketNews } from './marketFeed';

const FX: readonly MarketAsset[] = ['usd_try', 'eur_try'];

export function isFx(asset: MarketAsset): boolean {
  return FX.includes(asset);
}

/** Price of one unit: FX with four decimals ("₺42,5000"), others in lira ("₺5.450"). */
export function formatQuote(asset: MarketAsset, lotPrice: bigint): string {
  const lot = MARKET.assets[asset].lotSize;
  if (!isFx(asset)) return formatTLFull(lotPrice / lot);
  // Kuruş per 1,000 units → lira with four decimals.
  const tenThousandths = (lotPrice * 100n) / lot;
  const whole = tenThousandths / 10_000n;
  const frac = (tenThousandths % 10_000n).toString().padStart(4, '0');
  return `₺${groupThousands(whole.toString())},${frac}`;
}

/** An amount of lots with its unit: "250 bin $", "1.200 gram". */
export function formatLots(asset: MarketAsset, lots: bigint): string {
  return `${groupThousands(lots.toString())} ${tr.exchange.lot[asset]}`;
}

/** Signed percent with two decimals: 123 → "+%1,23", -5 → "−%0,05". */
export function formatChangeBp(bp: number): string {
  const sign = bp > 0 ? '+' : bp < 0 ? '−' : '';
  const abs = Math.abs(bp);
  return `${sign}%${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/** Change from the first chart point to `price`, in bp. */
export function changeBp(history: readonly [number, bigint][], price: bigint): number {
  const first = history[0]?.[1];
  if (first === undefined || first === 0n) return 0;
  return Number(((price - first) * 10_000n) / first);
}

/** Dollar size in words: "2 milyar dolarlık", "350 milyon dolarlık", "45 bin dolarlık". */
export function usdSize(cents: bigint): string {
  const dollars = cents / 100n;
  const units = [
    ['milyar', 1_000_000_000n],
    ['milyon', 1_000_000n],
    ['bin', 1_000n],
  ] as const;
  for (const [word, size] of units) {
    if (dollars >= size) {
      const tenths = (dollars * 10n) / size;
      const text =
        tenths % 10n === 0n || tenths >= 1_000n
          ? groupThousands((tenths / 10n).toString())
          : `${tenths / 10n},${tenths % 10n}`;
      return tr.exchange.size(text, word);
    }
  }
  return tr.exchange.sizeDollars(dollars.toString());
}

/** One-decimal percent of a move: 300 → "%3", 125 → "%1,2" (rounded toward zero). */
function movePercent(bp: number): string {
  const tenths = Math.floor(Math.abs(bp) / 10);
  return tenths % 10 === 0 ? `%${tenths / 10}` : `%${Math.floor(tenths / 10)},${tenths % 10}`;
}

/** The ticker sentence of a market news item. */
export function newsText(item: MarketNews): string {
  const noun = tr.exchange.noun[item.asset];
  const what = isFx(item.asset) ? tr.exchange.rate : tr.exchange.price;
  const buy = item.side === 'buy';
  const move = movePercent(item.moveBp);
  return item.kind === 'trade'
    ? tr.exchange.newsTrade(usdSize(item.usdCents), noun, buy, what, move)
    : tr.exchange.newsIntervention(noun, buy, what, move);
}
