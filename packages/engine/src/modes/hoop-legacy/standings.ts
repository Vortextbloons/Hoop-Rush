import type {
  CapRushConference,
  CapRushDivision,
  HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import { NBA_LEAGUE_RULES } from '../../league/nba.ts';
import {
  buildNbaConferenceStandings,
  playoffSeedsOf,
  type LeagueStanding,
} from '../../league/standings.ts';
import { validateLeagueField, type LeagueFieldTeam } from '../../league/schedule.ts';
import { assertHoopLegacyGameFactsAccounted } from './results.ts';

export type HoopLegacyStandingsRow = LeagueStanding<CapRushConference, CapRushDivision>;

export interface HoopLegacyStandings {
  readonly west: readonly HoopLegacyStandingsRow[];
  readonly east: readonly HoopLegacyStandingsRow[];
  /** Direct qualification: the top eight seeds in each conference. */
  readonly qualifiedTeamIds: readonly string[];
}

export interface HoopLegacyPlayoffSeeds {
  readonly west: readonly string[];
  readonly east: readonly string[];
}

/** Derives accounted NBA standings from the settled Legacy regular-season game facts. */
export function hoopLegacyStandings(
  field: readonly LeagueFieldTeam[],
  rawGames: readonly HoopLegacyGameFacts[],
): HoopLegacyStandings {
  validateLeagueField(field, NBA_LEAGUE_RULES);
  const { west, east, qualifiedTeamIds } = buildNbaConferenceStandings({
    field,
    label: 'Hoop Legacy',
    rawGames,
    parseGame: (raw) => {
      const game = assertHoopLegacyGameFactsAccounted(raw);
      return {
        id: game.fixtureId,
        homeTeamId: game.homeFranchiseId,
        awayTeamId: game.awayFranchiseId,
        outcome: { kind: 'played', homePoints: game.homePoints, awayPoints: game.awayPoints },
      };
    },
    tiebreak: 'tied-group',
    duplicateGameMessage: (id) => `Hoop Legacy standings: duplicate fixture ${id}`,
    unknownTeamMessage: (id) => `Hoop Legacy standings: ${id} references an unknown franchise`,
    conferenceSizeMessage: (conference, size) =>
      `Hoop Legacy standings: ${conference} has ${String(size)} teams`,
  });
  return { west, east, qualifiedTeamIds };
}

export function hoopLegacyPlayoffSeeds(standings: HoopLegacyStandings): HoopLegacyPlayoffSeeds {
  return {
    west: playoffSeedsOf(standings.west),
    east: playoffSeedsOf(standings.east),
  };
}
