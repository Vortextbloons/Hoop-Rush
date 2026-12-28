import { z } from 'zod';
import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  commandIdSchema,
  createHoopLegacyCommandSchema,
  hoopLegacyDraftFactsSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonEditionSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyUniverseLibraryMetadataSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  seasonKeySchema,
} from '@hoop-rush/data-contracts';

export const hoopLegacyUniverseRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    universe: hoopLegacyUniverseSchema,
  })
  .strict()
  .refine((row) => row.universeId === row.universe.universeId, {
    message: 'Hoop Legacy universe ID differs from its key',
  });
export type StoredHoopLegacyUniverse = z.infer<typeof hoopLegacyUniverseRecordSchema>;

export const hoopLegacyGameFactRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    fixtureId: idSchema,
    scheduleOrder: z.number().int().nonnegative(),
    facts: hoopLegacyGameFactsSchema,
  })
  .strict()
  .refine(
    (row) =>
      row.fixtureId === row.facts.fixtureId &&
      row.scheduleOrder === row.facts.scheduleOrder &&
      row.seasonKey === row.facts.seasonKey,
    { message: 'Hoop Legacy game facts differ from their storage key' },
  );
export type StoredHoopLegacyGameFact = z.infer<typeof hoopLegacyGameFactRecordSchema>;

export const hoopLegacyDraftRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    draftId: idSchema,
    draft: hoopLegacyDraftFactsSchema,
  })
  .strict()
  .refine((row) => row.draftId === row.draft.draftId, {
    message: 'Hoop Legacy draft ID differs from its key',
  });
export type StoredHoopLegacyDraft = z.infer<typeof hoopLegacyDraftRecordSchema>;

export const hoopLegacySeasonRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    checkpoint: hoopLegacySeasonCheckpointSchema,
  })
  .strict()
  .refine((row) => row.universeId === row.checkpoint.universeId, {
    message: 'Hoop Legacy season checkpoint differs from its key',
  });
export type StoredHoopLegacySeason = z.infer<typeof hoopLegacySeasonRecordSchema>;

export const hoopLegacyPlayoffGameRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    gameId: idSchema,
    facts: hoopLegacyPlayoffGameFactsSchema,
  })
  .strict()
  .refine((row) => row.gameId === row.facts.gameId && row.seasonKey === row.facts.seasonKey, {
    message: 'Hoop Legacy playoff facts differ from their key',
  });
export type StoredHoopLegacyPlayoffGame = z.infer<typeof hoopLegacyPlayoffGameRecordSchema>;

export const hoopLegacySeasonEditionRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    editionId: idSchema,
    edition: hoopLegacySeasonEditionSchema,
  })
  .strict()
  .refine(
    (row) =>
      row.editionId === row.edition.editionId &&
      row.universeId === row.edition.universeId &&
      row.seasonKey === row.edition.seasonKey,
    { message: 'Hoop Legacy season edition differs from its key' },
  );
export type StoredHoopLegacySeasonEdition = z.infer<typeof hoopLegacySeasonEditionRecordSchema>;

export const hoopLegacySeasonSummaryRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    summaryId: idSchema,
    summary: hoopLegacySeasonSummarySchema,
  })
  .strict()
  .refine(
    (row) =>
      row.summaryId === row.summary.summaryId &&
      row.universeId === row.summary.universeId &&
      row.seasonKey === row.summary.seasonKey,
    { message: 'Hoop Legacy season summary differs from its key' },
  );
export type StoredHoopLegacySeasonSummary = z.infer<typeof hoopLegacySeasonSummaryRecordSchema>;

/**
 * Current-version rows written before the compact command log stored a full
 * commit input for the season commands. They stay readable (and are normalized
 * on read without rewriting the row) because the save schema version is
 * unchanged.
 */
export const hoopLegacyCommandRowSchema = createHoopLegacyCommandSchema(
  {
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    commandId: commandIdSchema,
    universeId: idSchema,
  },
  {
    legacyDigestPosition: 'after-receipt',
    identityError: 'Hoop Legacy command receipt differs from its command identity',
    fixtureError: 'Hoop Legacy fixture receipt differs from its facts',
  },
);
export type StoredHoopLegacyCommandRow = z.infer<typeof hoopLegacyCommandRowSchema>;

export const hoopLegacyUniverseLibraryRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    ...hoopLegacyUniverseLibraryMetadataSchema.shape,
  })
  .strict();
export type StoredHoopLegacyUniverseLibrary = z.infer<typeof hoopLegacyUniverseLibraryRecordSchema>;
