import type {
  FranchiseId,
  UniverseGameBoxScoreLine,
  UniverseGameSummary,
  UniversePlayerGameRecordCategory,
  UniverseSeasonGameRecord,
  UniverseSeasonPlayerGameRecord,
  UniverseSeasonRecordBook,
  UniverseState,
} from '@hoop-rush/data-contracts';

const PLAYER_GAME_RECORD_CATEGORIES: readonly UniversePlayerGameRecordCategory[] = [
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'threes',
];

interface UserGameFacts {
  readonly game: UniverseGameSummary;
  readonly isHome: boolean;
  readonly userPoints: number;
  readonly opponentPoints: number;
  readonly won: boolean;
  readonly opponentTeamId: FranchiseId;
  readonly opponentAbbreviation: string;
}

function userGamesOf(state: UniverseState): UserGameFacts[] {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team]));
  return state.season.games
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .sort(
      (left, right) =>
        left.dayOffset - right.dayOffset ||
        left.slot - right.slot ||
        left.gameId.localeCompare(right.gameId),
    )
    .map((game) => {
      const isHome = game.homeTeamId === state.userTeamId;
      const userPoints = isHome ? game.homePoints : game.awayPoints;
      const opponentPoints = isHome ? game.awayPoints : game.homePoints;
      const opponentTeamId = isHome ? game.awayTeamId : game.homeTeamId;
      const opponent = teamById.get(opponentTeamId);
      return {
        game,
        isHome,
        userPoints,
        opponentPoints,
        won: userPoints > opponentPoints,
        opponentTeamId,
        opponentAbbreviation: opponent?.abbreviation ?? opponentTeamId.slice(0, 3).toUpperCase(),
      };
    });
}

function gameRecord(facts: UserGameFacts, value: number): UniverseSeasonGameRecord {
  return {
    value,
    gameId: facts.game.gameId,
    opponentTeamId: facts.opponentTeamId,
    opponentAbbreviation: facts.opponentAbbreviation,
    userPoints: facts.userPoints,
    opponentPoints: facts.opponentPoints,
    isHome: facts.isHome,
    overtimePeriods: facts.game.overtimePeriods,
    phase: facts.game.phase,
    dayOffset: facts.game.dayOffset,
    slot: facts.game.slot,
  };
}

function lineValue(
  line: UniverseGameBoxScoreLine,
  category: UniversePlayerGameRecordCategory,
): number {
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
  }
}

function playerGameRecord(
  facts: UserGameFacts,
  line: UniverseGameBoxScoreLine,
  category: UniversePlayerGameRecordCategory,
): UniverseSeasonPlayerGameRecord {
  return {
    category,
    value: lineValue(line, category),
    gameId: facts.game.gameId,
    playerId: line.playerId,
    displayName: line.displayName,
    teamId: line.teamId,
    opponentTeamId: facts.opponentTeamId,
    opponentAbbreviation: facts.opponentAbbreviation,
    phase: facts.game.phase,
    dayOffset: facts.game.dayOffset,
    slot: facts.game.slot,
  };
}

export function buildUniverseSeasonRecordBook(state: UniverseState): UniverseSeasonRecordBook {
  const games = userGamesOf(state);
  let biggestComeback: UniverseSeasonGameRecord | null = null;
  let largestBlowout: UniverseSeasonGameRecord | null = null;
  let mostPoints: UniverseSeasonGameRecord | null = null;
  let fewestPointsAllowed: UniverseSeasonGameRecord | null = null;
  let highestScoringGame: UniverseSeasonGameRecord | null = null;
  let longestWinStreak: UniverseSeasonRecordBook['longestWinStreak'] = null;
  let longestLossStreak: UniverseSeasonRecordBook['longestLossStreak'] = null;

  let currentKind: 'win' | 'loss' | null = null;
  let currentStreak = 0;
  let bestWinStreak = 0;
  let bestLossStreak = 0;

  const bestPlayerByCategory = new Map<
    UniversePlayerGameRecordCategory,
    UniverseSeasonPlayerGameRecord
  >();
  const bestLeaguePlayerByCategory = new Map<
    UniversePlayerGameRecordCategory,
    UniverseSeasonPlayerGameRecord
  >();

  for (const facts of games) {
    const deficit = facts.game.largestDeficit;
    if (facts.won && deficit !== undefined) {
      const comeback = facts.isHome ? deficit.home : deficit.away;
      if (comeback > 0 && (biggestComeback === null || comeback > biggestComeback.value)) {
        biggestComeback = gameRecord(facts, comeback);
      }
    }
    const margin = facts.userPoints - facts.opponentPoints;
    if (facts.won && margin > 0 && (largestBlowout === null || margin > largestBlowout.value)) {
      largestBlowout = gameRecord(facts, margin);
    }
    if (mostPoints === null || facts.userPoints > mostPoints.value) {
      mostPoints = gameRecord(facts, facts.userPoints);
    }
    if (fewestPointsAllowed === null || facts.opponentPoints < fewestPointsAllowed.value) {
      fewestPointsAllowed = gameRecord(facts, facts.opponentPoints);
    }
    const totalPoints = facts.userPoints + facts.opponentPoints;
    if (highestScoringGame === null || totalPoints > highestScoringGame.value) {
      highestScoringGame = gameRecord(facts, totalPoints);
    }

    const kind = facts.won ? 'win' : 'loss';
    if (currentKind === kind) currentStreak += 1;
    else {
      currentKind = kind;
      currentStreak = 1;
    }
    if (kind === 'win' && currentStreak > bestWinStreak) bestWinStreak = currentStreak;
    if (kind === 'loss' && currentStreak > bestLossStreak) bestLossStreak = currentStreak;

    for (const line of facts.game.boxScore ?? []) {
      for (const category of PLAYER_GAME_RECORD_CATEGORIES) {
        const value = lineValue(line, category);
        const leagueExisting = bestLeaguePlayerByCategory.get(category);
        if (leagueExisting === undefined || value > leagueExisting.value) {
          bestLeaguePlayerByCategory.set(category, playerGameRecord(facts, line, category));
        }
        if (line.teamId !== state.userTeamId) continue;
        const existing = bestPlayerByCategory.get(category);
        if (existing === undefined || value > existing.value) {
          bestPlayerByCategory.set(category, playerGameRecord(facts, line, category));
        }
      }
    }
  }

  if (bestWinStreak > 0) longestWinStreak = { value: bestWinStreak };
  if (bestLossStreak > 0) longestLossStreak = { value: bestLossStreak };

  const playerGameHighs = PLAYER_GAME_RECORD_CATEGORIES.flatMap((category) => {
    const record = bestPlayerByCategory.get(category);
    return record === undefined ? [] : [record];
  });
  const leaguePlayerGameHighs = PLAYER_GAME_RECORD_CATEGORIES.flatMap((category) => {
    const record = bestLeaguePlayerByCategory.get(category);
    return record === undefined ? [] : [record];
  });

  return {
    biggestComeback,
    largestBlowout,
    mostPoints,
    fewestPointsAllowed,
    highestScoringGame,
    longestWinStreak,
    longestLossStreak,
    playerGameHighs,
    leaguePlayerGameHighs,
  };
}
