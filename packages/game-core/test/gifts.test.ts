import { describe, expect, it } from 'vitest';
import { GIFT_LIMITS, SUPPORT_LIMITS, adCashReward, giftCash, tl } from '@tycoon/economy';
import {
  cleanCompanyName,
  grantGift,
  grantSupport,
  incomeStatement,
  loadGame,
  netWorth,
  newGame,
  renameCompany,
  saveGame,
} from '../src/index';

const game = () => newGame({ seed: 7, companyName: 'Yıldız Yapı' });

describe('grantGift', () => {
  it('gives gold and cash by the size of the company, with a message', () => {
    const before = game();
    const after = grantGift(before, { title: '29 Ekim hediyesi', gold: 29, cashRewards: 2 });
    const cash = giftCash(netWorth(before).total, 2);
    expect(after.premium.gold).toBe(before.premium.gold + 29);
    expect(after.cash).toBe(before.cash + cash);
    expect(after.ledger.total.gift).toBe(cash);
    expect(incomeStatement(after, 'all').premiumIncome).toBe(cash);
    expect(after.inbox.at(-1)).toMatchObject({
      kind: 'gift',
      refId: '29 Ekim hediyesi',
      detail: '29',
      amount: cash,
      read: false,
    });
    expect(loadGame(saveGame(after))).toEqual(after);
  });

  it('gives gold alone without touching the books', () => {
    const before = game();
    const after = grantGift(before, { title: 'x'.repeat(200), gold: 5, cashRewards: 0 });
    expect(after.cash).toBe(before.cash);
    expect(after.ledger).toEqual(before.ledger);
    expect(after.inbox.at(-1)).toMatchObject({ amount: null });
    expect(after.inbox.at(-1)?.refId).toHaveLength(GIFT_LIMITS.titleLength);
  });

  it('refuses gifts outside the limits and side games', () => {
    expect(() => grantGift(game(), { title: 'a', gold: 0, cashRewards: 0 })).toThrow('limits');
    expect(() =>
      grantGift(game(), { title: 'a', gold: GIFT_LIMITS.gold + 1, cashRewards: 0 }),
    ).toThrow('limits');
    const abroad = { ...game(), country: 'de' as const };
    expect(() => grantGift(abroad, { title: 'a', gold: 1, cashRewards: 0 })).toThrow('main game');
  });
});

describe('grantSupport', () => {
  it('gives one player gold and cash', () => {
    const before = game();
    const after = grantSupport(before, 40, tl(1_000));
    expect(after.premium.gold).toBe(before.premium.gold + 40);
    expect(after.cash).toBe(before.cash + tl(1_000));
    expect(after.inbox.at(-1)).toMatchObject({ kind: 'support', detail: '40', amount: tl(1_000) });
    expect(adCashReward(0n)).toBeGreaterThan(0n);
  });

  it('refuses more than the limits', () => {
    expect(() => grantSupport(game(), 0, SUPPORT_LIMITS.cash + 1n)).toThrow('limits');
    expect(() => grantSupport(game(), 0, 0n)).toThrow('limits');
  });
});

describe('renameCompany', () => {
  it('cleans names', () => {
    expect(cleanCompanyName('  Ege   Yapı ')).toBe('Ege Yapı');
    expect(cleanCompanyName('   ')).toBeNull();
    expect(cleanCompanyName('a'.repeat(41))).toBeNull();
  });

  it('renames with or without a message', () => {
    const before = game();
    const quiet = renameCompany(before, ' Ege Yapı ', false);
    expect(quiet.company.name).toBe('Ege Yapı');
    expect(quiet.inbox).toEqual(before.inbox);
    const told = renameCompany(before, 'Ege Yapı', true);
    expect(told.inbox.at(-1)).toMatchObject({ kind: 'renamed', detail: 'Ege Yapı' });
    expect(() => renameCompany(before, '', true)).toThrow('1 to 40');
  });
});
