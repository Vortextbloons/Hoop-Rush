import { z } from 'zod';
import {
  commandIdSchema,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  hoopLegacyDraftFactsSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerReceiptSchema,
  hoopLegacyUndraftedSigningCommandSchema,
  hoopLegacyUndraftedSigningReceiptSchema,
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
    fixtureId: idSchema,
    scheduleOrder: z.number().int().nonnegative(),
    facts: hoopLegacyGameFactsSchema,
  })
  .strict()
  .refine(
    (row) => row.fixtureId === row.facts.fixtureId && row.scheduleOrder === row.facts.scheduleOrder,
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
    gameId: idSchema,
    facts: hoopLegacyPlayoffGameFactsSchema,
  })
  .strict()
  .refine((row) => row.gameId === row.facts.gameId, {
    message: 'Hoop Legacy playoff facts differ from their key',
  });
export type StoredHoopLegacyPlayoffGame = z.infer<typeof hoopLegacyPlayoffGameRecordSchema>;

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

const hoopLegacyCommandIdentitySchema = z.object({
  saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
  commandId: commandIdSchema,
  universeId: idSchema,
});

export const hoopLegacyFixtureCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('fixture'),
    input: hoopLegacyFixtureCommitInputSchema,
    receipt: hoopLegacyFixtureCommitReceiptSchema,
  })
  .strict();

export const hoopLegacyStartCareerCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('start-career'),
    input: hoopLegacyStartCareerCommandSchema,
    receipt: hoopLegacyStartCareerReceiptSchema,
  })
  .strict();

export const hoopLegacyUndraftedSigningCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('undrafted-signing'),
    input: hoopLegacyUndraftedSigningCommandSchema,
    receipt: hoopLegacyUndraftedSigningReceiptSchema,
  })
  .strict();

export const hoopLegacySeasonBatchCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('season-batch'),
    input: hoopLegacySeasonBatchCommitInputSchema,
    receipt: hoopLegacySeasonBatchReceiptSchema,
  })
  .strict();

const hoopLegacyPregameChoiceInputSchema = z.union([
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
]);

export const hoopLegacyPregameChoiceCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('pregame-choice'),
    input: hoopLegacyPregameChoiceInputSchema,
    receipt: hoopLegacyPregameChoiceReceiptSchema,
  })
  .strict();

export const hoopLegacyPlayoffBatchCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('playoff-batch'),
    input: hoopLegacyPlayoffBatchCommitInputSchema,
    receipt: hoopLegacyPlayoffBatchReceiptSchema,
  })
  .strict();

export const hoopLegacyCommandRowSchema = z
  .discriminatedUnion('kind', [
    hoopLegacyFixtureCommandRowSchema,
    hoopLegacyStartCareerCommandRowSchema,
    hoopLegacyUndraftedSigningCommandRowSchema,
    hoopLegacySeasonBatchCommandRowSchema,
    hoopLegacyPregameChoiceCommandRowSchema,
    hoopLegacyPlayoffBatchCommandRowSchema,
  ])
  .superRefine((row, context) => {
    const commandId =
      row.kind === 'season-batch' || row.kind === 'pregame-choice' || row.kind === 'playoff-batch'
        ? row.input.command.commandId
        : row.input.commandId;
    const universeId =
      row.kind === 'season-batch' || row.kind === 'pregame-choice' || row.kind === 'playoff-batch'
        ? row.input.command.universeId
        : row.input.universeId;
    if (
      commandId !== row.commandId ||
      universeId !== row.universeId ||
      row.receipt.commandId !== row.commandId ||
      row.receipt.universeId !== row.universeId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['commandId'],
        message: 'Hoop Legacy command receipt differs from its command identity',
      });
    }
    if (
      row.kind === 'fixture' &&
      (row.receipt.fixtureId !== row.input.facts.fixtureId ||
        row.receipt.scheduleOrder !== row.input.facts.scheduleOrder)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'Hoop Legacy fixture receipt differs from its facts',
      });
    }
  });
export type StoredHoopLegacyCommandRow = z.infer<typeof hoopLegacyCommandRowSchema>;
export type StoredHoopLegacyFixtureCommandRow = z.infer<typeof hoopLegacyFixtureCommandRowSchema>;
export type StoredHoopLegacyStartCareerCommandRow = z.infer<
  typeof hoopLegacyStartCareerCommandRowSchema
>;
export type StoredHoopLegacyUndraftedSigningCommandRow = z.infer<
  typeof hoopLegacyUndraftedSigningCommandRowSchema
>;
export type StoredHoopLegacySeasonBatchCommandRow = z.infer<
  typeof hoopLegacySeasonBatchCommandRowSchema
>;
export type StoredHoopLegacyPregameChoiceCommandRow = z.infer<
  typeof hoopLegacyPregameChoiceCommandRowSchema
>;
export type StoredHoopLegacyPlayoffBatchCommandRow = z.infer<
  typeof hoopLegacyPlayoffBatchCommandRowSchema
>;
