import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  franchiseIdSchema,
  playerIdSchema,
  type FullCourtPlayoffScore,
  type FullCourtSeasonScore,
  type FullCourtStandings,
  type HoopLegacyAwardLeader,
  type HoopLegacyGameFacts,
  type HoopLegacySeasonAwards,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  buildFullCourtAwards,
  type FullCourtAwardResult,
  type FullCourtPlayerSeasonRow,
} from '../full-court/awards.ts';
import type { HoopLegacyPlayoffGameFact, HoopLegacyPlayoffSeries } from './postseason.ts';
import type { HoopLegacyStandings } from './standings.ts';

export interface HoopLegacyAwardsTeamInput {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: readonly SimulationPlayer[];
}

function regularScoreOf(fact: HoopLegacyGameFacts): FullCourtSeasonScore {
  return {
    gameId: fact.fixtureId,
    slot: (fact.scheduleOrder % NBA_REGULAR_SEASON_GAMES_PER_TEAM) + 1,
    homeTeamId: fact.homeFranchiseId,
    awayTeamId: fact.awayFranchiseId,
    outcome: {
      kind: 'played',
      homePoints: fact.homePoints,
      awayPoints: fact.awayPoints,
      playerStats: fact.playerStats,
    },
  };
}

/**
 * Full Court's Finals MVP policy keys off its own game ids. Legacy reuses the
 * same award math by presenting its final-round boxes under that prefix.
 */
function finalsScoreOf(fact: HoopLegacyPlayoffGameFact): FullCourtPlayoffScore {
  return {
    gameId: `fcp-4-${String(fact.seriesSlot)}-${String(fact.gameOrdinal)}`,
    dayOffset: 0,
    homeTeamId: fact.homeTeamId,
    awayTeamId: fact.awayTeamId,
    winnerTeamId: fact.winnerTeamId,
    outcome: {
      kind: 'played',
      homePoints: fact.homePoints,
      awayPoints: fact.awayPoints,
      playerStats: fact.playerStats,
    },
  };
}

function winnerOf(result: FullCourtAwardResult): HoopLegacySeasonAwards['mvp'] {
  const winner = result.winner;
  if (winner === null) return null;
  return {
    awardId: result.id,
    playerId: playerIdSchema.parse(winner.player.playerId),
    displayName: winner.player.displayName,
    franchiseId: franchiseIdSchema.parse(winner.player.teamId),
    score: winner.score,
    summary: winner.summary,
  };
}

function leaderValue(
  row: FullCourtPlayerSeasonRow,
  metric: keyof HoopLegacySeasonAwards['leaders'],
): number {
  switch (metric) {
    case 'scoring':
      return row.ppg;
    case 'rebounding':
      return row.rpg;
    case 'assists':
      return row.apg;
    case 'steals':
      return row.spg;
    case 'blocks':
      return row.bpg;
    case 'threes':
      return row.tpmPg;
  }
}

function leadersOf(
  rows: readonly FullCourtPlayerSeasonRow[],
  metric: keyof HoopLegacySeasonAwards['leaders'],
): HoopLegacyAwardLeader[] {
  return rows.slice(0, 5).map((row) => ({
    playerId: playerIdSchema.parse(row.playerId),
    displayName: row.displayName,
    franchiseId: franchiseIdSchema.parse(row.teamId),
    value: leaderValue(row, metric),
  }));
}

/**
 * Builds the compact Legacy season awards from the committed regular-season
 * and postseason boxes. It reuses Full Court's award policy and deterministic
 * tiebreaks instead of re-implementing the selection weights.
 */
export function buildHoopLegacySeasonAwards(input: {
  readonly teams: readonly HoopLegacyAwardsTeamInput[];
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffSeries: readonly HoopLegacyPlayoffSeries[];
  readonly standings: HoopLegacyStandings;
  readonly championTeamId: string;
}): HoopLegacySeasonAwards {
  const regularScores = input.regularSeasonGames.map(regularScoreOf);
  const finals = input.playoffSeries.find((series) => series.round === 4);
  const finalsGames = finals?.games.filter((game) => game.round === 4).map(finalsScoreOf) ?? [];
  const board = buildFullCourtAwards({
    teams: input.teams,
    regularScores,
    standings: input.standings as unknown as FullCourtStandings,
    completedSlots: NBA_REGULAR_SEASON_GAMES_PER_TEAM,
    playoffGames: finalsGames,
    championTeamId: input.championTeamId,
  });
  const topLeaders = (metric: keyof HoopLegacySeasonAwards['leaders']) =>
    leadersOf(board.leaders[metric], metric);
  return {
    schemaVersion: 1,
    mvp: winnerOf(board.mvp),
    defensivePlayerOfTheYear: winnerOf(board.dpoy),
    sixthManOfTheYear: winnerOf(board.sixthMan),
    scoringChampion: winnerOf(board.scoringChamp),
    finalsMvp: winnerOf(board.finalsMvp),
    allLeagueFirst: board.allLeagueFirst.map((row) => playerIdSchema.parse(row.playerId)),
    allLeagueSecond: board.allLeagueSecond.map((row) => playerIdSchema.parse(row.playerId)),
    leaders: {
      scoring: topLeaders('scoring'),
      rebounding: topLeaders('rebounding'),
      assists: topLeaders('assists'),
      steals: topLeaders('steals'),
      blocks: topLeaders('blocks'),
      threes: topLeaders('threes'),
    },
  };
}
