import { z } from 'zod';
import {
  commandIdSchema,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyGameFactsSchema,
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

export const hoopLegacyCommandRowSchema = z
  .object({
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    commandId: commandIdSchema,
    universeId: idSchema,
    input: hoopLegacyFixtureCommitInputSchema,
    receipt: hoopLegacyFixtureCommitReceiptSchema,
  })
  .strict()
  .refine(
    (row) =>
      row.commandId === row.input.commandId &&
      row.universeId === row.input.universeId &&
      row.receipt.commandId === row.commandId &&
      row.receipt.universeId === row.universeId &&
      row.receipt.fixtureId === row.input.facts.fixtureId &&
      row.receipt.scheduleOrder === row.input.facts.scheduleOrder,
    { message: 'Hoop Legacy command receipt differs from its command identity' },
  );
export type StoredHoopLegacyCommandRow = z.infer<typeof hoopLegacyCommandRowSchema>;
