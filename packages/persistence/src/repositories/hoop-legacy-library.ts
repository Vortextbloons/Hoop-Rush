import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
  defaultHoopLegacyUniverseName,
  hoopLegacyArchivedGameFacts,
  hoopLegacyBundleCommandSchema,
  hoopLegacyPortraitIdsForDrafts,
  hoopLegacyUniverseBundleSchema,
  hoopLegacyUniverseLibraryEntrySchema,
  hoopLegacyUniverseLibraryMetadataSchema,
  hoopLegacyUniverseNameSchema,
  idSchema,
  isHoopLegacyEarlierSaveSchemaVersion,
  type HoopLegacyBundleCommand,
  type HoopLegacyBundleImportResult,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyUniverse,
  type HoopLegacyUniverseBundle,
  type HoopLegacyUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryItem,
  type HoopLegacyUniverseLibraryMetadata,
  type Id,
} from '@hoop-rush/data-contracts';
import type { HoopRushDatabase } from './dexie.ts';
import { SaveLoadError } from './save-envelope.ts';
import {
  assertSaveSchemaVersion,
  getParsedRecord,
  parseRecord,
  saveSchemaVersionOf,
  type ParseableSchema,
} from './support.ts';
import {
  hoopLegacyCommandRowSchema,
  hoopLegacyDraftRecordSchema,
  hoopLegacyGameFactRecordSchema,
  hoopLegacyPlayoffGameRecordSchema,
  hoopLegacySeasonEditionRecordSchema,
  hoopLegacySeasonRecordSchema,
  hoopLegacySeasonSummaryRecordSchema,
  hoopLegacyUniverseLibraryRecordSchema,
  hoopLegacyUniverseRecordSchema,
  type StoredHoopLegacyCommandRow,
  type StoredHoopLegacySeason,
  type StoredHoopLegacyUniverse,
  type StoredHoopLegacyUniverseLibrary,
} from '../schemas/hoop-legacy-record.ts';

function unsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Unsupported Hoop Legacy save: ${message}`);
}

function corruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Hoop Legacy save: ${message}`);
}

function parseStored<T>(schema: ParseableSchema<T>, row: unknown, label: string): T {
  assertSaveSchemaVersion(row, HOOP_LEGACY_SAVE_SCHEMA_VERSION, unsupportedSave);
  return parseRecord(schema, row, label, (diagnostic) => corruptSave(diagnostic));
}

function parseUniverse(row: unknown): StoredHoopLegacyUniverse {
  return parseStored(hoopLegacyUniverseRecordSchema, row, 'universe');
}

function parseLibraryMetadata(row: unknown): StoredHoopLegacyUniverseLibrary {
  return parseStored(hoopLegacyUniverseLibraryRecordSchema, row, 'universe library');
}

function parseSeason(row: unknown): StoredHoopLegacySeason {
  return parseStored(hoopLegacySeasonRecordSchema, row, 'season checkpoint');
}

function storedUniverseId(
  row: unknown,
  label: string,
): { readonly universeId: Id; readonly saveSchemaVersion: number } {
  if (typeof row !== 'object' || row === null) {
    throw corruptSave(`${label} record is not an object`);
  }
  const universeId = idSchema.safeParse((row as { readonly universeId?: unknown }).universeId);
  if (!universeId.success) {
    throw corruptSave(`${label} record is missing its universe ID`);
  }
  const saveSchemaVersion = saveSchemaVersionOf(row);
  if (saveSchemaVersion === null || !Number.isInteger(saveSchemaVersion) || saveSchemaVersion < 0) {
    throw corruptSave(`${label} record has an invalid save schema version`);
  }
  return { universeId: universeId.data, saveSchemaVersion };
}

function storedLibraryLabel(row: unknown): string | null {
  if (typeof row !== 'object' || row === null) return null;
  const name = hoopLegacyUniverseNameSchema.safeParse((row as { readonly name?: unknown }).name);
  return name.success ? name.data : null;
}

function latestIso(values: readonly (string | null | undefined)[]): string {
  let latest = '';
  for (const value of values) {
    if (value !== null && value !== undefined && value > latest) latest = value;
  }
  if (latest === '') throw corruptSave('a saved universe is missing its creation time');
  return latest;
}

function entryOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly season: HoopLegacySeasonCheckpoint | null;
  readonly metadata: HoopLegacyUniverseLibraryMetadata | null;
}): HoopLegacyUniverseLibraryEntry {
  const { universe, season, metadata } = input;
  return hoopLegacyUniverseLibraryEntrySchema.parse({
    universeId: universe.universeId,
    name: metadata?.name ?? defaultHoopLegacyUniverseName(universe),
    archived: metadata?.archived ?? false,
    createdAtIso: universe.createdAtIso,
    updatedAtIso: latestIso([universe.createdAtIso, season?.updatedAtIso, metadata?.updatedAtIso]),
    universeKind: universe.universeKind,
    startingEraId: universe.pinnedRoster.source.startingEraId ?? null,
    seasonKey: universe.seasonKey,
    seasonNumber: universe.seasonNumber ?? 1,
    careerStatus: universe.career?.status ?? null,
    revision: universe.revision,
    nextFixtureIndex: universe.nextFixtureIndex,
  });
}

function bundleCommandOf(row: StoredHoopLegacyCommandRow): HoopLegacyBundleCommand {
  switch (row.kind) {
    case 'fixture':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'start-career':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'undrafted-signing':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'undrafted-decline':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'free-agent-signing':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'rotation-audition':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'position-assignment':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'earned-cap-breaker':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'unsigned-recovery':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'cap-breaker-spend':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'playstyle':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
    case 'season-batch':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        payloadDigest: row.payloadDigest,
        receipt: row.receipt,
      });
    case 'pregame-choice':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        payloadDigest: row.payloadDigest,
        receipt: row.receipt,
      });
    case 'playoff-batch':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        payloadDigest: row.payloadDigest,
        receipt: row.receipt,
      });
    case 'offseason':
      return hoopLegacyBundleCommandSchema.parse({
        commandId: row.commandId,
        universeId: row.universeId,
        kind: row.kind,
        input: row.input,
        receipt: row.receipt,
      });
  }
}

function sortBySeasonThen<T>(
  rows: readonly T[],
  seasonOf: (row: T) => string,
  then: (left: T, right: T) => number,
): T[] {
  return [...rows].sort((left, right) => {
    const leftSeason = seasonOf(left);
    const rightSeason = seasonOf(right);
    if (leftSeason !== rightSeason) return leftSeason < rightSeason ? -1 : 1;
    return then(left, right);
  });
}

export class DexieHoopLegacyLibraryRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  /**
   * Every stored universe, archived or not, plus a derived label when unnamed.
   * A universe whose own envelope is an earlier V1 version is listed as
   * unavailable without reading its payload; genuine corruption still throws.
   * The three tables are read in one transaction so a mixed-version row cannot
   * be classified from an incoherent snapshot.
   */
  async list(): Promise<HoopLegacyUniverseLibraryItem[]> {
    const db = this.db;
    return db.transaction(
      'r',
      [db.hoopLegacyUniverses, db.hoopLegacySeasons, db.hoopLegacyUniverseLibrary],
      async (): Promise<HoopLegacyUniverseLibraryItem[]> => {
        const [universeRows, seasonRows, metadataRows] = await Promise.all([
          db.hoopLegacyUniverses.toArray(),
          db.hoopLegacySeasons.toArray(),
          db.hoopLegacyUniverseLibrary.toArray(),
        ]);
        const universes = new Map<Id, unknown>();
        for (const raw of universeRows) {
          const { universeId } = storedUniverseId(raw, 'universe');
          universes.set(universeId, raw);
        }
        const seasons = new Map<Id, unknown>(
          seasonRows.map((raw) => {
            const { universeId } = storedUniverseId(raw, 'season checkpoint');
            return [universeId, raw] as const;
          }),
        );
        const metadata = new Map<Id, unknown>(
          metadataRows.map((raw) => {
            const { universeId } = storedUniverseId(raw, 'universe library');
            return [universeId, raw] as const;
          }),
        );

        const available: HoopLegacyUniverseLibraryEntry[] = [];
        const unavailable: HoopLegacyUniverseLibraryItem[] = [];
        for (const [universeId, universeRow] of universes) {
          const { saveSchemaVersion } = storedUniverseId(universeRow, 'universe');
          if (isHoopLegacyEarlierSaveSchemaVersion(saveSchemaVersion)) {
            const label = storedLibraryLabel(metadata.get(universeId)) ?? universeId;
            unavailable.push({ universeId, unavailable: true, label });
            continue;
          }
          const seasonRow = seasons.get(universeId);
          const metadataRow = metadata.get(universeId);
          const row = parseUniverse(universeRow);
          available.push(
            entryOf({
              universe: row.universe,
              season: seasonRow === undefined ? null : parseSeason(seasonRow).checkpoint,
              metadata: metadataRow === undefined ? null : parseLibraryMetadata(metadataRow),
            }),
          );
        }

        available.sort(
          (left, right) =>
            Number(left.archived) - Number(right.archived) ||
            right.updatedAtIso.localeCompare(left.updatedAtIso) ||
            left.name.localeCompare(right.name) ||
            left.universeId.localeCompare(right.universeId),
        );
        unavailable.sort((left, right) => left.universeId.localeCompare(right.universeId));
        return [...available, ...unavailable];
      },
    );
  }

  async saveMetadata(
    metadata: HoopLegacyUniverseLibraryMetadata,
  ): Promise<HoopLegacyUniverseLibraryEntry> {
    const validated = hoopLegacyUniverseLibraryMetadataSchema.parse(metadata);
    const universeRow = await getParsedRecord(
      this.db.hoopLegacyUniverses,
      validated.universeId,
      parseUniverse,
    );
    if (universeRow === null) {
      throw corruptSave(`universe ${validated.universeId} does not exist`);
    }
    await this.db.hoopLegacyUniverseLibrary.put(
      hoopLegacyUniverseLibraryRecordSchema.parse({
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
        ...validated,
      }),
    );
    const seasonRow = await getParsedRecord(
      this.db.hoopLegacySeasons,
      validated.universeId,
      parseSeason,
    );
    return entryOf({
      universe: universeRow.universe,
      season: seasonRow?.checkpoint ?? null,
      metadata: validated,
    });
  }

  async setArchived(input: {
    readonly universeId: string;
    readonly archived: boolean;
    readonly updatedAtIso: string;
  }): Promise<HoopLegacyUniverseLibraryEntry> {
    const universeId = idSchema.parse(input.universeId);
    const existing = await getParsedRecord(
      this.db.hoopLegacyUniverseLibrary,
      universeId,
      parseLibraryMetadata,
    );
    const universeRow = await getParsedRecord(
      this.db.hoopLegacyUniverses,
      universeId,
      parseUniverse,
    );
    if (universeRow === null) {
      throw corruptSave(`universe ${universeId} does not exist`);
    }
    return this.saveMetadata({
      universeId,
      name: existing?.name ?? defaultHoopLegacyUniverseName(universeRow.universe),
      archived: input.archived,
      updatedAtIso: input.updatedAtIso,
    });
  }

  /** Reads the complete durable universe and returns a validated portable bundle. */
  async exportBundle(
    universeId: string,
    exportedAtIso: string,
  ): Promise<HoopLegacyUniverseBundle | null> {
    const key = idSchema.parse(universeId);
    const db = this.db;
    return db.transaction(
      'r',
      [
        db.hoopLegacyUniverses,
        db.hoopLegacyUniverseLibrary,
        db.hoopLegacyDrafts,
        db.hoopLegacyGameFacts,
        db.hoopLegacyCommands,
        db.hoopLegacySeasons,
        db.hoopLegacyPlayoffGames,
        db.hoopLegacySeasonSummaries,
        db.hoopLegacySeasonEditions,
      ],
      async (): Promise<HoopLegacyUniverseBundle | null> => {
        const universeRow = await getParsedRecord(db.hoopLegacyUniverses, key, parseUniverse);
        if (universeRow === null) return null;
        const [
          seasonRow,
          metadataRow,
          draftRows,
          gameFactRows,
          playoffRows,
          summaryRows,
          editionRows,
          commandRows,
        ] = await Promise.all([
          getParsedRecord(db.hoopLegacySeasons, key, parseSeason),
          getParsedRecord(db.hoopLegacyUniverseLibrary, key, parseLibraryMetadata),
          db.hoopLegacyDrafts.where('universeId').equals(key).toArray(),
          db.hoopLegacyGameFacts.where('universeId').equals(key).toArray(),
          db.hoopLegacyPlayoffGames.where('universeId').equals(key).toArray(),
          db.hoopLegacySeasonSummaries.where('universeId').equals(key).toArray(),
          db.hoopLegacySeasonEditions.where('universeId').equals(key).toArray(),
          db.hoopLegacyCommands.where('universeId').equals(key).toArray(),
        ]);
        const drafts = draftRows
          .map((raw) => parseStored(hoopLegacyDraftRecordSchema, raw, 'draft').draft)
          .sort((left, right) => left.draftId.localeCompare(right.draftId));
        const gameFacts = sortBySeasonThen(
          gameFactRows.map(
            (raw) => parseStored(hoopLegacyGameFactRecordSchema, raw, 'game facts').facts,
          ),
          (facts: HoopLegacyGameFacts) => facts.seasonKey,
          (left, right) => left.scheduleOrder - right.scheduleOrder,
        ).map((facts) => hoopLegacyArchivedGameFacts(facts, universeRow.universe.seasonKey));
        const playoffGames = sortBySeasonThen(
          playoffRows.map(
            (raw) => parseStored(hoopLegacyPlayoffGameRecordSchema, raw, 'playoff game').facts,
          ),
          (facts: HoopLegacyPlayoffGameFacts) => facts.seasonKey,
          (left, right) =>
            left.round - right.round ||
            left.seriesSlot - right.seriesSlot ||
            left.gameOrdinal - right.gameOrdinal,
        ).map((facts) => hoopLegacyArchivedGameFacts(facts, universeRow.universe.seasonKey));
        const seasonSummaries = sortBySeasonThen(
          summaryRows.map(
            (raw) =>
              parseStored(hoopLegacySeasonSummaryRecordSchema, raw, 'season summary').summary,
          ),
          (summary: HoopLegacySeasonSummary) => summary.seasonKey,
          (left, right) => left.summaryId.localeCompare(right.summaryId),
        );
        const seasonEditions = sortBySeasonThen(
          editionRows.map(
            (raw) =>
              parseStored(hoopLegacySeasonEditionRecordSchema, raw, 'season edition').edition,
          ),
          (edition: HoopLegacySeasonEdition) => edition.seasonKey,
          (left, right) => left.seasonNumber - right.seasonNumber,
        );
        const commands = commandRows
          .map((raw) => bundleCommandOf(parseStored(hoopLegacyCommandRowSchema, raw, 'command')))
          .sort((left, right) => left.commandId.localeCompare(right.commandId));
        return hoopLegacyUniverseBundleSchema.parse({
          format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
          formatVersion: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          exportedAtIso,
          name: metadataRow?.name ?? defaultHoopLegacyUniverseName(universeRow.universe),
          universe: universeRow.universe,
          season: seasonRow?.checkpoint ?? null,
          drafts,
          gameFacts,
          playoffGames,
          seasonSummaries,
          seasonEditions,
          commands,
          portraits: { ids: hoopLegacyPortraitIdsForDrafts(drafts) },
        });
      },
    );
  }

  /**
   * Restores one validated bundle in a single transaction. Any existing
   * universe or command identity rejects the whole import before a row is
   * written; unrelated universes, modes, and profiles are never touched.
   */
  async importBundle(
    bundle: HoopLegacyUniverseBundle,
    importedAtIso: string,
  ): Promise<HoopLegacyBundleImportResult> {
    const parsed = hoopLegacyUniverseBundleSchema.parse(bundle);
    const universeId = parsed.universe.universeId;
    const db = this.db;
    return db.transaction(
      'rw',
      [
        db.hoopLegacyUniverses,
        db.hoopLegacyUniverseLibrary,
        db.hoopLegacyDrafts,
        db.hoopLegacyGameFacts,
        db.hoopLegacyCommands,
        db.hoopLegacySeasons,
        db.hoopLegacyPlayoffGames,
        db.hoopLegacySeasonSummaries,
        db.hoopLegacySeasonEditions,
      ],
      async (): Promise<HoopLegacyBundleImportResult> => {
        if ((await db.hoopLegacyUniverses.get(universeId)) !== undefined) {
          return {
            status: 'conflict',
            code: 'universe-exists',
            message: `Hoop Legacy universe ${universeId} already exists; import was not applied`,
            conflictingIds: [universeId],
          };
        }
        const orphanMetadata = await db.hoopLegacyUniverseLibrary.get(universeId);
        const orphanCounts = await Promise.all([
          db.hoopLegacyDrafts.where('universeId').equals(universeId).count(),
          db.hoopLegacyGameFacts.where('universeId').equals(universeId).count(),
          db.hoopLegacyCommands.where('universeId').equals(universeId).count(),
          db.hoopLegacySeasons.where('universeId').equals(universeId).count(),
          db.hoopLegacyPlayoffGames.where('universeId').equals(universeId).count(),
          db.hoopLegacySeasonSummaries.where('universeId').equals(universeId).count(),
          db.hoopLegacySeasonEditions.where('universeId').equals(universeId).count(),
        ]);
        if (orphanMetadata !== undefined || orphanCounts.some((count) => count > 0)) {
          return {
            status: 'conflict',
            code: 'orphan-records',
            message: `Hoop Legacy universe ${universeId} already has stored records; import was not applied`,
            conflictingIds: [universeId],
          };
        }
        const conflictingCommands: string[] = [];
        for (const command of parsed.commands) {
          if ((await db.hoopLegacyCommands.get(command.commandId)) !== undefined) {
            conflictingCommands.push(command.commandId);
          }
        }
        if (conflictingCommands.length > 0) {
          return {
            status: 'conflict',
            code: 'command-exists',
            message: 'Hoop Legacy command identities from this backup already exist',
            conflictingIds: conflictingCommands,
          };
        }

        const libraryRow = hoopLegacyUniverseLibraryRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId,
          name: parsed.name,
          archived: false,
          updatedAtIso: importedAtIso,
        });
        await db.hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId,
            universe: parsed.universe,
          }),
        );
        if (parsed.season !== null) {
          await db.hoopLegacySeasons.put(
            hoopLegacySeasonRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId,
              checkpoint: parsed.season,
            }),
          );
        }
        await db.hoopLegacyDrafts.bulkPut(
          parsed.drafts.map((draft) =>
            hoopLegacyDraftRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId,
              draftId: draft.draftId,
              draft,
            }),
          ),
        );
        await db.hoopLegacyGameFacts.bulkPut(
          parsed.gameFacts.map((facts) =>
            hoopLegacyGameFactRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId,
              seasonKey: facts.seasonKey,
              fixtureId: facts.fixtureId,
              scheduleOrder: facts.scheduleOrder,
              facts,
            }),
          ),
        );
        await db.hoopLegacyPlayoffGames.bulkPut(
          parsed.playoffGames.map((facts) =>
            hoopLegacyPlayoffGameRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId,
              seasonKey: facts.seasonKey,
              gameId: facts.gameId,
              facts,
            }),
          ),
        );
        await db.hoopLegacySeasonSummaries.bulkPut(
          parsed.seasonSummaries.map((summary) =>
            hoopLegacySeasonSummaryRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId,
              seasonKey: summary.seasonKey,
              summaryId: summary.summaryId,
              summary,
            }),
          ),
        );
        await db.hoopLegacySeasonEditions.bulkPut(
          parsed.seasonEditions.map((edition) =>
            hoopLegacySeasonEditionRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId,
              seasonKey: edition.seasonKey,
              editionId: edition.editionId,
              edition,
            }),
          ),
        );
        await db.hoopLegacyCommands.bulkPut(
          parsed.commands.map((command) =>
            hoopLegacyCommandRowSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              ...command,
            }),
          ),
        );
        await db.hoopLegacyUniverseLibrary.put(libraryRow);

        return {
          status: 'imported',
          entry: entryOf({
            universe: parsed.universe,
            season: parsed.season,
            metadata: {
              universeId,
              name: parsed.name,
              archived: false,
              updatedAtIso: importedAtIso,
            },
          }),
        };
      },
    );
  }
}

export function createHoopLegacyLibraryRepository(
  db: HoopRushDatabase,
): DexieHoopLegacyLibraryRepository {
  return new DexieHoopLegacyLibraryRepository(db);
}
