import { z } from 'zod';
import { commandIdSchema, idSchema } from './ids.ts';
import { boundedString64Schema, nonnegativeIntegerSchema } from './schema-primitives.ts';
import { addIssue } from './validation-issue.ts';

export const runCommandCreateIdentityShape = {
  commandId: commandIdSchema,
  runId: idSchema,
};

export const runCommandIdentityShape = {
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: nonnegativeIntegerSchema,
};

export function workerEnvelopeShape<TSchemaVersion extends number, TType extends string>(
  schemaVersion: TSchemaVersion,
  type: TType,
) {
  return {
    schemaVersion: z.literal(schemaVersion),
    type: z.literal(type),
    requestId: boundedString64Schema,
  };
}

export function refineCommandResultStatus<
  TResult extends { status: 'accepted' | 'rejected'; rejection: unknown },
>(result: TResult, ctx: z.core.$RefinementCtx<TResult>): void {
  if (result.status === 'accepted' && result.rejection !== null) {
    addIssue(ctx, 'accepted commands carry no rejection');
  }
  if (result.status === 'rejected' && result.rejection === null) {
    addIssue(ctx, 'rejected commands require a rejection');
  }
}
