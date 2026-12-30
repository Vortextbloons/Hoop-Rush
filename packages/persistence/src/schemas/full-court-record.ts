import { z } from 'zod';
import {
  FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  FULL_COURT_HISTORY_SCHEMA_VERSION,
  FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
  FULL_COURT_PLAYOFFS_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  capRushLeagueGameId,
  commandIdSchema,
  fullCourtBlueprintSchema,
  fullCourtCoachingPlanSchema,
  fullCourtCommandResultSchema,
  fullCourtCommandSchema,
  fullCourtDigestSchema,
  fullCourtDraftStateSchema,
  fullCourtHistoryRecordSchema,
  fullCourtNextGamePlanSchema,
  fullCourtPlayoffCheckpointSchema,
  fullCourtSeasonCheckpointSchema,
  fullCourtSeasonScoreSchema,
  idSchema,
} from '@hoop-rush/data-contracts';

/**
 * Full Court record envelopes. One module for the whole mode: every schema
 * adds only record-level fields (key + save schema version) around the
 * domain schemas owned by `@hoop-rush/data-contracts`.
 */

// Draft + active-run pointer

export const fullCourtDraftRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_DRAFT_SCHEMA_VERSION),
    runId: idSchema,
    state: fullCourtDraftStateSchema,
    stateDigest: fullCourtDigestSchema,
  })
  .refine((row) => row.runId === row.state.runId, { error: 'Draft run ID differs from its key' });
export type StoredFullCourtDraft = z.infer<typeof fullCourtDraftRecordSchema>;

export const FULL_COURT_ACTIVE_RECORD_ID = 'active';

/**
 * Durable active-run pointer. Unlike the other Full Court records it carries
 * no `saveSchemaVersion`: the row is only a `{ recordId, runId }` pointer and
 * every row already stored by `DexieFullCourtDraftRepository` lacks the
 * field, so making it required would reject existing saves as corrupt. An
 * optional field would add nothing today (no writer emits one and there is
 * no pointer-specific version constant in data-contracts); versioning stays
 * on the referenced draft/season records, which are validated on load.
 */
export const fullCourtActiveRunRecordSchema = z.object({
  recordId: z.literal(FULL_COURT_ACTIVE_RECORD_ID),
  runId: idSchema,
  updatedAtIso: z.iso.datetime(),
});
export type StoredFullCourtActive = z.infer<typeof fullCourtActiveRunRecordSchema>;

export const fullCourtDraftCommandRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_DRAFT_SCHEMA_VERSION),
    runId: idSchema,
    commandId: commandIdSchema,
    command: fullCourtCommandSchema,
    result: fullCourtCommandResultSchema,
  })
  .refine(
    ({ runId, commandId, command, result }) =>
      command.runId === runId &&
      result.runId === runId &&
      command.commandId === commandId &&
      result.commandId === commandId &&
      (result.status === 'accepted'
        ? result.rejection === null &&
          result.revisionAfter === result.revisionBefore + 1 &&
          result.revisionBefore ===
            (command.command === 'create-full-court-draft' ? 0 : command.expectedRevision)
        : result.rejection !== null && result.revisionAfter === result.revisionBefore),
    { error: 'Command receipt does not match the draft command' },
  );
export type StoredFullCourtDraftCommand = z.infer<typeof fullCourtDraftCommandRecordSchema>;

// Regular season

export const fullCourtSeasonCheckpointRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_SEASON_SAVE_SCHEMA_VERSION),
    runId: idSchema,
    checkpoint: fullCourtSeasonCheckpointSchema,
  })
  .refine((row) => row.runId === row.checkpoint.runId, {
    error: 'Full Court season checkpoint run ID differs from its key',
  });
export type StoredFullCourtSeasonCheckpoint = z.infer<typeof fullCourtSeasonCheckpointRecordSchema>;

export const fullCourtSeasonScoreRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_SEASON_SAVE_SCHEMA_VERSION),
    runId: idSchema,
    gameId: z.string().min(1),
    score: fullCourtSeasonScoreSchema,
  })
  .refine(
    ({ gameId, score }) =>
      gameId === score.gameId &&
      score.gameId === capRushLeagueGameId(score.slot, score.homeTeamId, score.awayTeamId),
    { error: 'Full Court season game ID does not match its fixture' },
  );
export type StoredFullCourtSeasonScore = z.infer<typeof fullCourtSeasonScoreRecordSchema>;

// Playoffs

export const fullCourtPlayoffRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_PLAYOFFS_VERSION),
    runId: idSchema,
    checkpoint: fullCourtPlayoffCheckpointSchema,
  })
  .refine((row) => row.runId === row.checkpoint.runId, 'Full Court playoff run ID mismatch');
export type StoredFullCourtPlayoffs = z.infer<typeof fullCourtPlayoffRecordSchema>;

// Coaching

export const fullCourtCoachingRecordSchema = z.object({
  saveSchemaVersion: z.literal(FULL_COURT_COACHING_SCHEMA_VERSION),
  runId: idSchema,
  plan: fullCourtCoachingPlanSchema,
});
export type StoredFullCourtCoaching = z.infer<typeof fullCourtCoachingRecordSchema>;

// Tactics blueprints

export const fullCourtBlueprintRecordSchema = z.object({
  saveSchemaVersion: z.literal(FULL_COURT_BLUEPRINT_SCHEMA_VERSION),
  key: z.string().min(1),
  blueprint: fullCourtBlueprintSchema,
});
export type StoredFullCourtBlueprint = z.infer<typeof fullCourtBlueprintRecordSchema>;

// Completed-run history

export const fullCourtHistoryStoredRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_HISTORY_SCHEMA_VERSION),
    runId: idSchema,
    completedAtIso: z.iso.datetime(),
    record: fullCourtHistoryRecordSchema,
  })
  .superRefine((row, context) => {
    if (row.record.runId !== row.runId) {
      context.addIssue({
        code: 'custom',
        path: ['record', 'runId'],
        message: 'History record runId must match its storage key',
      });
    }
    if (row.record.completedAtIso !== row.completedAtIso) {
      context.addIssue({
        code: 'custom',
        path: ['completedAtIso'],
        message: 'History completion timestamp must match its index',
      });
    }
  });
export type StoredFullCourtHistory = z.infer<typeof fullCourtHistoryStoredRecordSchema>;

// Pinned next-game plan

export const fullCourtNextGamePlanRecordSchema = z.object({
  saveSchemaVersion: z.literal(FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION),
  runId: idSchema,
  plan: fullCourtNextGamePlanSchema,
});
export type StoredFullCourtNextGamePlan = z.infer<typeof fullCourtNextGamePlanRecordSchema>;
