/**
 * Edition namespace for the standalone New Hoop Rush app (`@hoop-rush/universe`).
 *
 * This app is fully independent of the legacy edition (`apps/web`): it uses
 * its own IndexedDB database, localStorage keys, session keys, and asset
 * caches so the two editions can coexist on the same origin without ever
 * reading or overwriting each other's data. Later integration tasks must
 * route ALL browser storage access through the helpers in this module —
 * never hard-code a legacy key (`hoop-rush-saves-v3`, `hoop-rush:`, ...) and
 * never construct an unnamespaced key directly.
 */

export const EDITION_ID = 'universe' as const;

/** Player-facing edition name shown in the app chrome and page titles. */
export const EDITION_NAME = 'Hoop Rush Universe';

/** Short title used where space is tight (header wordmark, titles). */
export const EDITION_TITLE = 'Hoop Rush: Universe';

export const EDITION_DB_NAME = 'hoop-rush-universe-v1';

/** Prefix for every localStorage key owned by this edition. */
export const EDITION_STORAGE_PREFIX = 'hoop-rush-universe:';

/** Prefix for sessionStorage keys owned by this edition. */
export const EDITION_SESSION_PREFIX = 'hoop-rush-universe-session:';

/** Content-addressed image/asset cache database for this edition. */
export const EDITION_IMAGE_CACHE_NAME = 'hr-universe-images-v1';

/** Pool-cache database for this edition. */
export const EDITION_POOL_CACHE_DB_NAME = 'hoop-rush-universe-cache-v1';

/** Namespaced localStorage key for a logical storage slot. */
export function editionStorageKey(slot: string): string {
  return `${EDITION_STORAGE_PREFIX}${slot}`;
}

/** Namespaced sessionStorage key for a logical session slot. */
export function editionSessionKey(slot: string): string {
  return `${EDITION_SESSION_PREFIX}${slot}`;
}

/** True when a raw storage key belongs to this edition. */
export function isEditionStorageKey(key: string): boolean {
  return key.startsWith(EDITION_STORAGE_PREFIX);
}

/** True when a raw session key belongs to this edition. */
export function isEditionSessionKey(key: string): boolean {
  return key.startsWith(EDITION_SESSION_PREFIX);
}

export const editionNamespace = {
  id: EDITION_ID,
  name: EDITION_NAME,
  title: EDITION_TITLE,
  dbName: EDITION_DB_NAME,
  storagePrefix: EDITION_STORAGE_PREFIX,
  sessionPrefix: EDITION_SESSION_PREFIX,
  imageCacheName: EDITION_IMAGE_CACHE_NAME,
  poolCacheDbName: EDITION_POOL_CACHE_DB_NAME,
  storageKey: editionStorageKey,
  sessionKey: editionSessionKey,
} as const;
