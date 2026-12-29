import { describe, expect, test } from 'bun:test';
import { majorAwardSeal, marginLabel } from './report-presentation.js';

describe('majorAwardSeal', () => {
  test('undecided awards are pending', () => {
    expect(majorAwardSeal({ decided: false, winner: null })).toEqual({
      label: 'Pending',
      pending: true,
    });
  });

  test('decided awards without a qualifier have no winner seal', () => {
    expect(majorAwardSeal({ decided: true, winner: null })).toEqual({
      label: 'No qualifier',
      pending: true,
    });
  });

  test('decided awards with a winner show the winner seal', () => {
    expect(majorAwardSeal({ decided: true, winner: { displayName: 'A Star' } })).toEqual({
      label: 'Winner',
      pending: false,
    });
  });
});

describe('marginLabel', () => {
  test('formats win, loss, and tie margins', () => {
    expect(marginLabel(112, 100)).toBe('+12');
    expect(marginLabel(98, 102)).toBe('-4');
    expect(marginLabel(100, 100)).toBe('0');
  });
});
