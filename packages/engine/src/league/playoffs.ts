import { capRushSeriesWinner, type Seed } from '@hoop-rush/data-contracts';
import { compareCodeUnits } from './tiebreak.ts';

export const PLAYOFF_OPENING_PAIRS: readonly (readonly [number, number])[] = [
  [1, 8],
  [4, 5],
  [3, 6],
  [2, 7],
];

export function openingSeries<T, TSeries>(
  conferences: readonly [readonly T[], readonly T[]],
  seriesOf: (slot: number, high: T, low: T) => TSeries,
  missingSeedMessage: string,
): TSeries[] {
  return conferences.flatMap((rows, conference) =>
    PLAYOFF_OPENING_PAIRS.map(([highSeed, lowSeed], index) => {
      const high = rows[highSeed - 1];
      const low = rows[lowSeed - 1];
      if (high === undefined || low === undefined) throw new Error(missingSeedMessage);
      return seriesOf(conference * PLAYOFF_OPENING_PAIRS.length + index, high, low);
    }),
  );
}

interface PlayoffSeed {
  readonly seed: number;
  readonly teamId: string;
}

export function playoffSeriesFields(
  round: number,
  seriesSlot: number,
  high: PlayoffSeed,
  low: PlayoffSeed,
) {
  return {
    round,
    seriesSlot,
    highSeed: high.seed,
    lowSeed: low.seed,
    highTeamId: high.teamId,
    lowTeamId: low.teamId,
  };
}

export interface SeriesWinEvidence {
  readonly highTeamId: string;
  readonly lowTeamId: string;
  readonly games: readonly { readonly winnerTeamId: string }[];
}

/** Wins for one side of a series, counted from per-game winner evidence. */
export function seriesWinsOf(series: SeriesWinEvidence, teamId: string): number {
  return series.games.filter((game) => game.winnerTeamId === teamId).length;
}

/** Wins needed to clinch a best-of series (best-of-5 -> 3, best-of-7 -> 4). */
export function winsNeededForBestOf(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}

/**
 * Series winner under an explicit wins-needed threshold. Modes whose series
 * lengths vary by round (e.g. a best-of-5 opener) pass their own threshold;
 * modes with a fixed length keep using `capRushSeriesWinner`.
 */
export function seriesWinnerOf(series: SeriesWinEvidence, neededWins: number): string | null {
  if (seriesWinsOf(series, series.highTeamId) >= neededWins) return series.highTeamId;
  if (seriesWinsOf(series, series.lowTeamId) >= neededWins) return series.lowTeamId;
  return null;
}

const BEST_OF_FIVE_HIGH_HOME: readonly boolean[] = [true, true, false, false, true];
const BEST_OF_SEVEN_HIGH_HOME: readonly boolean[] = [true, true, false, false, true, false, true];

/**
 * Home team for a 1-based playoff ordinal: 2-2-1 in a best-of-5 and
 * 2-2-1-1-1 in a best-of-7 (any other length uses the best-of-7 pattern).
 * Ordinals past the pattern fall back to the high seed, matching the
 * historical Rewrite behaviour this generalizes.
 */
export function playoffHomeTeamIdOf(
  highTeamId: string,
  lowTeamId: string,
  ordinal: number,
  bestOf: number,
): string {
  const highHomes = bestOf === 5 ? BEST_OF_FIVE_HIGH_HOME : BEST_OF_SEVEN_HIGH_HOME;
  return highHomes[ordinal - 1] === false ? lowTeamId : highTeamId;
}

interface FinalsStanding {
  readonly teamId: string;
  readonly wins: number;
  readonly pointDifferential: number;
  readonly pointsFor: number;
}

export function finalsHomeCourtOf(
  left: FinalsStanding,
  right: FinalsStanding,
  leftWins: number,
  rightWins: number,
): string {
  if (left.wins !== right.wins) return left.wins > right.wins ? left.teamId : right.teamId;
  if (leftWins !== rightWins) return leftWins > rightWins ? left.teamId : right.teamId;
  if (left.pointDifferential !== right.pointDifferential) {
    return left.pointDifferential > right.pointDifferential ? left.teamId : right.teamId;
  }
  if (left.pointsFor !== right.pointsFor) {
    return left.pointsFor > right.pointsFor ? left.teamId : right.teamId;
  }
  return compareCodeUnits(left.teamId, right.teamId) <= 0 ? left.teamId : right.teamId;
}

export interface PlayoffSeriesLike {
  readonly seriesId: string;
  readonly round: number;
  readonly seriesSlot: number;
  readonly games: readonly unknown[];
  readonly highTeamId: string;
  readonly lowTeamId: string;
  readonly highSeed: number;
  readonly lowSeed: number;
}

export interface PlayoffGamePlan {
  readonly seriesId: string;
  readonly round: number;
  readonly seriesSlot: number;
  readonly gameOrdinal: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homeSeed: number;
  readonly awaySeed: number;
  readonly userSide: 'home' | 'away' | null;
  readonly isFinals: boolean;
  readonly seed: Seed;
}

export function nextPlayoffMatchup(input: {
  readonly series: PlayoffSeriesLike;
  readonly userTeamId: string;
  readonly finalsRound: number;
}): Omit<PlayoffGamePlan, 'seed'> {
  const { series, userTeamId } = input;
  const ordinal = series.games.length + 1;
  const highHome = [1, 2, 5, 7].includes(ordinal);
  const homeTeamId = highHome ? series.highTeamId : series.lowTeamId;
  const awayTeamId = highHome ? series.lowTeamId : series.highTeamId;
  const homeSeed = highHome ? series.highSeed : series.lowSeed;
  const awaySeed = highHome ? series.lowSeed : series.highSeed;
  const userSide = homeTeamId === userTeamId ? 'home' : awayTeamId === userTeamId ? 'away' : null;
  return {
    seriesId: series.seriesId,
    round: series.round,
    seriesSlot: series.seriesSlot,
    gameOrdinal: ordinal,
    homeTeamId,
    awayTeamId,
    homeSeed,
    awaySeed,
    userSide,
    isFinals: series.round === input.finalsRound,
  };
}

export function nextPlayoffGamePlan(input: {
  readonly series: PlayoffSeriesLike;
  readonly seed: Seed;
  readonly userTeamId: string;
  readonly finalsRound: number;
}): PlayoffGamePlan {
  return { ...nextPlayoffMatchup(input), seed: input.seed };
}

export interface PlayoffSeriesEvidence extends PlayoffSeriesLike {
  readonly games: readonly { readonly winnerTeamId: string }[];
}

export function playoffChampion(
  series: readonly PlayoffSeriesEvidence[],
  finalsRound: number,
): string | null {
  const finals = series.find((entry) => entry.round === finalsRound);
  return finals === undefined ? null : capRushSeriesWinner(finals);
}

export function headToHeadWinsOf<Game>(
  games: readonly Game[],
  leftTeamId: string,
  rightTeamId: string,
  teamsOf: (game: Game) => readonly [string, string],
  winnerOf: (game: Game) => string | null,
): readonly [number, number] {
  let leftWins = 0;
  let rightWins = 0;
  for (const game of games) {
    const [home, away] = teamsOf(game);
    const involvesBoth =
      (home === leftTeamId && away === rightTeamId) ||
      (home === rightTeamId && away === leftTeamId);
    if (!involvesBoth) continue;
    const winner = winnerOf(game);
    if (winner === leftTeamId) leftWins += 1;
    else if (winner === rightTeamId) rightWins += 1;
  }
  return [leftWins, rightWins];
}

export function playoffSeriesForTeam<Series extends PlayoffSeriesLike>(
  series: readonly Series[],
  teamId: string,
  round?: number,
): Series | undefined {
  const matching = series.filter(
    (entry) => entry.highTeamId === teamId || entry.lowTeamId === teamId,
  );
  return round === undefined ? matching.at(-1) : matching.find((entry) => entry.round === round);
}

export type PlayoffUserOutcome<FinalsRound extends number = number> =
  | { readonly status: 'not-qualified'; readonly round: null }
  | { readonly status: 'pending'; readonly round: null }
  | { readonly status: 'eliminated'; readonly round: number }
  | { readonly status: 'champion'; readonly round: FinalsRound };

export function playoffUserOutcome<FinalsRound extends number>(input: {
  readonly series: readonly PlayoffSeriesEvidence[];
  readonly finalsRound: FinalsRound;
  readonly userTeamId: string;
  readonly qualified?: boolean;
}): PlayoffUserOutcome<FinalsRound> {
  const { series, finalsRound, userTeamId } = input;
  if (input.qualified === false) return { status: 'not-qualified', round: null };
  if (playoffChampion(series, finalsRound) === userTeamId) {
    return { status: 'champion', round: finalsRound };
  }
  const userSeries = playoffSeriesForTeam(series, userTeamId);
  if (userSeries === undefined) {
    return input.qualified === true
      ? { status: 'pending', round: null }
      : { status: 'not-qualified', round: null };
  }
  const winner = capRushSeriesWinner(userSeries);
  if (winner !== null && winner !== userTeamId) {
    return { status: 'eliminated', round: userSeries.round };
  }
  return { status: 'pending', round: null };
}

export interface PlayoffRoundTeam {
  readonly teamId: string;
  readonly seed: number;
}

export function advancePlayoffRound<
  Row extends PlayoffRoundTeam,
  Series extends PlayoffSeriesEvidence,
>(input: {
  readonly round: number;
  readonly previous: readonly Series[];
  readonly rows: readonly Row[] | ReadonlyMap<string, Row>;
  readonly finalsRound: number;
  readonly seriesOf: (round: number, seriesSlot: number, high: Row, low: Row) => Series;
  readonly finalsHomeCourtId?: (left: Row, right: Row) => string;
  /** Series-winner rule; defaults to the fixed-length Cap Rush rule. */
  readonly winnerOf?: (series: Series) => string | null;
  readonly incompleteSeriesMessage?: (series: Series) => string;
  readonly unknownWinnerMessage?: (teamId: string) => string;
  readonly incompletePairMessage?: string;
}): Series[] {
  const rowsById = new Map<string, Row>();
  if (Array.isArray(input.rows)) {
    for (const row of input.rows as readonly Row[]) rowsById.set(row.teamId, row);
  } else {
    for (const [teamId, row] of input.rows as ReadonlyMap<string, Row>) rowsById.set(teamId, row);
  }
  const winnerOf = input.winnerOf ?? capRushSeriesWinner;
  const winners = input.previous.map((series) => {
    const winnerId = winnerOf(series);
    if (winnerId === null) {
      throw new Error(
        input.incompleteSeriesMessage?.(series) ??
          `playoff bracket: series ${series.seriesId} is incomplete`,
      );
    }
    const row = rowsById.get(winnerId);
    if (row === undefined) {
      throw new Error(
        input.unknownWinnerMessage?.(winnerId) ?? `playoff bracket: unknown team ${winnerId}`,
      );
    }
    return row;
  });
  const next: Series[] = [];
  for (let index = 0; index < winners.length; index += 2) {
    const left = winners[index];
    const right = winners[index + 1];
    if (left === undefined || right === undefined) {
      throw new Error(input.incompletePairMessage ?? 'playoff bracket: incomplete previous round');
    }
    let high = left.seed <= right.seed ? left : right;
    if (input.round === input.finalsRound && input.finalsHomeCourtId !== undefined) {
      high = input.finalsHomeCourtId(left, right) === left.teamId ? left : right;
    }
    next.push(input.seriesOf(input.round, index / 2, high, high === left ? right : left));
  }
  return next;
}

export function nextUnfinishedPlayoffSeries<Series extends PlayoffSeriesEvidence>(
  series: readonly Series[],
  round: number,
  winnerOf: (series: Series) => string | null = capRushSeriesWinner,
): Series | undefined {
  return series
    .filter((entry) => entry.round === round && winnerOf(entry) === null)
    .sort(
      (left, right) => left.games.length - right.games.length || left.seriesSlot - right.seriesSlot,
    )[0];
}
