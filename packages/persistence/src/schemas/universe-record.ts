import { z } from 'zod';
import {
  UNIVERSE_STATE_SCHEMA_VERSION,
  franchiseIdSchema,
  hotSeatFrozenOutcomeSchema,
  hotSeatGradeSchema,
  universePhaseSchema,
  universeScenarioIdSchema,
  rebuildRushPersonalRecordSchema,
  universeStateSchema,
  universeStatusSchema,
  universeRunVariantSchema,
  seasonKeySchema,
} from '@hoop-rush/data-contracts';

const idString = z.string().min(1).max(64);
const isoDateTime = z.string().min(1).max(64);
export const universeSlotNameSchema = z.string().trim().min(1).max(64);

export const UNIVERSE_ACTIVE_RECORD_ID = 'active';

/**
 * Full state for one named Hot Seat / MyNBA run slot. The historical catalog
 * is never persisted: it is build input for the worker that creates a run, and
 * every roster/draft/offseason fact the player decided on lives inside the
 * state itself.
 */
export const universeRunRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(UNIVERSE_STATE_SCHEMA_VERSION),
    runId: idString,
    updatedAtIso: isoDateTime,
    state: universeStateSchema,
  })
  .superRefine((record, context) => {
    if (record.state.runId !== record.runId) {
      context.addIssue({ code: 'custom', path: ['state', 'runId'], message: 'stored hot seat state runId must match the record runId' });
    }
    if (record.state.updatedAtIso !== record.updatedAtIso) {
      context.addIssue({
        code: 'custom',
        path: ['updatedAtIso'],
        message: 'stored hot seat record timestamp must match the state timestamp',
      });
    }
  });
export type StoredUniverseRun = z.infer<typeof universeRunRecordSchema>;

/**
 * Lightweight save-manager metadata kept beside the full state so listing
 * slots never loads or parses every save, and a corrupt state row cannot hide
 * healthy slots. Writes keep it in the same transaction as the run state.
 */
export const universeSlotSummaryRecordSchema = z.object({
  saveSchemaVersion: z.literal(UNIVERSE_STATE_SCHEMA_VERSION),
  runId: idString,
  name: universeSlotNameSchema,
  updatedAtIso: isoDateTime,
  seasonKey: seasonKeySchema,
  userTeamId: franchiseIdSchema,
  scenarioId: z.string().min(1).max(64).optional(),
  kind: universeRunVariantSchema,
  /** Phase/status/record at last save, for the save shelf. Absent on pre-field saves. */
  phase: universePhaseSchema.optional(),
  status: universeStatusSchema.optional(),
  wins: z.number().int().nonnegative().optional(),
  losses: z.number().int().nonnegative().optional(),
  /** Current-season conference seed and run year at last save, for the shelf. */
  seed: z.number().int().min(1).max(30).optional(),
  seasonIndex: z.number().int().min(1).optional(),
  /** Stored state revision, so saveRun CAS avoids loading/parsing the full row. */
  revision: z.number().int().nonnegative().optional(),
});
export type StoredUniverseSlotSummary = z.infer<typeof universeSlotSummaryRecordSchema>;

/**
 * Durable active-slot pointer. Strict so a stray full-row payload is reported
 * as corrupt instead of being mistaken for a pointer to a missing run.
 */
export const universeActiveRecordSchema = z
  .object({ saveSchemaVersion: z.literal(UNIVERSE_STATE_SCHEMA_VERSION), recordId: z.literal(UNIVERSE_ACTIVE_RECORD_ID), runId: idString })
  .strict();
export type StoredUniverseActive = z.infer<typeof universeActiveRecordSchema>;

export const universeBestRecordSchema = z
  .object({ grade: hotSeatGradeSchema, score: z.number().min(0).max(100), runId: idString, frozenOutcome: hotSeatFrozenOutcomeSchema })
  .superRefine((best, context) => {
    if (best.frozenOutcome.reportCard.grade !== best.grade) {
      context.addIssue({ code: 'custom', path: ['grade'], message: 'stored hot seat best grade must match the frozen report card grade' });
    }
    if (best.frozenOutcome.reportCard.score !== best.score) {
      context.addIssue({ code: 'custom', path: ['score'], message: 'stored hot seat best score must match the frozen report card score' });
    }
  });
export type UniverseBestRecord = z.infer<typeof universeBestRecordSchema>;

export const universeFinalRecordSchema = z.object({
  runId: idString,
  frozenOutcome: hotSeatFrozenOutcomeSchema,
  capturedAtIso: isoDateTime,
});
export type HotSeatFinalRecord = z.infer<typeof universeFinalRecordSchema>;

/**
 * Per-scenario durable record kept outside the run slots so a final report
 * and the best grade survive discarding a finished run, replaying the
 * scenario, and ungraded continued play.
 */
export const hotSeatScenarioRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(UNIVERSE_STATE_SCHEMA_VERSION),
    scenarioId: universeScenarioIdSchema,
    best: universeBestRecordSchema.nullable(),
    final: universeFinalRecordSchema.nullable(),
    /** Rebuild Rush personal records; absent on legacy Hot Seat scenario rows. */
    rebuildRush: rebuildRushPersonalRecordSchema.optional(),
    updatedAtIso: isoDateTime,
  })
  .superRefine((record, context) => {
    // A best from an earlier run legitimately outscores a later final; only a
    // best attached to the final run itself must agree with that final.
    if (
      record.best !== null &&
      record.final !== null &&
      record.best.runId === record.final.runId &&
      record.best.score !== record.final.frozenOutcome.reportCard.score
    ) {
      context.addIssue({
        code: 'custom',
        path: ['best', 'score'],
        message: 'stored hot seat best must agree with the final of the same run',
      });
    }
  });
export type StoredHotSeatScenarioRecord = z.infer<typeof hotSeatScenarioRecordSchema>;
