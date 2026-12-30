import { z } from 'zod';
import { nonnegativeIntegerSchema } from './schema-primitives.ts';
import { addIssue } from './validation-issue.ts';

export const LINEUP_PAIR_MAX = 256;

const lineupPairTotalsShape = {
  homePossessions: nonnegativeIntegerSchema,
  awayPossessions: nonnegativeIntegerSchema,
  homePoints: z.number().int(),
  awayPoints: z.number().int(),
  homeFga: nonnegativeIntegerSchema.default(0),
  awayFga: nonnegativeIntegerSchema.default(0),
  homeFta: nonnegativeIntegerSchema.default(0),
  awayFta: nonnegativeIntegerSchema.default(0),
  homeTurnovers: nonnegativeIntegerSchema.default(0),
  awayTurnovers: nonnegativeIntegerSchema.default(0),
  homeAssists: nonnegativeIntegerSchema.default(0),
  awayAssists: nonnegativeIntegerSchema.default(0),
};

export const lineupPairFactSchema = z
  .object({
    homePlayerIds: z.array(z.string().min(1).max(64)).min(5).max(10),
    awayPlayerIds: z.array(z.string().min(1).max(64)).min(5).max(10),
    ...lineupPairTotalsShape,
  })
  .superRefine((fact, context) => {
    for (const [path, ids] of [
      ['homePlayerIds', fact.homePlayerIds],
      ['awayPlayerIds', fact.awayPlayerIds],
    ] as const) {
      const sorted = [...ids].sort();
      if (ids.some((id, index) => id !== sorted[index])) {
        addIssue(context, [path], 'Lineup pair ids must use canonical sorted order');
      }
      if (new Set(ids).size !== ids.length) {
        addIssue(context, [path], 'Lineup pair ids must be unique');
      }
    }
  });

export const lineupPairOmittedSchema = z.object({
  pairs: nonnegativeIntegerSchema,
  ...lineupPairTotalsShape,
});

export type LineupPairFact = z.infer<typeof lineupPairFactSchema>;
export type LineupPairOmitted = z.infer<typeof lineupPairOmittedSchema>;
