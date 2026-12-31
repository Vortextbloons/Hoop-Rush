import { describe, expect, test } from 'bun:test';
import { cycleRosterIndex, playerNameParts } from './universe-roster-presenter.js';

describe('hot seat roster presenter', () => {
  test('splits display names into a small first name and oversized surname', () => {
    expect(playerNameParts('Jalen Johnson')).toEqual({
      firstName: 'Jalen',
      lastName: 'Johnson',
    });
    expect(playerNameParts('Michael Carter-Williams')).toEqual({
      firstName: 'Michael',
      lastName: 'Carter-Williams',
    });
    expect(playerNameParts('Wembanyama')).toEqual({
      firstName: '',
      lastName: 'Wembanyama',
    });
  });

  test('cycles selection forward and backward with wrap-around', () => {
    expect(cycleRosterIndex(0, -1, 5)).toBe(4);
    expect(cycleRosterIndex(4, 1, 5)).toBe(0);
    expect(cycleRosterIndex(2, 1, 5)).toBe(3);
    expect(cycleRosterIndex(0, 1, 0)).toBe(0);
  });
});
