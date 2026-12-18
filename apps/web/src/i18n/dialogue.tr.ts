/**
 * Turkish dialogue lines of plot owners during negotiation. Every trait has several variants per
 * situation; the UI picks one deterministically so the same moment always reads the same.
 */
import type { OwnerTrait } from '@tycoon/economy';

type Line = (price: string) => string;

export interface TraitDialogue {
  greeting: readonly Line[];
  counter: readonly Line[];
  insulted: readonly Line[];
  refused: readonly Line[];
  accepted: readonly Line[];
  floorForLand: readonly ((share: string) => string)[];
  refusing: readonly ((days: string) => string)[];
}

export const traitName: Record<OwnerTrait, string> = {
  stubborn: 'İnatçı',
  hasty: 'Aceleci',
  suspicious: 'Şüpheci',
};

export const traitHint: Record<OwnerTrait, string> = {
  stubborn: 'Fiyatından zor iner, sabırlıdır.',
  hasty: 'Çabuk satmak ister ama sabrı kısadır.',
  suspicious: 'Düşük teklife çok bozulur.',
};

export const dialogue: Record<OwnerTrait, TraitDialogue> = {
  stubborn: {
    greeting: [
      (p) => `Bu arsa babamdan kaldı. ${p} altına inmem, baştan söyleyeyim.`,
      (p) => `Hoş geldin. Fiyat belli: ${p}. Pazarlık uzun sürer, bilesin.`,
    ],
    counter: [
      (p) => `Olmaz öyle. Hatırın için ${p} derim, o kadar.`,
      (p) => `Biraz yaklaştın ama yetmez. ${p} olur.`,
      (p) => `Ben de esnerim ama bir yere kadar: ${p}.`,
    ],
    insulted: [
      (p) => `Benimle dalga mı geçiyorsun? Fiyat hâlâ ${p}.`,
      (p) => `Bu teklifi duymamış olayım. ${p}, kuruşu kuruşuna.`,
    ],
    refused: [
      () => 'Yeter! Bir süre seninle konuşmayacağım.',
      () => 'Sabrımı taşırdın. Bir daha gelme… en azından birkaç gün.',
    ],
    accepted: [
      (p) => `Peki, ${p}. Elini sık, hayırlı olsun.`,
      (p) => `Tamam, ${p} olsun. Tapuda görüşürüz.`,
    ],
    floorForLand: [
      (s) => `Kat karşılığı mı? Dairelerin ${s} kadarı benim olur.`,
      (s) => `Paranı sakla. Binadan ${s} pay verirsen arsa senin.`,
    ],
    refusing: [(d) => `Arsa sahibi telefonlarını açmıyor. ${d} sonra tekrar dene.`],
  },
  hasty: {
    greeting: [
      (p) => `Çabuk karar ver, başka alıcılar da var. ${p} istiyorum.`,
      (p) => `Hemen satmam lazım. ${p} ve iş biter.`,
    ],
    counter: [
      (p) => `Tamam tamam, ${p} olsun, hadi!`,
      (p) => `Vaktim yok, ${p} diyorum, kapatalım.`,
      (p) => `İnelim biraz: ${p}. Ama acele et!`,
    ],
    insulted: [
      (p) => `Bu fiyata kimse satmaz! ${p}, son söz.`,
      (p) => `Zamanımı boşa harcama. ${p}.`,
    ],
    refused: [
      () => 'Bıktım bu pazarlıktan. Başka alıcıya bakıyorum!',
      () => 'Tamam, bu iş olmayacak. Birkaç gün arama beni.',
    ],
    accepted: [
      (p) => `Anlaştık, ${p}! Hemen tapuya gidelim.`,
      (p) => `Oldu, ${p}. Sağ ol, hayırlı olsun!`,
    ],
    floorForLand: [
      (s) => `Kat karşılığı da olur. Dairelerin ${s} kadarı yeter.`,
      (s) => `Nakit yoksa ${s} daire payına razıyım, çabuk karar ver.`,
    ],
    refusing: [(d) => `Arsa sahibi seninle konuşmak istemiyor. ${d} sonra dene.`],
  },
  suspicious: {
    greeting: [
      (p) => `Sen kimsin, nereden çıktın? Fiyat ${p}. Kâğıtlarını görmek isterim.`,
      (p) => `Bu civarda çok müteahhit gördüm. ${p}, pazarlığa kapalıyım gibi düşün.`,
    ],
    counter: [
      (p) => `Hmm… Emin değilim. ${p} olursa düşünürüm.`,
      (p) => `Bir bit yeniği var ama… ${p} diyelim.`,
      (p) => `Sana güvenmek istiyorum. ${p}.`,
    ],
    insulted: [
      (p) => `Beni kandırmaya mı çalışıyorsun? Fiyat ${p}!`,
      (p) => `Bu teklif şüpheli. ${p} altı yok.`,
    ],
    refused: [
      () => 'Sana güvenim kalmadı. Bir süre görüşmeyelim.',
      () => 'Dolandırıcı gibi konuşuyorsun. Git buradan!',
    ],
    accepted: [
      (p) => `Peki… ${p}. Ama her şey yazılı olacak.`,
      (p) => `Tamam, ${p}. Avukatım tapuda olacak.`,
    ],
    floorForLand: [
      (s) => `Kat karşılığı… Noterde ${s} pay yazılırsa olur.`,
      (s) => `Dairelerin ${s} kadarı benim olacak, sözleşmeyle.`,
    ],
    refusing: [(d) => `Arsa sahibi kapıyı açmıyor. ${d} sonra yeniden dene.`],
  },
};

/** Deterministic pick from a list of variants. */
export function pickLine<T>(lines: readonly T[], seed: number): T {
  return lines[Math.abs(seed) % lines.length] as T;
}

/** Lines of a walk-in buyer at the sales office; the price is the buyer's current bid. */
export interface BuyerDialogue {
  greeting: readonly Line[];
  counter: readonly Line[];
  insulted: readonly Line[];
  accepted: readonly Line[];
  left: readonly string[];
}

export const buyerTraitHint: Record<OwnerTrait, string> = {
  stubborn: 'Teklifini zor yükseltir, sabırlıdır.',
  hasty: 'Hemen taşınmak ister, fazla bekletme.',
  suspicious: 'Fahiş fiyata çok bozulur.',
};

export const buyerDialogue: Record<OwnerTrait, BuyerDialogue> = {
  stubborn: {
    greeting: [
      (p) => `Daireyi gezdim, fena değil. Ben ${p} veririm, fazlası olmaz.`,
      (p) => `Piyasayı biliyorum. ${p} bence yeterli bir fiyat.`,
    ],
    counter: [
      (p) => `Biraz daha çıkayım: ${p}. Daha fazlası zor.`,
      (p) => `Peki, ${p} diyelim. Ama bu son değil, bilesin.`,
    ],
    insulted: [
      (p) => `O fiyata saray satılır! Benim teklifim hâlâ ${p}.`,
      (p) => `Ciddi misiniz? ${p}, o kadar.`,
    ],
    accepted: [
      (p) => `Anlaştık: ${p}. Tapu randevusunu alalım.`,
      (p) => `Tamam, ${p}. Hayırlı olsun.`,
    ],
    left: ['Ben başka projelere bakayım. İyi günler.'],
  },
  hasty: {
    greeting: [
      (p) => `Hemen taşınmamız lazım! ${p} veririm, bugün imzalayalım.`,
      (p) => `Çok beğendik. ${p} nakit hazır, hızlıca bitirelim.`,
    ],
    counter: [(p) => `Tamam, ${p}! Hadi uzatmayalım.`, (p) => `${p} olsun, eşim de çok istiyor.`],
    insulted: [
      (p) => `Vaktimiz yok ama o kadar da değil! ${p}.`,
      (p) => `Bu fiyat olmaz. ${p} diyorum.`,
    ],
    accepted: [
      (p) => `Süper, ${p}! Anahtarları ne zaman alırız?`,
      (p) => `Oldu bu iş: ${p}. Teşekkürler!`,
    ],
    left: ['Beklemeye vaktimiz yok, başka yere bakıyoruz.'],
  },
  suspicious: {
    greeting: [
      (p) => `İskân durumu ne? Neyse… ${p} veririm, o da çok.`,
      (p) => `Müteahhitlere pek güvenmem. Teklifim ${p}.`,
    ],
    counter: [
      (p) => `Hmm… ${p}. Ama her şeyi sözleşmeye yazacağız.`,
      (p) => `Biraz çıkarım: ${p}. Daha fazlası şüpheli.`,
    ],
    insulted: [
      (p) => `Beni enayi mi sandınız? ${p}, o kadar!`,
      (p) => `Bu fiyat kazık. Teklifim ${p}.`,
    ],
    accepted: [
      (p) => `Peki, ${p}. Avukatım her şeye bakacak.`,
      (p) => `Tamam… ${p}. Ama kusur çıkarsa haberiniz olsun.`,
    ],
    left: ['Bu işte bir terslik var. Ben gidiyorum.'],
  },
};
