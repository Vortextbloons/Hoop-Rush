import { z } from 'zod';
import { REWRITE_RUN_SCHEMA_VERSION, rewriteRunStateSchema } from '@hoop-rush/data-contracts';

const idString = z.string().min(1).max(64);

export const rewriteRunRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(REWRITE_RUN_SCHEMA_VERSION),
    runId: idString,
    updatedAtIso: z.string().min(1).max(64),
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
  });
export type StoredRewriteRun = z.infer<typeof rewriteRunRecordSchema>;

export const rewriteActiveRecordSchema = z.object({
  saveSchemaVersion: z.literal(REWRITE_RUN_SCHEMA_VERSION),
  recordId: z.literal('active'),
  runId: idString,
});
export type StoredRewriteActive = z.infer<typeof rewriteActiveRecordSchema>;
