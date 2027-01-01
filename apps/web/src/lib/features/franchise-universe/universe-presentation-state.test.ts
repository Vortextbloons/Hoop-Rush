import { describe, expect, test } from 'bun:test';
import { friendlyErrorMessage } from './universe-presentation-state.ts';

describe('friendlyErrorMessage', () => {
  test('strips a short code prefix from Error and plain string messages', () => {
    expect(friendlyErrorMessage(new Error('storage: quota exceeded'))).toBe('quota exceeded');
    expect(friendlyErrorMessage('not-found: Player is not on roster')).toBe('Player is not on roster');
  });

  test('keeps multi-word prefixes and ordinary user-facing messages intact', () => {
    expect(friendlyErrorMessage('Trade failed: not enough salary')).toBe('Trade failed: not enough salary');
    expect(friendlyErrorMessage(new Error('Could not save the franchise'))).toBe('Could not save the franchise');
  });

  test('does not strip without a colon separator or with an empty prefix', () => {
    expect(friendlyErrorMessage('storage:quota')).toBe('storage:quota');
    expect(friendlyErrorMessage(': missing code')).toBe(': missing code');
  });

  test('honors the 28-character prefix boundary', () => {
    const atLimit = `${'a'.repeat(27)}: ok`;
    expect(friendlyErrorMessage(atLimit)).toBe('ok');
    const overLimit = `${'a'.repeat(28)}: ok`;
    expect(friendlyErrorMessage(overLimit)).toBe(overLimit);
  });
});
