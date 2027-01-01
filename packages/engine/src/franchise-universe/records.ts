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
    .sort((left, right) => left.dayOffset - right.dayOffset || left.slot - right.slot || left.gameId.localeCompare(right.gameId))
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

function lineValue(line: UniverseGameBoxScoreLine, category: UniversePlayerGameRecordCategory): number {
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
  teamById: ReadonlyMap<string, { readonly abbreviation: string }>,
): UniverseSeasonPlayerGameRecord {
  // Opponent is computed from the featured player's team, not the user's:
  // an opponent who torches the user franchise lost to the user team, never
  // to themselves.
  const lineIsHome = facts.game.homeTeamId === line.teamId;
  const opponentTeamId = lineIsHome ? facts.game.awayTeamId : facts.game.homeTeamId;
  return {
    category,
    value: lineValue(line, category),
    gameId: facts.game.gameId,
    playerId: line.playerId,
    displayName: line.displayName,
    teamId: line.teamId,
    opponentTeamId,
    opponentAbbreviation: teamById.get(opponentTeamId)?.abbreviation ?? opponentTeamId.slice(0, 3).toUpperCase(),
    phase: facts.game.phase,
    dayOffset: facts.game.dayOffset,
    slot: facts.game.slot,
  };
}

/**
 * Merge league game-high entries keeping the top ten per category and
 * phase, deduped by game + player + category. Used for the live capture,
 * the archived season book, and the permanent all-time highs that survive
 * archive eviction — so a legitimate second-place mark never disappears
 * merely because the best mark happened in the same season.
 */
export function mergeUniverseLeagueGameHighs(
  existing: readonly UniverseSeasonPlayerGameRecord[],
  incoming: readonly UniverseSeasonPlayerGameRecord[],
): UniverseSeasonPlayerGameRecord[] {
  const byKey = new Map<string, UniverseSeasonPlayerGameRecord>();
  for (const record of [...existing, ...incoming]) {
    const key = `${record.category}|${record.phase}|${record.gameId}|${record.playerId}`;
    const current = byKey.get(key);
    if (current === undefined || record.value > current.value) byKey.set(key, record);
  }
  const merged = [...byKey.values()];
  const result: UniverseSeasonPlayerGameRecord[] = [];
  for (const category of PLAYER_GAME_RECORD_CATEGORIES) {
    for (const phase of ['regular', 'playoff'] as const) {
      result.push(
        ...merged
          .filter((record) => record.category === category && record.phase === phase)
          .sort((a, b) => b.value - a.value || a.gameId.localeCompare(b.gameId) || a.playerId.localeCompare(b.playerId))
          .slice(0, 10),
      );
    }
  }
  return result.slice(0, 120);
}

export function buildUniverseSeasonRecordBook(state: UniverseState): UniverseSeasonRecordBook {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team]));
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

  const bestPlayerByCategory = new Map<UniversePlayerGameRecordCategory, UniverseSeasonPlayerGameRecord>();
  const bestLeaguePlayerByCategory = new Map<UniversePlayerGameRecordCategory, UniverseSeasonPlayerGameRecord>();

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
          bestLeaguePlayerByCategory.set(category, playerGameRecord(facts, line, category, teamById));
        }
        if (line.teamId !== state.userTeamId) continue;
        const existing = bestPlayerByCategory.get(category);
        if (existing === undefined || value > existing.value) {
          bestPlayerByCategory.set(category, playerGameRecord(facts, line, category, teamById));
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
  // League-wide highs prefer the entries captured as every game result was
  // processed (CPU-vs-CPU games included), preserving the top ten per
  // category and phase. Pre-capture saves fall back to the user-game
  // derivation above (best mark per category only).
  const capturedLeagueHighs = state.leagueGameHighs ?? [];
  const leaguePlayerGameHighs =
    capturedLeagueHighs.length > 0
      ? mergeUniverseLeagueGameHighs([], capturedLeagueHighs)
      : PLAYER_GAME_RECORD_CATEGORIES.flatMap((category) => {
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
