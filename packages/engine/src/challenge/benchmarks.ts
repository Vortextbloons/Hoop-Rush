import {
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  type SimulationPlayer,
  type SimulationRatings,
  type SimulationTeam,
} from '@hoop-rush/data-contracts';
const SLOT_POSITIONS: SimulationPlayer['positions'][] = [['PG'], ['SG'], ['SF'], ['PF'], ['C']];
function scaleRatings(targetCenter: number): SimulationRatings {
  const shifted = {} as Record<string, number>;
  for (const [key, value] of Object.entries(SIMULATION_RATINGS)) {
    shifted[key] = Math.max(30, Math.min(95, Math.round(value + (targetCenter - 65))));
  }
  return shifted as unknown as SimulationRatings;
}
function benchmarkTeam(teamId: string, displayName: string, targetCenter: number): SimulationTeam {
  return {
    teamId,
    displayName,
    players: SLOT_POSITIONS.map((positions, i) => ({
      playerId: `bm-${teamId}-${String(i + 1)}` as SimulationPlayer['playerId'],
      displayName: `${displayName} ${String(i + 1)}`,
      positions,
      heightInches: 78,
      weightLbs: 215,
      ratings: scaleRatings(targetCenter),
      tendencies: { ...SIMULATION_TENDENCIES },
    })),
  };
}
export const WEAK_BENCHMARK = benchmarkTeam('benchmark-weak', 'Benchmark Weak', 48);
export const MEDIUM_BENCHMARK = benchmarkTeam('benchmark-medium', 'Benchmark Medium', 65);
export const STRONG_BENCHMARK = benchmarkTeam('benchmark-strong', 'Benchmark Strong', 85);
export const BENCHMARK_WEIGHTS: ReadonlyArray<{ team: SimulationTeam; weight: number }> = [
  { team: STRONG_BENCHMARK, weight: 0.25 },
  { team: MEDIUM_BENCHMARK, weight: 0.5 },
  { team: WEAK_BENCHMARK, weight: 0.25 },
];
