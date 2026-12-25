import { useCallback, useMemo, useState } from 'react';
import type { Panel } from './api';
import { PanelError } from './api';
import { LogPage } from './LogPage';
import { NoticesPage } from './NoticesPage';
import { OverviewPage } from './OverviewPage';
import { PanelContext, Problem } from './parts';
import { PlayerPage } from './PlayerPage';
import { PlayersPage } from './PlayersPage';
import { SalesPage } from './SalesPage';

const PAGES = [
  ['overview', 'Genel durum'],
  ['players', 'Oyuncular'],
  ['notices', 'Duyuru, bakım, hediye'],
  ['sales', 'Satışlar'],
  ['log', 'İşlem kaydı'],
] as const;
type PageId = (typeof PAGES)[number][0];

function SignIn({ panel, onSignedIn }: { panel: Panel; onSignedIn: () => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const signIn = async () => {
    try {
      await panel.signIn(name, password);
      onSignedIn();
    } catch (e) {
      setError(e instanceof PanelError ? e.message : 'INTERNAL');
    }
  };
  return (
    <form
      className="sign-in card"
      onSubmit={(e) => {
        e.preventDefault();
        void signIn();
      }}
    >
      <h1>Yönetim paneli</h1>
      <label className="field">
        <span>Adın (işlem kaydına yazılır)</span>
        <input value={name} maxLength={30} autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Şifre</span>
        <input
          type="password"
          value={password}
          autoComplete="current-password"
          onChange={(e) => setPassword(e.target.value)}
        />
        <small>Şifreyi 8-PANEL.bat penceresi gösterir.</small>
      </label>
      <Problem code={error} />
      <button type="submit" className="primary" disabled={name.trim() === '' || password === ''}>
        Giriş yap
      </button>
    </form>
  );
}

export function AdminApp({ panel }: { panel: Panel }) {
  const [signedIn, setSignedIn] = useState(() => panel.signedIn());
  const [page, setPage] = useState<PageId>('overview');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const onSignedOut = useCallback(() => setSignedIn(false), []);
  const openPlayer = useCallback((id: string) => {
    setPage('players');
    setPlayerId(id);
  }, []);
  const context = useMemo(
    () => ({ panel, onSignedOut, openPlayer }),
    [panel, onSignedOut, openPlayer],
  );
  if (!signedIn) return <SignIn panel={panel} onSignedIn={() => setSignedIn(true)} />;
  return (
    <PanelContext.Provider value={context}>
      <div className="shell">
        <nav>
          <h1>Yönetim</h1>
          {PAGES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={page === id ? 'page' : undefined}
              onClick={() => {
                setPage(id);
                setPlayerId(null);
              }}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="sign-out"
            onClick={() => void panel.signOut().then(onSignedOut)}
          >
            Çıkış
          </button>
        </nav>
        <main>
          {page === 'overview' && <OverviewPage />}
          {/* The search stays as it was when the player's page closes. */}
          {page === 'players' && <PlayersPage hidden={playerId !== null} />}
          {page === 'players' && playerId !== null && (
            <PlayerPage key={playerId} id={playerId} onBack={() => setPlayerId(null)} />
          )}
          {page === 'notices' && <NoticesPage />}
          {page === 'sales' && <SalesPage />}
          {page === 'log' && <LogPage />}
        </main>
      </div>
    </PanelContext.Provider>
  );
}
