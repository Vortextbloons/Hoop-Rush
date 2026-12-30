import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyHotSeatCommand,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  hotSeatRotationProjection,
  rebalanceHotSeatMinuteTargets,
  resolveHotSeatRotation,
  syncHotSeatCoaching,
  type HotSeatCommandEnvironment,
} from './index.ts';
import { hotSeatRotationProjectionFor } from './rotation.ts';
import { simulateHotSeatGame } from './phases/game-sim.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.500Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');

function buildLeague(): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    {
      teamId: USER_TEAM,
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east' as const,
    },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25 + (index % 6),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: seedSchema.parse(seedFromString(`rotation-test:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`rotation-career:${playerId}`)),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 1 + (index % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'hot-seat-rotation-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
}

const ENV: HotSeatCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`rotation test: expected ${label} to be defined`);
  return value;
}
function userRoster(state: HotSeatState): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => (left.playerId < right.playerId ? -1 : 1));
}

function apply(state: HotSeatState, payload: Record<string, unknown>) {
  return applyHotSeatCommand(
    state,
    {
      ...payload,
      commandId: `cmd-${String(state.revision + 1)}`,
      runId: state.runId,
      expectedRevision: state.revision,
    } as never,
    ENV,
  );
}

describe('hot seat starting five and minutes', () => {
  test('default five is sensible and a saved five starts even when a reserve plays more', () => {
    const state = buildLeague();
    const roster = userRoster(state);
    const defaultFive = state.coaching.startingFive;
    expect(defaultFive).toHaveLength(5);
    expect(new Set(defaultFive).size).toBe(5);
    for (const playerId of defaultFive ?? []) {
      expect(roster.some((player) => player.playerId === playerId)).toBe(true);
    }
    const starter = roster[0];
    const reserve = roster[5];
    if (starter === undefined || reserve === undefined) throw new Error('missing roster');
    const chosenFive = [
      starter.playerId,
      ...roster
        .filter(
          (player) => player.playerId !== starter.playerId && player.playerId !== reserve.playerId,
        )
        .slice(0, 4)
        .map((player) => player.playerId),
    ];
    const targets = Object.fromEntries(
      roster.map((player) => [
        player.playerId,
        player.playerId === starter.playerId ? 4 : player.playerId === reserve.playerId ? 36 : 25,
      ]),
    );
    // Keep the plan at exactly 240 minutes.
    const total = Object.values(targets).reduce((sum, minutes) => sum + minutes, 0);
    const balancingPlayer = must(roster[6], 'roster[6]');
    targets[balancingPlayer.playerId] = (targets[balancingPlayer.playerId] ?? 0) - (total - 240);
    const resolution = resolveHotSeatRotation(roster, {
      startingFive: chosenFive,
      minuteTargets: targets,
    });
    expect(resolution.starters).toEqual(chosenFive);
    expect(resolution.minuteTargets[starter.playerId]).toBe(4);
    expect(resolution.minuteTargets[reserve.playerId]).toBe(36);
    const projection = hotSeatRotationProjectionFor(roster, {
      startingFive: chosenFive,
      minuteTargets: targets,
    });
    expect(projection.starters).toEqual(chosenFive);
    expect(projection.players.find((row) => row.playerId === starter.playerId)?.starter).toBe(true);
    expect(projection.players.find((row) => row.playerId === reserve.playerId)?.starter).toBe(
      false,
    );
    expect(
      projection.players.find((row) => row.playerId === reserve.playerId)?.projectedMinutes,
    ).toBe(36);
    expect(projection.minuteTotal).toBe(240);
  });

  test('saved starting five persists through commands and starts in simulation', () => {
    const state = buildLeague();
    const roster = userRoster(state);
    const chosenFive = [
      must(roster[1], 'roster[1]'),
      must(roster[2], 'roster[2]'),
      must(roster[3], 'roster[3]'),
      must(roster[4], 'roster[4]'),
      must(roster[5], 'roster[5]'),
    ].map((player) => player.playerId);
    const lowMinuteStarter = must(chosenFive[4], 'chosenFive[4]');
    const highMinuteReserve = must(roster[6], 'roster[6]').playerId;
    const minuteTargets: Record<string, number> = {};
    for (const player of roster) {
      minuteTargets[player.playerId] =
        player.playerId === lowMinuteStarter ? 4 : player.playerId === highMinuteReserve ? 36 : 25;
    }
    const currentTotal = Object.values(minuteTargets).reduce((sum, minutes) => sum + minutes, 0);
    const balancingPlayer = must(roster[7], 'roster[7]');
    minuteTargets[balancingPlayer.playerId] =
      (minuteTargets[balancingPlayer.playerId] ?? 0) - (currentTotal - 240);
    const saved = apply(state, {
      type: 'set-hot-seat-rotation',
      startingFive: chosenFive,
      minuteTargets,
    });
    expect(saved.result.status).toBe('accepted');
    expect(saved.state.coaching.startingFive).toEqual(chosenFive);
    expect(saved.state.coaching.minuteTargets).toEqual(minuteTargets);
    const reloaded = hotSeatStateSchema.parse(JSON.parse(JSON.stringify(saved.state)) as unknown);
    expect(reloaded.coaching.startingFive).toEqual(chosenFive);
    expect(reloaded.coaching.minuteTargets).toEqual(minuteTargets);
    const projection = hotSeatRotationProjection(reloaded);
    expect(projection.starters).toEqual(chosenFive);
    expect(
      projection.players.find((row) => row.playerId === lowMinuteStarter)?.projectedMinutes,
    ).toBe(4);
    expect(
      projection.players.find((row) => row.playerId === highMinuteReserve)?.projectedMinutes,
    ).toBe(36);

    const simulated = simulateHotSeatGame(
      structuredClone(reloaded),
      {
        gameId: 'rotation-game-1',
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 1,
        homeTeamId: USER_TEAM,
        awayTeamId: OPP_TEAM,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    const userBox = simulated.result.home;
    const startedIds = userBox.players
      .filter((line) => line.started)
      .map((line) => line.playerId)
      .sort();
    expect(startedIds).toEqual([...chosenFive].sort());
    const lowStarterSeconds =
      userBox.players.find((line) => line.playerId === lowMinuteStarter)?.seconds ?? 0;
    const highReserveSeconds =
      userBox.players.find((line) => line.playerId === highMinuteReserve)?.seconds ?? 0;
    expect(highReserveSeconds).toBeGreaterThan(lowStarterSeconds);
  });

  test('injury and trade fallback replace unavailable starters without changing the saved five', () => {
    const state = buildLeague();
    const roster = userRoster(state);
    const savedFive = state.coaching.startingFive;
    if (savedFive === undefined) throw new Error('missing default five');
    const injuredStarter = must(savedFive[0], 'savedFive[0]');
    must(
      must(state.season.health[USER_TEAM], 'user team health').players[injuredStarter],
      'injured starter health',
    ).injuryGamesRemaining = 2;
    const resolution = resolveHotSeatRotation(
      roster,
      state.coaching,
      state.season.health[USER_TEAM],
    );
    expect(resolution.starters).toHaveLength(5);
    expect(resolution.starters).not.toContain(injuredStarter);
    expect(resolution.minuteTargets[injuredStarter]).toBe(0);
    const projection = hotSeatRotationProjection(state);
    expect(projection.starters).toEqual([...resolution.starters]);
    const injuredRow = must(
      projection.players.find((row) => row.playerId === injuredStarter),
      'injured starter projection row',
    );
    expect(injuredRow.starter).toBe(false);
    expect(injuredRow.injured).toBe(true);
    expect(injuredRow.projectedMinutes).toBe(0);
    expect(
      projection.warnings.some((warning) => warning.includes('Injured projected starter')),
    ).toBe(true);

    const tradedAway = must(savedFive[1], 'savedFive[1]');
    const balancer = roster.find((player) => player.playerId !== tradedAway);
    if (balancer === undefined) throw new Error('missing balancer');
    const fullTargets = Object.fromEntries(
      roster.map((player) => [
        player.playerId,
        player.playerId === tradedAway ? 30 : player.playerId === balancer.playerId ? 10 : 25,
      ]),
    );
    expect(Object.values(fullTargets).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
    const withPlan = apply(state, {
      type: 'set-hot-seat-rotation',
      minuteTargets: fullTargets,
    });
    expect(withPlan.result.status).toBe('accepted');
    const mutated = structuredClone(withPlan.state);
    mutated.players = mutated.players.filter((player) => player.playerId !== tradedAway);
    syncHotSeatCoaching(mutated);
    expect(mutated.coaching.startingFive).toHaveLength(5);
    expect(mutated.coaching.startingFive).not.toContain(tradedAway);
    expect(
      Object.values(mutated.coaching.minuteTargets ?? {}).reduce(
        (sum, minutes) => sum + minutes,
        0,
      ),
    ).toBe(240);
    expect(hotSeatStateSchema.parse(mutated)).toEqual(mutated);
  });

  test('auto-balance keeps locked minutes and lands on a legal 240-minute plan', () => {
    const state = buildLeague();
    const roster = userRoster(state);
    const current = Object.fromEntries(roster.map((player) => [player.playerId, 20]));
    const firstRosterPlayer = must(roster[0], 'roster[0]');
    const secondRosterPlayer = must(roster[1], 'roster[1]');
    const locked = new Set([firstRosterPlayer.playerId, secondRosterPlayer.playerId]);
    current[firstRosterPlayer.playerId] = 38;
    current[secondRosterPlayer.playerId] = 30;
    const balanced = rebalanceHotSeatMinuteTargets(roster, current, locked, {
      starterIds: state.coaching.startingFive ?? [],
      lastEditedId: must(roster[2], 'roster[2]').playerId,
    });
    expect(balanced[firstRosterPlayer.playerId]).toBe(38);
    expect(balanced[secondRosterPlayer.playerId]).toBe(30);
    expect(Object.values(balanced).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
    expect(Math.max(...Object.values(balanced))).toBeLessThanOrEqual(48);
    for (const playerId of state.coaching.startingFive ?? []) {
      expect(balanced[playerId] ?? 0).toBeGreaterThanOrEqual(1);
    }
  });

  test('legacy saves with tiers and partial pin targets still load and resolve to 240 minutes', () => {
    const state = buildLeague();
    const roster = userRoster(state);
    const star = must(roster[0], 'roster[0]');
    const bench = must(roster[9], 'roster[9]');
    const legacy = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    legacy['coaching'] = {
      tiers: { [star.playerId]: 'star', [bench.playerId]: 'bench' },
      minuteTargets: { [star.playerId]: 36, [bench.playerId]: 6 },
      trainingIntensity: 'standard',
    };
    delete (legacy['coaching'] as Record<string, unknown>)['startingFive'];
    const parsed = hotSeatStateSchema.parse(legacy);
    const parsedCoaching = parsed.coaching as unknown as Record<string, unknown>;
    expect(parsedCoaching['tiers']).toBeUndefined();
    expect(parsed.coaching.startingFive).toBeUndefined();
    const resolution = resolveHotSeatRotation(roster, parsed.coaching);
    expect(resolution.starters).toHaveLength(5);
    expect(resolution.minuteTargets[star.playerId]).toBe(36);
    expect(resolution.minuteTargets[bench.playerId]).toBe(6);
    expect(Object.values(resolution.minuteTargets).reduce((sum, minutes) => sum + minutes, 0)).toBe(
      240,
    );
  });

  test('returning players on minute limits keep a 15-man roster within the 12-player sim cap', () => {
    const state = buildLeague();
    const baseRoster = userRoster(state);
    const seasonKey = state.seasonKey;
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    const extras: HotSeatPlayer[] = Array.from({ length: 5 }, (_, offset) => {
      const position = positions[offset % positions.length] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${USER_TEAM}-extra-${String(offset)}`);
      return createSyntheticHotSeatPlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, USER_TEAM, 'hot-seat', seasonKey),
        displayName: `Bench ${String(offset)}`,
        teamId: USER_TEAM,
        age: 24,
        primaryPosition: position,
        playablePositions: [position],
        overall: 62 - offset,
        seed: seedSchema.parse(seedFromString(`rotation-extra:${playerId}`)),
        trajectorySeed: seedSchema.parse(seedFromString(`rotation-extra-career:${playerId}`)),
        contract: {
          salaryDollars: 2_000_000,
          yearsRemaining: 2,
          optionType: 'none',
          rookieScale: false,
          birdRights: false,
          signedSeasonKey: seasonKey,
        },
        isRookie: false,
        draftYear: null,
      });
    });
    state.players.push(...extras);
    const fullRoster = [...baseRoster, ...extras];
    const star = must(
      [...fullRoster].sort(
        (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating,
      )[0],
      'star',
    );
    const teamHealth = must(state.season.health[USER_TEAM], 'user team health');
    teamHealth.players[star.playerId] = {
      playerId: star.playerId,
      fatigue: 15,
      injuryGamesRemaining: 0,
      injuryLabel: null,
      injurySeverity: null,
      gamesMissed: 10,
      totalMinutes: 0,
      gamesPlayed: 0,
      returnGamesRemaining: 3,
      returnRust: 28,
      minutesLimit: 18,
    };
    const resolution = resolveHotSeatRotation(fullRoster, {}, teamHealth);
    expect(resolution.selected.length).toBeLessThanOrEqual(12);
    expect(resolution.minuteTargets[star.playerId]).toBeLessThanOrEqual(18);
    expect(Object.values(resolution.minuteTargets).reduce((sum, minutes) => sum + minutes, 0)).toBe(
      240,
    );
  });
});
