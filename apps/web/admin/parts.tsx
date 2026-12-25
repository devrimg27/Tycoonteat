/** Building blocks shared by the panel's pages. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { PanelError, type Panel } from './api';
import { errorText } from './text';

export interface PanelContextValue {
  panel: Panel;
  /** The session is over: back to the sign-in page. */
  onSignedOut: () => void;
  openPlayer: (id: string) => void;
}

export const PanelContext = createContext<PanelContextValue | null>(null);

export function usePanel(): PanelContextValue {
  const value = useContext(PanelContext);
  if (value === null) throw new Error('usePanel must be used inside PanelContext');
  return value;
}

export const REFRESH_MS = 15_000;

/** Loads a view now, again every REFRESH_MS and on `reload`. `load` must be stable. */
export function useView<T>(load: (panel: Panel) => Promise<T>) {
  const { panel, onSignedOut } = usePanel();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await load(panel);
      if (turn !== latest.current) return;
      setData(next);
      setError(null);
    } catch (e) {
      if (turn !== latest.current) return;
      const code = e instanceof PanelError ? e.message : 'INTERNAL';
      if (code === 'UNAUTHORIZED') onSignedOut();
      setError(code);
    }
  }, [panel, load, onSignedOut]);
  useEffect(() => {
    const turns = latest;
    const first = window.setTimeout(() => void reload(), 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void reload();
    }, REFRESH_MS);
    return () => {
      turns.current++;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [reload]);
  return { data, error, reload };
}

export function Problem({ code }: { code: string | null }) {
  if (code === null) return null;
  return (
    <p className="problem" role="alert">
      {errorText(code)}
    </p>
  );
}

/** What a filled-in form would do, or why it cannot be sent yet. */
export type Plan =
  | { ok: true; path: string; body: Record<string, unknown>; summary: string }
  | { ok: false; why: string | null };

/**
 * A form that acts: the button first shows in a sentence what will happen, and only the second
 * press does it. Each filled-in form has one id, so a double press or a retry acts once.
 */
export function ActForm({
  title,
  button,
  plan,
  onDone,
  danger = false,
  children,
}: {
  title?: string;
  button: string;
  plan: Plan;
  onDone: () => void;
  danger?: boolean;
  children?: ReactNode;
}) {
  const { panel, onSignedOut } = usePanel();
  const [asking, setAsking] = useState<Extract<Plan, { ok: true }> | null>(null);
  const [requestId, setRequestId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const ask = () => {
    if (!plan.ok) return;
    setRequestId(crypto.randomUUID());
    setError(null);
    setDone(false);
    setAsking(plan);
  };
  const run = async () => {
    if (asking === null || busy) return;
    setBusy(true);
    try {
      await panel.act(asking.path, requestId, asking.body);
      setAsking(null);
      setDone(true);
      onDone();
    } catch (e) {
      const code = e instanceof PanelError ? e.message : 'INTERNAL';
      if (code === 'UNAUTHORIZED') onSignedOut();
      setError(code);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="act"
      aria-label={title ?? button}
      onSubmit={(e) => {
        e.preventDefault();
        ask();
      }}
    >
      {title !== undefined && <h3>{title}</h3>}
      <fieldset disabled={asking !== null}>{children}</fieldset>
      {asking === null ? (
        <>
          <button type="submit" className={danger ? 'danger' : 'primary'} disabled={!plan.ok}>
            {button}
          </button>
          {!plan.ok && plan.why !== null && <p className="hint">{plan.why}</p>}
          {done && (
            <p className="done" role="status">
              Yapıldı.
            </p>
          )}
        </>
      ) : (
        <div className="confirm" role="group" aria-label="Onay">
          <p>{asking.summary}</p>
          <Problem code={error} />
          <div className="row">
            <button
              type="button"
              className={danger ? 'danger' : 'primary'}
              disabled={busy}
              onClick={() => void run()}
            >
              Evet, yap
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(null)}>
              Vazgeç
            </button>
          </div>
        </div>
      )}
    </form>
  );
}

export function Field({
  label,
  value,
  onChange,
  max,
  hint,
  numeric = false,
  long = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  hint?: string;
  numeric?: boolean;
  /** A sentence: room for two lines. */
  long?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {long ? (
        <textarea
          value={value}
          maxLength={max}
          rows={3}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          value={value}
          maxLength={max}
          inputMode={numeric ? 'numeric' : 'text'}
          onChange={(e) => onChange(numeric ? e.target.value.replace(/\D/g, '') : e.target.value)}
        />
      )}
      {hint !== undefined && <small>{hint}</small>}
    </label>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {note !== undefined && <small>{note}</small>}
    </div>
  );
}
