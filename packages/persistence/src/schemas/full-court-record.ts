import { z } from 'zod';
import {
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  FULL_COURT_HISTORY_SCHEMA_VERSION,
  FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
  FULL_COURT_PLAYOFFS_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  capRushLeagueGameId,
  commandIdSchema,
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

export const fullCourtPlayoffRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(FULL_COURT_PLAYOFFS_VERSION),
    runId: idSchema,
    checkpoint: fullCourtPlayoffCheckpointSchema,
  })
  .refine((row) => row.runId === row.checkpoint.runId, 'Full Court playoff run ID mismatch');
export type StoredFullCourtPlayoffs = z.infer<typeof fullCourtPlayoffRecordSchema>;

export const fullCourtCoachingRecordSchema = z.object({
  saveSchemaVersion: z.literal(FULL_COURT_COACHING_SCHEMA_VERSION),
  runId: idSchema,
  plan: fullCourtCoachingPlanSchema,
});
export type StoredFullCourtCoaching = z.infer<typeof fullCourtCoachingRecordSchema>;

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

export const fullCourtNextGamePlanRecordSchema = z.object({
  saveSchemaVersion: z.literal(FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION),
  runId: idSchema,
  plan: fullCourtNextGamePlanSchema,
});
export type StoredFullCourtNextGamePlan = z.infer<typeof fullCourtNextGamePlanRecordSchema>;
