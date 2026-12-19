/**
 * Google Play Billing (through @capgo/native-purchases) and AdMob rewarded ads (through
 * @capacitor-community/admob) inside the Capacitor app. The app never grants anything itself:
 * purchase tokens go to the server, which checks them with Google Play and then consumes or
 * acknowledges them; ad rewards are paid by the server on AdMob's signed callback.
 *
 * The rewarded ad unit comes from VITE_ADMOB_REWARDED_ID at build time; without it the app shows
 * Google's sample ad unit in test mode (no real ads, no revenue).
 */
import { AdMob } from '@capacitor-community/admob';
import { NativePurchases, PURCHASE_TYPE, type Transaction } from '@capgo/native-purchases';
import type { StorePurchase, Storefront } from './bridge';

/** Google's sample rewarded ad unit (always fills with test ads). */
export const TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';

const rewardedId: string = import.meta.env['VITE_ADMOB_REWARDED_ID'] || TEST_REWARDED_ID;

function isCancel(e: unknown): boolean {
  const text = String((e as { message?: unknown } | null)?.message ?? e).toLowerCase();
  return text.includes('cancel');
}

function purchaseOf(platform: 'android' | 'ios', t: Transaction): StorePurchase | null {
  // Android reports the Play purchase token; iOS (StoreKit) has none the server could check.
  const token = platform === 'android' ? t.purchaseToken : t.transactionId;
  if (token === undefined || token === '') return null;
  return { platform, productId: t.productIdentifier, token };
}

export function capacitorStorefront(platform: 'android' | 'ios'): Storefront {
  let adsReady: Promise<void> | null = null;
  const ads = () => (adsReady ??= AdMob.initialize({}));
  return {
    platform,
    async prices(productIds) {
      const { products } = await NativePurchases.getProducts({
        productIdentifiers: [...productIds],
        productType: PURCHASE_TYPE.INAPP,
      });
      return Object.fromEntries(products.map((p) => [p.identifier, p.priceString]));
    },
    async buy(productId, accountId) {
      try {
        const t = await NativePurchases.purchaseProduct({
          productIdentifier: productId,
          productType: PURCHASE_TYPE.INAPP,
          appAccountToken: accountId,
          // The server consumes or acknowledges once it has granted the product.
          isConsumable: false,
          autoAcknowledgePurchases: false,
        });
        return purchaseOf(platform, t);
      } catch (e) {
        if (isCancel(e)) return null;
        throw e;
      }
    },
    async pending() {
      const { purchases } = await NativePurchases.getPurchases({
        productType: PURCHASE_TYPE.INAPP,
      });
      return purchases
        .filter((t) => t.isAcknowledged !== true)
        .map((t) => purchaseOf(platform, t))
        .filter((p): p is StorePurchase => p !== null);
    },
    async rewardedAd(kind, accountId) {
      await ads();
      await AdMob.prepareRewardVideoAd({
        adId: rewardedId,
        isTesting: rewardedId === TEST_REWARDED_ID,
        ssv: { userId: accountId, customData: kind },
      });
      try {
        const reward = await AdMob.showRewardVideoAd();
        return reward.amount > 0;
      } catch (e) {
        if (isCancel(e)) return false;
        throw e;
      }
    },
  };
}
