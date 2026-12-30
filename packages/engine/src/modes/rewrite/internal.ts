import {
  type RewriteLeagueTeam,
  type RewritePlayoffFinish,
  type RewritePlayer,
  type RewriteRunState,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { clamp, round1, round2 } from '../../domain/math.ts';
import {
  playoffHomeTeamIdOf,
  seriesWinnerOf,
  seriesWinsOf,
  winsNeededForBestOf,
} from '../../league/playoffs.ts';
import {
  leagueGameStrain,
  leagueInjuryProbability,
  recoverLeagueFatigue,
} from '../../league/health.ts';
import { cpuRotationFor, minutesBaselineOf, overallOfPlayer } from '../../league/rotation.ts';
import { computeLeagueStandings } from '../../league/season.ts';
import { teamRecordOfGames } from '../../league/standings.ts';

export { clamp, round1, round2 };
export { allocateMinutes, ensurePositiveMinutes, pickStarters } from '../../league/rotation.ts';

export function rewriteTeamOf(scenario: RewriteScenario, teamId: string): RewriteLeagueTeam {
  const team = scenario.teams.find((candidate) => candidate.teamId === teamId);
  if (team === undefined) throw new Error(`rewrite: unknown team ${teamId}`);
  return team;
}

export function realMinutesPerGame(player: RewritePlayer): number {
  return minutesBaselineOf(player);
}

export function rewriteGameStrain(player: RewritePlayer, minutes: number): number {
  return leagueGameStrain(player, minutes);
}

export function rewriteInjuryProbability(
  player: RewritePlayer,
  minutes: number,
  fatigue: number,
  gapDays: number,
  trainingLoadHigh: boolean,
): number {
  return leagueInjuryProbability(player, minutes, fatigue, gapDays, trainingLoadHigh);
}

export function recoverRewriteFatigue(
  fatigue: number,
  days: number,
  recoveryFocus: boolean,
): number {
  return recoverLeagueFatigue(fatigue, days, recoveryFocus);
}

export function realPointsPerGame(player: RewritePlayer): number {
  return player.anchors?.pointsPerGame ?? 0;
}

export function overallOf(player: RewritePlayer): number {
  return overallOfPlayer(player);
}

export function playerById(
  scenario: RewriteScenario,
  playerId: string,
): { player: RewritePlayer; team: RewriteLeagueTeam } | undefined {
  for (const team of scenario.teams) {
    const player = team.roster.find((candidate) => candidate.playerId === playerId);
    if (player !== undefined) return { player, team };
  }
  return undefined;
}

export function rewriteCpuRotation(eligible: readonly RewritePlayer[]) {
  return cpuRotationFor(eligible);
}

export const PLAYOFF_FINISH_RANK: Readonly<Record<RewritePlayoffFinish, number>> = {
  missed: 0,
  'first-round': 1,
  semifinals: 2,
  'conference-finals': 3,
  finals: 4,
  champion: 5,
};

export const PLAYOFF_FINISH_LABELS: Readonly<Record<RewritePlayoffFinish, string>> = {
  missed: 'Missed Playoffs',
  'first-round': 'First Round',
  semifinals: 'Semifinals',
  'conference-finals': 'Conference Finals',
  finals: 'Finals',
  champion: 'Champion',
};

export function finishForLostRound(round: number): RewritePlayoffFinish {
  switch (round) {
    case 1:
      return 'first-round';
    case 2:
      return 'semifinals';
    case 3:
      return 'conference-finals';
    default:
      return 'finals';
  }
}

export function seriesNeededWins(scenario: RewriteScenario, round: number): number {
  return winsNeededForBestOf(round === 1 ? scenario.firstRoundBestOf : 7);
}

export interface RewriteSeriesState {
  round: number;
  highTeamId: string;
  lowTeamId: string;
  games: readonly { winnerTeamId: string }[];
}

export function seriesWins(series: RewriteSeriesState, teamId: string): number {
  return seriesWinsOf(series, teamId);
}

export function seriesWinner(scenario: RewriteScenario, series: RewriteSeriesState): string | null {
  return seriesWinnerOf(series, seriesNeededWins(scenario, series.round));
}

/** Home team for a 1-based playoff ordinal: 2-2-1 (bo5) or 2-2-1-1-1 (bo7). */
export function playoffHomeTeamId(
  scenario: RewriteScenario,
  series: { round: number; highTeamId: string; lowTeamId: string },
  ordinal: number,
): string {
  const bestOf = series.round === 1 ? scenario.firstRoundBestOf : 7;
  return playoffHomeTeamIdOf(series.highTeamId, series.lowTeamId, ordinal, bestOf);
}

export interface RewriteStandingRowInternal {
  teamId: string;
  displayName: string;
  abbreviation: string;
  conference: 'east' | 'west';
  isUserTeam: boolean;
  wins: number;
  losses: number;
  gamesPlayed: number;
  winPct: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  realWins: number;
  realLosses: number;
  realWinPct: number;
  seed: number;
  qualified: boolean;
  streak: number;
}

export function computeRewriteStandings(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { east: RewriteStandingRowInternal[]; west: RewriteStandingRowInternal[] } {
  // Shared league totals accumulate wins and points (Rewrite scenarios have
  // no divisions, so the conference stands in as the alignment division).
  // Ordering stays Rewrite's historical simple order — win percentage, point
  // differential, points scored, team id — rather than the league
  // head-to-head tiebreak chain, so seeded playoffs are unchanged.
  const standings = computeLeagueStandings(
    scenario.teams.map((team) => ({
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
    })),
    state.games,
    { qualifiedPerConference: 8 },
  );
  const teamById = new Map<string, RewriteLeagueTeam>(
    scenario.teams.map((team) => [team.teamId, team]),
  );
  const withScenario = (row: (typeof standings.east)[number]): RewriteStandingRowInternal => {
    const team = teamById.get(row.teamId);
    return {
      teamId: row.teamId,
      displayName: row.displayName,
      abbreviation: row.abbreviation,
      conference: row.conference,
      isUserTeam: row.teamId === scenario.teamId,
      wins: row.wins,
      losses: row.losses,
      gamesPlayed: row.gamesPlayed,
      winPct: row.winPct,
      pointsFor: row.pointsFor,
      pointsAgainst: row.pointsAgainst,
      pointDifferential: row.pointDifferential,
      realWins: team?.realWins ?? 0,
      realLosses: team?.realLosses ?? 0,
      realWinPct: team?.realWinPct ?? 0,
      seed: row.seed,
      qualified: row.qualified,
      streak: row.streak,
    };
  };
  return {
    east: standings.east.map(withScenario),
    west: standings.west.map(withScenario),
  };
}

export function userRegularRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number; gamesPlayed: number } {
  const record = teamRecordOfGames(state.games, scenario.teamId, { phase: 'regular' });
  return { wins: record.wins, losses: record.losses, gamesPlayed: record.gamesPlayed };
}

export function deriveUserPlayoffFinish(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewritePlayoffFinish {
  if (state.playoffs.userFinish !== null) return state.playoffs.userFinish;
  if (state.playoffs.championTeamId === scenario.teamId) return 'champion';
  for (const series of state.playoffs.series) {
    if (series.highTeamId !== scenario.teamId && series.lowTeamId !== scenario.teamId) continue;
    const winner = seriesWinner(scenario, series);
    if (winner !== null && winner !== scenario.teamId) {
      return finishForLostRound(series.round);
    }
    if (winner === scenario.teamId && series.round === 4) return 'champion';
  }
  if (state.completedRegularSlots >= 82 && state.playoffs.series.length > 0) {
    const inPlayoffs = state.playoffs.series.some(
      (series) => series.highTeamId === scenario.teamId || series.lowTeamId === scenario.teamId,
    );
    if (!inPlayoffs) return 'missed';
  }
  return 'missed';
}

export function userPlayoffRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { wins: number; losses: number; pointDifferential: number } {
  const record = teamRecordOfGames(state.games, scenario.teamId, { phase: 'playoff' });
  return {
    wins: record.wins,
    losses: record.losses,
    pointDifferential: record.pointDifferential,
  };
}
