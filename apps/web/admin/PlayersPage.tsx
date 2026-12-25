import { useCallback, useState } from 'react';
import type { FoundPlayer, Panel } from './api';
import { useNow } from '../src/game/boards';
import { Problem, REFRESH_MS, usePanel, useView } from './parts';
import { ago, money } from './text';

export function accountText(p: Pick<FoundPlayer, 'email' | 'google'>): string {
  return p.email ?? (p.google ? 'Google hesabı' : 'misafir');
}

export function PlayersPage({ hidden }: { hidden: boolean }) {
  const { openPlayer } = usePanel();
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const load = useCallback((panel: Panel) => panel.findPlayers(query), [query]);
  const { data, error } = useView(load);
  const now = useNow(REFRESH_MS);
  return (
    <div hidden={hidden}>
      <h2>Oyuncular</h2>
      <form
        className="row search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(typed);
        }}
      >
        <input
          value={typed}
          maxLength={100}
          placeholder="Şirket adı ya da e-posta"
          aria-label="Şirket adı ya da e-posta"
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="primary">
          Ara
        </button>
      </form>
      <Problem code={error} />
      {data !== null && data.length === 0 && <p>Kimse bulunamadı.</p>}
      {data !== null && data.length > 0 && (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Şirket</th>
                <th>Hesap</th>
                <th className="num">Servet</th>
                <th>Son giriş</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button type="button" className="link" onClick={() => openPlayer(p.id)}>
                      {p.companyName}
                    </button>
                  </td>
                  <td>{accountText(p)}</td>
                  <td className="num">{money(p.netWorth)}</td>
                  <td>{ago(p.lastSeenAtMs, now)}</td>
                  <td>
                    {p.ban !== null && <span className="tag bad">kapalı</span>}
                    {p.hidden && <span className="tag">gizli</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">En son giren 50 kişi gösterilir. Aradığın yoksa daha uzun yaz.</p>
    </div>
  );
}
