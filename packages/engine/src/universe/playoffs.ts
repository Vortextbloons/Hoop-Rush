import type {
  FranchiseId,
  UniverseGameResult,
  UniverseLeagueLock,
  UniverseLeagueStandingRow,
  UniversePlayoffBracket,
  UniversePlayoffSeries,
} from '@hoop-rush/data-contracts';
import { UNIVERSE_PLAYOFF_ROUNDS, universePlayoffGameId } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../sim/kernel.ts';
import { PLAYOFF_OPENING_PAIRS, playoffHomeTeamIdOf } from '../league/playoffs.ts';
import { createUniverseGameRunner, type UniverseGameRunner } from './game.ts';
import { computeUniverseStandingsFromResults, projectUniversePlayoffBracket } from './projection.ts';
import { universePlayoffGameSeed } from './seeds.ts';

interface BracketTeam {
  readonly teamId: FranchiseId;
  readonly seed: number;
  readonly wins: number;
  readonly losses: number;
  readonly pointDifferential: number;
  readonly pointsFor: number;
}

interface SeriesPlan {
  readonly seriesId: string;
  readonly round: number;
  readonly seriesSlot: number;
  readonly high: BracketTeam;
  readonly low: BracketTeam;
}

function teamFromRow(row: UniverseLeagueStandingRow): BracketTeam {
  return {
    teamId: row.teamId,
    seed: row.seed,
    wins: row.wins,
    losses: row.losses,
    pointDifferential: row.pointDifferential,
    pointsFor: row.pointsFor,
  };
}

function openingSeriesPlans(standings: { east: UniverseLeagueStandingRow[]; west: UniverseLeagueStandingRow[] }): SeriesPlan[] {
  const plans: SeriesPlan[] = [];
  const conferences = [
    ['east', standings.east],
    ['west', standings.west],
  ] as const;
  for (const [conferenceIndex, [conference, rows]] of conferences.entries()) {
    void conference;
    for (const [pairIndex, [highSeed, lowSeed]] of PLAYOFF_OPENING_PAIRS.entries()) {
      const high = rows[highSeed - 1];
      const low = rows[lowSeed - 1];
      if (high === undefined || low === undefined) throw new Error('universe playoffs: missing opening seed');
      const seriesSlot = conferenceIndex * 4 + pairIndex;
      plans.push({ seriesId: `po-r1-s${String(seriesSlot)}`, round: 1, seriesSlot, high: teamFromRow(high), low: teamFromRow(low) });
    }
  }
  return plans;
}

function nextSeriesPlans(
  round: number,
  previous: readonly { readonly plan: SeriesPlan; readonly winner: FranchiseId }[],
  rowsById: ReadonlyMap<string, BracketTeam>,
): SeriesPlan[] {
  const plans: SeriesPlan[] = [];
  for (let index = 0; index < previous.length; index += 2) {
    const left = previous[index];
    const right = previous[index + 1];
    if (left === undefined || right === undefined) break;
    const leftTeam = rowsById.get(left.winner);
    const rightTeam = rowsById.get(right.winner);
    if (leftTeam === undefined || rightTeam === undefined) throw new Error('universe playoffs: missing advancing team');
    let high = leftTeam;
    let low = rightTeam;
    if (round === 4) {
      if (
        rightTeam.wins > leftTeam.wins ||
        (rightTeam.wins === leftTeam.wins &&
          (rightTeam.pointDifferential > leftTeam.pointDifferential ||
            (rightTeam.pointDifferential === leftTeam.pointDifferential &&
              (rightTeam.pointsFor > leftTeam.pointsFor ||
                (rightTeam.pointsFor === leftTeam.pointsFor && rightTeam.teamId < leftTeam.teamId)))))
      ) {
        high = rightTeam;
        low = leftTeam;
      }
    } else if (rightTeam.seed < leftTeam.seed) {
      high = rightTeam;
      low = leftTeam;
    }
    const seriesSlot = index / 2;
    plans.push({ seriesId: `po-r${String(round)}-s${String(seriesSlot)}`, round, seriesSlot, high, low });
  }
  return plans;
}

export interface UniversePlayoffsSimulationResult {
  readonly results: UniverseGameResult[];
  readonly bracket: UniversePlayoffBracket;
}

export function simulateUniversePlayoffs(
  lock: UniverseLeagueLock,
  regularResults: readonly UniverseGameResult[],
  context: EngineContext,
  options: { readonly includeUserPlayback?: boolean; readonly runner?: UniverseGameRunner } = {},
): UniversePlayoffsSimulationResult {
  const regular = regularResults.filter((result) => result.phase === 'regular');
  const standings = computeUniverseStandingsFromResults(lock, regular);
  const rowsById = new Map<string, BracketTeam>();
  for (const row of [...standings.east, ...standings.west]) rowsById.set(row.teamId, teamFromRow(row));
  const bestOf = lock.rules.rules.league.playoffSeriesBestOf;
  const neededWins = Math.floor(bestOf / 2) + 1;
  const runner: UniverseGameRunner = options.runner ?? createUniverseGameRunner(lock, context);
  const playoffResults: UniverseGameResult[] = [];
  let plans = openingSeriesPlans(standings);
  let completed: Array<{ plan: SeriesPlan; winner: FranchiseId }> = [];
  for (let round = 1; round <= UNIVERSE_PLAYOFF_ROUNDS; round += 1) {
    completed = [];
    for (const plan of plans) {
      let highWins = 0;
      let lowWins = 0;
      for (let ordinal = 1; ordinal <= bestOf; ordinal += 1) {
        if (highWins >= neededWins || lowWins >= neededWins) break;
        const highHome = playoffHomeTeamIdOf(plan.high.teamId, plan.low.teamId, ordinal, bestOf) === plan.high.teamId;
        const homeTeamId = highHome ? plan.high.teamId : plan.low.teamId;
        const awayTeamId = highHome ? plan.low.teamId : plan.high.teamId;
        const isUserGame = homeTeamId === lock.userTeamId || awayTeamId === lock.userTeamId;
        const result = runner.simulate(
          {
            phase: 'playoff',
            gameId: universePlayoffGameId(round, plan.seriesSlot, ordinal),
            round,
            slot: ordinal,
            seriesId: plan.seriesId,
            seriesSlot: plan.seriesSlot,
            gameOrdinal: ordinal,
            homeTeamId,
            awayTeamId,
            isUserGame,
            seed: universePlayoffGameSeed(lock.runSeed, round, plan.seriesSlot, ordinal),
          },
          { includePlayback: options.includeUserPlayback === true && isUserGame },
        );
        playoffResults.push(result);
        if (result.winnerTeamId === plan.high.teamId) highWins += 1;
        else lowWins += 1;
      }
      if (highWins < neededWins && lowWins < neededWins) {
        throw new Error(`universe playoffs: series ${plan.seriesId} did not resolve`);
      }
      completed.push({ plan, winner: highWins >= neededWins ? plan.high.teamId : plan.low.teamId });
    }
    if (round < UNIVERSE_PLAYOFF_ROUNDS) plans = nextSeriesPlans(round + 1, completed, rowsById);
  }
  const bracket = projectUniversePlayoffBracket({
    lock,
    standings,
    playoffResults,
    revealedThroughPlayoffRound: UNIVERSE_PLAYOFF_ROUNDS,
    regularComplete: true,
  });
  return { results: playoffResults, bracket };
}

export function universeSeriesOf(bracket: UniversePlayoffBracket): readonly UniversePlayoffSeries[] {
  return bracket.series;
}
