import { z } from 'zod';
import {
  commandIdSchema,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  hoopLegacyDraftFactsSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerReceiptSchema,
  hoopLegacyUndraftedSigningCommandSchema,
  hoopLegacyUndraftedSigningReceiptSchema,
  hoopLegacyUniverseSchema,
  idSchema,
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

export const hoopLegacyCommandRowSchema = z
  .discriminatedUnion('kind', [
    hoopLegacyFixtureCommandRowSchema,
    hoopLegacyStartCareerCommandRowSchema,
    hoopLegacyUndraftedSigningCommandRowSchema,
  ])
  .superRefine((row, context) => {
    if (
      row.commandId !== row.input.commandId ||
      row.universeId !== row.input.universeId ||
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
