/**
 * Best-effort localStorage primitives shared by Franchise Universe view
 * preferences. Storage failures (unavailable, blocked, quota, malformed JSON)
 * degrade to `null`/no-op; callers own keys, validation, caps and fallbacks.
 */

export interface StorageReader {
  getItem(key: string): string | null;
}

export interface StorageWriter {
  setItem(key: string, value: string): void;
}

export type KeyValueStorage = StorageReader & StorageWriter;

export function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readStorageText(key: string, storage: StorageReader | null = safeLocalStorage()): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeStorageText(key: string, value: string, storage: StorageWriter | null = safeLocalStorage()): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Preference persistence is best-effort.
  }
}

export function readStorageJson(key: string, storage: StorageReader | null = safeLocalStorage()): unknown {
  const raw = readStorageText(key, storage);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function writeStorageJson(key: string, value: unknown, storage: StorageWriter | null = safeLocalStorage()): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Preference persistence is best-effort.
  }
}
