import { describe, expect, test } from 'bun:test';
import { playerIdSchema } from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { eraProfileContentId, simulationPlayerContentId } from './possession-player-tables.ts';

describe('semantic content ids', () => {
  test('identical content shares an id across distinct objects', () => {
    const a = buildSimulationPlayer({ playerId: playerIdSchema.parse('p-a') });
    const b = buildSimulationPlayer({ playerId: playerIdSchema.parse('p-a') });
    expect(a).toEqual(b);
    expect(simulationPlayerContentId(b)).toBe(simulationPlayerContentId(a));
  });

  test('in-place mutation remints instead of serving the stale identity', () => {
    const player = buildSimulationPlayer({ playerId: playerIdSchema.parse('p-mut') });
    const before = simulationPlayerContentId(player);
    const original = player.ratings.threePoint;
    player.ratings.threePoint = original + 5;
    expect(simulationPlayerContentId(player)).not.toBe(before);
    player.ratings.threePoint = original;
    expect(simulationPlayerContentId(player)).toBe(before);
  });

  test('replaced nested objects remint', () => {
    const player = buildSimulationPlayer({ playerId: playerIdSchema.parse('p-mut-2') });
    const before = simulationPlayerContentId(player);
    const ratings = player.ratings;
    (player as { ratings: unknown }).ratings = { ...ratings, passing: ratings.passing + 1 };
    expect(simulationPlayerContentId(player)).not.toBe(before);
  });

  test('era profile content id is stable for the shared default profile', () => {
    expect(eraProfileContentId(DEFAULT_ERA_SIM_PROFILE)).toBe(eraProfileContentId(DEFAULT_ERA_SIM_PROFILE));
  });
});
