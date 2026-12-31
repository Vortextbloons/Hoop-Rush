import type {
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { universeRegularStatsRows } from '@hoop-rush/engine';

export interface ClassBoardEntry {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly teamName: string;
  readonly age: number;
  readonly isRookie: boolean;
  readonly gamesPlayed: number;
  readonly minutesPerGame: number;
  readonly pointsPerGame: number;
  readonly reboundsPerGame: number;
  readonly assistsPerGame: number;
  readonly stealsPerGame: number;
  readonly blocksPerGame: number;
  readonly efficiencyPerGame: number;
  readonly ladderScore: number;
  readonly priorEfficiencyPerGame: number | null;
  readonly leap: number | null;
}

export interface UniverseClassBoards {
  readonly rookies: readonly ClassBoardEntry[];
  readonly sophomores: readonly ClassBoardEntry[];
  readonly sophomoreBaselineAvailable: boolean;
}

export function isRookiePlayer(player: UniversePlayer): boolean {
  return player.isRookie;
}

export function isSophomorePlayer(player: UniversePlayer, seasonYear: number): boolean {
  return !player.isRookie && player.draftYear === seasonYear - 1;
}

function efficiencyPerGameOf(row: UniversePlayerSeasonStats): number {
  if (row.gamesPlayed <= 0) return 0;
  const total =
    row.points +
    row.rebounds +
    row.assists +
    row.steals +
    row.blocks -
    (row.fga - row.fgm) -
    (row.fta - row.ftm) -
    row.turnovers;
  return total / row.gamesPlayed;
}

export function buildUniverseClassBoards(state: UniverseState): UniverseClassBoards {
  const statsByPlayer = new Map(
    universeRegularStatsRows(state).map((row) => [row.playerId, row] as const),
  );
  const priorByPlayer = new Map(
    (state.season.priorRegularStats ?? []).map((row) => [row.playerId, row] as const),
  );
  const teamById = new Map(state.teams.map((team) => [team.teamId, team] as const));

  const buildEntry = (player: UniversePlayer): ClassBoardEntry | null => {
    const row = statsByPlayer.get(player.playerId);
    if (row === undefined || row.gamesPlayed <= 0) return null;
    const games = row.gamesPlayed;
    const minutesPerGame = row.seconds / 60 / games;
    const pointsPerGame = row.points / games;
    const reboundsPerGame = row.rebounds / games;
    const assistsPerGame = row.assists / games;
    const stealsPerGame = row.steals / games;
    const blocksPerGame = row.blocks / games;
    const efficiencyPerGame = efficiencyPerGameOf(row);
    const ladderScore =
      efficiencyPerGame +
      pointsPerGame * 0.25 +
      reboundsPerGame * 0.15 +
      assistsPerGame * 0.2 +
      stealsPerGame * 0.4 +
      blocksPerGame * 0.4 +
      minutesPerGame * 0.04;
    const priorRow = priorByPlayer.get(player.playerId);
    const priorEfficiencyPerGame =
      priorRow !== undefined && priorRow.gamesPlayed > 0 ? efficiencyPerGameOf(priorRow) : null;
    const team = teamById.get(player.teamId);
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      teamAbbreviation: team?.abbreviation ?? player.teamId.slice(0, 3).toUpperCase(),
      teamName: team?.displayName ?? player.teamId,
      age: player.age,
      isRookie: player.isRookie,
      gamesPlayed: games,
      minutesPerGame,
      pointsPerGame,
      reboundsPerGame,
      assistsPerGame,
      stealsPerGame,
      blocksPerGame,
      efficiencyPerGame,
      ladderScore,
      priorEfficiencyPerGame,
      leap: priorEfficiencyPerGame === null ? null : efficiencyPerGame - priorEfficiencyPerGame,
    };
  };

  const rookies = state.players
    .filter((player) => isRookiePlayer(player))
    .map(buildEntry)
    .filter((entry): entry is ClassBoardEntry => entry !== null)
    .sort(
      (left, right) =>
        right.ladderScore - left.ladderScore ||
        right.efficiencyPerGame - left.efficiencyPerGame ||
        left.playerId.localeCompare(right.playerId),
    );

  const sophomoreEntries = state.players
    .filter((player) => isSophomorePlayer(player, state.seasonYear))
    .map(buildEntry)
    .filter((entry): entry is ClassBoardEntry => entry !== null);
  const sophomoreBaselineAvailable = sophomoreEntries.some((entry) => entry.leap !== null);
  const sophomores = [...sophomoreEntries].sort((left, right) => {
    if (sophomoreBaselineAvailable) {
      const leftLeap = left.leap;
      const rightLeap = right.leap;
      if (leftLeap !== null && rightLeap !== null && rightLeap !== leftLeap) {
        return rightLeap - leftLeap;
      }
      if (leftLeap !== null && rightLeap === null) return -1;
      if (leftLeap === null && rightLeap !== null) return 1;
    }
    return (
      right.efficiencyPerGame - left.efficiencyPerGame ||
      left.playerId.localeCompare(right.playerId)
    );
  });

  return {
    rookies,
    sophomores,
    sophomoreBaselineAvailable,
  };
}
