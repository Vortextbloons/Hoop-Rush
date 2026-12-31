// Validated, best-effort persistence for Hot Seat *view* preferences only:
// which tab/filter/sort/search/scroll a screen was left on. This never
// touches simulation state or saves — a corrupt or stale entry simply
// falls back to the caller's defaults.

export interface ViewPrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function viewPrefStorage(): ViewPrefStorage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

const KEY_PREFIX = 'hoop-rush.hot-seat.view:';

export function viewPrefKey(screen: string, scope?: string): string {
  const clean = (value: string): string => value.replace(/[^a-zA-Z0-9:_-]/g, '-');
  return scope === undefined
    ? `${KEY_PREFIX}${clean(screen)}`
    : `${KEY_PREFIX}${clean(screen)}:${clean(scope)}`;
}

/**
 * Read and validate stored prefs. `parse` receives the decoded JSON (or
 * `null` when absent/unparseable) and returns the prefs to use, or `null`
 * to fall back to `fallback`. Storage failures never propagate.
 */
export function readViewPrefs<T>(
  key: string,
  fallback: T,
  parse: (raw: unknown) => T | null,
  storage: ViewPrefStorage | null = viewPrefStorage(),
): T {
  try {
    const rawText = storage?.getItem(key) ?? null;
    if (rawText === null) return fallback;
    return parse(JSON.parse(rawText) as unknown) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeViewPrefs(
  key: string,
  value: unknown,
  storage: ViewPrefStorage | null = viewPrefStorage(),
): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // View prefs are a nicety; losing them must never break the screen.
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function boundedString(value: unknown, fallback = '', maxLength = 100): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : fallback;
}

export function stringIdOf(value: unknown, maxLength = 128): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed.slice(0, maxLength);
}

export function scrollTopOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(Math.floor(value), 100_000);
}

export function rememberScroll(top: number, save: (top: number) => void) {
  return (node: HTMLElement) => {
    node.scrollTop = top;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function flush() {
      clearTimeout(timer);
      timer = undefined;
      save(node.scrollTop);
    }
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(flush, 150);
    }
    node.addEventListener('scroll', schedule);
    window.addEventListener('pagehide', flush);
    return () => {
      if (timer !== undefined) flush();
      node.removeEventListener('scroll', schedule);
      window.removeEventListener('pagehide', flush);
    };
  };
}
