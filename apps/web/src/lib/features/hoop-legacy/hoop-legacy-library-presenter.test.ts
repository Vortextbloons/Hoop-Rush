import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH,
  hoopLegacyUniverseLibraryEntrySchema,
  idSchema,
  type HoopLegacyUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryItem,
} from '@hoop-rush/data-contracts';
import {
  hoopLegacyInitialUniverseId,
  hoopLegacyIsQuotaError,
  hoopLegacyLibrarySavesOf,
  hoopLegacyUniqueUniverseName,
} from './hoop-legacy-library-presenter.js';

function entry(overrides: Record<string, unknown> = {}): HoopLegacyUniverseLibraryEntry {
  return hoopLegacyUniverseLibraryEntrySchema.parse({
    universeId: 'legacy-library-a',
    name: 'Modern 2025-26',
    archived: false,
    createdAtIso: '2026-11-28T12:00:00.000Z',
    updatedAtIso: '2026-11-28T16:00:00.000Z',
    universeKind: 'standard',
    startingEraId: '2020s',
    seasonKey: '2025-26',
    seasonNumber: 1,
    careerStatus: null,
    revision: 0,
    nextFixtureIndex: 0,
    ...overrides,
  });
}

function unavailableEntry(universeId: string, label: string): HoopLegacyUniverseLibraryItem {
  return { universeId: idSchema.parse(universeId), unavailable: true, label };
}

test('a stored universe id wins while that save still exists', () => {
  const entries = [entry(), entry({ universeId: 'legacy-library-b', archived: true })];
  expect(hoopLegacyInitialUniverseId(entries, 'legacy-library-b')).toBe('legacy-library-b');
  expect(hoopLegacyInitialUniverseId(entries, 'legacy-library-missing')).toBeNull();
  expect(hoopLegacyInitialUniverseId(entries, null)).toBeNull();
});

test('a lone published save preserves the pre-library singleton journey', () => {
  expect(hoopLegacyInitialUniverseId([entry()], null)).toBe('legacy-library-a');
  expect(hoopLegacyInitialUniverseId([entry({ archived: true })], null)).toBeNull();
  expect(
    hoopLegacyInitialUniverseId([entry(), entry({ universeId: 'legacy-library-b' })], null),
  ).toBeNull();
});

test('new universe names stay unique and inside the published limit', () => {
  expect(hoopLegacyUniqueUniverseName('Modern 2025-26', [])).toBe('Modern 2025-26');
  expect(hoopLegacyUniqueUniverseName('Modern 2025-26', ['modern 2025-26'])).toBe(
    'Modern 2025-26 (2)',
  );
  expect(hoopLegacyUniqueUniverseName('Modern 2025-26', ['Modern 2025-26'])).toBe(
    'Modern 2025-26 (2)',
  );
  const long = 'x'.repeat(HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH);
  const unique = hoopLegacyUniqueUniverseName(long, [long]);
  expect(unique.length).toBeLessThanOrEqual(HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH);
  expect(unique.endsWith(' (2)')).toBe(true);
});

test('save rows lead with active universes and name the current one', () => {
  const saves = hoopLegacyLibrarySavesOf(
    [
      entry({ universeId: 'legacy-library-new', updatedAtIso: '2026-11-28T18:00:00.000Z' }),
      entry({ universeId: 'legacy-library-old', updatedAtIso: '2026-11-28T10:00:00.000Z' }),
      entry({
        universeId: 'legacy-library-archived',
        archived: true,
        updatedAtIso: '2026-11-28T20:00:00.000Z',
      }),
    ],
    'legacy-library-old',
  );
  expect(saves.map((save) => save.id)).toEqual([
    'legacy-library-new',
    'legacy-library-old',
    'legacy-library-archived',
  ]);
  expect(saves[1]).toMatchObject({
    current: true,
    archived: false,
    eraLabel: 'Modern',
    leagueLabel: 'Standard league',
    statusLabel: 'Ready for the draft',
    seasonProgress: null,
  });
  expect(saves[2]?.kind === 'available' && saves[2].archived).toBe(true);
});

test('incompatible saves keep their own labels and cannot be selected', () => {
  const saves = hoopLegacyLibrarySavesOf(
    [
      entry(),
      unavailableEntry('legacy-library-old', 'Old Career'),
      unavailableEntry('legacy-library-fallback', 'legacy-library-fallback'),
    ],
    'legacy-library-old',
  );
  expect(saves).toHaveLength(3);
  expect(saves[0]).toMatchObject({
    kind: 'available',
    id: 'legacy-library-a',
    current: false,
  });
  expect(saves[1]).toEqual({
    kind: 'unavailable',
    id: 'legacy-library-fallback',
    label: 'legacy-library-fallback',
  });
  expect(saves[2]).toEqual({
    kind: 'unavailable',
    id: 'legacy-library-old',
    label: 'Old Career',
  });
  expect(
    hoopLegacyInitialUniverseId(
      [unavailableEntry('legacy-library-old', 'Old Career')],
      'legacy-library-old',
    ),
  ).toBeNull();
  expect(
    hoopLegacyInitialUniverseId(
      [
        entry(),
        entry({ universeId: 'legacy-library-b' }),
        unavailableEntry('legacy-library-old', 'Old Career'),
      ],
      'legacy-library-old',
    ),
  ).toBeNull();
});

test('career progress and custom leagues read in basketball terms', () => {
  const [active] = hoopLegacyLibrarySavesOf(
    [
      entry({
        universeKind: 'custom',
        startingEraId: null,
        careerStatus: 'active',
        nextFixtureIndex: 12,
        seasonNumber: 2,
      }),
    ],
    null,
  );
  expect(active).toMatchObject({
    eraLabel: 'Custom league',
    leagueLabel: 'The Lab',
    seasonLabel: 'Season 2 · 2025-26',
    statusLabel: '12 league games played',
    seasonProgress: { played: 12, total: HOOP_LEGACY_SEASON_FIXTURE_COUNT },
  });
});

test('quota failures are recognised separately from other library errors', () => {
  expect(hoopLegacyIsQuotaError(new DOMException('full', 'QuotaExceededError'))).toBe(true);
  expect(hoopLegacyIsQuotaError(new Error('full'))).toBe(false);
  expect(hoopLegacyIsQuotaError(null)).toBe(false);
});
