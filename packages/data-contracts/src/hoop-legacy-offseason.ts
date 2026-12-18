import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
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
      addIssue(
        context,
        ['universe', 'universeId'],
        'the offseason command, universe, and edition must name the same universe',
      );
    }
    if (universe.revision !== command.expectedRevision + 1) {
      addIssue(context, ['universe', 'revision'], 'an offseason must advance exactly one revision');
    }
    if (edition.seasonKey !== command.expectedSeasonKey) {
      addIssue(
        context,
        ['edition', 'seasonKey'],
        'the season edition must describe the completed season',
      );
    }
    if (universe.seasonKey !== edition.nextSeasonKey) {
      addIssue(
        context,
        ['universe', 'seasonKey'],
        'the next universe must advance to the edition next season',
      );
    }
    if ((universe.seasonNumber ?? 1) !== edition.seasonNumber + 1) {
      addIssue(
        context,
        ['universe', 'seasonNumber'],
        'the next universe must count the edition season plus one',
      );
    }
    if (universe.nextFixtureIndex !== 0) {
      addIssue(
        context,
        ['universe', 'nextFixtureIndex'],
        'a turnover season must start before its first fixture',
      );
    }
    if (universe.fixtures.length !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
      addIssue(
        context,
        ['universe', 'fixtures'],
        'a turnover season must schedule the full regular season',
      );
    }
    if (
      checkpoint.universeId !== universe.universeId ||
      checkpoint.seasonKey !== universe.seasonKey ||
      checkpoint.stage !== 'regular-season' ||
      checkpoint.playoffGamesPlayed !== 0 ||
      checkpoint.pendingDecision !== null
    ) {
      addIssue(
        context,
        ['checkpoint'],
        'a turnover season must start at a fresh regular-season checkpoint',
      );
    }
    if (universe.career?.status === 'retired' && universe.career.retirement != null) {
      /**
       * A newly retired career belongs to the edition being committed. A career
       * retired in an earlier season is carried forward unchanged so the league
       * can keep running without a controlled athlete.
       */
      if (universe.career.retirement.seasonKey > edition.seasonKey) {
        addIssue(
          context,
          ['universe', 'career', 'retirement', 'seasonKey'],
          'a retirement cannot belong to a future season',
        );
      }
    }
  });
export type HoopLegacyOffseasonCommitInput = z.infer<typeof hoopLegacyOffseasonCommitInputSchema>;
