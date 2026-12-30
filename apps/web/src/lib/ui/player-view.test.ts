import { describe, expect, test } from 'bun:test';
import { cycleRosterIndex, splitPlayerName } from './player-view.js';

describe('shared player view helpers', () => {
  test('splits display names into a small first name and oversized surname', () => {
    expect(splitPlayerName('Jalen Johnson')).toEqual({ firstName: 'Jalen', lastName: 'Johnson' });
    expect(splitPlayerName('Michael Carter-Williams')).toEqual({
      firstName: 'Michael',
      lastName: 'Carter-Williams',
    });
    expect(splitPlayerName('Wembanyama')).toEqual({ firstName: '', lastName: 'Wembanyama' });
    expect(splitPlayerName('  ')).toEqual({ firstName: '', lastName: '' });
  });

  test('cycles roster selection forward and backward with wrap-around', () => {
    expect(cycleRosterIndex(0, -1, 5)).toBe(4);
    expect(cycleRosterIndex(4, 1, 5)).toBe(0);
    expect(cycleRosterIndex(2, 1, 5)).toBe(3);
    expect(cycleRosterIndex(0, 1, 0)).toBe(0);
  });
});
