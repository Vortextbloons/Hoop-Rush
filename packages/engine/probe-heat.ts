import { SIMULATION_RATINGS, SIMULATION_TENDENCIES, playerIdSchema } from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, DEFAULT_ERA_SIM_PROFILE, seedFromString } from '@hoop-rush/test-fixtures';
import { prepareTeam } from './src/sim/prepare.ts';
import { createRng } from './src/sim/rng.ts';
import { createGameState, createTripContext, resolveTrip } from './src/sim/possession.ts';
import { GameRecorder } from './src/sim/recorder.ts';

function player(id: string) {
  return buildSimulationPlayer({
    displayName: id,
    positions: ['SF'],
    ratings: { ...SIMULATION_RATINGS, threePoint: 88 },
    tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 55, spotUpRate: 35, cutRate: 15 },
    playerId: playerIdSchema.parse(id),
  });
}
const home = { teamId: 'h', displayName: 'H', players: Array.from({length:5},(_,i)=>player(`h${i}`)) };
const away = { teamId: 'a', displayName: 'A', players: Array.from({length:5},(_,i)=>player(`a${i}`)) };
const preps: [ReturnType<typeof prepareTeam>, ReturnType<typeof prepareTeam>] = [
  prepareTeam(home, DEFAULT_ERA_SIM_PROFILE, { interactionPass: true }),
  prepareTeam(away, DEFAULT_ERA_SIM_PROFILE, { interactionPass: true }),
];
const recorder = new GameRecorder();
const state = createGameState();
const ctx = createTripContext(createRng(seedFromString('heat-probe')), recorder, state, DEFAULT_ERA_SIM_PROFILE, [home, away], undefined, preps);
let offense = 0;
let maxHeat = 0; let sumHeatSamples = 0; let samples = 0;
for (let t = 0; t < 400; t++) {
  const ended = resolveTrip(ctx, offense as 0|1).ended;
  if (ended) offense = 1 - offense;
  for (const v of ctx.adaptationHeat!.values()) { maxHeat = Math.max(maxHeat, v); sumHeatSamples += v; samples++; }
  state.secondsRemaining = 600;
}
const vals = [...ctx.adaptationHeat!.values()];
console.log('points', recorder.sides[0].points, recorder.sides[1].points);
console.log('heat final', vals.map(v=>v.toFixed(2)).join(','));
console.log('maxHeat seen', maxHeat.toFixed(3), 'mean sampled', (sumHeatSamples/Math.max(1,samples)).toFixed(3));
console.log('3PA/FGA', recorder.sides[0].threeAttempts, recorder.sides[0].fieldGoalAttempts, recorder.sides[1].threeAttempts, recorder.sides[1].fieldGoalAttempts);
