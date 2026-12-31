import { describe, expect, test } from 'bun:test';
import { HOT_SEAT_SCENARIO_UI_LIST, scenarioMetaForId } from './universe-presentation-theme.js';

describe('scenario stakes meta', () => {
  test('Brooklyn surfaces its Boston pick debt, clean books stay clean', () => {
    const nets = scenarioMetaForId('bkn-2013');
    expect(nets?.picksOwed).toContain('2014 1st');
    expect(nets?.picksOwed).toContain('2018 1st');
    for (const item of HOT_SEAT_SCENARIO_UI_LIST) {
      expect(item.picksOwed.length).toBeGreaterThan(0);
      expect(item.coreNote.length).toBeGreaterThan(0);
    }
    expect(scenarioMetaForId('det-2023')?.picksOwed).toBe('No picks owed');
    expect(scenarioMetaForId('okc-2012')?.coreNote).toBe('Core intact');
  });
});
