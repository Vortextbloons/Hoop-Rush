import type { UniverseState } from '@hoop-rush/data-contracts';
import {
  LEADER_BOARD_LIMIT,
  fallbackAbbreviation,
  finalizeEntries,
  teamMaps,
  type LeaderDraft,
} from './universe-leaders-core.ts';
import type {
  LeaderBoardView,
  LeaderCategory,
  LeaderCategoryMeta,
} from './universe-leaders-meta.ts';
import { buildUniverseRecordBookView } from './universe-record-book.ts';

export function buildRecordLeaderBoard(
  state: UniverseState,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
): LeaderBoardView {
  const view = buildUniverseRecordBookView(state);
  const { playerById, teamById } = teamMaps(state);
  const drafts: LeaderDraft[] = [];

  if (
    category === 'seasonPoints' ||
    category === 'seasonRebounds' ||
    category === 'seasonAssists'
  ) {
    const key =
      category === 'seasonPoints'
        ? 'points'
        : category === 'seasonRebounds'
          ? 'rebounds'
          : 'assists';
    for (const entry of view.seasonLeaders[key]) {
      const team = teamById.get(entry.teamId);
      drafts.push({
        key: `${entry.seasonKey}:${entry.playerId}`,
        primaryId: entry.playerId,
        displayName: entry.displayName,
        teamId: entry.teamId,
        teamAbbreviation: team?.abbreviation ?? fallbackAbbreviation(entry.teamId),
        teamName: entry.teamName,
        gamesPlayed: null,
        detail: `${entry.seasonKey}${entry.isCurrent ? ' · Current' : ''}`,
        value: entry.value,
        isUserTeam: entry.teamId === state.userTeamId,
        player: playerById.get(entry.playerId) ?? null,
      });
    }
  } else {
    const gameCategory =
      category === 'gamePoints'
        ? 'points'
        : category === 'gameRebounds'
          ? 'rebounds'
          : category === 'gameAssists'
            ? 'assists'
            : category === 'gameSteals'
              ? 'steals'
              : category === 'gameBlocks'
                ? 'blocks'
                : 'threes';
    for (const entry of view.leagueGameHighs[gameCategory]) {
      const record = entry.record;
      const team = teamById.get(record.teamId);
      drafts.push({
        key: `${entry.seasonKey}:${record.gameId}:${record.playerId}:${gameCategory}`,
        primaryId: record.playerId,
        displayName: record.displayName,
        teamId: record.teamId,
        teamAbbreviation: team?.abbreviation ?? fallbackAbbreviation(record.teamId),
        teamName: team?.displayName ?? record.teamId,
        gamesPlayed: null,
        detail: `${entry.seasonKey} · ${record.phase === 'playoff' ? 'Playoffs' : 'Regular season'} · vs ${record.opponentAbbreviation}`,
        value: entry.value,
        isUserTeam: record.teamId === state.userTeamId,
        player: playerById.get(record.playerId) ?? null,
      });
    }
  }

  const entries = finalizeEntries(drafts, meta, 'per-game', 'records');
  const hasArchive = view.archivedSeasons > 0;
  return {
    scope: 'records',
    category,
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note: `${String(entries.length)} all-time marks · ${hasArchive ? `${String(view.archivedSeasons)} archived season${view.archivedSeasons === 1 ? '' : 's'}` : 'current season only'}`,
    emptyMessage:
      entries.length === 0
        ? 'No record book entries yet. Sim games and finish seasons to build the all-time record book.'
        : null,
    totalCount: entries.length,
  };
}
