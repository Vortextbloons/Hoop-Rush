import type {
  HotSeatGameSummary,
  HotSeatPlayerGameRecordCategory,
  HotSeatSeasonGameRecord,
  HotSeatSeasonPlayerGameRecord,
  HotSeatSeasonRecordBook,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import { buildHotSeatSeasonRecordBook, hotSeatRegularStatsRows } from '@hoop-rush/engine';

export type RecordBookGameKey =
  | 'biggestComeback'
  | 'largestBlowout'
  | 'mostPoints'
  | 'fewestPointsAllowed'
  | 'highestScoringGame';

export type RecordBookStreakKey = 'longestWinStreak' | 'longestLossStreak';

export type RecordBookSeasonLeaderCategory = 'points' | 'rebounds' | 'assists';

export interface RecordBookGameEntry {
  readonly value: number;
  readonly seasonKey: string;
  readonly game: HotSeatSeasonGameRecord;
}

export interface RecordBookStreakEntry {
  readonly value: number;
  readonly seasonKey: string;
}

export interface RecordBookPlayerGameEntry {
  readonly value: number;
  readonly seasonKey: string;
  readonly record: HotSeatSeasonPlayerGameRecord;
}

export interface RecordBookSeasonLeaderEntry {
  readonly category: RecordBookSeasonLeaderCategory;
  readonly seasonKey: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly value: number;
  readonly displayValue: string;
  readonly isCurrent: boolean;
}

export interface HotSeatRecordBookView {
  readonly franchiseGames: Readonly<Record<RecordBookGameKey, RecordBookGameEntry | null>>;
  readonly franchiseStreaks: Readonly<Record<RecordBookStreakKey, RecordBookStreakEntry | null>>;
  readonly franchisePlayerGameHighs: Readonly<
    Record<HotSeatPlayerGameRecordCategory, RecordBookPlayerGameEntry | null>
  >;
  readonly leagueGameHighs: Readonly<
    Record<HotSeatPlayerGameRecordCategory, readonly RecordBookPlayerGameEntry[]>
  >;
  readonly seasonLeaders: Readonly<
    Record<RecordBookSeasonLeaderCategory, readonly RecordBookSeasonLeaderEntry[]>
  >;
  readonly archivedSeasons: number;
  readonly hasCurrentSeason: boolean;
  readonly hasHistoricalRecords: boolean;
}

const GAME_CATEGORIES: readonly HotSeatPlayerGameRecordCategory[] = [
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'threes',
];
const SEASON_LEADER_CATEGORIES: readonly RecordBookSeasonLeaderCategory[] = [
  'points',
  'rebounds',
  'assists',
];
const LEADERBOARD_LIMIT = 10;

function emptyFranchiseGames(): Record<RecordBookGameKey, RecordBookGameEntry | null> {
  return {
    biggestComeback: null,
    largestBlowout: null,
    mostPoints: null,
    fewestPointsAllowed: null,
    highestScoringGame: null,
  };
}

function emptyPlayerHighs(): Record<
  HotSeatPlayerGameRecordCategory,
  RecordBookPlayerGameEntry | null
> {
  return {
    points: null,
    rebounds: null,
    assists: null,
    steals: null,
    blocks: null,
    threes: null,
  };
}

function emptyLeagueGameHighs(): Record<
  HotSeatPlayerGameRecordCategory,
  RecordBookPlayerGameEntry[]
> {
  return { points: [], rebounds: [], assists: [], steals: [], blocks: [], threes: [] };
}

function emptySeasonLeaders(): Record<
  RecordBookSeasonLeaderCategory,
  RecordBookSeasonLeaderEntry[]
> {
  return { points: [], rebounds: [], assists: [] };
}

function gameEntry(
  seasonKey: string,
  record: HotSeatSeasonGameRecord | null,
): RecordBookGameEntry | null {
  return record === null ? null : { value: record.value, seasonKey, game: record };
}

function applySeasonRecordBook(
  target: {
    games: Record<RecordBookGameKey, RecordBookGameEntry | null>;
    streaks: Record<RecordBookStreakKey, RecordBookStreakEntry | null>;
    playerHighs: Record<HotSeatPlayerGameRecordCategory, RecordBookPlayerGameEntry | null>;
  },
  seasonKey: string,
  book: HotSeatSeasonRecordBook,
): void {
  const mergeMax = (key: RecordBookGameKey, record: HotSeatSeasonGameRecord | null): void => {
    const candidate = gameEntry(seasonKey, record);
    if (candidate === null) return;
    const current = target.games[key];
    if (current === null || candidate.value > current.value) target.games[key] = candidate;
  };
  mergeMax('biggestComeback', book.biggestComeback);
  mergeMax('largestBlowout', book.largestBlowout);
  mergeMax('mostPoints', book.mostPoints);
  mergeMax('highestScoringGame', book.highestScoringGame);
  const allowed = gameEntry(seasonKey, book.fewestPointsAllowed);
  if (allowed !== null) {
    const current = target.games.fewestPointsAllowed;
    if (current === null || allowed.value < current.value) {
      target.games.fewestPointsAllowed = allowed;
    }
  }

  for (const key of ['longestWinStreak', 'longestLossStreak'] as const) {
    const record = book[key];
    if (record === null) continue;
    const current = target.streaks[key];
    if (current === null || record.value > current.value) {
      target.streaks[key] = { value: record.value, seasonKey };
    }
  }

  for (const record of book.playerGameHighs) {
    const candidate: RecordBookPlayerGameEntry = {
      value: record.value,
      seasonKey,
      record,
    };
    const current = target.playerHighs[record.category];
    if (current === null || candidate.value > current.value) {
      target.playerHighs[record.category] = candidate;
    }
  }
}

function playerGameEntryOf(
  seasonKey: string,
  record: HotSeatSeasonPlayerGameRecord,
): RecordBookPlayerGameEntry {
  return { value: record.value, seasonKey, record };
}

function liveLeagueGameEntries(
  state: HotSeatState,
  seasonKey: string,
): Record<HotSeatPlayerGameRecordCategory, RecordBookPlayerGameEntry[]> {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team]));
  const games = [...state.season.games]
    .filter(
      (game) =>
        (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId) &&
        game.boxScore !== undefined,
    )
    .sort(
      (left, right) =>
        left.dayOffset - right.dayOffset ||
        left.slot - right.slot ||
        left.gameId.localeCompare(right.gameId),
    );
  const result = emptyLeagueGameHighs();
  for (const game of games) {
    for (const line of game.boxScore ?? []) {
      const isUserHome = game.homeTeamId === state.userTeamId;
      const lineIsHome = line.teamId === game.homeTeamId;
      const opponentTeamId = lineIsHome ? game.awayTeamId : game.homeTeamId;
      const opponentAbbreviation =
        teamById.get(opponentTeamId)?.abbreviation ?? opponentTeamId.slice(0, 3).toUpperCase();
      const values: Readonly<Record<HotSeatPlayerGameRecordCategory, number>> = {
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        steals: line.steals,
        blocks: line.blocks,
        threes: line.tpm,
      };
      void isUserHome;
      for (const category of GAME_CATEGORIES) {
        result[category].push(
          playerGameEntryOf(seasonKey, {
            category,
            value: values[category],
            gameId: game.gameId,
            playerId: line.playerId,
            displayName: line.displayName,
            teamId: line.teamId,
            opponentTeamId,
            opponentAbbreviation,
            phase: game.phase,
            dayOffset: game.dayOffset,
            slot: game.slot,
          }),
        );
      }
    }
  }
  return result;
}

function compareLeaderboardEntries(
  left: RecordBookPlayerGameEntry,
  right: RecordBookPlayerGameEntry,
): number {
  return (
    right.value - left.value ||
    right.seasonKey.localeCompare(left.seasonKey) ||
    right.record.gameId.localeCompare(left.record.gameId) ||
    left.record.playerId.localeCompare(right.record.playerId)
  );
}

function currentSeasonLeaders(
  state: HotSeatState,
): Record<RecordBookSeasonLeaderCategory, RecordBookSeasonLeaderEntry[]> {
  const result = emptySeasonLeaders();
  const teamsById = new Map(state.teams.map((team) => [team.teamId, team]));
  const playersById = new Map(state.players.map((player) => [player.playerId, player]));
  for (const row of hotSeatRegularStatsRows(state)) {
    if (row.gamesPlayed <= 0) continue;
    const teamName = teamsById.get(row.teamId)?.displayName ?? row.teamId;
    const displayName = playersById.get(row.playerId)?.displayName ?? row.playerId;
    const values: Readonly<Record<RecordBookSeasonLeaderCategory, number>> = {
      points: row.points / row.gamesPlayed,
      rebounds: row.rebounds / row.gamesPlayed,
      assists: row.assists / row.gamesPlayed,
    };
    for (const category of SEASON_LEADER_CATEGORIES) {
      const value = values[category];
      result[category].push({
        category,
        seasonKey: state.seasonKey,
        playerId: row.playerId,
        displayName,
        teamId: row.teamId,
        teamName,
        value,
        displayValue: value.toFixed(1),
        isCurrent: true,
      });
    }
  }
  return result;
}

function compareSeasonLeaders(
  left: RecordBookSeasonLeaderEntry,
  right: RecordBookSeasonLeaderEntry,
): number {
  return (
    right.value - left.value ||
    right.seasonKey.localeCompare(left.seasonKey) ||
    left.playerId.localeCompare(right.playerId)
  );
}

export function buildHotSeatRecordBookView(state: HotSeatState): HotSeatRecordBookView {
  const games = emptyFranchiseGames();
  const streaks: Record<RecordBookStreakKey, RecordBookStreakEntry | null> = {
    longestWinStreak: null,
    longestLossStreak: null,
  };
  const playerHighs = emptyPlayerHighs();
  const leagueHighs = emptyLeagueGameHighs();
  const seasonLeaders = emptySeasonLeaders();
  const currentArchived = state.history.some((archive) => archive.seasonKey === state.seasonKey);
  let hasHistoricalRecords = false;

  const addLeagueEntry = (
    category: HotSeatPlayerGameRecordCategory,
    entry: RecordBookPlayerGameEntry,
  ): void => {
    leagueHighs[category].push(entry);
  };

  for (const archive of state.history) {
    const records = archive.records;
    if (records === undefined) continue;
    hasHistoricalRecords = true;
    applySeasonRecordBook({ games, streaks, playerHighs }, archive.seasonKey, records);
    for (const record of records.leaguePlayerGameHighs ?? records.playerGameHighs) {
      addLeagueEntry(record.category, playerGameEntryOf(archive.seasonKey, record));
    }
  }

  const hasCurrentSeason = !currentArchived && state.season.games.length > 0;
  if (hasCurrentSeason) {
    const liveBook = buildHotSeatSeasonRecordBook(state);
    applySeasonRecordBook({ games, streaks, playerHighs }, state.seasonKey, liveBook);
    const liveLeague = liveLeagueGameEntries(state, state.seasonKey);
    for (const category of GAME_CATEGORIES) {
      for (const entry of liveLeague[category]) addLeagueEntry(category, entry);
    }
  }

  for (const archive of state.history) {
    for (const leader of archive.leaders) {
      if (
        leader.category !== 'points' &&
        leader.category !== 'rebounds' &&
        leader.category !== 'assists'
      ) {
        continue;
      }
      seasonLeaders[leader.category].push({
        category: leader.category,
        seasonKey: archive.seasonKey,
        playerId: leader.playerId,
        displayName: leader.displayName,
        teamId: leader.teamId,
        teamName: leader.teamName,
        value: leader.value,
        displayValue: leader.displayValue,
        isCurrent: false,
      });
    }
  }
  if (!currentArchived) {
    const current = currentSeasonLeaders(state);
    for (const category of SEASON_LEADER_CATEGORIES) {
      seasonLeaders[category].push(...current[category]);
    }
  }

  for (const category of GAME_CATEGORIES) {
    leagueHighs[category].sort(compareLeaderboardEntries);
    leagueHighs[category] = leagueHighs[category].slice(0, LEADERBOARD_LIMIT);
  }
  for (const category of SEASON_LEADER_CATEGORIES) {
    seasonLeaders[category].sort(compareSeasonLeaders);
    seasonLeaders[category] = seasonLeaders[category].slice(0, LEADERBOARD_LIMIT);
  }

  return {
    franchiseGames: games,
    franchiseStreaks: streaks,
    franchisePlayerGameHighs: playerHighs,
    leagueGameHighs: leagueHighs,
    seasonLeaders,
    archivedSeasons: state.history.length,
    hasCurrentSeason,
    hasHistoricalRecords,
  };
}

export function recentGameLabel(game: HotSeatSeasonGameRecord, seasonKey: string): string {
  const venue = game.isHome ? 'vs' : '@';
  const result = game.userPoints > game.opponentPoints ? 'W' : 'L';
  const overtime =
    game.overtimePeriods <= 0
      ? ''
      : game.overtimePeriods === 1
        ? ' · OT'
        : ` · ${String(game.overtimePeriods)}OT`;
  const phase =
    game.phase === 'playoff' ? ` · Playoffs${game.slot > 0 ? ` G${String(game.slot)}` : ''}` : '';
  return `${seasonKey} · ${venue} ${game.opponentAbbreviation} · ${result} ${String(game.userPoints)}–${String(game.opponentPoints)}${overtime}${phase}`;
}

export function gameSummaryOpponent(
  game: HotSeatGameSummary,
  userTeamId: string,
  teamName: (teamId: string) => string,
): string {
  const opponentId = game.homeTeamId === userTeamId ? game.awayTeamId : game.homeTeamId;
  return teamName(opponentId);
}
