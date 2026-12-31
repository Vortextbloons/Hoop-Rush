import type {
  UniverseGameBoxScoreLine,
  UniverseGameSummary,
  UniverseState,
} from '@hoop-rush/data-contracts';
import {
  LEADER_BOARD_LIMIT,
  fallbackAbbreviation,
  finalizeEntries,
  sortLeaderDrafts,
  teamMaps,
  type LeaderDraft,
} from './universe-leaders-core.ts';
import type {
  LeaderBoardView,
  LeaderCategory,
  LeaderCategoryMeta,
} from './universe-leaders-meta.ts';

function gameHighValue(line: UniverseGameBoxScoreLine, category: LeaderCategory): number | null {
  switch (category) {
    case 'points':
      return line.points;
    case 'rebounds':
      return line.rebounds;
    case 'assists':
      return line.assists;
    case 'steals':
      return line.steals;
    case 'blocks':
      return line.blocks;
    case 'threes':
      return line.tpm;
    default:
      return null;
  }
}

export function buildGameHighLeaderBoard(
  state: UniverseState,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
): LeaderBoardView {
  const gamesWithBox = state.season.games.filter(
    (
      game,
    ): game is UniverseGameSummary & { readonly boxScore: readonly UniverseGameBoxScoreLine[] } =>
      game.boxScore !== undefined && game.boxScore.length > 0,
  );
  if (gamesWithBox.length === 0) {
    return {
      scope: 'games',
      category,
      mode: 'per-game',
      entries: [],
      userBest: null,
      note: 'No recorded box scores',
      emptyMessage:
        'No recorded box scores yet. Sim a single game or a playoff game to store one — multi-game sims only keep team scores.',
      totalCount: 0,
    };
  }

  const { playerById, teamById } = teamMaps(state);
  const drafts: LeaderDraft[] = [];
  for (const game of gamesWithBox) {
    for (const line of game.boxScore) {
      const value = gameHighValue(line, category);
      if (value === null) continue;
      const isHome = game.homeTeamId === line.teamId;
      const opponentTeamId = isHome ? game.awayTeamId : game.homeTeamId;
      const teamScore = isHome ? game.homePoints : game.awayPoints;
      const opponentScore = isHome ? game.awayPoints : game.homePoints;
      const opponentAbbreviation =
        teamById.get(opponentTeamId)?.abbreviation ?? fallbackAbbreviation(opponentTeamId);
      const overtime =
        game.overtimePeriods <= 0
          ? ''
          : game.overtimePeriods === 1
            ? ' · OT'
            : ` · ${String(game.overtimePeriods)}OT`;
      const phase =
        game.phase === 'playoff'
          ? `Playoffs R${String(game.round ?? '?')} G${String(game.gameOrdinal ?? '?')}`
          : 'Regular season';
      const team = teamById.get(line.teamId);
      const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(line.teamId);
      const player = playerById.get(line.playerId) ?? null;
      drafts.push({
        key: `${game.gameId}:${line.playerId}`,
        primaryId: line.playerId,
        displayName: line.displayName,
        teamId: line.teamId,
        teamAbbreviation,
        teamName: team?.displayName ?? line.teamId,
        gamesPlayed: null,
        detail: `${isHome ? 'vs' : '@'} ${opponentAbbreviation} · ${
          teamScore > opponentScore ? 'W' : 'L'
        } ${String(teamScore)}–${String(opponentScore)}${overtime} · ${phase}`,
        value,
        isUserTeam: line.teamId === state.userTeamId,
        player,
      });
    }
  }

  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, 'per-game', 'games');
  const note = `${String(gamesWithBox.length)} recorded game${
    gamesWithBox.length === 1 ? '' : 's'
  } · single-game box scores`;
  return {
    scope: 'games',
    category,
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: entries.length === 0 ? `No recorded single-game ${meta.label} yet.` : null,
    totalCount: entries.length,
  };
}
