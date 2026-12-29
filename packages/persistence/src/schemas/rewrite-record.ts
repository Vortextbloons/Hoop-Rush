import { z } from 'zod';
import {
  REWRITE_RUN_SCHEMA_VERSION,
  rewriteFidelityGradeSchema,
  rewritePlayoffFinishSchema,
  rewriteRunStateSchema,
  rewriteScenarioIdSchema,
  rewriteSystemIdSchema,
} from '@hoop-rush/data-contracts';

const idString = z.string().min(1).max(64);
const isoDateTime = z.string().min(1).max(64);
const nonnegativeInt = z.number().int().nonnegative();

/**
 * Compact, validated projection of a Rewrite run for home/shelf/history reads.
 * Identity and progress fields always derive from the stored state; the
 * scenario-derived facts (record, grade, champion) are supplied by the writer
 * that knows the scenario and stay nullable on legacy rows saved before
 * summaries existed, where they are recomputed on the next save.
 */
export const rewriteRunSummarySchema = z
  .object({
    runId: idString,
    scenarioId: rewriteScenarioIdSchema,
    status: z.enum(['active', 'completed']),
    createdAtIso: isoDateTime,
    updatedAtIso: isoDateTime,
    completedAtIso: isoDateTime.nullable(),
    completedRegularSlots: nonnegativeInt.max(82),
    systemId: rewriteSystemIdSchema,
    userTeamId: idString.nullable(),
    regularWins: nonnegativeInt.max(82).nullable(),
    regularLosses: nonnegativeInt.max(82).nullable(),
    playoffFinish: rewritePlayoffFinishSchema.nullable(),
    champion: z.boolean().nullable(),
    grade: rewriteFidelityGradeSchema.nullable(),
    directiveMet: z.boolean().nullable(),
    revisionist: z.boolean().nullable(),
  })
  .superRefine((summary, context) => {
    if (summary.status === 'active' && summary.grade !== null) {
      context.addIssue({
        code: 'custom',
        path: ['grade'],
        message: 'an active rewrite run cannot carry a fidelity grade',
      });
    }
  });
export type RewriteRunSummary = z.infer<typeof rewriteRunSummarySchema>;

function summaryMatchesRun(
  summary: RewriteRunSummary,
  state: z.infer<typeof rewriteRunStateSchema>,
  context: z.core.$RefinementCtx,
): void {
  const expectations: readonly (readonly [keyof RewriteRunSummary, unknown])[] = [
    ['runId', state.runId],
    ['scenarioId', state.scenarioId],
    ['status', state.status],
    ['createdAtIso', state.createdAtIso],
    ['updatedAtIso', state.updatedAtIso],
    ['completedAtIso', state.completedAtIso],
    ['completedRegularSlots', state.completedRegularSlots],
    ['systemId', state.coaching.systemId],
    ['playoffFinish', state.playoffs.userFinish],
  ];
  for (const [field, expected] of expectations) {
    if (summary[field] !== expected) {
      context.addIssue({
        code: 'custom',
        path: ['summary', field],
        message: `stored rewrite summary ${field} must match the stored run state`,
      });
    }
  }
}

export const rewriteRunRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(REWRITE_RUN_SCHEMA_VERSION),
    runId: idString,
    updatedAtIso: z.string().min(1).max(64),
    summary: rewriteRunSummarySchema.optional(),
    state: rewriteRunStateSchema,
  })
  .superRefine((record, context) => {
    if (record.state.runId !== record.runId) {
      context.addIssue({
        code: 'custom',
        path: ['state', 'runId'],
        message: 'stored rewrite state runId must match the record runId',
      });
    }
    if (record.state.updatedAtIso !== record.updatedAtIso) {
      context.addIssue({
        code: 'custom',
        path: ['updatedAtIso'],
        message: 'stored rewrite record timestamp must match the state timestamp',
      });
    }
    // summaryMatchesRun plus the two checks above imply the summary's runId
    // and timestamp match the record's, so they are not repeated here.
    if (record.summary !== undefined) {
      summaryMatchesRun(record.summary, record.state, context);
    }
  });
export type StoredRewriteRun = z.infer<typeof rewriteRunRecordSchema>;

export const rewriteActiveRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(REWRITE_RUN_SCHEMA_VERSION),
    recordId: z.literal('active'),
    runId: idString,
    summary: rewriteRunSummarySchema.optional(),
  })
  .superRefine((record, context) => {
    if (record.summary !== undefined && record.summary.runId !== record.runId) {
      context.addIssue({
        code: 'custom',
        path: ['summary', 'runId'],
        message: 'stored rewrite active summary must belong to the pointed run',
      });
    }
  });
export type StoredRewriteActive = z.infer<typeof rewriteActiveRecordSchema>;
