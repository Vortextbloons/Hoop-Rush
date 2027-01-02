/**
 * Pure player-face helpers: face-index lookup, headshot URL templating,
 * and deterministic fallback-avatar values. No browser, Svelte, or
 * network access — safe in Bun tests and SSR.
 */
import { playerVersionId, type FaceIndex, type FaceIndexEntry, type HoopRushManifest } from '@hoop-rush/data-contracts';

/** Face-index entry shape from data-contracts (identity + photo ids). */
export type PlayerFaceEntry = FaceIndexEntry;

export type PlayerFaceSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface FaceLookupQuery {
  readonly playerId?: string | null;
  readonly playerVersionId?: string | null;
  readonly displayName?: string | null;
  readonly franchiseId?: string | null;
  readonly eraId?: string | null;
  readonly seasonKey?: string | null;
}

/** Trailing scenario season suffix (`James '04`) is not part of the real name. */
export function normalizeFaceLookupName(displayName: string): string {
  return displayName
    .trim()
    .replace(/\s+'\d{2}$/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

interface FaceMaps {
  readonly byVersion: ReadonlyMap<string, FaceIndexEntry>;
  readonly byPlayerId: ReadonlyMap<string, FaceIndexEntry>;
  readonly byDisplayName: ReadonlyMap<string, FaceIndexEntry>;
  readonly byNormalizedName: ReadonlyMap<string, FaceIndexEntry>;
  readonly entries: readonly FaceIndexEntry[];
}

const mapsCache = new WeakMap<object, FaceMaps>();

function mapsFor(index: FaceIndex | readonly FaceIndexEntry[]): FaceMaps {
  const key = index as object;
  const cached = mapsCache.get(key);
  if (cached !== undefined) return cached;
  const entries: readonly FaceIndexEntry[] = 'players' in index ? index.players : index;
  const byVersion = new Map<string, FaceIndexEntry>();
  const byPlayerId = new Map<string, FaceIndexEntry>();
  const byDisplayName = new Map<string, FaceIndexEntry>();
  const byNormalizedName = new Map<string, FaceIndexEntry>();
  for (const entry of entries) {
    const version = playerVersionId(entry.playerId, entry.franchiseId, entry.eraId, entry.seasonKey);
    if (!byVersion.has(version)) byVersion.set(version, entry);
    if (!byPlayerId.has(entry.playerId)) byPlayerId.set(entry.playerId, entry);
    if (!byDisplayName.has(entry.displayName)) byDisplayName.set(entry.displayName, entry);
    const normalized = normalizeFaceLookupName(entry.displayName);
    if (!byNormalizedName.has(normalized)) byNormalizedName.set(normalized, entry);
  }
  const maps: FaceMaps = { byVersion, byPlayerId, byDisplayName, byNormalizedName, entries };
  mapsCache.set(key, maps);
  return maps;
}

/**
 * Resolve a face entry by playerVersionId first, then a franchise/era/
 * season-scoped identity match, then playerId, then displayName (exact,
 * then case-insensitive with the scenario season suffix stripped).
 * Returns null when the index or the player is unavailable.
 */
export function faceEntryFor(
  faceIndex: FaceIndex | readonly FaceIndexEntry[] | null | undefined,
  query: FaceLookupQuery,
): FaceIndexEntry | null {
  if (faceIndex === null || faceIndex === undefined) return null;
  const maps = mapsFor(faceIndex);

  const version = query.playerVersionId ?? null;
  if (version !== null && version !== '') {
    const byVersion = maps.byVersion.get(version);
    if (byVersion !== undefined) return byVersion;
  }

  const playerId = query.playerId ?? null;
  const displayName = query.displayName ?? null;
  if (query.franchiseId || query.eraId || query.seasonKey) {
    const scoped = maps.entries.find((entry) => {
      const identityMatch =
        playerId !== null && playerId !== ''
          ? entry.playerId === playerId
          : displayName !== null
            ? normalizeFaceLookupName(entry.displayName) === normalizeFaceLookupName(displayName)
            : true;
      return (
        identityMatch &&
        (!query.franchiseId || entry.franchiseId === query.franchiseId) &&
        (!query.eraId || entry.eraId === query.eraId) &&
        (!query.seasonKey || entry.seasonKey === query.seasonKey)
      );
    });
    if (scoped !== undefined) return scoped;
  }

  if (playerId !== null && playerId !== '') {
    const direct = maps.byPlayerId.get(playerId);
    if (direct !== undefined) return direct;
  }

  if (displayName !== null && displayName.trim() !== '') {
    const exact = maps.byDisplayName.get(displayName);
    if (exact !== undefined) return exact;
    return maps.byNormalizedName.get(normalizeFaceLookupName(displayName)) ?? null;
  }

  return null;
}

function validHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function applyTemplate(template: string | null | undefined, token: string, value: string | null | undefined): string | null {
  if (!template || !value || !template.includes(token)) return null;
  return validHttpUrl(template.replaceAll(token, encodeURIComponent(value)));
}

/**
 * Ordered headshot candidates for an entry: the NBA primary template
 * (skipped when the index says no NBA headshot is available), the
 * secondary bbref template via `altIds.bbref`, then a direct photo URL.
 * Invalid or untemplated results are dropped; returns [] when nothing
 * usable exists.
 */
export function headshotUrlsFor(entry: FaceIndexEntry | null | undefined, manifest: HoopRushManifest | null | undefined): string[] {
  if (!entry || !manifest) return [];
  const urls: string[] = [];
  const push = (url: string | null): void => {
    if (url !== null && !urls.includes(url)) urls.push(url);
  };
  if (entry.altIds?.nbaHeadshotAvailable !== false) {
    push(applyTemplate(manifest.assets.headshotUrlTemplate, '{playerExternalId}', entry.playerExternalId));
  }
  push(applyTemplate(manifest.assets.headshotUrlTemplateSecondary, '{altIds.bbref}', entry.altIds?.bbref));
  const photoUrl = entry.altIds?.photoUrl;
  if (photoUrl) push(validHttpUrl(photoUrl));
  return urls;
}

/** Best headshot URL for an entry, or null when no template/ids resolve. */
export function headshotUrlFor(entry: FaceIndexEntry | null | undefined, manifest: HoopRushManifest | null | undefined): string | null {
  return headshotUrlsFor(entry, manifest)[0] ?? null;
}

const NAME_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

/** Up to two initials from a display name (`LeBron James` -> `LJ`); `?` when empty. */
export function initialsFor(displayName: string | null | undefined): string {
  if (!displayName) return '?';
  const words = displayName
    .replace(/\s+'\d{2}$/, '')
    .split(/[\s-]+/)
    .map((word) => word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
    .filter((word) => word !== '');
  while (words.length > 1 && NAME_SUFFIXES.has((words[words.length - 1] ?? '').toLowerCase().replace(/\.$/, ''))) {
    words.pop();
  }
  const first = words[0]?.charAt(0) ?? '';
  if (words.length <= 1) return first === '' ? '?' : first.toUpperCase();
  const last = words[words.length - 1]?.charAt(0) ?? '';
  return `${first}${last}`.toUpperCase();
}

export interface NameColors {
  readonly hue: number;
  readonly background: string;
  readonly foreground: string;
}

/** Deterministic fallback-avatar colors from a name (same name, same hue). */
export function colorsForName(displayName: string | null | undefined): NameColors {
  const seed = (displayName ?? '').trim() || '?';
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  return { hue, background: `hsl(${hue} 45% 22%)`, foreground: `hsl(${hue} 85% 82%)` };
}
