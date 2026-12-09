import { z } from 'zod';
import {
  commandIdSchema,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  hoopLegacyCapBreakerSpendCommandSchema,
  hoopLegacyCapBreakerSpendReceiptSchema,
  hoopLegacyDraftFactsSchema,
  hoopLegacyEarnedCapBreakerCommandSchema,
  hoopLegacyEarnedCapBreakerReceiptSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyFreeAgentSigningCommandSchema,
  hoopLegacyFreeAgentSigningReceiptSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyOffseasonCommandSchema,
  hoopLegacyOffseasonReceiptSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchCommandSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyPregameChoiceCommandSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacyPlaystyleCommandSchema,
  hoopLegacyPlaystyleReceiptSchema,
  hoopLegacyPositionAssignmentCommandSchema,
  hoopLegacyPositionAssignmentReceiptSchema,
  hoopLegacyRotationAuditionCommandSchema,
  hoopLegacyRotationAuditionReceiptSchema,
  hoopLegacyCommitDigest,
  hoopLegacyCommitDigestSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchCommandSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonEditionSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerReceiptSchema,
  hoopLegacyUndraftedDeclineCommandSchema,
  hoopLegacyUndraftedDeclineReceiptSchema,
  hoopLegacyUndraftedSigningCommandSchema,
  hoopLegacyUndraftedSigningReceiptSchema,
  hoopLegacyUniverseLibraryMetadataSchema,
  hoopLegacyUniverseSchema,
  hoopLegacyUnsignedRecoveryCommandSchema,
  hoopLegacyUnsignedRecoveryReceiptSchema,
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

export const hoopLegacyUndraftedDeclineCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('undrafted-decline'),
    input: hoopLegacyUndraftedDeclineCommandSchema,
    receipt: hoopLegacyUndraftedDeclineReceiptSchema,
  })
  .strict();

export const hoopLegacyFreeAgentSigningCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('free-agent-signing'),
    input: hoopLegacyFreeAgentSigningCommandSchema,
    receipt: hoopLegacyFreeAgentSigningReceiptSchema,
  })
  .strict();

export const hoopLegacyRotationAuditionCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('rotation-audition'),
    input: hoopLegacyRotationAuditionCommandSchema,
    receipt: hoopLegacyRotationAuditionReceiptSchema,
  })
  .strict();

export const hoopLegacyPositionAssignmentCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('position-assignment'),
    input: hoopLegacyPositionAssignmentCommandSchema,
    receipt: hoopLegacyPositionAssignmentReceiptSchema,
  })
  .strict();

export const hoopLegacyEarnedCapBreakerCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('earned-cap-breaker'),
    input: hoopLegacyEarnedCapBreakerCommandSchema,
    receipt: hoopLegacyEarnedCapBreakerReceiptSchema,
  })
  .strict();

export const hoopLegacyUnsignedRecoveryCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('unsigned-recovery'),
    input: hoopLegacyUnsignedRecoveryCommandSchema,
    receipt: hoopLegacyUnsignedRecoveryReceiptSchema,
  })
  .strict();

export const hoopLegacyCapBreakerSpendCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('cap-breaker-spend'),
    input: hoopLegacyCapBreakerSpendCommandSchema,
    receipt: hoopLegacyCapBreakerSpendReceiptSchema,
  })
  .strict();

export const hoopLegacyPlaystyleCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('playstyle'),
    input: hoopLegacyPlaystyleCommandSchema,
    receipt: hoopLegacyPlaystyleReceiptSchema,
  })
  .strict();

/**
 * Season command rows keep the original typed command and a digest of the
 * commit input. The commit's universe, facts, and checkpoint already live in
 * their own tables; storing them again in the receipt log multiplied a save by
 * its command count.
 */
export const hoopLegacySeasonBatchCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('season-batch'),
    input: hoopLegacySeasonBatchCommandSchema,
    payloadDigest: hoopLegacyCommitDigestSchema,
    receipt: hoopLegacySeasonBatchReceiptSchema,
  })
  .strict();

const hoopLegacySeasonBatchLegacyCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('season-batch'),
    input: hoopLegacySeasonBatchCommitInputSchema,
    receipt: hoopLegacySeasonBatchReceiptSchema,
  })
  .strict();

export const hoopLegacyPregameChoiceCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('pregame-choice'),
    input: hoopLegacyPregameChoiceCommandSchema,
    payloadDigest: hoopLegacyCommitDigestSchema,
    receipt: hoopLegacyPregameChoiceReceiptSchema,
  })
  .strict();

const hoopLegacyPregameChoiceLegacyInputSchema = z.union([
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
]);

const hoopLegacyPregameChoiceLegacyCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('pregame-choice'),
    input: hoopLegacyPregameChoiceLegacyInputSchema,
    receipt: hoopLegacyPregameChoiceReceiptSchema,
  })
  .strict();

export const hoopLegacyPlayoffBatchCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('playoff-batch'),
    input: hoopLegacyPlayoffBatchCommandSchema,
    payloadDigest: hoopLegacyCommitDigestSchema,
    receipt: hoopLegacyPlayoffBatchReceiptSchema,
  })
  .strict();

const hoopLegacyPlayoffBatchLegacyCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('playoff-batch'),
    input: hoopLegacyPlayoffBatchCommitInputSchema,
    receipt: hoopLegacyPlayoffBatchReceiptSchema,
  })
  .strict();

export const hoopLegacyOffseasonCommandRowSchema = hoopLegacyCommandIdentitySchema
  .extend({
    kind: z.literal('offseason'),
    input: hoopLegacyOffseasonCommandSchema,
    receipt: hoopLegacyOffseasonReceiptSchema,
  })
  .strict();

const hoopLegacyCommandRowCompactSchema = z.discriminatedUnion('kind', [
  hoopLegacyFixtureCommandRowSchema,
  hoopLegacyStartCareerCommandRowSchema,
  hoopLegacyUndraftedSigningCommandRowSchema,
  hoopLegacyUndraftedDeclineCommandRowSchema,
  hoopLegacyFreeAgentSigningCommandRowSchema,
  hoopLegacyRotationAuditionCommandRowSchema,
  hoopLegacyPositionAssignmentCommandRowSchema,
  hoopLegacyEarnedCapBreakerCommandRowSchema,
  hoopLegacyCapBreakerSpendCommandRowSchema,
  hoopLegacyPlaystyleCommandRowSchema,
  hoopLegacyUnsignedRecoveryCommandRowSchema,
  hoopLegacySeasonBatchCommandRowSchema,
  hoopLegacyPregameChoiceCommandRowSchema,
  hoopLegacyPlayoffBatchCommandRowSchema,
  hoopLegacyOffseasonCommandRowSchema,
]);

/**
 * Current-version rows written before the compact command log stored a full
 * commit input for the season commands. They stay readable (and are normalized
 * on read without rewriting the row) because the save schema version is
 * unchanged.
 */
const hoopLegacyCommandRowLegacySchema = z
  .discriminatedUnion('kind', [
    hoopLegacySeasonBatchLegacyCommandRowSchema,
    hoopLegacyPregameChoiceLegacyCommandRowSchema,
    hoopLegacyPlayoffBatchLegacyCommandRowSchema,
  ])
  .transform((row) => {
    switch (row.kind) {
      case 'season-batch':
        return {
          ...row,
          input: row.input.command,
          payloadDigest: hoopLegacyCommitDigest(row.input),
        };
      case 'pregame-choice':
        return {
          ...row,
          input: row.input.command,
          payloadDigest: hoopLegacyCommitDigest(row.input),
        };
      case 'playoff-batch':
        return {
          ...row,
          input: row.input.command,
          payloadDigest: hoopLegacyCommitDigest(row.input),
        };
    }
  });

export const hoopLegacyCommandRowSchema = z
  .union([hoopLegacyCommandRowCompactSchema, hoopLegacyCommandRowLegacySchema])
  .superRefine((row, context) => {
    if (
      row.input.commandId !== row.commandId ||
      row.input.universeId !== row.universeId ||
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
export type StoredHoopLegacyFreeAgentSigningCommandRow = z.infer<
  typeof hoopLegacyFreeAgentSigningCommandRowSchema
>;
export type StoredHoopLegacyUndraftedDeclineCommandRow = z.infer<
  typeof hoopLegacyUndraftedDeclineCommandRowSchema
>;
export type StoredHoopLegacyUnsignedRecoveryCommandRow = z.infer<
  typeof hoopLegacyUnsignedRecoveryCommandRowSchema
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
export type StoredHoopLegacyOffseasonCommandRow = z.infer<
  typeof hoopLegacyOffseasonCommandRowSchema
>;

export const hoopLegacyUniverseLibraryRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    ...hoopLegacyUniverseLibraryMetadataSchema.shape,
  })
  .strict();
export type StoredHoopLegacyUniverseLibrary = z.infer<typeof hoopLegacyUniverseLibraryRecordSchema>;
