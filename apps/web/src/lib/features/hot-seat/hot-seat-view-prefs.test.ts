import { describe, expect, test } from 'bun:test';
import {
  boundedString,
  pickEnum,
  readViewPrefs,
  scrollTopOf,
  stringIdOf,
  viewPrefKey,
  writeViewPrefs,
  type ViewPrefStorage,
} from './hot-seat-view-prefs.ts';

function memoryStorage(initial: Record<string, string> = {}): ViewPrefStorage & {
  readonly data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

const throwingStorage: ViewPrefStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

interface Prefs {
  readonly tab: 'players' | 'picks';
  readonly search: string;
  readonly scroll: number;
}

const FALLBACK: Prefs = { tab: 'players', search: '', scroll: 0 };

function parsePrefs(raw: unknown): Prefs | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  return {
    tab: pickEnum(record.tab, ['players', 'picks'] as const, FALLBACK.tab),
    search: boundedString(record.search, FALLBACK.search),
    scroll: scrollTopOf(record.scroll) ?? FALLBACK.scroll,
  };
}

describe('view prefs storage', () => {
  test('round-trips validated prefs through JSON', () => {
    const storage = memoryStorage();
    writeViewPrefs('k', { tab: 'picks', search: 'curry', scroll: 240 }, storage);
    expect(readViewPrefs('k', FALLBACK, parsePrefs, storage)).toEqual({
      tab: 'picks',
      search: 'curry',
      scroll: 240,
    });
  });

  test('falls back on absent, unparseable, or rejected storage', () => {
    expect(readViewPrefs('missing', FALLBACK, parsePrefs, memoryStorage())).toEqual(FALLBACK);
    expect(readViewPrefs('k', FALLBACK, parsePrefs, memoryStorage({ k: '{not json' }))).toEqual(
      FALLBACK,
    );
    expect(readViewPrefs('k', FALLBACK, parsePrefs, throwingStorage)).toEqual(FALLBACK);
    expect(readViewPrefs('k', FALLBACK, () => null, memoryStorage({ k: '{}' }))).toEqual(FALLBACK);
    expect(readViewPrefs('k', FALLBACK, parsePrefs, null)).toEqual(FALLBACK);
  });

  test('invalid fields fall back independently, valid fields survive', () => {
    const storage = memoryStorage({
      k: JSON.stringify({ tab: 'bogus', search: 'lebron', scroll: -5 }),
    });
    expect(readViewPrefs('k', FALLBACK, parsePrefs, storage)).toEqual({
      tab: 'players',
      search: 'lebron',
      scroll: 0,
    });
  });

  test('write failures are swallowed', () => {
    expect(() => writeViewPrefs('k', { tab: 'picks' }, throwingStorage)).not.toThrow();
    expect(() => writeViewPrefs('k', { tab: 'picks' }, null)).not.toThrow();
  });
});

describe('view pref validators', () => {
  test('pickEnum only accepts listed strings', () => {
    const allowed = ['a', 'b'] as const;
    expect(pickEnum('b', allowed, 'a')).toBe('b');
    expect(pickEnum('c', allowed, 'a')).toBe('a');
    expect(pickEnum(3, allowed, 'a')).toBe('a');
    expect(pickEnum(undefined, allowed, 'a')).toBe('a');
  });

  test('boundedString caps length and rejects non-strings', () => {
    expect(boundedString('abcdef', '', 3)).toBe('abc');
    expect(boundedString(42, 'fallback')).toBe('fallback');
    expect(boundedString('ok')).toBe('ok');
  });

  test('stringIdOf trims, rejects blanks, and caps length', () => {
    expect(stringIdOf('  p1  ')).toBe('p1');
    expect(stringIdOf('   ')).toBeNull();
    expect(stringIdOf(7)).toBeNull();
    expect(stringIdOf('abcdef', 3)).toBe('abc');
  });

  test('scrollTopOf floors, clamps, and rejects unusable values', () => {
    expect(scrollTopOf(12.9)).toBe(12);
    expect(scrollTopOf(0)).toBe(0);
    expect(scrollTopOf(-1)).toBeNull();
    expect(scrollTopOf(Number.NaN)).toBeNull();
    expect(scrollTopOf(Number.POSITIVE_INFINITY)).toBeNull();
    expect(scrollTopOf(999_999)).toBe(100_000);
    expect(scrollTopOf('120')).toBeNull();
  });

  test('viewPrefKey namespaces and sanitizes the scope', () => {
    expect(viewPrefKey('leaders')).toBe('hoop-rush.hot-seat.view:leaders');
    expect(viewPrefKey('trade-column', 'user:lal 1')).toBe(
      'hoop-rush.hot-seat.view:trade-column:user:lal-1',
    );
  });
});
