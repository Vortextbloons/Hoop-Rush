// TEMPORARY diagnostic (delete after use)
import { SIMULATION_RATINGS, SIMULATION_TENDENCIES, playerIdSchema, positionUnionSchema, seedFromString, seedSchema, type ProgressionPlayerInput, type Seed } from './packages/data-contracts/src/index.ts';
import { resolveCareerTrajectoryProfile } from './packages/engine/src/progression/trajectories.ts';
import { simulatePlayerProgression } from './packages/engine/src/progression/simulate.ts';
function seedOf(value: string): Seed { return seedSchema.parse(seedFromString(value)); }
function prospect(overrides: Partial<ProgressionPlayerInput> = {}): ProgressionPlayerInput {
  return {
    playerId: playerIdSchema.parse('p-progression-prospect'),
    displayName: 'Test Prospect',
    positions: positionUnionSchema.parse(['SG', 'PG']),
    age: 19,
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
    minutesPerGame: 28,
    baselineSummary: { overallRating: 72, offenseRating: 70, defenseRating: 74 },
    ...overrides,
  };
}
let regressed = 0, busts = 0;
const deltas: number[] = [];
for (let index = 0; index < 40; index += 1) {
  const seed = seedOf(`bust-regression-${String(index)}`);
  const profile = resolveCareerTrajectoryProfile(seed, 'p-progression-prospect', 'Boom-or-Bust');
  if (profile.boomOrBustOutcome !== 'bust') continue;
  busts++;
  const result = simulatePlayerProgression({ seed, years: 5, player: prospect({ age: 19, minutesPerGame: 30, trajectory: 'Boom-or-Bust' }) });
  const d = (result.rows[5]?.overall ?? 99) - (result.rows[0]?.overall ?? 0);
  deltas.push(d);
  if (d < 0) regressed++;
  console.log(`idx=${index} growth=${profile.growthMultiplier} ceil=${profile.ceilingMultiplier} var=${profile.varianceMultiplier} delta5y=${d.toFixed(1)} pot=${result.potentialOverall.toFixed(1)}`);
}
console.log(`busts=${busts} regressed=${regressed} minDelta=${Math.min(...deltas).toFixed(1)}`);
