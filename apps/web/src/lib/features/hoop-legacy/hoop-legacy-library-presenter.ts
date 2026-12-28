import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH,
  isHoopLegacyUnavailableUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryItem,
} from '@hoop-rush/data-contracts';
import { errorMessageOf } from '#lib/errors.js';
import { hoopLegacyEraLabel } from './hoop-legacy-presenter.js';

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
) {
  const eraLabel =
    entry.startingEraId === null ? 'Custom league' : hoopLegacyEraLabel(entry.startingEraId);
  const id: string = entry.universeId;
  const seasonLabel: string =
    entry.seasonNumber > 1
      ? `Season ${String(entry.seasonNumber)} · ${entry.seasonKey}`
      : entry.seasonKey;
  return {
    kind: 'available' as const,
    id,
    name: entry.name,
    eraLabel,
    leagueLabel: entry.universeKind === 'custom' ? 'The Lab' : 'Standard league',
    seasonLabel,
    statusLabel: progressLabelOf(entry),
    seasonProgress:
      entry.careerStatus === 'active'
        ? {
            played: Math.min(entry.nextFixtureIndex, HOOP_LEGACY_SEASON_FIXTURE_COUNT),
            total: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
          }
        : null,
    updatedLabel: updatedLabelOf(entry.updatedAtIso),
    archived: entry.archived,
    current: id === currentUniverseId,
  };
}

/** Archived saves sit after the active shelf; newest activity leads each group. */
export function hoopLegacyLibrarySavesOf(
  items: readonly HoopLegacyUniverseLibraryItem[],
  currentUniverseId: string | null,
) {
  const available = items.filter(
    (item): item is HoopLegacyUniverseLibraryEntry =>
      !isHoopLegacyUnavailableUniverseLibraryEntry(item),
  );
  const unavailable = items.filter(isHoopLegacyUnavailableUniverseLibraryEntry);
  return [
    ...[...available]
      .sort(
        (left, right) =>
          Number(left.archived) - Number(right.archived) ||
          right.updatedAtIso.localeCompare(left.updatedAtIso) ||
          left.name.localeCompare(right.name) ||
          left.universeId.localeCompare(right.universeId),
      )
      .map((entry) => hoopLegacyLibrarySaveOf(entry, currentUniverseId)),
    ...unavailable
      .sort((left, right) => left.universeId.localeCompare(right.universeId))
      .map((item) => {
        const id: string = item.universeId;
        return { kind: 'unavailable' as const, id, label: item.label };
      }),
  ];
}

type HoopLegacyLibrarySaveViewBase = ReturnType<typeof hoopLegacyLibrarySavesOf>[number];
export type HoopLegacyLibraryAvailableSaveView = Extract<
  HoopLegacyLibrarySaveViewBase,
  { readonly kind: 'available' }
>;
export type HoopLegacyLibraryUnavailableSaveView = Extract<
  HoopLegacyLibrarySaveViewBase,
  { readonly kind: 'unavailable' }
>;
export type HoopLegacyLibrarySaveView =
  HoopLegacyLibraryAvailableSaveView | HoopLegacyLibraryUnavailableSaveView;

/**
 * A stored pointer wins while its save still exists. Without one, a device
 * carrying exactly one published save opens it, preserving the pre-library
 * singleton journey; everything else lands on the shelf.
 */
export function hoopLegacyInitialUniverseId(
  items: readonly HoopLegacyUniverseLibraryItem[],
  storedUniverseId: string | null,
): string | null {
  const available = items.filter(
    (item): item is HoopLegacyUniverseLibraryEntry =>
      !isHoopLegacyUnavailableUniverseLibraryEntry(item),
  );
  if (
    storedUniverseId !== null &&
    available.some((entry) => entry.universeId === storedUniverseId)
  ) {
    return storedUniverseId;
  }
  if (available.length !== 1) return null;
  const only = available[0];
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
