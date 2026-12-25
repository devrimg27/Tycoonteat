/**
 * "Sen yokken": when the app comes back to the foreground (or starts again after the system closed
 * it in the background), the game is fetched at once and a card sums up what changed since the
 * player last saw it. Going to the background also schedules the opted-in construction notices.
 */
import { formatTL } from '@tycoon/economy';
import {
  awaySummary,
  awayWorthShowing,
  loadGame,
  saveGame,
  type AwaySummary,
  type GameState,
} from '@tycoon/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';
import { useBackLayer } from '../native/back';
import { useBridge, useLastSeen } from '../native/BridgeContext';
import { scheduleNotices } from '../native/notices';
import { Icon } from './Icon';

function signed(amount: bigint): string {
  return `${amount > 0n ? '+' : ''}${formatTL(amount)}`;
}

function tone(amount: bigint): string {
  if (amount > 0n) return 'good';
  if (amount < 0n) return 'bad';
  return '';
}

/** The lines of the card, in order of importance. */
export function awayLines(summary: AwaySummary): string[] {
  const lines: string[] = [];
  if (summary.finishedProjects.length > 0) {
    lines.push(tr.away.finished(summary.finishedProjects.length));
  }
  if (summary.unitsSold > 0) {
    lines.push(tr.away.sold(summary.unitsSold, formatTL(summary.salesTotal)));
  }
  if (summary.rentTotal > 0n) lines.push(tr.away.rent(formatTL(summary.rentTotal)));
  if (summary.facilitiesOpened > 0) lines.push(tr.away.facilitiesOpened(summary.facilitiesOpened));
  if (summary.facilityIncome > 0n)
    lines.push(tr.away.facilityIncome(formatTL(summary.facilityIncome)));
  if (summary.wasteIncome > 0n) lines.push(tr.away.wasteIncome(formatTL(summary.wasteIncome)));
  if (summary.dividendTotal > 0n) lines.push(tr.away.dividend(formatTL(summary.dividendTotal)));
  if (summary.contractsDone > 0) lines.push(tr.away.contracts(summary.contractsDone));
  if (summary.rivalPurchases > 0) lines.push(tr.away.rivals(summary.rivalPurchases));
  if (summary.problems > 0) lines.push(tr.away.problems(summary.problems));
  if (summary.siteEvents > 0) lines.push(tr.away.siteEvents(summary.siteEvents));
  return lines;
}

export function AwayCard({
  storage = localStorage,
}: {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}) {
  const { state, slot, account, refresh } = useGame();
  const bridge = useBridge();
  const lastSeen = useLastSeen();
  const [summary, setSummary] = useState<AwaySummary | null>(null);
  /** The game on screen, for the background handler. */
  const seen = useRef<{ state: GameState; slot: string; accountId: string } | null>(null);
  useEffect(() => {
    seen.current = { state, slot, accountId: account.accountId };
  }, [state, slot, account.accountId]);
  /** The game when the app went to the background, until it comes back. */
  const before = useRef<GameState | null>(null);

  const show = useCallback((from: GameState, to: GameState) => {
    const next = awaySummary(from, to);
    if (awayWorthShowing(next)) setSummary(next);
  }, []);

  // A start after the system closed the app in the background: compare with what was kept.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void lastSeen
      .load()
      .then(async (kept) => {
        if (kept === null) return;
        await lastSeen.clear();
        const now = seen.current;
        if (now === null || now.slot !== 'main' || kept.accountId !== now.accountId) return;
        show(loadGame(kept.json), now.state);
      })
      .catch(() => undefined);
  }, [lastSeen, show]);

  useEffect(() => {
    const offPause = bridge.onPause(() => {
      const now = seen.current;
      if (now === null || now.slot !== 'main') return;
      before.current = now.state;
      void lastSeen
        .save({ accountId: now.accountId, json: saveGame(now.state) })
        .catch(() => undefined);
      if (bridge.notifier !== null) {
        void scheduleNotices(bridge.notifier, storage, now.state, Date.now()).catch(
          () => undefined,
        );
      }
    });
    const offResume = bridge.onResume(() => {
      const from = before.current;
      before.current = null;
      void bridge.notifier?.cancelAll().catch(() => undefined);
      void lastSeen.clear().catch(() => undefined);
      if (from === null) return;
      void refresh()
        .then((to) => {
          if (seen.current?.slot === 'main') show(from, to);
        })
        .catch(() => undefined);
    });
    return () => {
      offPause();
      offResume();
    };
  }, [bridge, lastSeen, refresh, show, storage]);

  const close = useCallback(() => setSummary(null), []);
  useBackLayer(summary !== null, close);
  if (summary === null) return null;
  const lines = awayLines(summary);
  return (
    <div className="milestone-backdrop" onClick={close}>
      <div
        className="away-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="away-title"
        data-testid="away-card"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <Icon name="day" size={20} />
          <div>
            <h2 id="away-title">{tr.away.title}</h2>
            {summary.days > 0 && <span data-testid="away-days">{tr.away.days(summary.days)}</span>}
          </div>
        </header>
        <dl className="away-money">
          <div>
            <dt>{tr.away.cash}</dt>
            <dd className={tone(summary.cashDelta)} data-testid="away-cash">
              {signed(summary.cashDelta)}
            </dd>
          </div>
          <div>
            <dt>{tr.away.netWorth}</dt>
            <dd className={tone(summary.netWorthDelta)} data-testid="away-worth">
              {signed(summary.netWorthDelta)}
            </dd>
          </div>
        </dl>
        {lines.length > 0 ? (
          <ul className="away-lines">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">{tr.away.quiet}</p>
        )}
        <button type="button" className="primary" onClick={close}>
          {tr.away.close}
        </button>
      </div>
    </div>
  );
}
