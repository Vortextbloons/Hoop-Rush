/* eslint-disable @typescript-eslint/require-await -- the in-memory repository mirrors the async port */
import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
  HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES,
  hoopLegacyUniverseLibraryEntrySchema,
  hoopLegacyUniverseLibraryMetadataSchema,
  type HoopLegacyUniverseBundle,
  type HoopLegacyUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryItem,
  type HoopLegacyUniverseLibraryMetadata,
} from '@hoop-rush/data-contracts';
import {
  archiveHoopLegacyUniverse,
  exportHoopLegacyUniverse,
  importHoopLegacyUniverse,
  listHoopLegacyUniverses,
  resumeHoopLegacyUniverse,
  type HoopLegacyLibraryRepositoryPort,
} from './index.ts';

const UPDATED_AT = '2026-11-28T17:00:00.000Z';

function entry(overrides: Record<string, unknown> = {}): HoopLegacyUniverseLibraryEntry {
  return hoopLegacyUniverseLibraryEntrySchema.parse({
    universeId: 'legacy-universe-a',
    name: 'Dynasty A',
    archived: false,
    createdAtIso: '2026-11-28T12:00:00.000Z',
    updatedAtIso: '2026-11-28T16:00:00.000Z',
    universeKind: 'standard',
    startingEraId: '2020s',
    seasonKey: '2025-26',
    seasonNumber: 1,
    careerStatus: 'active',
    revision: 4,
    nextFixtureIndex: 3,
    ...overrides,
  });
}

class MemoryLibraryRepository implements HoopLegacyLibraryRepositoryPort {
  entries: HoopLegacyUniverseLibraryEntry[] = [
    entry(),
    entry({
      universeId: 'legacy-universe-b',
      name: 'Dynasty B',
      archived: true,
    }),
  ];
  importCalls = 0;
  exported: HoopLegacyUniverseBundle | null = null;

  async list(): Promise<HoopLegacyUniverseLibraryItem[]> {
    return this.entries;
  }

  async saveMetadata(
    metadata: HoopLegacyUniverseLibraryMetadata,
  ): Promise<HoopLegacyUniverseLibraryEntry> {
    const saved = entry({
      universeId: metadata.universeId,
      name: metadata.name,
      archived: metadata.archived,
      updatedAtIso: metadata.updatedAtIso,
    });
    this.entries = [...this.entries.filter((item) => item.universeId !== saved.universeId), saved];
    return saved;
  }

  async setArchived(input: {
    readonly universeId: string;
    readonly archived: boolean;
    readonly updatedAtIso: string;
  }): Promise<HoopLegacyUniverseLibraryEntry> {
    return this.saveMetadata(
      hoopLegacyUniverseLibraryMetadataSchema.parse({
        universeId: input.universeId,
        name: this.entries.find((item) => item.universeId === input.universeId)?.name ?? 'Unnamed',
        archived: input.archived,
        updatedAtIso: input.updatedAtIso,
      }),
    );
  }

  async exportBundle(): Promise<HoopLegacyUniverseBundle | null> {
    return this.exported;
  }

  async importBundle(): Promise<never> {
    this.importCalls += 1;
    throw new Error('import should not run for rejected input');
  }
}

const NOW = () => UPDATED_AT;

test('lists every universe by default and can hide archived saves', async () => {
  const repository = new MemoryLibraryRepository();
  const all = await listHoopLegacyUniverses({}, { repository, nowIso: NOW });
  expect(
    all
      .filter((item): item is HoopLegacyUniverseLibraryEntry => !('unavailable' in item))
      .map((item) => item.name),
  ).toEqual(['Dynasty A', 'Dynasty B']);
  const active = await listHoopLegacyUniverses(
    { includeArchived: false },
    { repository, nowIso: NOW },
  );
  expect(
    active
      .filter((item): item is HoopLegacyUniverseLibraryEntry => !('unavailable' in item))
      .map((item) => item.name),
  ).toEqual(['Dynasty A']);
});

test('archives and resumes through the label store', async () => {
  const repository = new MemoryLibraryRepository();
  const archived = await archiveHoopLegacyUniverse(
    { universeId: 'legacy-universe-a' },
    { repository, nowIso: NOW },
  );
  expect(archived).toMatchObject({ name: 'Dynasty A', archived: true, updatedAtIso: UPDATED_AT });
  const resumed = await resumeHoopLegacyUniverse(
    { universeId: 'legacy-universe-a' },
    { repository, nowIso: NOW },
  );
  expect(resumed).toMatchObject({ name: 'Dynasty A', archived: false });
});

test('serializes an export with a stable filename and size', async () => {
  const repository = new MemoryLibraryRepository();
  const bundle = {
    name: 'My Team',
    universe: { seasonKey: '2025-26' },
  } as unknown as HoopLegacyUniverseBundle;
  repository.exported = bundle;
  const exported = await exportHoopLegacyUniverse(
    { universeId: 'legacy-universe-a' },
    { repository, nowIso: NOW },
  );
  expect(exported.fileName).toBe('my-team-2025-26.hoop-legacy.json');
  expect(exported.bundle).toBe(bundle);
  expect(JSON.parse(exported.json)).toEqual(bundle);
  expect(exported.byteLength).toBeGreaterThan(0);
});

test('classifies malformed, unsupported, and invalid backup input', async () => {
  const repository = new MemoryLibraryRepository();
  const dependencies = { repository, nowIso: NOW };

  const malformed = await importHoopLegacyUniverse({ json: '{' }, dependencies);
  expect(malformed).toMatchObject({ status: 'rejected', reason: 'malformed' });

  const unsupportedFormat = await importHoopLegacyUniverse(
    {
      json: JSON.stringify({
        format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
        formatVersion: 2,
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      }),
    },
    dependencies,
  );
  expect(unsupportedFormat).toMatchObject({ status: 'rejected', reason: 'unsupported' });

  // The shipped V1 backup uses save schema 4 with rules v1; V1.5 must reject it
  // on the header alone, before the repository is asked to write anything.
  const V1_SAVE_SCHEMA_VERSION = 4;
  const v1Backup = JSON.stringify({
    format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
    formatVersion: 1,
    saveSchemaVersion: V1_SAVE_SCHEMA_VERSION,
  });
  const unsupportedSave = await importHoopLegacyUniverse({ json: v1Backup }, dependencies);
  expect(unsupportedSave).toMatchObject({
    status: 'rejected',
    reason: 'unsupported',
    message: `Hoop Legacy save schema ${String(V1_SAVE_SCHEMA_VERSION)} is not supported`,
  });
  expect(v1Backup).toContain('"saveSchemaVersion":4');

  const invalid = await importHoopLegacyUniverse(
    {
      json: JSON.stringify({
        format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
        formatVersion: 1,
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      }),
    },
    dependencies,
  );
  expect(invalid).toMatchObject({ status: 'rejected', reason: 'invalid' });
  if (invalid.status === 'rejected') expect(invalid.diagnostics?.length).toBeGreaterThan(0);
  expect(repository.importCalls).toBe(0);
});

test('rejects an oversized document before parsing it', async () => {
  const repository = new MemoryLibraryRepository();
  const result = await importHoopLegacyUniverse(
    { json: 'x'.repeat(HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES + 1) },
    { repository, nowIso: NOW },
  );
  expect(result).toMatchObject({ status: 'rejected', reason: 'too-large' });
  expect(repository.importCalls).toBe(0);
});
