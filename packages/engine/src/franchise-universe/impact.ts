import type { UniverseGameSummary, UniversePlayerSeasonStats, UniverseState } from '@hoop-rush/data-contracts';
import {
  buildPlayerImpact,
  type PlayerImpactBoxRow,
  type PlayerImpactGameObservation,
  type PlayerImpactSummary,
  type PlayerImpactRow,
} from '../impact/index.ts';
import { universeRegularStatsRows } from './awards.ts';

export interface UniverseImpactSummary extends PlayerImpactSummary {
  readonly regularGames: number;
}

export interface UniverseLeagueImpactSummary extends PlayerImpactSummary {
  readonly regularGames: number;
}

const EMPTY_STATS = {
  gamesPlayed: 0,
  seconds: 0,
  points: 0,
  rebounds: 0,
  offRebounds: 0,
  assists: 0,
  steals: 0,
  blocks: 0,
  turnovers: 0,
  fouls: 0,
  fgm: 0,
  fga: 0,
  tpm: 0,
  tpa: 0,
  ftm: 0,
  fta: 0,
} satisfies Partial<UniversePlayerSeasonStats>;

function playerRowsOf(state: UniverseState): PlayerImpactBoxRow[] {
  const statsByPlayer = new Map(universeRegularStatsRows(state).map((row) => [row.playerId, row] as const));
  return state.players.map((player) => {
    const stats = statsByPlayer.get(player.playerId) ?? EMPTY_STATS;
    const minutes = stats.seconds / 60;
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      positions: player.positions.playable,
      minutes,
      mpg: stats.gamesPlayed > 0 ? minutes / stats.gamesPlayed : 0,
      points: stats.points,
      fga: stats.fga,
      fta: stats.fta,
      tpm: stats.tpm,
      tpa: stats.tpa,
      assists: stats.assists,
      turnovers: stats.turnovers,
      offRebounds: stats.offRebounds,
      defRebounds: Math.max(0, stats.rebounds - stats.offRebounds),
      steals: stats.steals,
      blocks: stats.blocks,
      fouls: stats.fouls,
    };
  });
}

function impactGamesForTeam(games: readonly UniverseGameSummary[], teamId: string): PlayerImpactGameObservation[] {
  const observations: PlayerImpactGameObservation[] = [];
  for (const game of games) {
    const lineups = game.lineups;
    if (lineups === undefined || lineups.pairs.length === 0) continue;
    const teamSide = game.homeTeamId === teamId ? 'home' : game.awayTeamId === teamId ? 'away' : null;
    if (teamSide === null) continue;
    const opponent = teamSide === 'home' ? game.awayTeamId : game.homeTeamId;
    observations.push({
      slot: game.slot,
      opponent,
      pairs: lineups.pairs.map((pair) =>
        teamSide === 'home'
          ? {
              seconds: 0,
              players: pair.homePlayerIds,
              defenders: pair.awayPlayerIds,
              pointsFor: pair.homePoints,
              pointsAgainst: pair.awayPoints,
              offensivePossessions: pair.homePossessions,
              defensivePossessions: pair.awayPossessions,
              fgaFor: pair.homeFga,
              ftaFor: pair.homeFta,
              fgaAgainst: pair.awayFga,
              ftaAgainst: pair.awayFta,
            }
          : {
              seconds: 0,
              players: pair.awayPlayerIds,
              defenders: pair.homePlayerIds,
              pointsFor: pair.awayPoints,
              pointsAgainst: pair.homePoints,
              offensivePossessions: pair.awayPossessions,
              defensivePossessions: pair.homePossessions,
              fgaFor: pair.awayFga,
              ftaFor: pair.awayFta,
              fgaAgainst: pair.homeFga,
              ftaAgainst: pair.homeFta,
            },
      ),
    });
  }
  return observations;
}

function regularGamesOf(state: UniverseState): UniverseGameSummary[] {
  return state.season.games.filter((game) => game.phase === 'regular');
}

function regularUserGamesOf(state: UniverseState): UniverseGameSummary[] {
  return regularGamesOf(state).filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId);
}

/**
 * Every regular-season game with recorded lineup pairs, league-wide. Games
 * simmed before CPU-vs-CPU collection existed only recorded user-team
 * games, so legacy saves show partial coverage here until more of the
 * season is (re)simmed; counting them honestly keeps the coverage notes
 * truthful instead of implying full-season support.
 */
function recordedLineupGamesOf(state: UniverseState): UniverseGameSummary[] {
  return regularGamesOf(state).filter((game) => game.lineups !== undefined && game.lineups.pairs.length > 0);
}

export function buildUniverseImpact(state: UniverseState): UniverseImpactSummary {
  const regularUserGames = regularUserGamesOf(state);
  const games = impactGamesForTeam(recordedLineupGamesOf(state), state.userTeamId);
  const summary = buildPlayerImpact({ games, playerRows: playerRowsOf(state) });
  // Denominator stays the user's own regular-season games: this summary is
  // the team-page view, paired with `gamesRecorded` for the user's games.
  return { ...summary, regularGames: regularUserGames.length };
}

export function buildUniverseLeagueImpact(state: UniverseState): UniverseLeagueImpactSummary {
  const regularGames = regularGamesOf(state);
  const recordedGames = recordedLineupGamesOf(state);
  const playerRows = playerRowsOf(state);
  // One fit per team over that team's full recorded schedule (now every
  // regular-season game its players appeared in, not just games against the
  // user), merged by most-possessions row so a player traded mid-season
  // resolves to the stint with the most lineup evidence.
  const bestByPlayer = new Map<string, PlayerImpactRow>();
  for (const team of state.teams) {
    const games = impactGamesForTeam(recordedGames, team.teamId);
    if (games.length === 0) continue;
    const summary = buildPlayerImpact({ games, playerRows });
    for (const row of summary.rows) {
      const existing = bestByPlayer.get(row.player.playerId);
      if (
        existing === undefined ||
        row.possessions > existing.possessions ||
        (row.possessions === existing.possessions && row.games > existing.games)
      ) {
        bestByPlayer.set(row.player.playerId, row);
      }
    }
  }
  const rows = [...bestByPlayer.values()].sort(
    (left, right) =>
      right.index - left.index || right.seasonValue - left.seasonValue || left.player.playerId.localeCompare(right.player.playerId),
  );
  return {
    gamesRecorded: recordedGames.length,
    pairsRecorded: recordedGames.reduce((sum, game) => sum + (game.lineups?.pairs.length ?? 0), 0),
    rows,
    // League-wide denominator paired with `gamesRecorded` above: total
    // regular-season games played, so coverage reads as recorded-of-played.
    regularGames: regularGames.length,
  };
}
