import { describe, expect, it } from 'vitest';
import { MANAGERS, formatTL, managerSalary, tl } from '@tycoon/economy';
import {
  hireManager,
  newGame,
  recordDecision,
  gainExperience,
  type GameState,
  type Manager,
} from '@tycoon/game-core';
import { managerStatus, nextLevelXp, RESERVE_OPTIONS } from '../src/components/Management';
import { speedUpSummary } from '../src/components/BulkActions';
import { companyTab, monthlyPayroll } from '../src/screens/CompanyScreen';
import { messageText } from '../src/game/messages';

function hired(state: GameState): { s: GameState; manager: Manager } {
  const candidate = {
    id: 'c500',
    name: 'Deniz Kaya',
    role: 'general_manager' as const,
    trait: 'saver' as const,
    level: 1,
    monthlySalary: managerSalary('general_manager', 1, 'saver'),
  };
  const s = hireManager({ ...state, candidates: [candidate] }, 'c500', 'istanbul-kadikoy');
  return { s, manager: s.managers['c500']! };
}

describe('management view helpers', () => {
  it('describe what a manager is doing', () => {
    const { manager } = hired(newGame({ seed: 1, companyName: 'A' }));
    expect(managerStatus(manager)).toBe('Çalışıyor.');
    expect(managerStatus({ ...manager, districtId: null })).toMatch(/ilçeye ata/);
    expect(managerStatus({ ...manager, waiting: 'cash', waitCash: tl(1_000_000) })).toBe(
      `Nakit bekliyor: ${formatTL(tl(1_000_000))} olunca başlayacak.`,
    );
    expect(managerStatus({ ...manager, waiting: 'cash', waitCash: null })).toMatch(/Nakit/);
    expect(managerStatus({ ...manager, waiting: 'no_profit' })).toMatch(/kârlı proje/);
  });

  it('know the next level and the reserve choices', () => {
    expect(nextLevelXp(1)).toBe(MANAGERS.levelXp[1]);
    expect(nextLevelXp(MANAGERS.maxLevel)).toBeNull();
    expect(RESERVE_OPTIONS[0]).toBe(0n);
  });

  it('route the Şirketim tabs and add salaries to the payroll', () => {
    expect(companyTab('#/sirketim')).toBe('overview');
    expect(companyTab('#/sirketim/yonetim')).toBe('management');
    expect(companyTab('#/sirketim/hesap')).toBe('account');
    const { s } = hired(newGame({ seed: 1, companyName: 'A' }));
    expect(monthlyPayroll(s)).toBe(managerSalary('general_manager', 1, 'saver'));
    expect(speedUpSummary(s)).toEqual({ count: 0, cost: 0n });
  });

  it('write the manager inbox messages', () => {
    const { s } = hired(newGame({ seed: 1, companyName: 'A', msPerGameDay: 1_000 }));
    let next = recordDecision(s, {
      atMs: 0,
      managerId: 'c500',
      districtId: 'istanbul-kadikoy',
      kind: 'start_project',
      refId: 'pr1',
      amount: tl(2_000_000),
      cashAfter: 0n,
      design: null,
    });
    next = recordDecision(next, {
      atMs: 10,
      managerId: 'c500',
      districtId: 'istanbul-kadikoy',
      kind: 'disclose',
      refId: 'u1',
      amount: 0n,
      cashAfter: 0n,
      design: null,
    });
    const digest = next.inbox.at(-1)!;
    expect(messageText(next, digest)).toBe(
      `Yöneticilerinin bugünkü kararları: 1 proje başlatıldı, 1 kusurlu daire açıklanarak satışa çıktı. Harcanan: ${formatTL(tl(2_000_000))}.`,
    );
    expect(messageText(next, { ...digest, amount: 0n })).not.toMatch(/Harcanan/);
    expect(
      messageText(next, { ...digest, amount: null, detail: undefined as unknown as string }),
    ).toBe('Yöneticilerinin bugünkü kararları: .');
    for (let i = 0; i < MANAGERS.levelXp[1]!; i++) next = gainExperience(next, 'c500', 0);
    const level = next.inbox.at(-1)!;
    expect(messageText(next, level)).toBe(
      'Deniz Kaya seviye 2 oldu. Yeni maaş talebi: ₺303.800/ay.',
    );
    expect(
      messageText(next, {
        ...level,
        refId: 'gone',
        detail: undefined as unknown as string,
        amount: null,
      }),
    ).toBe(' seviye 0 oldu. Yeni maaş talebi: ₺0/ay.');
  });
});
