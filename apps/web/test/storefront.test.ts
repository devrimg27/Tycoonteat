import { beforeEach, describe, expect, it, vi } from 'vitest';

const purchases = vi.hoisted(() => ({
  getProducts: vi.fn(),
  purchaseProduct: vi.fn(),
  getPurchases: vi.fn(),
}));
const admob = vi.hoisted(() => ({
  initialize: vi.fn(async () => undefined),
  prepareRewardVideoAd: vi.fn(async () => ({ adUnitId: 'x' })),
  showRewardVideoAd: vi.fn(),
}));

vi.mock('@capgo/native-purchases', () => ({
  NativePurchases: purchases,
  PURCHASE_TYPE: { INAPP: 'inapp', SUBS: 'subs' },
}));
vi.mock('@capacitor-community/admob', () => ({ AdMob: admob }));

const { TEST_REWARDED_ID, capacitorStorefront } = await import('../src/native/storefront');

beforeEach(() => vi.clearAllMocks());

describe('the Capacitor storefront', () => {
  const store = capacitorStorefront('android');

  it('reads store prices', async () => {
    purchases.getProducts.mockResolvedValue({
      products: [{ identifier: 'gold_80', priceString: '₺19,99' }],
    });
    expect(await store.prices(['gold_80'])).toEqual({ gold_80: '₺19,99' });
    expect(purchases.getProducts).toHaveBeenCalledWith({
      productIdentifiers: ['gold_80'],
      productType: 'inapp',
    });
  });

  it('buys without acknowledging (the server does) and hands over the Play token', async () => {
    purchases.purchaseProduct.mockResolvedValue({
      transactionId: 'GPA.1',
      productIdentifier: 'gold_80',
      purchaseToken: 'play-token',
    });
    expect(await store.buy('gold_80', 'acc-1')).toEqual({
      platform: 'android',
      productId: 'gold_80',
      token: 'play-token',
    });
    expect(purchases.purchaseProduct).toHaveBeenCalledWith({
      productIdentifier: 'gold_80',
      productType: 'inapp',
      appAccountToken: 'acc-1',
      isConsumable: false,
      autoAcknowledgePurchases: false,
    });
    purchases.purchaseProduct.mockResolvedValue({ transactionId: 'x', productIdentifier: 'g' });
    expect(await store.buy('g', 'acc-1')).toBeNull();
    purchases.purchaseProduct.mockRejectedValue(new Error('User cancelled the purchase'));
    expect(await store.buy('gold_80', 'acc-1')).toBeNull();
    purchases.purchaseProduct.mockRejectedValue(new Error('Billing unavailable'));
    await expect(store.buy('gold_80', 'acc-1')).rejects.toThrow('Billing unavailable');
  });

  it('lists purchases still to deliver', async () => {
    purchases.getPurchases.mockResolvedValue({
      purchases: [
        { transactionId: '1', productIdentifier: 'gold_80', purchaseToken: 'a' },
        {
          transactionId: '2',
          productIdentifier: 'starter_pack',
          purchaseToken: 'b',
          isAcknowledged: true,
        },
        { transactionId: '3', productIdentifier: 'gold_450', purchaseToken: '' },
      ],
    });
    expect(await store.pending()).toEqual([
      { platform: 'android', productId: 'gold_80', token: 'a' },
    ]);
  });

  it('shows a rewarded ad with the account and kind for the server callback', async () => {
    admob.showRewardVideoAd.mockResolvedValue({ type: 'reward', amount: 1 });
    expect(await store.rewardedAd('patron', 'acc-1')).toBe(true);
    expect(admob.prepareRewardVideoAd).toHaveBeenCalledWith({
      adId: TEST_REWARDED_ID,
      isTesting: true,
      ssv: { userId: 'acc-1', customData: 'patron' },
    });
    await store.rewardedAd('cash', 'acc-1');
    expect(admob.initialize).toHaveBeenCalledTimes(1);
    admob.showRewardVideoAd.mockResolvedValue({ type: 'reward', amount: 0 });
    expect(await store.rewardedAd('cash', 'acc-1')).toBe(false);
    admob.showRewardVideoAd.mockRejectedValue('Ad was cancelled');
    expect(await store.rewardedAd('cash', 'acc-1')).toBe(false);
    admob.showRewardVideoAd.mockRejectedValue(new Error('No fill'));
    await expect(store.rewardedAd('cash', 'acc-1')).rejects.toThrow('No fill');
  });

  it('uses the StoreKit transaction id on iOS', async () => {
    purchases.purchaseProduct.mockResolvedValue({ transactionId: 'T1', productIdentifier: 'g' });
    expect(await capacitorStorefront('ios').buy('g', 'acc')).toEqual({
      platform: 'ios',
      productId: 'g',
      token: 'T1',
    });
  });
});
