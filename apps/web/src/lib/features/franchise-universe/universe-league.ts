import type {
  UniverseGameSummary,
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseStandingRowView,
  UniverseState,
  FranchiseUniverseTeam,
} from '@hoop-rush/data-contracts';

/**
 * Section ownership for the single League and History tabs. The shell only
 * mounts `FranchiseUniverseLeague` / `FranchiseUniverseHistory`; these unions are the contract it
 * may deep-link through the controlled `section` props.
 */
export type LeagueSection = 'standings' | 'leaders' | 'playoffs' | 'news';

export type HistorySection = 'awards' | 'legacy';

/** Open on the bracket once this season's playoffs are seeded, else standings. */
export function defaultLeagueSection(hasSeededPlayoffs: boolean): LeagueSection {
  return hasSeededPlayoffs ? 'playoffs' : 'standings';
}

/**
 * Open on Awards once a completed season exists (races locked or archived
 * honors to show); a first-season run opens on the franchise Legacy ledger.
 */
export function defaultHistorySection(
  run: Pick<UniverseState, 'history' | 'playoffs'>,
): HistorySection {
  const hasCompletedSeason =
    run.history.length > 0 ||
    (run.playoffs !== null &&
      (run.playoffs.series.length > 0 || run.playoffs.championTeamId !== null));
  return hasCompletedSeason ? 'awards' : 'legacy';
}

/**
 * Pure presentation math for the League standings board and team sheet.
 * Inputs are narrow slices of the run so every helper is testable without a
 * full save fixture. Simulation accounting stays in the engine; these
 * helpers only aggregate and format what the save already records.
 */

export interface PlayerPerGame {
  readonly gamesPlayed: number;
  readonly starts: number;
  readonly minutesPerGame: number;
  readonly pointsPerGame: number;
  readonly reboundsPerGame: number;
  readonly assistsPerGame: number;
  readonly stealsPerGame: number;
  readonly blocksPerGame: number;
  readonly turnoversPerGame: number;
  readonly fgPct: number | null;
  readonly tpPct: number | null;
  readonly ftPct: number | null;
  readonly trueShootingPct: number | null;
}

function pctOf(made: number, attempts: number): number | null {
  return attempts > 0 ? made / attempts : null;
}

/** Per-game line for one player, or null when they have not played yet. */
export function perGameOf(
  line: UniversePlayerSeasonStats | null | undefined,
): PlayerPerGame | null {
  if (line === undefined || line === null || line.gamesPlayed <= 0) return null;
  const games = line.gamesPlayed;
  return {
    gamesPlayed: games,
    starts: line.starts,
    minutesPerGame: line.seconds / 60 / games,
    pointsPerGame: line.points / games,
    reboundsPerGame: line.rebounds / games,
    assistsPerGame: line.assists / games,
    stealsPerGame: line.steals / games,
    blocksPerGame: line.blocks / games,
    turnoversPerGame: line.turnovers / games,
    fgPct: pctOf(line.fgm, line.fga),
    tpPct: pctOf(line.tpm, line.tpa),
    ftPct: pctOf(line.ftm, line.fta),
    trueShootingPct: trueShootingPctOf(line),
  };
}

/** True shooting percentage from season totals, or null with no scoring attempts. */
export function trueShootingPctOf(
  line: UniversePlayerSeasonStats | null | undefined,
): number | null {
  if (line === undefined || line === null || line.gamesPlayed <= 0) return null;
  const denominator = 2 * (line.fga + 0.44 * line.fta);
  return denominator > 0 ? line.points / denominator : null;
}

export function seasonLineOf(
  lines: readonly UniversePlayerSeasonStats[],
  playerId: string,
): UniversePlayerSeasonStats | null {
  return lines.find((line) => line.playerId === playerId) ?? null;
}

/** Roster for one team, best overall first (name breaks ties). */
export function rosterOfPlayers(
  players: readonly UniversePlayer[],
  teamId: string,
): readonly UniversePlayer[] {
  return players
    .filter((player) => player.teamId === teamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        left.displayName.localeCompare(right.displayName),
    );
}

export function payrollOfPlayers(players: readonly UniversePlayer[]): number {
  return players.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
}

/** Average overall across the top `count` players (the everyday rotation). */
export function rotationAverageOverall(
  players: readonly UniversePlayer[],
  count = 8,
): number | null {
  if (players.length === 0) return null;
  const top = [...players]
    .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)
    .slice(0, Math.max(1, count));
  return top.reduce((sum, player) => sum + player.summaryRatings.overallRating, 0) / top.length;
}

export type OverallTier = 'elite' | 'strong' | 'rotation' | 'depth';

export function overallTierOf(overall: number): {
  readonly tier: OverallTier;
  readonly label: string;
} {
  if (overall >= 90) return { tier: 'elite', label: 'Elite' };
  if (overall >= 82) return { tier: 'strong', label: 'Impact starter' };
  if (overall >= 74) return { tier: 'rotation', label: 'Rotation' };
  return { tier: 'depth', label: 'Depth' };
}

/** Games behind from wins/losses: ((leaderW - W) + (L - leaderL)) / 2. */
export function gamesBehindOf(
  leader: Pick<UniverseStandingRowView, 'wins' | 'losses'>,
  row: Pick<UniverseStandingRowView, 'wins' | 'losses'>,
): number {
  return (leader.wins - row.wins + (row.losses - leader.losses)) / 2;
}

export function formatGamesBehind(value: number): string {
  return value.toFixed(1);
}

/** NBA-style win percentage: `.512`, with `1.000` / `.000` at the extremes. */
export function formatWinPct(pct: number): string {
  if (!Number.isFinite(pct)) return '.000';
  const clamped = Math.min(1, Math.max(0, pct));
  if (clamped >= 1) return '1.000';
  return clamped.toFixed(3).replace(/^0/, '');
}

export function formatPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  return formatWinPct(pct);
}

export function formatStreak(streak: number): string {
  if (streak > 0) return `W${String(streak)}`;
  if (streak < 0) return `L${String(-streak)}`;
  return '—';
}

export function streakToneOf(streak: number): 'positive' | 'negative' | 'neutral' {
  if (streak > 0) return 'positive';
  if (streak < 0) return 'negative';
  return 'neutral';
}

export function formatSignedDiffPerGame(row: UniverseStandingRowView): string {
  if (row.gamesPlayed <= 0) return '—';
  const perGame = row.pointDifferential / row.gamesPlayed;
  const sign = perGame > 0 ? '+' : perGame < 0 ? '−' : '';
  return `${sign}${Math.abs(perGame).toFixed(1)}`;
}

export interface CutoffContext {
  readonly row: UniverseStandingRowView;
  readonly leader: UniverseStandingRowView | null;
  readonly gamesBehindLeader: number | null;
  readonly inPlayoffs: boolean;
  /** Games behind the 8th seed when out; games ahead of the 9th when in. */
  readonly cutoffGap: number | null;
  /** Abbreviation of the team on the other side of the cut line. */
  readonly cutoffTeamAbbreviation: string | null;
  readonly cutoffSeed: number;
}

export function cutoffContextOf(
  rows: readonly UniverseStandingRowView[],
  teamId: string,
  cutoffSeed = 8,
): CutoffContext | null {
  const sorted = [...rows].sort((left, right) => left.seed - right.seed);
  const row = sorted.find((entry) => entry.teamId === teamId);
  if (row === undefined) return null;
  const leader = sorted[0] ?? null;
  const cutoffRow = sorted.find((entry) => entry.seed === cutoffSeed) ?? null;
  const chaserRow = sorted.find((entry) => entry.seed === cutoffSeed + 1) ?? null;
  const inPlayoffs = row.qualified;
  let cutoffGap: number | null = null;
  if (inPlayoffs && chaserRow !== null) {
    cutoffGap = (row.wins - chaserRow.wins + (chaserRow.losses - row.losses)) / 2;
  } else if (!inPlayoffs && cutoffRow !== null) {
    cutoffGap = gamesBehindOf(cutoffRow, row);
  }
  return {
    row,
    leader,
    gamesBehindLeader: leader !== null ? gamesBehindOf(leader, row) : null,
    inPlayoffs,
    cutoffGap,
    cutoffTeamAbbreviation: inPlayoffs
      ? (chaserRow?.abbreviation ?? null)
      : (cutoffRow?.abbreviation ?? null),
    cutoffSeed,
  };
}

export interface TeamSplits {
  readonly played: number;
  readonly homeWins: number;
  readonly homeLosses: number;
  readonly awayWins: number;
  readonly awayLosses: number;
  readonly last10Wins: number;
  readonly last10Losses: number;
  readonly lastGame: {
    readonly won: boolean;
    readonly home: boolean;
    readonly opponentTeamId: string;
    readonly opponentAbbreviation: string;
    readonly opponentDisplayName: string;
    readonly scoreFor: number;
    readonly scoreAgainst: number;
    readonly overtimePeriods: number;
  } | null;
}

function compareGames(left: UniverseGameSummary, right: UniverseGameSummary): number {
  return (
    left.slot - right.slot ||
    left.dayOffset - right.dayOffset ||
    left.gameId.localeCompare(right.gameId)
  );
}

/** Home/away and last-10 splits plus the most recent result, from regular-season games. */
export function teamSplitsOf(
  games: readonly UniverseGameSummary[],
  teams: readonly FranchiseUniverseTeam[],
  teamId: string,
): TeamSplits {
  const teamById = new Map(teams.map((team) => [team.teamId, team]));
  const relevant = games
    .filter(
      (game) =>
        game.phase === 'regular' && (game.homeTeamId === teamId || game.awayTeamId === teamId),
    )
    .sort(compareGames);

  let homeWins = 0;
  let homeLosses = 0;
  let awayWins = 0;
  let awayLosses = 0;
  for (const game of relevant) {
    const home = game.homeTeamId === teamId;
    const won = home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (home) {
      if (won) homeWins += 1;
      else homeLosses += 1;
    } else if (won) {
      awayWins += 1;
    } else {
      awayLosses += 1;
    }
  }

  const last10 = relevant.slice(-10);
  const last10Wins = last10.filter((game) => {
    const home = game.homeTeamId === teamId;
    return home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
  }).length;

  const last = relevant.at(-1);
  let lastGame: TeamSplits['lastGame'] = null;
  if (last !== undefined) {
    const home = last.homeTeamId === teamId;
    const opponentId = home ? last.awayTeamId : last.homeTeamId;
    const opponent = teamById.get(opponentId);
    lastGame = {
      won: home ? last.homePoints > last.awayPoints : last.awayPoints > last.homePoints,
      home,
      opponentTeamId: opponentId,
      opponentAbbreviation: opponent?.abbreviation ?? opponentId.slice(0, 3).toUpperCase(),
      opponentDisplayName: opponent?.displayName ?? opponentId,
      scoreFor: home ? last.homePoints : last.awayPoints,
      scoreAgainst: home ? last.awayPoints : last.homePoints,
      overtimePeriods: last.overtimePeriods,
    };
  }

  return {
    played: relevant.length,
    homeWins,
    homeLosses,
    awayWins,
    awayLosses,
    last10Wins,
    last10Losses: last10.length - last10Wins,
    lastGame,
  };
}

export interface TeamLeaders {
  readonly scorer: { readonly player: UniversePlayer; readonly perGame: PlayerPerGame } | null;
  readonly playmaker: { readonly player: UniversePlayer; readonly perGame: PlayerPerGame } | null;
  readonly rebounder: { readonly player: UniversePlayer; readonly perGame: PlayerPerGame } | null;
}

function leaderBy(
  players: readonly UniversePlayer[],
  lines: readonly UniversePlayerSeasonStats[],
  key: 'pointsPerGame' | 'assistsPerGame' | 'reboundsPerGame',
): TeamLeaders['scorer'] {
  let best: TeamLeaders['scorer'] = null;
  for (const player of players) {
    const perGame = perGameOf(seasonLineOf(lines, player.playerId));
    if (perGame === null) continue;
    if (best === null || perGame[key] > best.perGame[key]) best = { player, perGame };
  }
  return best;
}

/** Scoring, playmaking, and rebounding leaders among players who have played. */
export function teamLeadersOf(
  players: readonly UniversePlayer[],
  lines: readonly UniversePlayerSeasonStats[],
): TeamLeaders {
  return {
    scorer: leaderBy(players, lines, 'pointsPerGame'),
    playmaker: leaderBy(players, lines, 'assistsPerGame'),
    rebounder: leaderBy(players, lines, 'reboundsPerGame'),
  };
}
