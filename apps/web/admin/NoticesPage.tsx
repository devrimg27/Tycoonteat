import { useState } from 'react';
import { GIFT_LIMITS, adCashReward, isGift, ADS } from '@tycoon/economy';
import type { Notices, Panel } from './api';
import { ActForm, Choice, Field, Problem, useView, type Plan } from './parts';
import { date, giftText, money, number } from './text';

const TEXT_LENGTH = 160;

const LENGTHS = [
  ['30', '30 dakika'],
  ['60', '1 saat'],
  ['180', '3 saat'],
  ['720', '12 saat'],
  ['1440', '1 gün'],
  ['4320', '3 gün'],
] as const;

function AnnounceForm({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState<(typeof LENGTHS)[number][0]>('60');
  const length = LENGTHS.find(([id]) => id === minutes)?.[1] ?? '';
  const plan: Plan =
    text.trim() === ''
      ? { ok: false, why: null }
      : {
          ok: true,
          path: 'announcements',
          body: { text, minutes: Number(minutes) },
          summary: `Bütün oyuncular haber bandında ${length} boyunca şunu görecek: "${text.trim()}"`,
        };
  return (
    <ActForm
      title="Duyuru yap"
      button="Duyur"
      plan={plan}
      onDone={() => {
        setText('');
        onDone();
      }}
    >
      <Field
        label="Metin"
        value={text}
        onChange={setText}
        max={TEXT_LENGTH}
        long
        hint="Örnek: 22.00'de 15 dakikalık bakım var."
      />
      <Choice label="Ne kadar görünsün" value={minutes} options={LENGTHS} onChange={setMinutes} />
    </ActForm>
  );
}

const DEFAULT_MAINTENANCE = 'Kısa bir bakım yapıyoruz. Birazdan buradayız.';

function MaintenanceForm({
  maintenance,
  onDone,
}: {
  maintenance: Notices['maintenance'];
  onDone: () => void;
}) {
  const [text, setText] = useState(DEFAULT_MAINTENANCE);
  if (maintenance !== null) {
    return (
      <ActForm
        title="Oyun bakımda"
        button="Oyunu aç"
        plan={{
          ok: true,
          path: 'maintenance',
          body: { on: false },
          summary: 'Oyun açılacak; oyuncular birkaç saniye içinde kaldıkları yerden devam edecek.',
        }}
        onDone={onDone}
      >
        <p className="problem">
          {date(maintenance.sinceMs)} tarihinden beri kapalı. Oyuncular şunu görüyor: &quot;
          {maintenance.text}&quot;
        </p>
      </ActForm>
    );
  }
  const plan: Plan =
    text.trim() === ''
      ? { ok: false, why: 'Oyuncuların göreceği metni yaz.' }
      : {
          ok: true,
          path: 'maintenance',
          body: { on: true, text },
          summary:
            'Oyun herkese kapanacak. Kimsenin verisi kaybolmaz, şirketler çalışmaya devam eder.',
        };
  return (
    <ActForm title="Bakım modu" button="Bakıma al" plan={plan} onDone={onDone} danger>
      <Field
        label="Oyuncuların göreceği metin"
        value={text}
        onChange={setText}
        max={TEXT_LENGTH}
        long
      />
    </ActForm>
  );
}

const GIFT_DAYS = [
  ['1', '1 gün'],
  ['2', '2 gün'],
  ['3', '3 gün'],
  ['7', '7 gün'],
  ['14', '14 gün'],
  ['30', '30 gün'],
] as const;

function GiftForm({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [gold, setGold] = useState('');
  const [rewards, setRewards] = useState('');
  const [days, setDays] = useState<(typeof GIFT_DAYS)[number][0]>('1');
  let plan: Plan;
  if (title.trim() === '' || (gold === '' && rewards === '')) plan = { ok: false, why: null };
  else if (!isGift(Number(gold), Number(rewards))) {
    plan = {
      ok: false,
      why: `En çok ${GIFT_LIMITS.gold} altın ve ${GIFT_LIMITS.cashRewards} reklam ödülü.`,
    };
  } else {
    plan = {
      ok: true,
      path: 'gifts',
      body: { title, gold: Number(gold), cashRewards: Number(rewards), days: Number(days) },
      summary: `"${title.trim()}": ${days} gün içinde giren herkese ${giftText(
        Number(gold),
        Number(rewards),
      )} verilecek. Herkes bir kez alır; alınan hediye geri alınamaz.`,
    };
  }
  return (
    <ActForm
      title="Herkese hediye"
      button="Hediyeyi başlat"
      plan={plan}
      onDone={() => {
        setTitle('');
        setGold('');
        setRewards('');
        onDone();
      }}
    >
      <Field
        label="Hediyenin adı"
        value={title}
        onChange={setTitle}
        max={GIFT_LIMITS.titleLength}
        hint="Örnek: 29 Ekim hediyesi"
      />
      <Field label="Altın" value={gold} onChange={setGold} max={3} numeric />
      <Field
        label="Oyun parası (reklam ödülü sayısı)"
        value={rewards}
        onChange={setRewards}
        max={2}
        numeric
        hint={`Şirketin büyüklüğüne göre her biri ${money(adCashReward(0n))} ile ${money(ADS.maxCashReward)} arası`}
      />
      <Choice label="Kaç gün sürsün" value={days} options={GIFT_DAYS} onChange={setDays} />
    </ActForm>
  );
}

/** A stop button for what still runs, else when it ended. */
function Running({
  endsAtMs,
  nowMs,
  path,
  summary,
  onDone,
}: {
  endsAtMs: number;
  nowMs: number;
  path: string;
  summary: string;
  onDone: () => void;
}) {
  if (endsAtMs <= nowMs) return <span className="hint">bitti: {date(endsAtMs)}</span>;
  return (
    <>
      <span className="tag good">{date(endsAtMs)} tarihine kadar</span>
      <ActForm button="Bitir" plan={{ ok: true, path, body: {}, summary }} onDone={onDone} danger />
    </>
  );
}

const load = (panel: Panel) => panel.notices();

export function NoticesPage() {
  const { data, error, reload } = useView(load);
  if (data === null) return error === null ? <p>Yükleniyor…</p> : <Problem code={error} />;
  const onDone = () => void reload();
  return (
    <>
      <h2>Duyuru, bakım, hediye</h2>
      <Problem code={error} />
      <section className="acts">
        <AnnounceForm onDone={onDone} />
        <GiftForm onDone={onDone} />
        <MaintenanceForm maintenance={data.maintenance} onDone={onDone} />
      </section>
      <h3>Hediyeler</h3>
      {data.gifts.length === 0 && <p className="hint">Henüz hediye verilmedi.</p>}
      <ul className="notices">
        {data.gifts.map((g) => (
          <li key={g.id}>
            <div>
              <strong>{g.title}</strong>
              <small>
                {giftText(g.gold, g.cashRewards)} · {number(g.taken)} kişi aldı
              </small>
            </div>
            <Running
              endsAtMs={g.endsAtMs}
              nowMs={data.atMs}
              path={`gifts/${g.id}/stop`}
              summary={`"${g.title}" bitecek. Alanlarda kalır.`}
              onDone={onDone}
            />
          </li>
        ))}
      </ul>
      <h3>Duyurular</h3>
      {data.announcements.length === 0 && <p className="hint">Henüz duyuru yapılmadı.</p>}
      <ul className="notices">
        {data.announcements.map((a) => (
          <li key={a.id}>
            <div>
              <strong>{a.text}</strong>
            </div>
            <Running
              endsAtMs={a.endsAtMs}
              nowMs={data.atMs}
              path={`announcements/${a.id}/stop`}
              summary="Duyuru haber bandından kalkacak."
              onDone={onDone}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
