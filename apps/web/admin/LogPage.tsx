import { useState } from 'react';
import type { LogEntry, Panel } from './api';
import { PanelError } from './api';
import { Problem, usePanel, useView } from './parts';
import { date, logText } from './text';

export function LogTable({ entries }: { entries: LogEntry[] }) {
  const { openPlayer } = usePanel();
  if (entries.length === 0) return <p className="hint">Kayıt yok.</p>;
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            <th>Zaman</th>
            <th>Kim</th>
            <th>Ne yaptı</th>
            <th>Sebep</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="nowrap">{date(e.atMs)}</td>
              <td className="nowrap">{e.admin}</td>
              <td>
                {e.accountId === null ? (
                  logText(e)
                ) : (
                  <button
                    type="button"
                    className="link"
                    onClick={() => openPlayer(e.accountId ?? '')}
                  >
                    {logText(e)}
                  </button>
                )}
              </td>
              <td>{e.reason ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const load = (panel: Panel) => panel.log();
const PAGE = 50;

export function LogPage() {
  const { panel } = usePanel();
  const { data, error } = useView(load);
  const [older, setOlder] = useState<LogEntry[]>([]);
  const [ended, setEnded] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  if (data === null) return error === null ? <p>Yükleniyor…</p> : <Problem code={error} />;
  // The first page is read again as new entries come; what it still holds is not repeated.
  const oldest = data.at(-1)?.id ?? 0;
  const entries = [...data, ...older.filter((e) => e.id < oldest)];
  const more = async () => {
    try {
      const next = await panel.log(entries.at(-1)?.id);
      setOlder([...older, ...next]);
      setEnded(next.length < PAGE);
      setMoreError(null);
    } catch (e) {
      setMoreError(e instanceof PanelError ? e.message : 'INTERNAL');
    }
  };
  return (
    <>
      <h2>İşlem kaydı</h2>
      <p className="hint">Panelden yapılan her şey burada durur; silinemez ve değiştirilemez.</p>
      <Problem code={error ?? moreError} />
      <LogTable entries={entries} />
      {data.length === PAGE && !ended && (
        <button type="button" onClick={() => void more()}>
          Daha eskileri göster
        </button>
      )}
    </>
  );
}
