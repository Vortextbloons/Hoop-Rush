import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH,
  type HoopLegacyUniverseLibraryEntry,
} from '@hoop-rush/data-contracts';
import { errorMessageOf } from '#lib/errors.js';
import { hoopLegacyEraLabel } from './hoop-legacy-presenter.js';
import type { HoopLegacyLibrarySaveView } from './hoop-legacy-library-view.js';

const CAREER_STATUS_LABELS: Readonly<Record<string, string>> = {
  'awaiting-signing': 'Awaiting signing',
  active: 'Career in progress',
  'free-agent': 'Free agency',
  retired: 'Retired',
};

function updatedLabelOf(updatedAtIso: string): string {
  const date = new Date(updatedAtIso);
  if (Number.isNaN(date.getTime())) return 'Unknown update';
  return `Updated ${date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;
}

function progressLabelOf(entry: HoopLegacyUniverseLibraryEntry): string {
  if (entry.careerStatus === null) return 'Ready for the draft';
  if (entry.careerStatus !== 'active') {
    return CAREER_STATUS_LABELS[entry.careerStatus] ?? 'Career saved';
  }
  if (entry.nextFixtureIndex >= HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    return 'Regular season complete';
  }
  if (entry.nextFixtureIndex === 0) return 'Season ready to play';
  return `${String(entry.nextFixtureIndex)} league games played`;
}

export function hoopLegacyLibrarySaveOf(
  entry: HoopLegacyUniverseLibraryEntry,
  currentUniverseId: string | null,
): HoopLegacyLibrarySaveView {
  const eraLabel =
    entry.startingEraId === null ? 'Custom league' : hoopLegacyEraLabel(entry.startingEraId);
  return {
    id: entry.universeId,
    name: entry.name,
    eraLabel,
    leagueLabel: entry.universeKind === 'custom' ? 'The Lab' : 'Standard league',
    seasonLabel:
      entry.seasonNumber > 1
        ? `Season ${String(entry.seasonNumber)} · ${entry.seasonKey}`
        : entry.seasonKey,
    statusLabel: progressLabelOf(entry),
    updatedLabel: updatedLabelOf(entry.updatedAtIso),
    archived: entry.archived,
    current: entry.universeId === currentUniverseId,
  };
}

/** Archived saves sit after the active shelf; newest activity leads each group. */
export function hoopLegacyLibrarySavesOf(
  entries: readonly HoopLegacyUniverseLibraryEntry[],
  currentUniverseId: string | null,
): HoopLegacyLibrarySaveView[] {
  return [...entries]
    .sort(
      (left, right) =>
        Number(left.archived) - Number(right.archived) ||
        right.updatedAtIso.localeCompare(left.updatedAtIso) ||
        left.name.localeCompare(right.name) ||
        left.universeId.localeCompare(right.universeId),
    )
    .map((entry) => hoopLegacyLibrarySaveOf(entry, currentUniverseId));
}

/**
 * A stored pointer wins while its save still exists. Without one, a device
 * carrying exactly one published save opens it, preserving the pre-library
 * singleton journey; everything else lands on the shelf.
 */
export function hoopLegacyInitialUniverseId(
  entries: readonly HoopLegacyUniverseLibraryEntry[],
  storedUniverseId: string | null,
): string | null {
  if (storedUniverseId !== null && entries.some((entry) => entry.universeId === storedUniverseId)) {
    return storedUniverseId;
  }
  if (entries.length !== 1) return null;
  const only = entries[0];
  if (only === undefined || only.archived) return null;
  return only.universeId;
}

/**
 * Universe names are local labels, so a new save must not look like an
 * existing one. The suffix also keeps the label within the published limit.
 */
export function hoopLegacyUniqueUniverseName(
  preferred: string,
  existingNames: readonly string[],
): string {
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  const base = preferred.trim() || 'Hoop Legacy';
  for (let attempt = 1; attempt <= 999; attempt += 1) {
    const suffix = attempt === 1 ? '' : ` (${String(attempt)})`;
    const room = Math.max(1, HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH - suffix.length);
    const candidate = `${base.slice(0, room).trimEnd()}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base.slice(0, HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH - 5)} (999)`;
}

export function hoopLegacyIsQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const name = (error as { readonly name?: unknown }).name;
  const code = (error as { readonly code?: unknown }).code;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22;
}

/** Every library failure lands in the same player-facing sentence. */
export function hoopLegacyLibraryErrorMessage(error: unknown): string {
  if (hoopLegacyIsQuotaError(error)) {
    return 'This device ran out of local storage space. Free some space or remove a save, then try again.';
  }
  return errorMessageOf(error);
}
