import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  type HoopLegacyCommandKind,
  type HoopLegacyDraftFacts,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyUniverse,
  type HoopLegacyUniverseLibraryMetadata,
  type Id,
} from '@hoop-rush/data-contracts';
import { SaveLoadError } from './save-envelope.ts';
import { assertSaveSchemaVersion, parseRecord, type ParseableSchema } from './support.ts';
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
  type StoredHoopLegacyDraft,
  type StoredHoopLegacyGameFact,
  type StoredHoopLegacyPlayoffGame,
  type StoredHoopLegacySeason,
  type StoredHoopLegacySeasonEdition,
  type StoredHoopLegacySeasonSummary,
  type StoredHoopLegacyUniverse,
  type StoredHoopLegacyUniverseLibrary,
} from '../schemas/hoop-legacy-record.ts';

export function hoopLegacyUnsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Unsupported Hoop Legacy save: ${message}`);
}

export function hoopLegacyCorruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Hoop Legacy save: ${message}`);
}

export function parseHoopLegacyStored<T>(
  schema: ParseableSchema<T>,
  row: unknown,
  label: string,
): T {
  assertSaveSchemaVersion(row, HOOP_LEGACY_SAVE_SCHEMA_VERSION, hoopLegacyUnsupportedSave);
  return parseRecord(schema, row, label, (diagnostic) => hoopLegacyCorruptSave(diagnostic));
}

function storedParser<T>(schema: ParseableSchema<T>, label: string): (row: unknown) => T {
  return (row) => parseHoopLegacyStored(schema, row, label);
}

export const parseHoopLegacyUniverseRecord = storedParser(
  hoopLegacyUniverseRecordSchema,
  'universe',
);
export const parseHoopLegacyCommandRow = storedParser(
  hoopLegacyCommandRowSchema,
  'command receipt',
);
export const parseHoopLegacyDraftRecord = storedParser(hoopLegacyDraftRecordSchema, 'draft');
export const parseHoopLegacyGameFactRecord = storedParser(
  hoopLegacyGameFactRecordSchema,
  'game facts',
);
export const parseHoopLegacyPlayoffGameRecord = storedParser(
  hoopLegacyPlayoffGameRecordSchema,
  'playoff game',
);
export const parseHoopLegacySeasonRecord = storedParser(
  hoopLegacySeasonRecordSchema,
  'season checkpoint',
);
export const parseHoopLegacySeasonSummaryRecord = storedParser(
  hoopLegacySeasonSummaryRecordSchema,
  'season summary',
);
export const parseHoopLegacySeasonEditionRecord = storedParser(
  hoopLegacySeasonEditionRecordSchema,
  'season edition',
);
export const parseHoopLegacyUniverseLibraryRecord = storedParser(
  hoopLegacyUniverseLibraryRecordSchema,
  'universe library',
);

export function storedHoopLegacyUniverseRecord(
  universeId: Id,
  universe: HoopLegacyUniverse,
): StoredHoopLegacyUniverse {
  return hoopLegacyUniverseRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    universe,
  });
}

export function storedHoopLegacySeasonRecord(
  universeId: Id,
  checkpoint: HoopLegacySeasonCheckpoint,
): StoredHoopLegacySeason {
  return hoopLegacySeasonRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    checkpoint,
  });
}

export function storedHoopLegacyDraftRecord(
  universeId: Id,
  draft: HoopLegacyDraftFacts,
): StoredHoopLegacyDraft {
  return hoopLegacyDraftRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    draftId: draft.draftId,
    draft,
  });
}

export function storedHoopLegacyGameFactRecord(
  universeId: Id,
  facts: HoopLegacyGameFacts,
): StoredHoopLegacyGameFact {
  return hoopLegacyGameFactRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    seasonKey: facts.seasonKey,
    fixtureId: facts.fixtureId,
    scheduleOrder: facts.scheduleOrder,
    facts,
  });
}

export function storedHoopLegacyPlayoffGameRecord(
  universeId: Id,
  facts: HoopLegacyPlayoffGameFacts,
): StoredHoopLegacyPlayoffGame {
  return hoopLegacyPlayoffGameRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    seasonKey: facts.seasonKey,
    gameId: facts.gameId,
    facts,
  });
}

export function storedHoopLegacySeasonSummaryRecord(
  universeId: Id,
  summary: HoopLegacySeasonSummary,
): StoredHoopLegacySeasonSummary {
  return hoopLegacySeasonSummaryRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    seasonKey: summary.seasonKey,
    summaryId: summary.summaryId,
    summary,
  });
}

export function storedHoopLegacySeasonEditionRecord(
  universeId: Id,
  edition: HoopLegacySeasonEdition,
): StoredHoopLegacySeasonEdition {
  return hoopLegacySeasonEditionRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    universeId,
    seasonKey: edition.seasonKey,
    editionId: edition.editionId,
    edition,
  });
}

export function storedHoopLegacyUniverseLibraryRecord(
  metadata: HoopLegacyUniverseLibraryMetadata,
): StoredHoopLegacyUniverseLibrary {
  return hoopLegacyUniverseLibraryRecordSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    ...metadata,
  });
}

export function storedHoopLegacyCommandRow(input: {
  readonly commandId: StoredHoopLegacyCommandRow['commandId'];
  readonly universeId: Id;
  readonly kind: HoopLegacyCommandKind;
  readonly command: unknown;
  readonly receipt: unknown;
  readonly payloadDigest?: string;
}): StoredHoopLegacyCommandRow {
  return hoopLegacyCommandRowSchema.parse({
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    commandId: input.commandId,
    universeId: input.universeId,
    kind: input.kind,
    input: input.command,
    ...(input.payloadDigest === undefined ? {} : { payloadDigest: input.payloadDigest }),
    receipt: input.receipt,
  });
}
