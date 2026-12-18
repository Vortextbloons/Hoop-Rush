import { z } from 'zod';
import { commandIdSchema, idSchema } from './ids.ts';
import { boundedString64Schema, nonnegativeIntegerSchema } from './schema-primitives.ts';

export const runCommandCreateIdentityShape = {
  commandId: commandIdSchema,
  runId: idSchema,
};

export const runCommandIdentityShape = {
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: nonnegativeIntegerSchema,
};

/** Revision of the committed checkpoint the command was issued against. */
export const hoopLegacyCommandIdentityShape = {
  universeId: idSchema,
  expectedRevision: nonnegativeIntegerSchema,
  commandId: commandIdSchema,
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

export function advancesOneRevision(receipt: {
  readonly revisionBefore: number;
  readonly revisionAfter: number;
}): boolean {
  return receipt.revisionAfter === receipt.revisionBefore + 1;
}
