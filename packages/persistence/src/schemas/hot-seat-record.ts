import { z } from 'zod';
import {
  HOT_SEAT_STATE_SCHEMA_VERSION,
  hotSeatFrozenOutcomeSchema,
  hotSeatGradeSchema,
  hotSeatScenarioIdSchema,
  hotSeatStateSchema,
} from '@hoop-rush/data-contracts';

const idString = z.string().min(1).max(64);
const isoDateTime = z.string().min(1).max(64);

export const HOT_SEAT_ACTIVE_RECORD_ID = 'active';

/**
 * The full validated `HotSeatState` is the only payload stored for the active
 * run. The historical catalog is never persisted here: it is build input for
 * the worker that creates a run, and every roster/draft/offseason fact the
 * player has decided on lives inside the state itself.
 */
export const hotSeatActiveRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOT_SEAT_STATE_SCHEMA_VERSION),
    recordId: z.literal(HOT_SEAT_ACTIVE_RECORD_ID),
    runId: idString,
    updatedAtIso: isoDateTime,
    state: hotSeatStateSchema,
  })
  .superRefine((record, context) => {
    if (record.state.runId !== record.runId) {
      context.addIssue({
        code: 'custom',
        path: ['state', 'runId'],
        message: 'stored hot seat state runId must match the record runId',
      });
    }
    if (record.state.updatedAtIso !== record.updatedAtIso) {
      context.addIssue({
        code: 'custom',
        path: ['updatedAtIso'],
        message: 'stored hot seat record timestamp must match the state timestamp',
      });
    }
  });
export type StoredHotSeatActive = z.infer<typeof hotSeatActiveRecordSchema>;

export const hotSeatBestRecordSchema = z
  .object({
    grade: hotSeatGradeSchema,
    score: z.number().min(0).max(100),
    runId: idString,
    frozenOutcome: hotSeatFrozenOutcomeSchema,
  })
  .superRefine((best, context) => {
    if (best.frozenOutcome.reportCard.grade !== best.grade) {
      context.addIssue({
        code: 'custom',
        path: ['grade'],
        message: 'stored hot seat best grade must match the frozen report card grade',
      });
    }
    if (best.frozenOutcome.reportCard.score !== best.score) {
      context.addIssue({
        code: 'custom',
        path: ['score'],
        message: 'stored hot seat best score must match the frozen report card score',
      });
    }
  });
export type HotSeatBestRecord = z.infer<typeof hotSeatBestRecordSchema>;

export const hotSeatFinalRecordSchema = z.object({
  runId: idString,
  frozenOutcome: hotSeatFrozenOutcomeSchema,
  capturedAtIso: isoDateTime,
});
export type HotSeatFinalRecord = z.infer<typeof hotSeatFinalRecordSchema>;

/**
 * Per-scenario durable record kept outside the single active save so a final
 * report and the best grade survive discarding the finished run, replaying
 * the scenario, and ungraded continued play.
 */
export const hotSeatScenarioRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(HOT_SEAT_STATE_SCHEMA_VERSION),
    scenarioId: hotSeatScenarioIdSchema,
    best: hotSeatBestRecordSchema.nullable(),
    final: hotSeatFinalRecordSchema.nullable(),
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
