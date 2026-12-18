import {
  fullCourtSeasonScoreSchema,
  type FullCourtSeasonScore,
  type FullCourtStandings as FullCourtStandingsContract,
  type FullCourtStandingsRow as FullCourtStandingsRowContract,
} from '@hoop-rush/data-contracts';
import { NBA_LEAGUE_RULES } from '../../league/nba.ts';
import { validateLeagueField, type LeagueFieldTeam } from '../../league/schedule.ts';
import { buildNbaConferenceStandings, playoffSeedsOf } from '../../league/standings.ts';

type FullCourtLeagueField = LeagueFieldTeam;

export type FullCourtStandingsRow = FullCourtStandingsRowContract;

export type FullCourtStandings = FullCourtStandingsContract;

export interface FullCourtPlayoffSeeds {
  readonly west: readonly string[];
  readonly east: readonly string[];
}

export function fullCourtStandings(
  field: readonly FullCourtLeagueField[],
  scores: readonly FullCourtSeasonScore[],
): FullCourtStandings {
  validateLeagueField(field, NBA_LEAGUE_RULES);
  const { west, east, qualifiedTeamIds } = buildNbaConferenceStandings({
    field,
    label: 'Full Court',
    rawGames: scores,
    parseGame: (raw) => {
      const score = fullCourtSeasonScoreSchema.parse(raw);
      return {
        id: score.gameId,
        homeTeamId: score.homeTeamId,
        awayTeamId: score.awayTeamId,
        outcome: score.outcome,
      };
    },
    tiebreak: 'tied-group',
  });
  return { west, east, qualifiedTeamIds };
}

export function fullCourtPlayoffSeeds(standings: FullCourtStandings): FullCourtPlayoffSeeds {
  return {
    west: playoffSeedsOf(standings.west),
    east: playoffSeedsOf(standings.east),
  };
}
