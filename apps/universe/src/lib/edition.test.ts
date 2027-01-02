import { describe, expect, test } from 'bun:test';
import {
  EDITION_DB_NAME,
  EDITION_IMAGE_CACHE_NAME,
  EDITION_NAME,
  EDITION_POOL_CACHE_DB_NAME,
  EDITION_SESSION_PREFIX,
  EDITION_STORAGE_PREFIX,
  EDITION_TITLE,
  editionSessionKey,
  editionStorageKey,
  isEditionSessionKey,
  isEditionStorageKey,
} from './edition.ts';

/** Legacy edition identifiers this app must never reuse. */
const LEGACY = { dbName: 'hoop-rush-saves-v3', storagePrefix: 'hoop-rush:', imageCacheName: 'hr-images-v1' } as const;

describe('edition namespace constants', () => {
  test('uses the required fresh names', () => {
    expect(EDITION_DB_NAME).toBe('hoop-rush-universe-v1');
    expect(EDITION_STORAGE_PREFIX).toBe('hoop-rush-universe:');
    expect(EDITION_SESSION_PREFIX.startsWith('hoop-rush-universe')).toBe(true);
    expect(EDITION_IMAGE_CACHE_NAME).toBe('hr-universe-images-v1');
    expect(EDITION_POOL_CACHE_DB_NAME).toBe('hoop-rush-universe-cache-v1');
    expect(EDITION_NAME.length).toBeGreaterThan(0);
    expect(EDITION_TITLE.length).toBeGreaterThan(0);
  });

  test('never equals a legacy identifier', () => {
    expect(EDITION_DB_NAME).not.toBe(LEGACY.dbName);
    expect(EDITION_STORAGE_PREFIX).not.toBe(LEGACY.storagePrefix);
    expect(EDITION_IMAGE_CACHE_NAME).not.toBe(LEGACY.imageCacheName);
    expect(EDITION_POOL_CACHE_DB_NAME).not.toBe(LEGACY.dbName);
    // The legacy bare prefix must not swallow edition keys, and vice versa:
    // `hoop-rush:lite-mode` is legacy, `hoop-rush-universe:...` is ours.
    expect(LEGACY.storagePrefix.startsWith(EDITION_STORAGE_PREFIX)).toBe(false);
    expect(EDITION_STORAGE_PREFIX.startsWith(LEGACY.storagePrefix)).toBe(false);
  });
});

describe('naming helpers', () => {
  test('storageKey namespaces a slot', () => {
    expect(editionStorageKey('lite-mode')).toBe('hoop-rush-universe:lite-mode');
    expect(editionStorageKey('save-slots')).toBe('hoop-rush-universe:save-slots');
  });

  test('sessionKey namespaces a slot', () => {
    expect(editionSessionKey('draft')).toBe('hoop-rush-universe-session:draft');
  });

  test('helpers never produce a legacy-prefixed key for plain slots', () => {
    for (const slot of ['lite-mode', 'profile', 'save-1', 'settings']) {
      expect(editionStorageKey(slot).startsWith(LEGACY.storagePrefix)).toBe(false);
      expect(editionSessionKey(slot).startsWith(LEGACY.storagePrefix)).toBe(false);
    }
  });

  test('isEditionStorageKey / isEditionSessionKey classify keys', () => {
    expect(isEditionStorageKey('hoop-rush-universe:lite-mode')).toBe(true);
    expect(isEditionStorageKey('hoop-rush:lite-mode')).toBe(false);
    expect(isEditionStorageKey('hoop-rush-saves-v3')).toBe(false);
    expect(isEditionSessionKey(editionSessionKey('x'))).toBe(true);
    expect(isEditionSessionKey(editionStorageKey('x'))).toBe(false);
  });
});
