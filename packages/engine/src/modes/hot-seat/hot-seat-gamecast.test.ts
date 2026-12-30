import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
  franchiseIdSchema,
  hotSeatGamePlaybackSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { playoffSeriesFields } from '../../league/playoffs.ts';
import { applyHotSeatCommand } from './commands.ts';
import { createSyntheticHotSeatPlayer } from './player-factory.ts';
import { simulateHotSeatGame } from './phases/game-sim.ts';
import { advanceHotSeatPlayoffs } from './phases/playoffs.ts';
import { advanceHotSeatRegular } from './phases/regular-season.ts';
import { createHotSeatState, type HotSeatInitialTeam } from './state.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('hot-seat-gamecast'));
const NOW = '2026-01-01T00:00:00.000Z';
const SEASON_YEAR = 2026;
const PROFILE = DEFAULT_ERA_SIM_PROFILE;

const USER_TEAM = 'gc-user';
const OPP_TEAM = 'gc-opp';
const OTHER_TEAM = 'gc-other';
const FOURTH_TEAM = 'gc-fourth';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-gamecast:${label}`));
}

function buildState(): HotSeatState {
  const teams: HotSeatInitialTeam[] = [
    {
      teamId: franchiseIdSchema.parse(USER_TEAM),
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east',
    },
    {
      teamId: franchiseIdSchema.parse(OPP_TEAM),
      displayName: 'Opp Team',
      abbreviation: 'OPP',
      conference: 'west',
    },
    {
      teamId: franchiseIdSchema.parse(OTHER_TEAM),
      displayName: 'Other Team',
      abbreviation: 'OTH',
      conference: 'east',
    },
    {
      teamId: franchiseIdSchema.parse(FOURTH_TEAM),
      displayName: 'Fourth Team',
      abbreviation: 'FTH',
      conference: 'west',
    },
  ];
  const players = teams.flatMap((team, teamIndex) =>
    Array.from({ length: 8 }, (_, index) => {
      const pid = playerIdSchema.parse(`p-${team.teamId}-${String(index)}`);
      const player = createSyntheticHotSeatPlayer({
        playerId: pid,
        playerVersionId: playerVersionId(
          pid,
          team.teamId,
          'hot-seat',
          seasonKeyForYear(SEASON_YEAR),
        ),
        displayName: `${team.displayName} Player ${String(index)}`,
        teamId: team.teamId,
        age: 25,
        primaryPosition: 'SF',
        playablePositions: ['PG', 'SG', 'SF', 'PF', 'C'],
        overall: 76 - index - teamIndex,
        seed: testSeed(`profile:${pid}`),
        trajectorySeed: testSeed(`career:${pid}`),
        contract: {
          salaryDollars: 5_000_000,
          yearsRemaining: 3,
          optionType: 'none',
          rookieScale: false,
          birdRights: false,
          signedSeasonKey: seasonKeyForYear(SEASON_YEAR),
        },
        isRookie: false,
        draftYear: null,
      });
      return { ...player, stamina: { ...player.stamina, historicalMpg: 28 } };
    }),
  );
  return createHotSeatState({
    runId: 'hot-seat-gamecast-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: SEASON_YEAR,
    userTeamId: franchiseIdSchema.parse(USER_TEAM),
    teams,
    players,
  });
}

const USER_REGULAR_DESCRIPTOR = {
  gameId: 'gc-user-regular-1',
  phase: 'regular' as const,
  slot: 1,
  round: null,
  seriesId: null,
  gameOrdinal: null,
  dayOffset: 0,
  homeTeamId: USER_TEAM,
  awayTeamId: OPP_TEAM,
};

function applyPayload(state: HotSeatState, payload: Record<string, unknown>) {
  const command = {
    ...payload,
    commandId: commandIdSchema.parse(`cmd-gc-${payload['type'] as string}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as HotSeatCommand;
  return applyHotSeatCommand(state, command, {
    nowIso: NOW,
    profile: PROFILE,
    context: createEngineContext(),
  });
}

function playoffState(): HotSeatState {
  const state = buildState();
  state.season.completedRegularSlots = 82;
  state.phase = 'playoffs';
  state.playoffs = {
    totalRounds: 1,
    championTeamId: null,
    userFinish: null,
    series: [
      {
        seriesId: 'gc-finals',
        ...playoffSeriesFields(
          1,
          0,
          { teamId: franchiseIdSchema.parse(USER_TEAM), seed: 1 },
          { teamId: franchiseIdSchema.parse(OPP_TEAM), seed: 2 },
        ),
        games: [],
      },
    ],
  };
  return state;
}

describe('hot seat gamecast recording', () => {
  test('recorded user regular game carries a tape matching the played game', () => {
    const state = buildState();
    const { summary, playback } = simulateHotSeatGame(
      state,
      USER_REGULAR_DESCRIPTOR,
      PROFILE,
      createEngineContext(),
      { record: true },
    );

    if (playback === null) throw new Error('recorded user game must carry playback');
    expect(playback.tape.length).toBeGreaterThan(0);
    expect(playback.tape.some((event) => event.kind === 'trip')).toBe(true);
    expect(playback.result.home.teamId).toBe(USER_TEAM);
    expect(playback.result.away.teamId).toBe(OPP_TEAM);
    expect(playback.result.home.box.points).toBe(summary.homePoints);
    expect(playback.result.away.box.points).toBe(summary.awayPoints);
    expect(summary.boxScore).toBeDefined();
    // Playback survives the wire/result schema unchanged.
    expect(hotSeatGamePlaybackSchema.parse(playback)).toEqual(playback);
  });

  test('recording never changes the simmed game', () => {
    const recorded = simulateHotSeatGame(
      buildState(),
      USER_REGULAR_DESCRIPTOR,
      PROFILE,
      createEngineContext(),
      { record: true },
    );
    const plain = simulateHotSeatGame(
      buildState(),
      USER_REGULAR_DESCRIPTOR,
      PROFILE,
      createEngineContext(),
    );

    expect(plain.playback).toBeNull();
    expect(recorded.summary).toEqual(plain.summary);
    expect(recorded.result).toEqual(plain.result);
  });

  test('AI-only games never record, even when recording is requested', () => {
    const { playback, summary } = simulateHotSeatGame(
      buildState(),
      {
        ...USER_REGULAR_DESCRIPTOR,
        gameId: 'gc-ai-1',
        homeTeamId: OTHER_TEAM,
        awayTeamId: FOURTH_TEAM,
      },
      PROFILE,
      createEngineContext(),
      { record: true },
    );

    expect(playback).toBeNull();
    expect(summary.boxScore).toBeUndefined();
  });

  test('advanceHotSeatRegular returns playback only when recording', () => {
    const recordedState = buildState();
    const recorded = advanceHotSeatRegular(recordedState, 1, PROFILE, createEngineContext(), {
      record: true,
    });
    expect(recorded.userGamesSimulated).toBe(1);
    if (recorded.playback === null) throw new Error('recorded advance must carry playback');
    const userSummary = recordedState.season.games.find(
      (game) => game.homeTeamId === USER_TEAM || game.awayTeamId === USER_TEAM,
    );
    if (userSummary === undefined) throw new Error('user game must be in the season games');
    expect(recorded.playback.result.home.box.points).toBe(userSummary.homePoints);
    expect(recorded.playback.result.away.box.points).toBe(userSummary.awayPoints);

    const plain = advanceHotSeatRegular(buildState(), 1, PROFILE, createEngineContext());
    expect(plain.userGamesSimulated).toBe(1);
    expect(plain.playback).toBeNull();
  });

  test('recorded playoff game carries playback', () => {
    const { playback, summary } = simulateHotSeatGame(
      buildState(),
      {
        gameId: 'gc-user-playoff-1',
        phase: 'playoff',
        slot: 0,
        round: 1,
        seriesId: 'gc-series',
        gameOrdinal: 1,
        dayOffset: 246,
        homeTeamId: OPP_TEAM,
        awayTeamId: USER_TEAM,
      },
      PROFILE,
      createEngineContext(),
      { record: true },
    );

    if (playback === null) throw new Error('recorded playoff game must carry playback');
    expect(playback.tape.length).toBeGreaterThan(0);
    expect(playback.result.away.box.points).toBe(summary.awayPoints);
  });

  test('advanceHotSeatPlayoffs returns the user series playback when recording', () => {
    const recorded = advanceHotSeatPlayoffs(playoffState(), PROFILE, createEngineContext(), {
      record: true,
    });
    expect(recorded.userGamesSimulated).toBe(1);
    if (recorded.playback === null) throw new Error('recorded playoff advance must carry playback');
    expect(recorded.playback.tape.length).toBeGreaterThan(0);

    const plain = advanceHotSeatPlayoffs(playoffState(), PROFILE, createEngineContext());
    expect(plain.userGamesSimulated).toBe(1);
    expect(plain.playback).toBeNull();
  });

  test('accepted sim commands carry playback on the result only when recorded', () => {
    const recorded = applyPayload(buildState(), {
      type: 'advance-hot-seat-regular',
      slots: 1,
      record: true,
    });
    expect(recorded.result.status).toBe('accepted');
    if (recorded.result.playback === undefined) {
      throw new Error('recorded command result must carry playback');
    }
    expect(recorded.result.playback.tape.length).toBeGreaterThan(0);

    const plain = applyPayload(buildState(), {
      type: 'advance-hot-seat-regular',
      slots: 1,
    });
    expect(plain.result.status).toBe('accepted');
    expect(plain.result.playback).toBeUndefined();

    const playoff = applyPayload(playoffState(), {
      type: 'advance-hot-seat-playoffs',
      record: true,
    });
    expect(playoff.result.status).toBe('accepted');
    expect(playoff.result.playback?.tape.length ?? 0).toBeGreaterThan(0);
  });
});
