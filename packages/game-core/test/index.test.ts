import { describe, expect, it } from 'vitest';
import * as entry from '../src/index';

describe('@tycoon/game-core entry', () => {
  it('exposes the public API', () => {
    for (const name of [
      'newGame',
      'advance',
      'buyPlot',
      'commissionSurvey',
      'startProject',
      'sellUnit',
      'rentUnit',
      'collectIncome',
      'saveGame',
      'loadGame',
    ]) {
      expect(entry).toHaveProperty(name);
    }
  });
});
