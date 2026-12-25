/** What the panel says, and how it writes numbers and dates. */
import { formatTL } from '@tycoon/economy';
import type { Ban, LogEntry } from './api';

const ERRORS: Record<string, string> = {
  NETWORK: 'Panele ulaşılamadı. Sunucu çalışıyor mu? 7-DURUM.bat ile bak.',
  UNAUTHORIZED: 'Oturum kapandı. Yeniden giriş yap.',
  WRONG_LOGIN: 'Şifre yanlış. Şifreyi 8-PANEL.bat gösterir.',
  TOO_MANY_ATTEMPTS: 'Çok fazla yanlış deneme. 15 dakika sonra tekrar dene.',
  ALREADY_DONE: 'Bu işlem zaten yapıldı.',
  NOT_FOUND: 'Bulunamadı ya da süresi dolmuş.',
  TOO_MANY: 'Aynı anda en çok 3 tane çalışabilir. Önce birini bitir.',
  BAD_REASON: 'Sebep yazmalısın (en çok 200 harf).',
  BAD_AMOUNT: 'Miktar boş ya da üst sınırın üzerinde.',
  BAD_TEXT: 'Metin yazmalısın (en çok 160 harf).',
  BAD_TITLE: 'Hediyeye bir ad yazmalısın (en çok 60 harf).',
  BAD_NAME: 'Ad yazmalısın.',
};

export const errorText = (code: string): string =>
  ERRORS[code] ?? 'İşlem yapılamadı. Tekrar dene, düzelmezse 7-DURUM.bat çıktısına bak.';

export const money = (kurus: string | bigint): string => formatTL(BigInt(kurus));
export const number = (n: number): string => n.toLocaleString('tr-TR');

/** "123.4 MB" the Turkish way. */
export function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
}

export const date = (atMs: number): string =>
  new Date(atMs).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

/** "şimdi", "5 dk önce", "3 sa önce" or the date. */
export function ago(atMs: number, nowMs: number): string {
  if (atMs === 0) return 'hiç';
  const minutes = Math.floor((nowMs - atMs) / 60_000);
  if (minutes < 2) return 'şimdi';
  if (minutes < 60) return `${minutes} dk önce`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} sa önce`;
  return date(atMs);
}

export function banText(ban: Ban): string {
  const until = ban.untilMs === null ? 'kalıcı' : `${date(ban.untilMs)} tarihine kadar`;
  return `Hesap kapalı (${until}). Sebep: ${ban.reason}`;
}

/** "29 altın + 2 reklam ödülü kadar para" */
export function giftText(gold: number, cashRewards: number): string {
  const parts = [];
  if (gold > 0) parts.push(`${number(gold)} altın`);
  if (cashRewards > 0) parts.push(`${cashRewards} reklam ödülü kadar oyun parası`);
  return parts.join(' + ');
}

/** "1.000 altın ve ₺5.000" */
export function supportText(gold: number, cash: bigint): string {
  const parts = [];
  if (gold > 0) parts.push(`${number(gold)} altın`);
  if (cash > 0n) parts.push(`${money(cash)} oyun parası`);
  return parts.join(' ve ');
}

export const banDays = (days: number | null): string => (days === null ? 'kalıcı' : `${days} gün`);

/** What an entry of the record says was done. */
export function logText({ action, detail, companyName }: LogEntry): string {
  const who = companyName ?? '';
  switch (action) {
    case 'login':
      return 'Panele girdi';
    case 'support':
      return `${who}: ${supportText(Number(detail['gold']), BigInt(detail['cash'] ?? 0))} verdi`;
    case 'ban':
      return `${who}: hesabı kapattı (${banDays(detail['days'] as number | null)})`;
    case 'unban':
      return `${who}: hesabı açtı`;
    case 'hide':
      return `${who}: listelerden gizledi`;
    case 'show':
      return `${who}: listelerde gösterdi`;
    case 'rename':
      return `${who}: adını "${detail['name']}" yaptı`;
    case 'announce':
      return `Duyuru yaptı: ${detail['text']}`;
    case 'announce_stop':
      return `Duyuruyu bitirdi: ${detail['text']}`;
    case 'maintenance_on':
      return `Oyunu bakıma aldı: ${detail['text']}`;
    case 'maintenance_off':
      return 'Oyunu bakımdan çıkardı';
    case 'gift':
      return `Herkese hediye verdi: ${detail['title']} (${giftText(
        Number(detail['gold']),
        Number(detail['cashRewards']),
      )}, ${detail['days']} gün)`;
    case 'gift_stop':
      return `Hediyeyi bitirdi: ${detail['title']}`;
    default:
      return action;
  }
}
