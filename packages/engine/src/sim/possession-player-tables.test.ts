import { describe, expect, test } from 'bun:test';
import { playerIdSchema } from '@hoop-rush/data-contracts';
import { buildLegalSimulationTeam, buildSimulationPlayer, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { prepareTeam } from './prepare.ts';
import {
  _teamTablesContentKey,
  eraProfileContentId,
  markTeamPrepContentStable,
  simulationPlayerContentId,
} from './possession-player-tables.ts';
import { _buildCachedTeamTables } from './possession-wasm.ts';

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

describe('team tables content cache', () => {
  const team = buildLegalSimulationTeam();
  const profile = DEFAULT_ERA_SIM_PROFILE;

  function tables(adaptationScale: number, cacheGroup?: string) {
    const prep = prepareTeam(team, profile, { interactionPass: true, adaptationScale });
    if (cacheGroup !== undefined) markTeamPrepContentStable(prep, cacheGroup);
    return _buildCachedTeamTables(team, prep, profile, 1);
  }

  test('shooting tables match uncached results in either adaptation order', () => {
    const reference = [tables(0).restData, tables(1).restData] as const;
    expect(reference[0]).not.toEqual(reference[1]);
    for (const order of [
      [0, 1],
      [1, 0],
    ] as const) {
      const group = order.join('-');
      for (const scale of order) expect(tables(scale, group).restData).toEqual(reference[scale]);
    }
  });

  test('equivalent preps still share cached tables', () => {
    const first = tables(1, 'share');
    const second = tables(1, 'share');
    expect(second.restData).toBe(first.restData);
    expect(second.pickData).toBe(first.pickData);
    expect(second.assistData).toBe(first.assistData);
  });

  test('precomputed roster content matches the walked table key', () => {
    const fallbackPrep = prepareTeam(team, profile, { interactionPass: true, adaptationScale: 1 });
    markTeamPrepContentStable(fallbackPrep, 'parts');
    const fallback = _teamTablesContentKey(team, fallbackPrep, profile, 1, 'parts|m1');
    const cachedPrep = prepareTeam(team, profile, { interactionPass: true, adaptationScale: 1 });
    const ids = team.players.map((player) => String(simulationPlayerContentId(player))).join(',');
    const slots = team.players.map((_, index) => String(cachedPrep.responsibilitySlots[index] ?? index)).join(',');
    markTeamPrepContentStable(cachedPrep, 'parts', {
      profileId: eraProfileContentId(profile),
      rosterKey: `${String(team.players.length)}|${slots}|${ids}`,
    });
    expect(_teamTablesContentKey(team, cachedPrep, profile, 1, 'parts|m1')).toBe(fallback);
  });
});
