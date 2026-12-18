import type {
  CapRushConference,
  CapRushConferenceStandings,
  CapRushConferenceTable,
  CapRushLeagueStandingsEntry,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_CONFERENCE_GAMES,
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  CAP_RUSH_LEAGUE_VERSION,
  CAP_RUSH_TAKEOVER_TEAMS,
  capRushConferenceStandingsSchema,
  capRushDivisionSchema,
} from '@hoop-rush/data-contracts';
import { ratioCompare } from '../../league/tiebreak.ts';
import { finalsHomeCourtOf, headToHeadWinsOf } from '../../league/playoffs.ts';
import { buildNbaConferenceStandings, type TeamTotals } from '../../league/standings.ts';

export { finalsHomeCourtOf } from '../../league/playoffs.ts';

export interface CapRushStandingsTeam {
  readonly teamId: string;
  readonly displayName: string;
  readonly isUserTeam: boolean;
}

export interface CapRushStandingsGame {
  readonly gameId: string;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
}

function cutoffTieBreakOf(
  inside: TeamTotals,
  outside: TeamTotals,
): 'wins' | 'head-to-head' | 'conference' | 'point-differential' | 'points-for' | 'team-id' {
  if (inside.wins !== outside.wins) return 'wins';
  const headToHead = inside.headToHead.get(outside.teamId) ?? { wins: 0, losses: 0 };
  const reverse = outside.headToHead.get(inside.teamId) ?? { wins: 0, losses: 0 };
  if (
    ratioCompare(
      { wins: headToHead.wins, games: headToHead.wins + headToHead.losses },
      { wins: reverse.wins, games: reverse.wins + reverse.losses },
    ) !== 0
  ) {
    return 'head-to-head';
  }
  if (
    ratioCompare(
      { wins: inside.conferenceWins, games: inside.conferenceWins + inside.conferenceLosses },
      { wins: outside.conferenceWins, games: outside.conferenceWins + outside.conferenceLosses },
    ) !== 0
  ) {
    return 'conference';
  }
  if (inside.pointsFor - inside.pointsAgainst !== outside.pointsFor - outside.pointsAgainst) {
    return 'point-differential';
  }
  if (inside.pointsFor !== outside.pointsFor) return 'points-for';
  return 'team-id';
}

export function buildCapRushConferenceStandings(input: {
  readonly teams: readonly CapRushStandingsTeam[];
  readonly games: readonly CapRushStandingsGame[];
}): CapRushConferenceStandings {
  if (input.teams.length !== CAP_RUSH_TAKEOVER_TEAMS) {
    throw new Error(
      `cap rush standings: expected ${String(CAP_RUSH_TAKEOVER_TEAMS)} teams (got ${String(input.teams.length)})`,
    );
  }
  if (input.games.length !== CAP_RUSH_CONFERENCE_GAMES) {
    throw new Error(
      `cap rush standings: expected ${String(CAP_RUSH_CONFERENCE_GAMES)} games (got ${String(input.games.length)})`,
    );
  }
  const built = buildNbaConferenceStandings({
    field: input.teams,
    label: 'cap rush',
    rawGames: input.games,
    parseGame: (game) => {
      if (game.homeTeamId === game.awayTeamId) {
        throw new Error('cap rush standings: a team cannot play itself');
      }
      if (game.homePoints === game.awayPoints) {
        throw new Error('cap rush standings: a completed game never ends tied');
      }
      return {
        id: game.gameId,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        outcome: { kind: 'played', homePoints: game.homePoints, awayPoints: game.awayPoints },
      };
    },
    tiebreak: 'pairwise',
    unknownTeamMessage: () => 'cap rush standings: a game references an unknown team',
    validateTotals: (totals) => {
      for (const team of totals.values()) {
        if (team.wins + team.losses !== CAP_RUSH_CONFERENCE_GAMES_PER_TEAM) {
          throw new Error(
            `cap rush standings: ${team.teamId} played ${String(team.wins + team.losses)} games`,
          );
        }
      }
    },
  });
  const userTeams = new Set(
    input.teams.filter((team) => team.isUserTeam).map((team) => team.teamId),
  );
  const toEntry = (row: (typeof built.west)[number]): CapRushLeagueStandingsEntry => {
    capRushDivisionSchema.parse(row.division);
    return { ...row, isUserTeam: userTeams.has(row.teamId) };
  };
  const tables: Record<CapRushConference, CapRushConferenceTable> = {
    west: buildTable('west', built.west.map(toEntry), built.totals),
    east: buildTable('east', built.east.map(toEntry), built.totals),
  };
  return capRushConferenceStandingsSchema.parse({
    version: CAP_RUSH_LEAGUE_VERSION,
    format: 'conference',
    west: tables.west,
    east: tables.east,
    qualifiedTeamIds: built.qualifiedTeamIds,
    games: input.games.map((game) => ({
      gameId: game.gameId,
      homeTeamId: game.homeTeamId,
      awayTeamId: game.awayTeamId,
      homePoints: game.homePoints,
      awayPoints: game.awayPoints,
    })),
  });
}

function buildTable(
  conference: CapRushConference,
  entries: readonly CapRushLeagueStandingsEntry[],
  totals: ReadonlyMap<string, TeamTotals>,
): CapRushConferenceTable {
  const cutoff = entries[CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS - 1];
  if (cutoff === undefined) throw new Error('cap rush standings: missing conference cutoff');
  const inside = totals.get(cutoff.teamId);
  const outsideEntry = entries[CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS];
  const outside = outsideEntry === undefined ? undefined : totals.get(outsideEntry.teamId);
  const tieBreak =
    inside === undefined || outside === undefined ? 'wins' : cutoffTieBreakOf(inside, outside);
  return {
    conference,
    entries: [...entries],
    cutoff: {
      conference,
      seed: CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
      teamId: cutoff.teamId,
      wins: cutoff.wins,
      losses: cutoff.losses,
      pointDifferential: cutoff.pointDifferential,
      pointsFor: cutoff.pointsFor,
      tieBreak,
    },
  };
}

export function capRushFinalsHomeCourtOf(input: {
  readonly leftTeamId: string;
  readonly rightTeamId: string;
  readonly standings: CapRushConferenceStandings;
  readonly games: readonly CapRushStandingsGame[];
}): string {
  const entries = [...input.standings.west.entries, ...input.standings.east.entries];
  const left = entries.find((entry) => entry.teamId === input.leftTeamId);
  const right = entries.find((entry) => entry.teamId === input.rightTeamId);
  if (left === undefined || right === undefined) {
    throw new Error('cap rush standings: Finals team is missing from the standings');
  }
  if (left.wins !== right.wins) return left.wins > right.wins ? left.teamId : right.teamId;
  const [leftWins, rightWins] = headToHeadWinsOf(
    input.games,
    left.teamId,
    right.teamId,
    (game) => [game.homeTeamId, game.awayTeamId],
    (game) => (game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId),
  );
  return finalsHomeCourtOf(left, right, leftWins, rightWins);
}
