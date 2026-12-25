import type { Overview, Panel } from './api';
import { Problem, Stat, useView } from './parts';
import { ago, date, megabytes, number } from './text';

const load = (panel: Panel) => panel.overview();

/** Backups run daily, so one older than this means they stopped. */
export const BACKUP_LATE_MS = 26 * 3_600_000;

/** What needs the owner's attention, if anything. */
export function warnings(o: Overview): string[] {
  const lines: string[] = [];
  if (o.servers === 0) lines.push('Oyun sunucusu çalışmıyor. 4-BASLAT.bat ile aç.');
  if (o.maintenance !== null) {
    lines.push(`Oyun ${date(o.maintenance.sinceMs)} tarihinden beri bakımda; kimse oynayamıyor.`);
  }
  if (o.backup === null) lines.push('Hiç yedek yok. 5-SIMDI-YEDEKLE.bat çalıştır.');
  if (o.backup && o.atMs - o.backup.atMs > BACKUP_LATE_MS) {
    lines.push('Son yedek bir günden eski. 5-SIMDI-YEDEKLE.bat çalıştır.');
  }
  return lines;
}

export function OverviewPage() {
  const { data, error } = useView(load);
  if (data === null) return error === null ? <p>Yükleniyor…</p> : <Problem code={error} />;
  const alerts = warnings(data);
  return (
    <>
      <h2>Genel durum</h2>
      <Problem code={error} />
      {alerts.length === 0 ? (
        <p className="all-good">Her şey yolunda. Oyun açık.</p>
      ) : (
        alerts.map((line) => (
          <p key={line} className="problem">
            {line}
          </p>
        ))
      )}
      <section className="stats">
        <Stat label="Şu an oynayan" value={number(data.online)} note="son 2 dakika" />
        <Stat
          label="Bugün gelen"
          value={number(data.today)}
          note={`${number(data.newToday)} tanesi yeni`}
        />
        <Stat label="Son 7 günde gelen" value={number(data.week)} />
        <Stat
          label="Toplam oyuncu"
          value={number(data.players)}
          note={`${number(data.closed)} hesap kapalı`}
        />
        <Stat
          label="Çalışan sunucu kopyası"
          value={number(data.servers)}
          note="son 1 dakikada haber veren"
        />
        <Stat label="Veritabanı" value={megabytes(data.databaseBytes)} />
        {data.backup !== undefined && (
          <Stat
            label="Son yedek"
            value={data.backup === null ? 'yok' : ago(data.backup.atMs, data.atMs)}
            {...(data.backup === null ? {} : { note: megabytes(data.backup.bytes) })}
          />
        )}
      </section>
    </>
  );
}
