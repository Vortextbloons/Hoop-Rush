/**
 * Edition-namespaced Web Storage helpers for the Universe edition.
 *
 * Every key goes through `editionStorageKey` / `editionSessionKey` from
 * `#lib/edition.ts`, so nothing here can read or overwrite a legacy key.
 * Reads never throw: a missing browser store, a
 * blocked store (private mode), or corrupt JSON all yield the caller's
 * fallback. Writes return whether the value landed so callers can surface
 * a failure instead of silently pretending a preference saved.
 *
 * The optional `storage` parameter exists for tests; production callers
 * omit it and get the real `localStorage` / `sessionStorage`, resolved at
 * call time (never at module load, so SSR stays safe).
 */
import { editionSessionKey, editionStorageKey } from '#lib/edition.ts';

export interface EditionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultLocalStorage(): EditionStorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function defaultSessionStorage(): EditionStorageLike | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function readText(store: EditionStorageLike | null, keyOf: (slot: string) => string, slot: string): string | null {
  if (store === null) return null;
  try {
    return store.getItem(keyOf(slot));
  } catch {
    return null;
  }
}

function writeText(store: EditionStorageLike | null, keyOf: (slot: string) => string, slot: string, value: string): boolean {
  if (store === null) return false;
  try {
    store.setItem(keyOf(slot), value);
    return true;
  } catch {
    return false;
  }
}

function removeText(store: EditionStorageLike | null, keyOf: (slot: string) => string, slot: string): boolean {
  if (store === null) return false;
  try {
    store.removeItem(keyOf(slot));
    return true;
  } catch {
    return false;
  }
}

/** Raw namespaced localStorage read; null when unset or unavailable. */
export function readEditionText(slot: string, storage?: EditionStorageLike): string | null {
  return readText(storage ?? defaultLocalStorage(), editionStorageKey, slot);
}

/** Raw namespaced localStorage write. Returns false when nothing was stored. */
export function writeEditionText(slot: string, value: string, storage?: EditionStorageLike): boolean {
  return writeText(storage ?? defaultLocalStorage(), editionStorageKey, slot, value);
}

/** Removes a namespaced localStorage slot. */
export function removeEditionText(slot: string, storage?: EditionStorageLike): boolean {
  return removeText(storage ?? defaultLocalStorage(), editionStorageKey, slot);
}

/** JSON localStorage read with a fallback for missing/corrupt values. */
export function readEditionJson<T>(slot: string, fallback: T, storage?: EditionStorageLike): T {
  const raw = readEditionText(slot, storage);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** JSON localStorage write. Returns false when nothing was stored. */
export function writeEditionJson(slot: string, value: unknown, storage?: EditionStorageLike): boolean {
  try {
    return writeEditionText(slot, JSON.stringify(value), storage);
  } catch {
    return false;
  }
}

/** Raw namespaced sessionStorage read; null when unset or unavailable. */
export function readEditionSessionText(slot: string, storage?: EditionStorageLike): string | null {
  return readText(storage ?? defaultSessionStorage(), editionSessionKey, slot);
}

/** Raw namespaced sessionStorage write. Returns false when nothing was stored. */
export function writeEditionSessionText(slot: string, value: string, storage?: EditionStorageLike): boolean {
  return writeText(storage ?? defaultSessionStorage(), editionSessionKey, slot, value);
}

/** JSON sessionStorage read with a fallback for missing/corrupt values. */
export function readEditionSessionJson<T>(slot: string, fallback: T, storage?: EditionStorageLike): T {
  const raw = readEditionSessionText(slot, storage);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** JSON sessionStorage write. Returns false when nothing was stored. */
export function writeEditionSessionJson(slot: string, value: unknown, storage?: EditionStorageLike): boolean {
  try {
    return writeEditionSessionText(slot, JSON.stringify(value), storage);
  } catch {
    return false;
  }
}
