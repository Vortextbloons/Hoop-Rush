import { describe, expect, test } from 'bun:test';
import { isStaleSaveError } from './stale-save.ts';

describe('isStaleSaveError', () => {
  test('recognizes a SaveStaleError thrown across the persistence port', () => {
    const error = Object.assign(new Error('expected revision 1 but found 2'), {
      name: 'SaveStaleError',
    });
    expect(isStaleSaveError(error)).toBe(true);
  });

  test('rejects other errors and non-error values', () => {
    expect(isStaleSaveError(new Error('conflict'))).toBe(false);
    expect(isStaleSaveError(Object.assign(new Error('x'), { name: 'SaveConflictError' }))).toBe(
      false,
    );
    expect(isStaleSaveError({ name: 7 })).toBe(false);
    expect(isStaleSaveError(null)).toBe(false);
    expect(isStaleSaveError(undefined)).toBe(false);
    expect(isStaleSaveError('SaveStaleError')).toBe(false);
  });
});
