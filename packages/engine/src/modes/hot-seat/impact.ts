import type { HotSeatPlayerSeasonStats, HotSeatState } from '@hoop-rush/data-contracts';
import {
  buildPlayerImpact,
  type PlayerImpactBoxRow,
  type PlayerImpactGameObservation,
  type PlayerImpactSummary,
} from '../../impact/index.ts';
import { hotSeatRegularStatsRows } from './awards.ts';

export interface HotSeatImpactSummary extends PlayerImpactSummary {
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
} satisfies Partial<HotSeatPlayerSeasonStats>;

function playerRowsOf(state: HotSeatState): PlayerImpactBoxRow[] {
  const statsByPlayer = new Map(
    hotSeatRegularStatsRows(state).map((row) => [row.playerId, row] as const),
  );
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

export function buildHotSeatImpact(state: HotSeatState): HotSeatImpactSummary {
  const regularUserGames = state.season.games.filter(
    (game) =>
      game.phase === 'regular' &&
      (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
  );
  const games: PlayerImpactGameObservation[] = [];
  for (const game of regularUserGames) {
    const lineups = game.lineups;
    if (lineups === undefined || lineups.pairs.length === 0) continue;
    const userSide =
      game.homeTeamId === state.userTeamId
        ? 'home'
        : game.awayTeamId === state.userTeamId
          ? 'away'
          : null;
    if (userSide === null || lineups.side !== userSide) continue;
    const opponent = userSide === 'home' ? game.awayTeamId : game.homeTeamId;
    games.push({
      slot: game.slot,
      opponent,
      pairs: lineups.pairs.map((pair) =>
        userSide === 'home'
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

  const summary = buildPlayerImpact({
    games,
    playerRows: playerRowsOf(state),
  });
  return { ...summary, regularGames: regularUserGames.length };
}
