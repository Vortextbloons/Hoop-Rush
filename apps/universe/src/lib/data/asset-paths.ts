/**
 * Pure URL helpers for staged Universe assets (no `$app` imports, so Bun
 * tests can exercise them). Manifest entries store paths relative to the
 * manifest itself (`draft-catalog.json`, `era-sim/1960s.json`), so every
 * entry URL is resolved against the manifest URL — which is already
 * base-aware when it came from `staticAsset` — keeping subpath deploys
 * correct.
 */

const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i;

export function isAbsoluteUrl(url: string): boolean {
  return ABSOLUTE_URL.test(url.trim()) || url.trim().startsWith('//');
}

function normalizePath(path: string): string {
  const absolute = path.startsWith('/');
  const parts: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return `${absolute ? '/' : ''}${parts.join('/')}`;
}

/**
 * Resolve a manifest entry URL against the manifest URL.
 *
 * - Absolute URLs pass through untouched.
 * - Root-absolute entries (`/data/...`) pass through as written; the
 *   caller base-prefixes them with `staticAsset`.
 * - Relative entries resolve against the manifest's directory, so a
 *   manifest at `<base>/data/manifest.json` yields `<base>/data/<entry>`.
 */
export function resolveManifestRelativeUrl(manifestUrl: string, entryUrl: string): string {
  const entry = entryUrl.trim();
  if (isAbsoluteUrl(entry) || entry.startsWith('/')) return entry;
  if (isAbsoluteUrl(manifestUrl)) {
    try {
      return new URL(entry, manifestUrl).toString();
    } catch {
      // Fall through to path joining for malformed bases.
    }
  }
  const slash = manifestUrl.lastIndexOf('/');
  const directory = slash >= 0 ? manifestUrl.slice(0, slash + 1) : '';
  return normalizePath(`${directory}${entry}`);
}
