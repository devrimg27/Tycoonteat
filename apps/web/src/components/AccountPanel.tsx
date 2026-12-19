/** Şirketim → Hesap: the account the game is saved under, linking it and switching devices. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useGame, type ErrorCode } from '../game/GameContext';
import { tr } from '../i18n/tr';
import { errorText } from './ErrorNotice';
import { Icon } from './Icon';
import { NotifyCard } from './NotifyCard';

/** A small email + password form. Shows the server's answer below the button. */
function CredentialsForm({
  submit,
  label,
  done,
  testId,
}: {
  submit: (email: string, password: string) => Promise<ErrorCode | null>;
  label: string;
  done: string | null;
  testId: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const error = await submit(email, password);
    setBusy(false);
    setResult(
      error === null
        ? done === null
          ? null
          : { ok: true, text: done }
        : { ok: false, text: errorText(error) },
    );
  };
  return (
    <form className="account-form" onSubmit={(e) => void onSubmit(e)} data-testid={testId}>
      <label>
        {tr.account.email}
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>
      <label>
        {tr.account.password}
        <input
          type="password"
          autoComplete={testId === 'link-form' ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? tr.account.working : label}
      </button>
      {result !== null && (
        <p className={`small ${result.ok ? 'good' : 'bad'}`} role="status">
          {result.text}
        </p>
      )}
    </form>
  );
}

interface GoogleId {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (r: { credential: string }) => void;
      }): void;
      renderButton(parent: HTMLElement, options: Record<string, string>): void;
    };
  };
}

const GSI_SRC = 'https://accounts.google.com/gsi/client';

/** Loads Google Identity Services once. */
function loadGoogle(): Promise<GoogleId> {
  const w = window as unknown as { google?: GoogleId };
  if (w.google !== undefined) return Promise.resolve(w.google);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GSI_SRC;
    script.async = true;
    script.onload = () =>
      w.google === undefined ? reject(new Error('no google')) : resolve(w.google);
    script.onerror = () => reject(new Error('Google sign-in could not load'));
    document.head.appendChild(script);
  });
}

/** Google's own sign-in button; its ID token goes to our server, which checks it with Google's keys. */
function GoogleSignIn({ clientId }: { clientId: string }) {
  const { signInWithGoogle } = useGame();
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadGoogle().then(
      (google) => {
        if (cancelled || ref.current === null) return;
        google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            void signInWithGoogle(response.credential).then((code) =>
              setError(code === null ? null : errorText(code)),
            );
          },
        });
        google.accounts.id.renderButton(ref.current, {
          theme: 'outline',
          size: 'large',
          locale: 'tr',
        });
      },
      () => {
        if (!cancelled) setError(tr.errors.NETWORK);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [clientId, signInWithGoogle]);
  return (
    <div>
      <div ref={ref} />
      {error !== null && <p className="small bad">{error}</p>}
    </div>
  );
}

export function AccountPanel() {
  const { account, linkEmail, loginEmail, signOut } = useGame();
  return (
    <div className="account-grid">
      <article className="card" data-testid="account-card">
        <h2>
          <Icon name="people" size={18} /> {tr.account.title}
        </h2>
        {account.guest ? (
          <p className="notice warning small" data-testid="account-status">
            {tr.account.guest}
          </p>
        ) : (
          <div data-testid="account-status">
            {account.email !== null && <p>{tr.account.emailLinked(account.email)}</p>}
            {account.google && <p>{tr.account.googleLinked}</p>}
            <p className="muted small">{tr.account.savedOnServer}</p>
          </div>
        )}
        {account.email === null && (
          <>
            <h3>{tr.account.linkTitle}</h3>
            <p className="muted small">{tr.account.linkHint}</p>
            <CredentialsForm
              submit={linkEmail}
              label={tr.account.link}
              done={tr.account.linked}
              testId="link-form"
            />
          </>
        )}
        {account.googleClientId !== null && !account.google && (
          <>
            <h3>{tr.account.google}</h3>
            <p className="muted small">{tr.account.googleHint}</p>
            <GoogleSignIn clientId={account.googleClientId} />
          </>
        )}
        {!account.guest && (
          <>
            <button type="button" className="ghost" onClick={() => void signOut()}>
              {tr.account.signOut}
            </button>
            <p className="muted small">{tr.account.signOutHint}</p>
          </>
        )}
      </article>
      <article className="card">
        <h2>{tr.account.loginTitle}</h2>
        <p className="muted small">{tr.account.loginHint}</p>
        {account.guest && <p className="small bad">{tr.account.loginGuestWarning}</p>}
        <CredentialsForm
          submit={loginEmail}
          label={tr.account.login}
          done={null}
          testId="login-form"
        />
      </article>
      <NotifyCard />
    </div>
  );
}
