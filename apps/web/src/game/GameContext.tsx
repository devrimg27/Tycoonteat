/**
 * Holds the game state for the UI: loads the local save, advances it by the real time that passed
 * while the game was closed, keeps the clock running and persists the state to IndexedDB.
 */
import {
  createContext,
  useCallback,
  useContext,
  startTransition,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  GameError,
  advance,
  checkMilestones,
  collectIncome,
  loadGame,
  newGame,
  runManagers,
  saveGame,
  type GameErrorCode,
  type GameState,
} from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import type { SaveStorage } from './storage';

/** How often the running clock advances the state (real ms). */
export const TICK_MS = 1_000;
/** How often the state is written to storage while running (real ms). */
export const AUTOSAVE_MS = 10_000;

export interface GameApi {
  state: GameState;
  /** Applies a reducer; a GameError is shown as a non-blocking notice instead of thrown. */
  act: (reducer: (state: GameState) => GameState) => void;
  /** Last action error, if any (cleared on the next successful action). */
  error: GameErrorCode | null;
  dismissError: () => void;
}

const GameContext = createContext<GameApi | null>(null);

/**
 * Lets game time pass: events from advance(), then rent in and payroll out (analytic, so how often
 * this runs never changes the totals), then the milestone check.
 */
export function passTime(state: GameState, elapsedMs: number): GameState {
  return checkMilestones(collectIncome(advance(state, elapsedMs)));
}

/** Restores the saved game advanced to `nowRealMs`, or starts a new one. */
export async function restoreOrCreate(
  storage: SaveStorage,
  nowRealMs: number,
  seed: number,
): Promise<GameState> {
  const stored = await storage.load();
  if (stored === null) {
    return newGame({ seed, companyName: tr.defaultCompanyName });
  }
  const elapsed = Math.max(0, Math.floor(nowRealMs - stored.savedAtRealMs));
  return passTime(loadGame(stored.json), elapsed);
}

/** Random 32-bit seed for a new game. */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

export interface GameProviderProps {
  storage: SaveStorage;
  children: ReactNode;
  /** Real clock; injectable for tests. */
  now?: () => number;
  seed?: () => number;
}

export function GameProvider({
  storage,
  children,
  now = Date.now,
  seed = randomSeed,
}: GameProviderProps) {
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<GameErrorCode | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const lastTickRef = useRef(0);

  const persist = useCallback(() => {
    const current = stateRef.current;
    if (current !== null) {
      void storage.save({ json: saveGame(current), savedAtRealMs: lastTickRef.current });
    }
  }, [storage]);

  useEffect(() => {
    let cancelled = false;
    const start = now();
    void restoreOrCreate(storage, start, seed()).then((restored) => {
      if (cancelled) return;
      lastTickRef.current = start;
      stateRef.current = restored;
      setState(restored);
      persist();
    });
    return () => {
      cancelled = true;
    };
  }, [storage, now, seed, persist]);

  const ready = state !== null;
  useEffect(() => {
    if (!ready) return;
    const tick = window.setInterval(() => {
      const t = now();
      const elapsed = Math.max(0, Math.floor(t - lastTickRef.current));
      lastTickRef.current = t;
      const current = stateRef.current;
      if (current === null) return;
      // The next state is computed here, from the ref every action also reads and writes, and
      // handed to React as a value: a transition may be rendered late or twice, but it never
      // recomputes the game from an older state.
      const next = passTime(current, elapsed);
      stateRef.current = next;
      // A transition lets React render the new second in slices, so animations keep their frames.
      startTransition(() => setState(next));
    }, TICK_MS);
    const save = window.setInterval(persist, AUTOSAVE_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') persist();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', persist);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(save);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', persist);
    };
  }, [ready, now, persist]);

  const act = useCallback(
    (reducer: (s: GameState) => GameState) => {
      const current = stateRef.current;
      if (current === null) return;
      try {
        // Managers react right after every player action (see runManagers in game-core).
        const next = checkMilestones(runManagers(reducer(current)));
        stateRef.current = next;
        setState(next);
        setError(null);
        persist();
      } catch (e) {
        if (e instanceof GameError) {
          setError(e.code);
          return;
        }
        throw e;
      }
    },
    [persist],
  );

  const dismissError = useCallback(() => setError(null), []);

  if (state === null) {
    return <div className="loading">{tr.loading}</div>;
  }
  return (
    <GameContext.Provider value={{ state, act, error, dismissError }}>
      {children}
    </GameContext.Provider>
  );
}

/** The game API of the surrounding GameProvider. */
export function useGame(): GameApi {
  const api = useContext(GameContext);
  if (api === null) {
    throw new Error('useGame must be used inside GameProvider');
  }
  return api;
}
