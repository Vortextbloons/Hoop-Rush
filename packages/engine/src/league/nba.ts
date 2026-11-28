import {
  CAP_RUSH_CONFERENCE_DIVISIONS,
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  CAP_RUSH_DIVISION_TEAMS,
  CAP_RUSH_FRANCHISE_ALIGNMENT,
  NBA_TEAM_COUNT,
  capRushAlignmentOf,
  capRushFranchiseAssignmentSeed,
  capRushLeagueGameId,
  capRushScheduleSeed,
  type CapRushConference,
  type CapRushDivision,
} from '@hoop-rush/data-contracts';
import type { LeagueScheduleRules } from './schedule.ts';

export const NBA_LEAGUE_RULES: LeagueScheduleRules<CapRushConference, CapRushDivision> = {
  teamCount: NBA_TEAM_COUNT,
  teamIds: CAP_RUSH_FRANCHISE_ALIGNMENT.map((entry) => entry.franchiseId),
  gamesPerTeam: NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  divisionGamesPerTeam: 16,
  conferenceGamesPerTeam: 36,
  conferences: ['east', 'west'],
  divisions: CAP_RUSH_DIVISION_TEAMS,
  conferenceDivisions: CAP_RUSH_CONFERENCE_DIVISIONS,
  oppositeConferencePairs: [['west', 'east']],
  alignmentOf: capRushAlignmentOf,
  gameIdOf: capRushLeagueGameId,
  scheduleSeed: capRushScheduleSeed,
  assignmentSeed: capRushFranchiseAssignmentSeed,
};
