import { describe, expect, it } from 'bun:test';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  checkFullCourtGameResult,
  fullCourtGameDigest,
  simulateFullCourtGame,
} from '../full-court/game.ts';
import { FullCourtSetupError } from '../full-court/rotation.ts';
import { fullCourtTestRoster, fullCourtTestSeed } from '../full-court/game-test-support.ts';
import {
  hoopLegacyFixtureSeed,
  simulateHoopLegacyFixture,
  type HoopLegacyFixtureInput,
} from './game.ts';
import { HOOP_LEGACY_MAX_GAME_DAY_ROSTER } from './roster.ts';

const ctx = createEngineContext();

function fixtureInput(overrides: Partial<HoopLegacyFixtureInput> = {}): HoopLegacyFixtureInput {
  return {
    schemaVersion: 1,
    runSeed: fullCourtTestSeed('hoop-legacy-fixture'),
    fixtureId: 'crl-01-home-away',
    gameNumber: 1,
    dataVersion: 'data-v1',
    profile: DEFAULT_ERA_SIM_PROFILE,
    home: {
      teamId: 'home',
      displayName: 'Home',
      roster: fullCourtTestRoster('home', 17, (index) => ({ rating: 72 + (index % 5) })),
    },
    away: {
      teamId: 'away',
      displayName: 'Away',
      roster: fullCourtTestRoster('away', 16, (index) => ({ rating: 71 + (index % 4) })),
    },
    ...overrides,
  };
}

describe('hoop legacy fixture simulation', () => {
  it('dresses at most twelve players and accounts for the shared game', () => {
    const input = fixtureInput();
    const simulation = simulateHoopLegacyFixture(input, ctx);

    expect(simulation.homeGameDay.players).toHaveLength(HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
    expect(simulation.awayGameDay.players).toHaveLength(HOOP_LEGACY_MAX_GAME_DAY_ROSTER);
    expect(checkFullCourtGameResult(simulation.result)).toEqual([]);
    expect(simulation.seed).toBe(hoopLegacyFixtureSeed(input.runSeed, input.fixtureId));

    const homeIds = new Set(simulation.homeGameDay.players.map((player) => player.playerId));
    expect(new Set(simulation.result.home.players.map((player) => player.playerId))).toEqual(
      homeIds,
    );
    expect(simulation.result.home.players).toHaveLength(simulation.homeGameDay.players.length);
    const sourceById = new Map(
      input.home.roster.map((player) => [player.playerId, player.playerVersionId]),
    );
    for (const player of simulation.homeGameDay.players) {
      expect(sourceById.get(player.playerId)).toBe(player.playerVersionId);
    }
  });

  it('is deterministic and matches the same Full Court input directly', () => {
    const input = fixtureInput();
    const first = simulateHoopLegacyFixture(input, ctx);
    const second = simulateHoopLegacyFixture(input, ctx);

    expect(fullCourtGameDigest(second.result)).toBe(fullCourtGameDigest(first.result));
    expect(second.homeGameDay.players.map((player) => player.playerId)).toEqual(
      first.homeGameDay.players.map((player) => player.playerId),
    );

    const direct = simulateFullCourtGame(
      {
        schemaVersion: 1,
        seed: first.seed,
        gameNumber: input.gameNumber,
        dataVersion: input.dataVersion,
        profile: input.profile,
        home: {
          teamId: input.home.teamId,
          displayName: input.home.displayName,
          roster: first.homeGameDay.players,
          availability: first.homeGameDay.availability,
        },
        away: {
          teamId: input.away.teamId,
          displayName: input.away.displayName,
          roster: first.awayGameDay.players,
          availability: first.awayGameDay.availability,
        },
      },
      ctx,
    );
    expect(fullCourtGameDigest(direct)).toBe(fullCourtGameDigest(first.result));
  });

  it('derives a distinct named seed per fixture', () => {
    const input = fixtureInput();
    const first = hoopLegacyFixtureSeed(input.runSeed, 'crl-01-home-away');
    const second = hoopLegacyFixtureSeed(input.runSeed, 'crl-02-home-away');
    expect(first).not.toBe(second);
    expect(hoopLegacyFixtureSeed(input.runSeed, input.fixtureId)).toBe(first);
  });

  it('excludes unavailable players and honors an explicit game-day list', () => {
    const input = fixtureInput();
    const unavailable = input.home.roster[3];
    const active = input.away.roster.slice(0, 9);
    if (unavailable === undefined) throw new Error('fixture is missing its target player');
    const simulation = simulateHoopLegacyFixture(
      {
        ...input,
        home: {
          ...input.home,
          availability: [{ playerId: unavailable.playerId, available: false }],
        },
        away: { ...input.away, activePlayerIds: active.map((player) => player.playerId) },
      },
      ctx,
    );

    expect(simulation.homeGameDay.inactivePlayerIds).toContain(unavailable.playerId);
    expect(simulation.homeGameDay.players.map((player) => player.playerId)).not.toContain(
      unavailable.playerId,
    );
    expect(simulation.awayGameDay.players.map((player) => player.playerId)).toEqual(
      active.map((player) => player.playerId),
    );
  });

  it('rejects invalid fixtures before simulating', () => {
    const input = fixtureInput();
    expect(() =>
      simulateHoopLegacyFixture(
        { ...input, away: { ...input.away, teamId: input.home.teamId } },
        ctx,
      ),
    ).toThrow(FullCourtSetupError);
    expect(() => simulateHoopLegacyFixture({ ...input, gameNumber: 0 }, ctx)).toThrow(
      'positive integer',
    );
    expect(() => hoopLegacyFixtureSeed(input.runSeed, ' ')).toThrow('must not be empty');
  });
});
