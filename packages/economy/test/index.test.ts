import { describe, expect, it } from 'vitest';
import * as entry from '../src/index';

describe('@tycoon/economy entry', () => {
  it('re-exports every module', () => {
    for (const name of [
      'tl',
      'formatTL',
      'createRng',
      'plotPrice',
      'unitMarketPrice',
      'constructionCost',
      'presale',
      'corporateTax',
      'runSurvey',
      'assertInt',
      'BP_ONE',
      'targetBuyerFit',
      'rollSiteEvents',
      'rollDefect',
      'projectPreview',
      'reputationAfterDelivery',
      'salesOfficeCost',
      'creditScore',
      'reachedFirstMillion',
      'respondToAsk',
      'managerSalary',
      'speedUpCost',
      'investmentCost',
      'extendBoost',
    ]) {
      expect(entry).toHaveProperty(name);
    }
  });
});
