import { z } from 'zod';
import { addIssue } from './validation-issue.ts';import { LINEUP_PAIR_MAX, lineupPairFactSchema, lineupPairOmittedSchema } from './lineup-facts.ts';
import { nonnegativeIntegerSchema } from './schema-primitives.ts';

const sideSchema = z.enum(['home', 'away']);

export const FULL_COURT_LINEUP_SUMMARY_VERSION = 2;
export const FULL_COURT_MAX_GAME_LINEUP_FACTS = 64;
export const FULL_COURT_MAX_GAME_LINEUP_PAIRS = LINEUP_PAIR_MAX;
export {
  lineupPairFactSchema as fullCourtLineupPairFactSchema,
  lineupPairOmittedSchema as fullCourtLineupPairOmittedSchema,
} from './lineup-facts.ts';

const lineupTotalsShape = {
  seconds: nonnegativeIntegerSchema,
  offensivePossessions: nonnegativeIntegerSchema,
  defensivePossessions: nonnegativeIntegerSchema,
  pointsFor: z.number().int(),
  pointsAgainst: z.number().int(),
};

export const fullCourtLineupFactSchema = z
  .object({
    playerIds: z.array(z.string().min(1).max(64)).min(5).max(10),
    players: z
      .array(
        z.object({
          playerId: z.string().min(1).max(64),
          displayName: z.string().min(1).max(96),
        }),
      )
      .min(5)
      .max(10),
    ...lineupTotalsShape,
  })
  .superRefine((fact, context) => {
    const sorted = [...fact.playerIds].sort();
    if (fact.playerIds.some((playerId, index) => playerId !== sorted[index])) {
      addIssue(context, ['playerIds'], 'Lineup player ids must use canonical sorted order');
    }
    if (new Set(fact.playerIds).size !== fact.playerIds.length) {
      addIssue(context, ['playerIds'], 'Lineup player ids must be unique');
    }
    if (
      fact.players.length !== fact.playerIds.length ||
      fact.players.some((player, index) => player.playerId !== fact.playerIds[index])
    ) {
      addIssue(context, ['players'], 'Lineup players must match the canonical player ids in order');
    }
  });

export const fullCourtLineupOmittedSchema = z.object({
  lineups: nonnegativeIntegerSchema,
  ...lineupTotalsShape,
});

export const fullCourtGameLineupsSchema = z
  .object({
    version: z.literal(FULL_COURT_LINEUP_SUMMARY_VERSION),
    side: sideSchema,
    sampleThreshold: z.number().int().nonnegative(),
    lineups: z.array(fullCourtLineupFactSchema).max(FULL_COURT_MAX_GAME_LINEUP_FACTS),
    omitted: fullCourtLineupOmittedSchema,
    pairs: z.array(lineupPairFactSchema).max(FULL_COURT_MAX_GAME_LINEUP_PAIRS),
    omittedPairs: lineupPairOmittedSchema,
  })
  .superRefine((summary, context) => {
    const pairKeys = new Set<string>();
    for (const pair of summary.pairs) {
      const key = `${pair.homePlayerIds.join('|')}~${pair.awayPlayerIds.join('|')}`;
      if (pairKeys.has(key)) {
        addIssue(context, ['pairs'], `Lineup pair ${key} appears twice`);
      }
      pairKeys.add(key);
    }
    if (summary.pairs.length === 0 && summary.omittedPairs.pairs === 0) {
      addIssue(context, ['pairs'], 'A recorded lineup summary requires at least one lineup pair');
    }
    const keys = new Set<string>();
    for (const lineup of summary.lineups) {
      const key = lineup.playerIds.join('|');
      if (keys.has(key)) {
        addIssue(context, ['lineups'], `Lineup ${key} appears twice`);
      }
      keys.add(key);
    }
    if (summary.lineups.length === 0 && summary.omitted.lineups === 0) {
      addIssue(context, ['lineups'], 'A recorded lineup summary requires at least one lineup');
    }
  });
export type FullCourtGameLineups = z.infer<typeof fullCourtGameLineupsSchema>;