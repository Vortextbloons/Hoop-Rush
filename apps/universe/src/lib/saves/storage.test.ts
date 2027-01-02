import { describe, expect, test } from 'bun:test';
import type { EditionStorageLike } from './storage.ts';
import {
  readEditionJson,
  readEditionSessionJson,
  readEditionSessionText,
  readEditionText,
  removeEditionText,
  writeEditionJson,
  writeEditionSessionText,
  writeEditionText,
} from './storage.ts';

class StubStorage implements EditionStorageLike {
  readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

class ThrowingStorage implements EditionStorageLike {
  getItem(): string | null {
    throw new Error('blocked');
  }

  setItem(): void {
    throw new Error('blocked');
  }

  removeItem(): void {
    throw new Error('blocked');
  }
}

describe('edition-namespaced storage helpers', () => {
  test('text round-trip uses the edition prefix, never the legacy one', () => {
    const storage = new StubStorage();
    expect(writeEditionText('settings:lite-mode', 'true', storage)).toBe(true);
    expect(storage.map.get('hoop-rush-universe:settings:lite-mode')).toBe('true');
    expect([...storage.map.keys()].every((key) => !key.startsWith('hoop-rush:'))).toBe(true);
    expect(readEditionText('settings:lite-mode', storage)).toBe('true');
    expect(readEditionText('missing', storage)).toBeNull();
  });

  test('json round-trip and corrupt-value fallback', () => {
    const storage = new StubStorage();
    expect(writeEditionJson('prefs', { speed: 'fast', n: 2 }, storage)).toBe(true);
    expect(readEditionJson<{ speed: string; n: number } | null>('prefs', null, storage)).toEqual({ speed: 'fast', n: 2 });
    expect(readEditionJson('missing', 'fallback', storage)).toBe('fallback');
    storage.map.set('hoop-rush-universe:broken', '{oops');
    expect(readEditionJson('broken', 'fallback', storage)).toBe('fallback');
  });

  test('remove clears only the namespaced slot', () => {
    const storage = new StubStorage();
    writeEditionText('slot', 'value', storage);
    expect(removeEditionText('slot', storage)).toBe(true);
    expect(readEditionText('slot', storage)).toBeNull();
  });

  test('session helpers use the session prefix', () => {
    const storage = new StubStorage();
    expect(writeEditionSessionText('draft', 'abc', storage)).toBe(true);
    expect(storage.map.has('hoop-rush-universe-session:draft')).toBe(true);
    expect(readEditionSessionText('draft', storage)).toBe('abc');
    expect(readEditionSessionJson('draft', 'fallback', storage)).toBe('fallback');
  });

  test('throwing storage degrades to fallback/false instead of raising', () => {
    const storage = new ThrowingStorage();
    expect(readEditionText('slot', storage)).toBeNull();
    expect(readEditionJson('slot', 'fallback', storage)).toBe('fallback');
    expect(writeEditionText('slot', 'value', storage)).toBe(false);
    expect(writeEditionJson('slot', { a: 1 }, storage)).toBe(false);
    expect(removeEditionText('slot', storage)).toBe(false);
  });
});
