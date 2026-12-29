import { expect, it } from 'bun:test';
import { buildGameSimulationInput, seedFromString } from '@hoop-rush/test-fixtures';
import { seedSchema } from '@hoop-rush/data-contracts';
import type { GameSimulationInput } from '@hoop-rush/data-contracts';
import { createEngineContext } from './kernel.ts';
import { GameRecorder, type RecorderSide, type SideIndex } from './recorder.ts';
import { createRng } from './rng.ts';
import {
  MAX_PERIODS_HARD_CAP,
  OVERTIME_PERIOD_SECONDS,
  REGULATION_PERIOD_SECONDS,
} from './clock.ts';
import { createGameState, createTripContext, resolveTrip, type TripContext } from './possession.ts';

function driveGame(input: GameSimulationInput): [RecorderSide, RecorderSide] {
  const rng = createEngineContext().rngFactory(input.seed);
  const recorder = new GameRecorder();
  const state = createGameState();
  const ctx: TripContext = createTripContext(rng, recorder, state, input.profile, [
    input.home,
    input.away,
  ]);
  let offense: SideIndex = rng.chance(0.5) ? 0 : 1;
  let secondsRemaining = REGULATION_PERIOD_SECONDS;
  state.periodIndex = 0;
  for (let period = 0; period < MAX_PERIODS_HARD_CAP; period += 1) {
    if (period > 0) {
      if (period >= 4 && recorder.sides[0].points !== recorder.sides[1].points) break;
      recorder.nextPeriod();
      secondsRemaining = period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS;
      state.periodIndex = period;
      state.periodFouls = [0, 0];
    }
    while (secondsRemaining > 0) {
      state.secondsRemaining = secondsRemaining;
      const result = resolveTrip(ctx, offense);
      if (!result.ended && result.secondsElapsed === 0 && state.secondsRemaining > 0) {
        state.secondsRemaining = 0;
      }
      secondsRemaining = state.secondsRemaining;
      if (result.ended) offense = (1 - offense) as SideIndex;
    }
  }
  return [recorder.sides[0], recorder.sides[1]];
}
const GAME_SEEDS = ['golden-1', 'golden-svsw', 'mirror-1', 'inv-sw', 'perf-1', 'mm-0', 'sw-5'];
it('returns to the rotation runner when a defender reaches the foul limit mid-possession', () => {
  const seed = seedSchema.parse(seedFromString('foul-threshold'));
  const input = buildGameSimulationInput({ seed });
  const state = createGameState();
  state.secondsRemaining = 500;
  const ctx = createTripContext(createRng(seed, 373), new GameRecorder(), state, input.profile, [
    input.home,
    input.away,
  ]);
  ctx.disqualificationLimit = 6;
  for (const player of input.away.players) ctx.personalFouls[1].set(ctx.preps[1].keyOf(player), 5);

  const result = resolveTrip(ctx, 0);
  expect(result.ended).toBe(false);
  expect(ctx.possessionStart).toBe('deadBall');
  expect(Math.max(...ctx.personalFouls[1].values())).toBe(6);
  expect(state.periodFouls[1]).toBe(1);
});
it('reconciles dead-ball misses with team rebounds and live misses with contests', () => {
  for (const seed of GAME_SEEDS) {
    const input = buildGameSimulationInput({ seed: seedSchema.parse(seedFromString(seed)) });
    const sides = driveGame(input);
    for (const side of [0, 1] as const) {
      const own = sides[side];
      const other = sides[(1 - side) as SideIndex];
      const misses =
        own.fieldGoalAttempts - own.fieldGoalMakes + (own.freeThrowAttempts - own.freeThrowMakes);
      expect(own.reboundOpportunities, seed).toBe(misses - other.teamRebounds);
      expect(own.offensiveRebounds + other.defensiveRebounds + other.teamRebounds, seed).toBe(
        misses,
      );
    }
  }
});
