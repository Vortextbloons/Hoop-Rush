import type { UniverseState } from '@hoop-rush/data-contracts';
import { universeRegularStatsRows } from '@hoop-rush/engine';
import { buildUniverseClassBoards } from './universe-classes.ts';
import { leagueImpactOf } from './universe-league-impact.ts';
import {
  LEADER_BOARD_LIMIT,
  QUALIFYING_GAMES_SHARE,
  attemptsLabel,
  classFilterForScope,
  fallbackAbbreviation,
  finalizeEntries,
  meetsAttemptMinimum,
  minimumAttemptsFor,
  playerMetricTotal,
  sortLeaderDrafts,
  teamMaps,
  type LeaderDraft,
} from './universe-leaders-core.ts';
import type {
  LeaderBoardView,
  LeaderCategory,
  LeaderCategoryMeta,
  LeaderScope,
  LeaderValueMode,
} from './universe-leaders-meta.ts';

function buildPlayerImpactLeaderBoard(
  state: UniverseState,
  meta: LeaderCategoryMeta,
  scope: LeaderScope,
): LeaderBoardView {
  const impact = leagueImpactOf(state);
  const note = `${String(impact.gamesRecorded)} of ${String(impact.regularGames)} games with lineup facts`;
  if (impact.rows.length === 0) {
    return {
      scope,
      category: 'impact',
      mode: 'per-game',
      entries: [],
      userBest: null,
      note,
      emptyMessage:
        'Impact needs lineup facts from simulated games. Sim a regular-season game to start collecting them.',
      totalCount: 0,
    };
  }

  const { playerById, teamById } = teamMaps(state);
  const classFilter = classFilterForScope(state, scope);
  const eligibleRows = impact.rows.filter((row) => {
    const player = playerById.get(row.player.playerId);
    return player !== undefined && (classFilter === null || classFilter(player));
  });
  const sampled = eligibleRows.filter((row) => row.sampleMet);
  const pool = eligibleRows;
  const drafts: LeaderDraft[] = [];
  for (const row of pool) {
    const player = playerById.get(row.player.playerId);
    if (player === undefined) continue;
    const team = teamById.get(player.teamId);
    const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(player.teamId);
    drafts.push({
      key: row.player.playerId,
      primaryId: row.player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? player.teamId,
      gamesPlayed: row.games,
      detail: `${teamAbbreviation} · ${String(row.games)} GP${row.sampleMet ? '' : ' · provisional'}`,
      value: row.index,
      isUserTeam: player.teamId === state.userTeamId,
      player,
    });
  }
  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, 'per-game', scope);
  const sampleLabel =
    sampled.length === 0
      ? 'provisional sample'
      : sampled.length === pool.length
        ? 'qualified sample'
        : 'mixed sample';
  const qualifierNote = entries.length === 0 ? note : `${note} · ${sampleLabel}`;
  return {
    scope,
    category: 'impact',
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note: qualifierNote,
    emptyMessage: entries.length === 0 ? 'No player impact rows available yet.' : null,
    totalCount: entries.length,
  };
}

function buildClassLeaderBoard(
  state: UniverseState,
  scope: 'rookies' | 'sophomores',
  meta: LeaderCategoryMeta,
): LeaderBoardView {
  const boards = buildUniverseClassBoards(state);
  const isRookieScope = scope === 'rookies';
  const sourceRows = isRookieScope ? boards.rookies : boards.sophomores;
  const pool = isRookieScope
    ? sourceRows
    : boards.sophomoreBaselineAvailable
      ? sourceRows.filter((entry) => entry.leap !== null)
      : sourceRows;
  const category: LeaderCategory = isRookieScope ? 'ladder' : 'leap';
  if (pool.length === 0) {
    return {
      scope,
      category,
      mode: 'per-game',
      entries: [],
      userBest: null,
      note: isRookieScope ? 'Rookie ladder' : 'Sophomore leap',
      emptyMessage: isRookieScope
        ? 'No rookie stats yet. Rookies appear once they log regular-season minutes.'
        : boards.sophomoreBaselineAvailable
          ? 'No sophomores with both a prior-season baseline and current-season minutes yet.'
          : 'No sophomore stats yet. Sophomore Leap needs players from the previous draft class.',
      totalCount: 0,
    };
  }

  const { playerById, teamById } = teamMaps(state);
  const priorSeasonKey = `${String(state.seasonYear - 1)}-${String(state.seasonYear % 100).padStart(2, '0')}`;
  const drafts: LeaderDraft[] = [];
  for (const entry of pool) {
    const player = playerById.get(entry.playerId) ?? null;
    const team = teamById.get(entry.teamId);
    const teamAbbreviation = team?.abbreviation ?? entry.teamAbbreviation;
    const value = isRookieScope
      ? entry.ladderScore
      : boards.sophomoreBaselineAvailable
        ? (entry.leap ?? 0)
        : entry.efficiencyPerGame;
    const displayValueOverride = isRookieScope
      ? entry.ladderScore.toFixed(1)
      : boards.sophomoreBaselineAvailable
        ? `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`
        : entry.efficiencyPerGame.toFixed(1);
    const detail = isRookieScope
      ? `${teamAbbreviation} · ${String(entry.gamesPlayed)} GP · ${String(entry.age)} yrs`
      : boards.sophomoreBaselineAvailable
        ? `${teamAbbreviation} · ${String(entry.gamesPlayed)} GP · ${entry.priorEfficiencyPerGame?.toFixed(1) ?? '—'} → ${entry.efficiencyPerGame.toFixed(1)} EFF`
        : `${teamAbbreviation} · ${String(entry.gamesPlayed)} GP · ${entry.efficiencyPerGame.toFixed(1)} EFF/G`;
    drafts.push({
      key: entry.playerId,
      primaryId: entry.playerId,
      displayName: entry.displayName,
      teamId: entry.teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? entry.teamName,
      gamesPlayed: entry.gamesPlayed,
      detail,
      value,
      displayValueOverride,
      isUserTeam: entry.teamId === state.userTeamId,
      player,
    });
  }
  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, 'per-game', scope);
  const note = isRookieScope
    ? `${String(entries.length)} rookies · EFF/G with scoring, playmaking, defense, and minute bonuses`
    : boards.sophomoreBaselineAvailable
      ? `${String(entries.length)} sophomores · EFF/G change vs. ${priorSeasonKey}`
      : `${String(entries.length)} sophomores · no prior-season baseline · ranked by EFF/G`;
  return {
    scope,
    category,
    mode: 'per-game',
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: null,
    totalCount: entries.length,
  };
}

export function buildPlayerLeaderBoard(
  state: UniverseState,
  scope: LeaderScope,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
  mode: LeaderValueMode,
): LeaderBoardView {
  if (category === 'ladder') return buildClassLeaderBoard(state, 'rookies', meta);
  if (category === 'leap') return buildClassLeaderBoard(state, 'sophomores', meta);
  if (category === 'impact') return buildPlayerImpactLeaderBoard(state, meta, scope);
  const { playerById, teamById } = teamMaps(state);
  const classFilter = classFilterForScope(state, scope);
  const statsRows = universeRegularStatsRows(state).filter((row) => {
    if (row.gamesPlayed <= 0) return false;
    if (classFilter === null) return true;
    const player = playerById.get(row.playerId);
    return player !== undefined && classFilter(player);
  });
  if (statsRows.length === 0) {
    return {
      scope,
      category,
      mode,
      entries: [],
      userBest: null,
      note: 'No games recorded',
      emptyMessage:
        scope === 'rookies'
          ? 'No rookie stats yet. Rookies appear once they log regular-season minutes.'
          : scope === 'sophomores'
            ? 'No sophomore stats yet. Sophomores need a prior draft class in this run.'
            : 'Sim regular-season games to populate player league leaders.',
      totalCount: 0,
    };
  }

  const maxGames = Math.max(...statsRows.map((row) => row.gamesPlayed));
  const minGames = Math.max(1, Math.floor(maxGames * QUALIFYING_GAMES_SHARE));
  const minAttempts = minimumAttemptsFor(category, maxGames);
  const attemptLabel = attemptsLabel(category);
  const qualified = statsRows.filter(
    (row) => row.gamesPlayed >= minGames && meetsAttemptMinimum(row, category, minAttempts),
  );
  const subject = scope === 'rookies' ? 'rookie' : scope === 'sophomores' ? 'sophomore' : 'player';
  const noteParts = [
    `${String(qualified.length)} qualified ${subject}${qualified.length === 1 ? '' : 's'}`,
    `min ${String(minGames)} GP`,
  ];
  if (minAttempts !== null && attemptLabel !== null) {
    noteParts.push(`min ${String(minAttempts)} ${attemptLabel}`);
  }
  const note = noteParts.join(' · ');

  if (qualified.length === 0) {
    const gamesPlayedLabel = `${String(minGames)} ${minGames === 1 ? 'game' : 'games'} played`;
    const qualifier =
      minAttempts !== null && attemptLabel !== null
        ? `${gamesPlayedLabel} and ${String(minAttempts)} ${attemptLabel}`
        : gamesPlayedLabel;
    return {
      scope,
      category,
      mode,
      entries: [],
      userBest: null,
      note,
      emptyMessage: `No qualified ${meta.label} leaders yet. ${subject[0]?.toUpperCase() ?? ''}${subject.slice(1)}s need ${qualifier}.`,
      totalCount: 0,
    };
  }

  const drafts: LeaderDraft[] = [];
  for (const row of qualified) {
    const total = playerMetricTotal(row, category);
    if (total === null) continue;
    const value = meta.percentage || mode === 'totals' ? total : total / row.gamesPlayed;
    const player = playerById.get(row.playerId) ?? null;
    const team = teamById.get(row.teamId);
    const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(row.teamId);
    drafts.push({
      key: row.playerId,
      primaryId: row.playerId,
      displayName: player?.displayName ?? row.playerId,
      teamId: row.teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? row.teamId,
      gamesPlayed: row.gamesPlayed,
      detail: `${teamAbbreviation} · ${String(row.gamesPlayed)} GP`,
      value,
      isUserTeam: row.teamId === state.userTeamId,
      player,
    });
  }

  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, mode, scope);
  return {
    scope,
    category,
    mode,
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: entries.length === 0 ? `No qualified ${meta.label} leaders yet.` : null,
    totalCount: entries.length,
  };
}
