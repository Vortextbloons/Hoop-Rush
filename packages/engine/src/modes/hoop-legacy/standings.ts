import {
  CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  CAP_RUSH_CONFERENCE_SIZE,
  hoopLegacyGameFactsSchema,
  type CapRushConference,
  type CapRushDivision,
  type HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import { NBA_LEAGUE_RULES } from '../../league/nba.ts';
import {
  conferenceStandingOf,
  createTeamTotals,
  rankConferenceTeams,
  recordPlayed,
  type LeagueStanding,
  type TeamTotals,
} from '../../league/standings.ts';
import { validateLeagueField, type LeagueFieldTeam } from '../../league/schedule.ts';
import { assertHoopLegacyGameFactsAccounted } from './results.ts';

type HoopLegacyTeamTotals = TeamTotals<CapRushConference, CapRushDivision>;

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

function buildConferenceRows(
  conference: CapRushConference,
  totals: ReadonlyMap<string, HoopLegacyTeamTotals>,
): HoopLegacyStandingsRow[] {
  const teams = [...totals.values()].filter((team) => team.conference === conference);
  if (teams.length !== CAP_RUSH_CONFERENCE_SIZE) {
    throw new Error(`Hoop Legacy standings: ${conference} has ${String(teams.length)} teams`);
  }
  return rankConferenceTeams(teams, 'tied-group').map((team, index) =>
    conferenceStandingOf(team, index + 1, CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS),
  );
}

/** Derives accounted NBA standings from the settled Legacy regular-season game facts. */
export function hoopLegacyStandings(
  field: readonly LeagueFieldTeam[],
  rawGames: readonly HoopLegacyGameFacts[],
): HoopLegacyStandings {
  validateLeagueField(field, NBA_LEAGUE_RULES);
  const totals = new Map<string, HoopLegacyTeamTotals>(
    field.map((team) => [
      team.teamId,
      createTeamTotals(team, NBA_LEAGUE_RULES.alignmentOf(team.teamId)),
    ]),
  );
  const seenGames = new Set<string>();
  for (const raw of rawGames) {
    const game = assertHoopLegacyGameFactsAccounted(hoopLegacyGameFactsSchema.parse(raw));
    if (seenGames.has(game.fixtureId)) {
      throw new Error(`Hoop Legacy standings: duplicate fixture ${game.fixtureId}`);
    }
    seenGames.add(game.fixtureId);
    const home = totals.get(game.homeFranchiseId);
    const away = totals.get(game.awayFranchiseId);
    if (home === undefined || away === undefined) {
      throw new Error(`Hoop Legacy standings: ${game.fixtureId} references an unknown franchise`);
    }
    recordPlayed(home, away, game.homePoints, game.awayPoints);
  }
  const west = buildConferenceRows('west', totals);
  const east = buildConferenceRows('east', totals);
  return {
    west,
    east,
    qualifiedTeamIds: [...west, ...east].filter((row) => row.qualified).map((row) => row.teamId),
  };
}

export function hoopLegacyPlayoffSeeds(standings: HoopLegacyStandings): HoopLegacyPlayoffSeeds {
  return {
    west: standings.west.filter((row) => row.qualified).map((row) => row.teamId),
    east: standings.east.filter((row) => row.qualified).map((row) => row.teamId),
  };
}
