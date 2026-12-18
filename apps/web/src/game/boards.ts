/**
 * Shared boards the server computes for everyone (rich list, stock market, tenders, weekly
 * challenge): fetched with this device's token and refreshed while the screen is visible.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameServer } from './api';
import { useGame } from './GameContext';

/** How often a board refreshes while visible (real ms). */
export const BOARD_MS = 10_000;

export interface Board<T> {
  data: T | null;
  /** The last refresh failed (the previous data, if any, stays on screen). */
  failed: boolean;
  /** Local time (Date.now) when `data` arrived, to run server clocks forward between refreshes. */
  fetchedAt: number;
  reload: () => Promise<void>;
}

/**
 * Loads a board now and every `intervalMs` while the page is visible. `load` must be stable (a
 * module-level function), or the board reloads on every render.
 */
export function useBoard<T>(
  load: (server: GameServer, token: string) => Promise<T>,
  intervalMs: number = BOARD_MS,
): Board<T> {
  const { server, token } = useGame();
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [fetchedAt, setFetchedAt] = useState(0);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const next = await load(server, token);
      if (!alive.current) return;
      setData(next);
      setFetchedAt(Date.now());
      setFailed(false);
    } catch {
      if (alive.current) setFailed(true);
    }
  }, [load, server, token]);

  useEffect(() => {
    alive.current = true;
    // The first load runs on the next task, after the effect has finished.
    const first = window.setTimeout(() => void reload(), 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void reload();
    }, intervalMs);
    return () => {
      alive.current = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [reload, intervalMs]);

  return { data, failed, fetchedAt, reload };
}

/** "2 sa 05 dk", "4 dk 09 sn" or "12 sn" until `targetMs`. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} sa ${String(m).padStart(2, '0')} dk`;
  if (m > 0) return `${m} dk ${String(s).padStart(2, '0')} sn`;
  return `${s} sn`;
}

/** Whole minutes left, rounded up: "1 sa 05 dk", "12 dk". */
export function formatMinutesLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} sa ${String(m).padStart(2, '0')} dk` : `${m} dk`;
}

/** The current real time, ticking every `stepMs`. */
export function useNow(stepMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [stepMs]);
  return now;
}
