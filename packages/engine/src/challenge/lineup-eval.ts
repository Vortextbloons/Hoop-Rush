import type { EraSimulationProfile, GameResult, Seed, SimulationTeam } from '@hoop-rush/data-contracts';
import { seedSchema } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../sim/kernel.ts';
import { createGameBatchSimulator } from '../sim/game.ts';
import { seedFromString } from './seeds.ts';
import { BENCHMARK_WEIGHTS } from './benchmarks.ts';export interface StrengthOptions {
  samplesPerBenchmark: number;
  seedBase: string;
}
export interface StrengthMeasurement {
  winRate: number;
  gamesPlayed: number;
  byBenchmark: Record<
    string,
    {
      games: number;
      wins: number;
    }
  >;
}
export function evaluateLineupStrength(
  team: SimulationTeam,
  context: EngineContext,
  profile: EraSimulationProfile,
  options: StrengthOptions,
): StrengthMeasurement {
  const { samplesPerBenchmark, seedBase } = options;
  const simulate = createGameBatchSimulator(context);
  const byBenchmark: StrengthMeasurement['byBenchmark'] = {};
  let weightedWins = 0;
  let totalGames = 0;
  for (const { team: benchmark, weight } of BENCHMARK_WEIGHTS) {
    let wins = 0;
    for (let i = 0; i < samplesPerBenchmark; i += 1) {
      const homeFirst = i % 2 === 0;
      const seed = strengthSeed(seedBase, benchmark.teamId, i);
      const input = {
        schemaVersion: 2 as const,
        seed,
        gameNumber: 1,
        dataVersion: profile.dataVersion,
        profile,
        home: homeFirst ? team : benchmark,
        away: homeFirst ? benchmark : team,
      };
      const result: GameResult = simulate(input);
      if (result.winner === (homeFirst ? 'home' : 'away')) wins += 1;
      totalGames += 1;
    }
    byBenchmark[benchmark.teamId] = { games: samplesPerBenchmark, wins };
    weightedWins += (wins / samplesPerBenchmark) * weight;
  }
  return { winRate: weightedWins, gamesPlayed: totalGames, byBenchmark };
}
export function strengthSeed(seedBase: string, benchmarkId: string, index: number): Seed {
  return seedSchema.parse(seedFromString(`${seedBase}|${benchmarkId}|${String(index)}`));
}
