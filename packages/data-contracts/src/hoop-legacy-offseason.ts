import { z } from 'zod';
import {
  hoopLegacyOffseasonCommandSchema,
  hoopLegacySeasonEditionSchema,
} from './hoop-legacy-league.ts';
import { hoopLegacySeasonCheckpointSchema } from './hoop-legacy-season.ts';
import { hoopLegacyUniverseSchema } from './hoop-legacy.ts';
import { HOOP_LEGACY_SEASON_FIXTURE_COUNT } from './hoop-legacy-constants.ts';

/**
 * One atomic offseason commit: the next-season universe, its fresh season
 * checkpoint, and the immutable completed-season edition.
 */
export const hoopLegacyOffseasonCommitInputSchema = z
  .object({
    command: hoopLegacyOffseasonCommandSchema,
    universe: hoopLegacyUniverseSchema,
    checkpoint: hoopLegacySeasonCheckpointSchema,
    edition: hoopLegacySeasonEditionSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, checkpoint, edition } = input;
    if (command.universeId !== universe.universeId || edition.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the offseason command, universe, and edition must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'an offseason must advance exactly one revision',
      });
    }
    if (edition.seasonKey !== command.expectedSeasonKey) {
      context.addIssue({
        code: 'custom',
        path: ['edition', 'seasonKey'],
        message: 'the season edition must describe the completed season',
      });
    }
    if (universe.seasonKey !== edition.nextSeasonKey) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'seasonKey'],
        message: 'the next universe must advance to the edition next season',
      });
    }
    if ((universe.seasonNumber ?? 1) !== edition.seasonNumber + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'seasonNumber'],
        message: 'the next universe must count the edition season plus one',
      });
    }
    if (universe.nextFixtureIndex !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'nextFixtureIndex'],
        message: 'a turnover season must start before its first fixture',
      });
    }
    if (universe.fixtures.length !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'fixtures'],
        message: 'a turnover season must schedule the full regular season',
      });
    }
    if (
      checkpoint.universeId !== universe.universeId ||
      checkpoint.seasonKey !== universe.seasonKey ||
      checkpoint.stage !== 'regular-season' ||
      checkpoint.playoffGamesPlayed !== 0 ||
      checkpoint.pendingDecision !== null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint'],
        message: 'a turnover season must start at a fresh regular-season checkpoint',
      });
    }
    if (universe.career?.status === 'retired' && universe.career.retirement != null) {
      /**
       * A newly retired career belongs to the edition being committed. A career
       * retired in an earlier season is carried forward unchanged so the league
       * can keep running without a controlled athlete.
       */
      if (universe.career.retirement.seasonKey > edition.seasonKey) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career', 'retirement', 'seasonKey'],
          message: 'a retirement cannot belong to a future season',
        });
      }
    }
  });
export type HoopLegacyOffseasonCommitInput = z.infer<typeof hoopLegacyOffseasonCommitInputSchema>;
