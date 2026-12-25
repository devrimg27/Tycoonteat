import { describe, expect, it } from 'vitest';
import { ABROAD_COUNTRIES, COUNTRY_PROFILES, LOCAL_RIVALS } from '@tycoon/economy';
import { newBranch, newGame, type InboxMessage } from '@tycoon/game-core';
import { siteRuleText } from '../src/components/InvestmentsPanel';
import { siteEventText } from '../src/components/ProjectDetail';
import { countryCharacter, timesText } from '../src/game/countries';
import { ownMaterialSavingBp } from '../src/game/desk';
import { messageText } from '../src/game/messages';
import { rivalName } from '../src/game/plots';
import { rivalRows } from '../src/game/rivalry';

const branch = (country: (typeof ABROAD_COUNTRIES)[number]) =>
  newBranch(country, { seed: 4, companyName: 'Test' });

describe('what makes a country differ', () => {
  it('is told with the figures of its profile', () => {
    expect(timesText(28_000)).toBe('2,8');
    expect(countryCharacter('de')).toEqual({
      homes: 'Türkiye’nin 2,2 katı',
      building: 'Türkiye’nin 2,1 katı',
      strength: 'Sanayi ülkesi: taş ocağı, çimento ve çelik %25 fazla kazandırır.',
      weakness: 'İzinler uzun: inşaatlar ve yatırımlar %25 daha uzun sürer.',
      risk: 'Risk yok',
      rivals: LOCAL_RIVALS.de.map((r) => r.name).join(', '),
    });
    expect(countryCharacter('jp')).toMatchObject({
      strength: 'Ucuz kredi: bankanın yıllık faizi 10 puan düşük.',
      weakness: 'Deprem ülkesi: krizler çok daha sık deprem olur (2,5 kat ağırlıkla).',
      risk: 'Yüksek risk',
    });
    expect(countryCharacter('us').weakness).toContain('harç 2 katı');
    expect(countryCharacter('in').homes).toBe('Türkiye’nin 0,6 katı');
    for (const country of ABROAD_COUNTRIES) {
      const { strength, weakness } = countryCharacter(country);
      expect(strength, country).toMatch(/\d/);
      expect(weakness, country).toMatch(/\d/);
      expect(COUNTRY_PROFILES[country].strength.effect).not.toBe('quakes');
    }
  });

  it('shows in site rules, rivals and messages', () => {
    expect(siteRuleText('defence_plant', 'us')).toBe('Savunma işleri yalnızca Türkiye’de yapılır.');
    expect(siteRuleText('solar_farm', 'us')).toMatch(/^Yalnızca şu illerde: Kaliforniya, Arizona/);
    expect(siteRuleText('park', 'us')).toBe('Her ilçede kurulabilir.');
    expect(rivalRows(branch('fr')).map((r) => r.name)).toEqual(
      expect.arrayContaining(LOCAL_RIVALS.fr.map((r) => r.name)),
    );
    expect(rivalRows(branch('fr'))).toHaveLength(4);
    expect(rivalName('npc-it-1')).toBe('Pietrachiara Costruzioni');
    expect(rivalName('npc-yok')).toBe('');
    const message: InboxMessage = {
      id: 'm1',
      atMs: 0,
      kind: 'rival_bankrupt',
      refId: 'npc-gb-2',
      detail: 'npc-gb-2',
      amount: 1n,
      read: false,
    };
    expect(messageText(branch('gb'), message)).toContain('Ashcombe Vale');
    expect(ownMaterialSavingBp(branch('us'))).toBe(0);
  });

  it('names the workers’ insurance without SGK abroad', () => {
    expect(siteEventText(newGame({ seed: 1, companyName: 'T' }), 'accident')).toContain('SGK');
    expect(siteEventText(branch('us'), 'accident')).toContain('sosyal sigorta');
    expect(siteEventText(branch('us'), 'rain')).toBe(
      siteEventText(newGame({ seed: 1, companyName: 'T' }), 'rain'),
    );
  });
});
