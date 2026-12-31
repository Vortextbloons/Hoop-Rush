import { describe, expect, test } from 'bun:test';
import {
  HOT_SEAT_TWO_WAY_GAME_LIMIT,
  type HotSeatPlayer,
  type HotSeatRotationProjection,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  HOT_SEAT_ROTATION_PRESET_OPTIONS,
  buildHotSeatDevelopmentRows,
  hotSeatCoachingDirtyOf,
  hotSeatCoachingTabOptionsOf,
  hotSeatInjuredIdsOf,
  hotSeatPlanSummaryOf,
  hotSeatTwoWayGamesPlayedOf,
} from './universe-coaching-model.ts';
import type { HotSeatRotationDraft } from './universe-rotation-draft.ts';

function player(overrides: Record<string, unknown> = {}): HotSeatPlayer {
  return {
    playerId: 'p1',
    displayName: 'Test Player',
    age: 24,
    rosterSlot: 'standard',
    positions: { playable: ['PG'] },
    summaryRatings: { overallRating: 84.4 },
    potentialOverall: 89.6,
    portrait: 'p1.png',
    ...overrides,
  } as unknown as HotSeatPlayer;
}

function draft(overrides: Partial<HotSeatRotationDraft> = {}): HotSeatRotationDraft {
  return {
    startingFive: [],
    minuteTargets: {},
    lockedIds: [],
    ...overrides,
  };
}

function run(overrides: Record<string, unknown> = {}): HotSeatState {
  return {
    userTeamId: 'celtics',
    phase: 'regular-season',
    coaching: {},
    season: { health: {} },
    ...overrides,
  } as unknown as HotSeatState;
}

describe('hot-seat coaching model', () => {
  test('flags injured players and two-way limits only in the regular season', () => {
    const roster = [
      player({ playerId: 'injured' }),
      player({ playerId: 'two-way', rosterSlot: 'two-way' }),
      player({ playerId: 'healthy' }),
    ];
    const health = {
      players: {
        injured: { injuryGamesRemaining: 2, gamesPlayed: 0 },
        'two-way': {
          injuryGamesRemaining: 0,
          gamesPlayed: HOT_SEAT_TWO_WAY_GAME_LIMIT,
        },
      },
    } as unknown as HotSeatState['season']['health'][string];

    expect([...hotSeatInjuredIdsOf(roster, health, 'regular-season')]).toEqual([
      'injured',
      'two-way',
    ]);
    expect([...hotSeatInjuredIdsOf(roster, health, 'playoffs')]).toEqual(['injured']);
    expect([...hotSeatInjuredIdsOf(roster, undefined, 'regular-season')]).toEqual([]);
  });

  test('computes dirty flags against saved coaching defaults', () => {
    const state = run({ coaching: { trainingIntensity: 'heavy' } });
    const base = {
      intensity: 'heavy' as const,
      devPlayerId: '',
      trainingFocus: '',
      offseasonProgram: '',
    };
    expect(hotSeatCoachingDirtyOf(state, base)).toBe(false);
    expect(hotSeatCoachingDirtyOf(state, { ...base, intensity: 'light' })).toBe(true);
    expect(hotSeatCoachingDirtyOf(state, { ...base, devPlayerId: 'p1' })).toBe(true);
    expect(hotSeatCoachingDirtyOf(state, { ...base, trainingFocus: 'shooting' })).toBe(true);
    expect(hotSeatCoachingDirtyOf(state, { ...base, offseasonProgram: 'skills' })).toBe(true);
  });

  test('summarizes the active plan with changed flags', () => {
    const state = run({ coaching: {} });
    const devPlayer = player({ displayName: 'Jayson Tatum' });
    const summary = hotSeatPlanSummaryOf(
      state,
      {
        intensity: 'heavy',
        devPlayerId: 'p1',
        trainingFocus: 'shooting',
        offseasonProgram: '',
      },
      devPlayer,
    );
    expect(summary.map((cell) => cell.label)).toEqual([
      'Load',
      'Dev focus',
      'Skill focus',
      'Summer',
    ]);
    expect(summary[1]).toMatchObject({ value: 'Jayson Tatum', changed: true });
    expect(summary[3]).toMatchObject({ value: 'No program', changed: false });
    expect(summary[0]?.changed).toBe(true);
    expect(summary[2]?.changed).toBe(true);

    const defaults = hotSeatPlanSummaryOf(
      state,
      { intensity: 'standard', devPlayerId: '', trainingFocus: '', offseasonProgram: '' },
      null,
    );
    expect(defaults[1]).toMatchObject({ value: 'Balanced', changed: false });
    expect(defaults[2]).toMatchObject({ value: 'Balanced', changed: false });
  });

  test('builds tab badges for rotation, war room, and methodology', () => {
    const options = hotSeatCoachingTabOptionsOf({
      rotationDirty: true,
      coachingDirty: false,
      schemeId: undefined,
    });
    expect(options).toEqual([
      { value: 'rotation', label: 'Rotation', badge: 'Unsaved' },
      { value: 'warroom', label: 'War room', badge: 'New' },
      { value: 'methodology', label: 'Methodology', badge: null },
    ]);
    expect(
      hotSeatCoachingTabOptionsOf({
        rotationDirty: false,
        coachingDirty: true,
        schemeId: 'motion-read-react',
      }),
    ).toEqual([
      { value: 'rotation', label: 'Rotation', badge: null },
      { value: 'warroom', label: 'War room', badge: null },
      { value: 'methodology', label: 'Methodology', badge: 'Unsaved' },
    ]);
  });

  test('returns rotation preset metadata', () => {
    expect(HOT_SEAT_ROTATION_PRESET_OPTIONS.map((preset) => [preset.id, preset.count])).toEqual([
      ['tight-8', 8],
      ['balanced-9', 9],
      ['deep-10', 10],
    ]);
  });

  test('maps two-way games played from team health', () => {
    const state = run({
      season: {
        health: {
          celtics: { players: { p1: { gamesPlayed: 12 }, p2: { gamesPlayed: 3 } } },
        },
      },
    });
    expect(Object.fromEntries(hotSeatTwoWayGamesPlayedOf(state))).toEqual({ p1: 12, p2: 3 });
    expect(hotSeatTwoWayGamesPlayedOf(run()).size).toBe(0);
  });

  test('builds development rows with search, minutes, and badges', () => {
    const roster = [
      player({ playerId: 'p1', displayName: 'Jayson Tatum', rosterSlot: 'standard' }),
      player({
        playerId: 'p2',
        displayName: 'Jaylen Brown',
        rosterSlot: 'standard',
        positions: { playable: ['SG', 'SF'] },
      }),
      player({ playerId: 'p3', displayName: 'Sam Hauser', rosterSlot: 'standard' }),
    ];
    const preview = {
      players: [
        { playerId: 'p1', projectedMinutes: 34 },
        { playerId: 'p2', projectedMinutes: 4 },
        { playerId: 'p3', projectedMinutes: 0 },
      ],
    } as unknown as HotSeatRotationProjection;
    const rows = buildHotSeatDevelopmentRows({
      roster,
      preview,
      draft: draft({
        startingFive: ['p1'] as unknown as HotSeatRotationDraft['startingFive'],
      }),
      injuredIds: new Set(['p3']),
      devSearch: '  jay ',
    });
    expect(rows.map((row) => row.id)).toEqual(['p1', 'p2']);
    expect(rows[0]).toMatchObject({
      name: 'Jayson Tatum',
      overall: 84,
      minutes: 34,
      minutesUnit: 'm',
      injured: false,
      meta: 'PG · Age 24 · Pot 90',
      badges: [{ label: 'Starter', kind: 'starter' }],
    });
    expect(rows[1]?.badges).toEqual([{ label: 'Low mins', kind: 'warn' }]);
    expect(rows[1]?.meta).toBe('SG/SF · Age 24 · Pot 90');

    const all = buildHotSeatDevelopmentRows({
      roster,
      preview,
      draft: draft(),
      injuredIds: new Set(['p3']),
      devSearch: '',
    });
    expect(all[2]).toMatchObject({
      id: 'p3',
      injured: true,
      badges: [{ label: 'Out', kind: 'out' }],
    });
  });
});
