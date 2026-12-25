import { useCallback, useState } from 'react';
import { SUPPORT_LIMITS, isSupport } from '@tycoon/economy';
import { COMPANY_NAME_LENGTH, cleanCompanyName } from '@tycoon/game-core';
import { countryName } from '../src/game/countries';
import { useNow } from '../src/game/boards';
import { productName } from '../src/game/store';
import type { Panel, Player } from './api';
import { LogTable } from './LogPage';
import { accountText } from './PlayersPage';
import { ActForm, Choice, Field, Problem, REFRESH_MS, Stat, useView, type Plan } from './parts';
import { ago, banDays, banText, date, money, number, supportText } from './text';

const NEED_REASON = 'Önce sebebi yaz.';
const REASON_LENGTH = 200;

interface FormProps {
  player: Player;
  onDone: () => void;
}

/** Whole lira typed by the owner, in kuruş. */
const lira = (typed: string): bigint => BigInt(typed === '' ? '0' : typed) * 100n;

function SupportForm({ player, onDone }: FormProps) {
  const [gold, setGold] = useState('');
  const [cash, setCash] = useState('');
  const [reason, setReason] = useState('');
  const amount = lira(cash);
  let plan: Plan;
  if (gold === '' && cash === '') plan = { ok: false, why: null };
  else if (!isSupport(Number(gold), amount)) {
    plan = {
      ok: false,
      why: `Bir seferde en çok ${supportText(SUPPORT_LIMITS.gold, SUPPORT_LIMITS.cash)}.`,
    };
  } else if (reason.trim() === '') plan = { ok: false, why: NEED_REASON };
  else {
    plan = {
      ok: true,
      path: `players/${player.id}/support`,
      body: { gold: Number(gold), cash: amount.toString(), reason },
      summary: `${player.companyName} şirketine ${supportText(Number(gold), amount)} verilecek. Geri alınamaz.`,
    };
  }
  return (
    <ActForm
      title="Destek ver"
      button="Ver"
      plan={plan}
      onDone={() => {
        setGold('');
        setCash('');
        setReason('');
        onDone();
      }}
    >
      <Field label="Altın" value={gold} onChange={setGold} max={6} numeric />
      <Field
        label="Oyun parası (TL)"
        value={cash}
        onChange={setCash}
        max={12}
        numeric
        {...(cash === '' ? {} : { hint: money(amount) })}
      />
      <Field label="Sebep" value={reason} onChange={setReason} max={REASON_LENGTH} />
    </ActForm>
  );
}

const BAN_LENGTHS = [
  ['1', '1 gün'],
  ['3', '3 gün'],
  ['7', '7 gün'],
  ['30', '30 gün'],
  ['good', 'Kalıcı'],
] as const;

function BanForm({ player, onDone }: FormProps) {
  const [length, setLength] = useState<(typeof BAN_LENGTHS)[number][0]>('1');
  const [reason, setReason] = useState('');
  const closed = player.ban !== null;
  const days = length === 'good' ? null : Number(length);
  const finish = () => {
    setReason('');
    onDone();
  };
  const plan: Plan =
    reason.trim() === ''
      ? { ok: false, why: NEED_REASON }
      : closed
        ? {
            ok: true,
            path: `players/${player.id}/unban`,
            body: { reason },
            summary: `${player.companyName} yeniden oynayabilecek.`,
          }
        : {
            ok: true,
            path: `players/${player.id}/ban`,
            body: { days, reason },
            summary: `${player.companyName} hesabı kapatılacak (${banDays(days)}). Oyuncu şu sebebi görecek: "${reason.trim()}"`,
          };
  return (
    <ActForm
      title={closed ? 'Hesabı aç' : 'Hesabı kapat'}
      button={closed ? 'Aç' : 'Kapat'}
      plan={plan}
      onDone={finish}
      danger={!closed}
    >
      {!closed && <Choice label="Süre" value={length} options={BAN_LENGTHS} onChange={setLength} />}
      <Field
        label={closed ? 'Sebep' : 'Sebep (oyuncu görür)'}
        value={reason}
        onChange={setReason}
        max={REASON_LENGTH}
      />
    </ActForm>
  );
}

function RenameForm({ player, onDone }: FormProps) {
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const clean = cleanCompanyName(name);
  const plan: Plan =
    clean === null
      ? { ok: false, why: null }
      : reason.trim() === ''
        ? { ok: false, why: NEED_REASON }
        : {
            ok: true,
            path: `players/${player.id}/rename`,
            body: { name: clean, reason },
            summary: `${player.companyName} şirketinin adı "${clean}" olacak. Oyuncuya haber verilir.`,
          };
  return (
    <ActForm
      title="Şirket adını değiştir"
      button="Değiştir"
      plan={plan}
      onDone={() => {
        setName('');
        setReason('');
        onDone();
      }}
    >
      <Field label="Yeni ad" value={name} onChange={setName} max={COMPANY_NAME_LENGTH} />
      <Field label="Sebep" value={reason} onChange={setReason} max={REASON_LENGTH} />
    </ActForm>
  );
}

function HideForm({ player, onDone }: FormProps) {
  const [reason, setReason] = useState('');
  const hide = !player.hidden;
  const plan: Plan =
    reason.trim() === ''
      ? { ok: false, why: NEED_REASON }
      : {
          ok: true,
          path: `players/${player.id}/hidden`,
          body: { hidden: hide, reason },
          summary: hide
            ? `${player.companyName} zenginler listesinde ve haftalık yarışmada başkalarına görünmeyecek.`
            : `${player.companyName} listelerde yeniden görünecek.`,
        };
  return (
    <ActForm
      title={hide ? 'Listelerden gizle' : 'Listelerde göster'}
      button={hide ? 'Gizle' : 'Göster'}
      plan={plan}
      onDone={() => {
        setReason('');
        onDone();
      }}
    >
      <Field label="Sebep" value={reason} onChange={setReason} max={REASON_LENGTH} />
    </ActForm>
  );
}

export function PlayerPage({ id, onBack }: { id: string; onBack: () => void }) {
  const load = useCallback((panel: Panel) => panel.player(id), [id]);
  const { data: player, error, reload } = useView(load);
  const now = useNow(REFRESH_MS);
  const back = (
    <button type="button" className="link" onClick={onBack}>
      ← Oyuncu listesi
    </button>
  );
  if (player === null) {
    return (
      <>
        {back}
        {error === null ? <p>Yükleniyor…</p> : <Problem code={error} />}
      </>
    );
  }
  const form = { player, onDone: () => void reload() };
  return (
    <>
      {back}
      <h2>{player.companyName}</h2>
      <Problem code={error} />
      {player.ban !== null && <p className="problem">{banText(player.ban)}</p>}
      {player.hidden && <p className="problem">Listelerde başkalarına görünmüyor.</p>}
      <section className="stats">
        <Stat label="Nakit" value={money(player.cash)} />
        <Stat label="Servet" value={money(player.netWorth)} />
        <Stat label="Altın" value={number(player.gold)} />
        <Stat
          label="İtibar"
          value={`%${Math.round(player.reputationBp / 100)}`}
          {...(player.stars === 0 ? {} : { note: `${player.stars} holding yıldızı` })}
        />
        <Stat
          label="Şirket"
          value={`${player.provinces} il`}
          note={[`${player.projects} şantiye`, ...player.countries.map((c) => countryName(c))].join(
            ', ',
          )}
        />
        <Stat
          label="Son giriş"
          value={ago(player.lastSeenAtMs, now)}
          note={`Kayıt: ${date(player.createdAtMs)}`}
        />
        <Stat label="Hesap" value={accountText(player)} />
        <Stat label="İzlediği reklam" value={number(player.adsWatched)} />
      </section>
      <section className="acts">
        <SupportForm {...form} />
        <BanForm {...form} />
        <RenameForm {...form} />
        <HideForm {...form} />
      </section>
      <h3>Satın aldıkları</h3>
      {player.purchases.length === 0 ? (
        <p className="hint">Hiç satın alma yok.</p>
      ) : (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Ürün</th>
                <th>Tarih</th>
                <th>Google sipariş no</th>
              </tr>
            </thead>
            <tbody>
              {player.purchases.map((p) => (
                <tr key={p.orderId}>
                  <td>{productName(p.productId)}</td>
                  <td>{date(p.atMs)}</td>
                  <td>{p.orderId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Bu oyuncuya yapılan işlemler</h3>
      <LogTable entries={player.log} />
    </>
  );
}
