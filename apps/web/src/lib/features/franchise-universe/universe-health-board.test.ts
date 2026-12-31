import { describe, expect, test } from 'bun:test';
import type {
  HotSeatInjuryEvent,
  HotSeatPlayer,
  HotSeatPlayerHealth,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  buildHotSeatHealthBoardModel,
  durabilityRecordLabel,
  fatigueTone,
  returningConditionLabel,
  riskScaleLabel,
  severityOfInjuryEvent,
} from './universe-health-board.ts';

function makePlayer(
  playerId: string,
  displayName: string,
  overrides: {
    readonly teamId?: string;
    readonly overall?: number;
    readonly durability?: number;
    readonly historyTier?: string;
    readonly historyNote?: string | null;
  } = {},
): HotSeatPlayer {
  return {
    playerId,
    teamId: overrides.teamId ?? 'spurs',
    displayName,
    age: 25,
    positions: { playable: ['PG'] },
    summaryRatings: { overallRating: overrides.overall ?? 80 },
    stamina: { historicalMpg: 30 },
    durability: { rating: overrides.durability ?? 80 },
    identity: {
      injuryHistoryTier: overrides.historyTier ?? 'clean',
      injuryHistoryNote: overrides.historyNote ?? null,
      injuryGamesMissed: 0,
      traits: [],
    },
  } as unknown as HotSeatPlayer;
}

function makeHealth(overrides: Record<string, unknown> = {}): HotSeatPlayerHealth {
  return {
    playerId: 'p1',
    fatigue: 20,
    injuryGamesRemaining: 0,
    injuryLabel: null,
    gamesMissed: 0,
    totalMinutes: 0,
    gamesPlayed: 0,
    returnGamesRemaining: 0,
    returnRust: 0,
    minutesLimit: null,
    restUntilDay: null,
    recentLoads: [],
    ...overrides,
  } as unknown as HotSeatPlayerHealth;
}

function makeRun(
  overrides: {
    readonly players?: HotSeatPlayer[];
    readonly healthPlayers?: Record<string, HotSeatPlayerHealth>;
    readonly injuryEvents?: Partial<HotSeatInjuryEvent>[];
    readonly games?: { dayOffset: number }[];
  } = {},
): HotSeatState {
  return {
    userTeamId: 'spurs',
    teams: [
      {
        teamId: 'spurs',
        displayName: 'San Antonio Spurs',
        abbreviation: 'SAS',
        conference: 'west',
      },
      {
        teamId: 'lakers',
        displayName: 'Los Angeles Lakers',
        abbreviation: 'LAL',
        conference: 'west',
      },
    ],
    players: overrides.players ?? [],
    season: {
      completedRegularSlots: 0,
      games: overrides.games ?? [],
      health: {
        spurs: {
          teamId: 'spurs',
          players: overrides.healthPlayers ?? {},
          trainingLoad: 0,
        },
      },
    },
    injuryEvents: overrides.injuryEvents ?? [],
    coaching: { trainingIntensity: 'standard' },
    healthSettings: undefined,
    franchiseSystems: undefined,
  } as unknown as HotSeatState;
}

describe('buildHotSeatHealthBoardModel', () => {
  test('sorts rows by status rank, fatigue, then display name', () => {
    const run = makeRun({
      players: [
        makePlayer('b', 'Bee Player'),
        makePlayer('a', 'Ay Player'),
        makePlayer('c', 'Cee Player'),
        makePlayer('d', 'Dee Player'),
      ],
      healthPlayers: {
        a: makeHealth({ playerId: 'a', fatigue: 10 }),
        b: makeHealth({ playerId: 'b', fatigue: 70 }),
        c: makeHealth({ playerId: 'c', fatigue: 70 }),
        d: makeHealth({ playerId: 'd', injuryGamesRemaining: 2, fatigue: 5 }),
      },
      games: [{ dayOffset: 4 }, { dayOffset: 9 }],
    });

    const model = buildHotSeatHealthBoardModel(run);
    expect(model.referenceDay).toBe(12);
    expect(model.rows.map((row) => String(row.player.playerId))).toEqual(['d', 'b', 'c', 'a']);
    expect(model.rows.map((row) => row.status)).toEqual([
      'out',
      'load-watch',
      'load-watch',
      'available',
    ]);
    expect(model.statusSummary).toEqual([
      { status: 'out', label: 'Out', count: 1 },
      { status: 'load-watch', label: 'Load watch', count: 2 },
      { status: 'available', label: 'Available', count: 1 },
    ]);
    expect(model.team.displayName).toBe('San Antonio Spurs');
  });

  test('keeps latest five user injury events, newest first', () => {
    const events = Array.from({ length: 7 }, (_, index) => ({
      eventId: `e${String(index + 1)}`,
      teamId: index === 2 ? 'lakers' : 'spurs',
      displayName: `Player ${String(index + 1)}`,
      gamesOut: index + 1,
      seasonKey: '2024-25',
      slot: null,
      period: null,
      injuryLabel: 'Sprain',
    }));
    const model = buildHotSeatHealthBoardModel(
      makeRun({ injuryEvents: events as Partial<HotSeatInjuryEvent>[] }),
    );
    expect(model.recentInjuries.map((event) => event.eventId)).toEqual([
      'e7',
      'e6',
      'e5',
      'e4',
      'e2',
    ]);
  });

  test('reads controlled staff snapshot and saved settings', () => {
    const base = makeRun();
    const baseModel = buildHotSeatHealthBoardModel(base);
    expect(baseModel.staffControlled).toBe(false);
    expect(baseModel.performanceStaff).toBeNull();
    expect(baseModel.savedSettings).toEqual({
      injuryFrequency: 55,
      trainingStaffQuality: 'standard',
    });

    const controlled = {
      ...base,
      franchiseSystems: {
        staff: {
          teams: [
            {
              teamId: 'spurs',
              staff: {
                'performance-staff': { displayName: 'Dr. Hoops' },
              },
            },
          ],
        },
      },
    } as unknown as HotSeatState;
    const controlledModel = buildHotSeatHealthBoardModel(controlled);
    expect(controlledModel.staffControlled).toBe(true);
    expect(controlledModel.performanceStaff?.displayName).toBe('Dr. Hoops');
  });
});

describe('health board helper labels', () => {
  test('fatigue and risk labels', () => {
    expect(fatigueTone(70)).toBe('negative');
    expect(fatigueTone(45)).toBe('warning');
    expect(fatigueTone(44)).toBe('positive');
    expect(riskScaleLabel(1.2)).toBe('1.20×');
  });

  test('durability and returning labels', () => {
    expect(durabilityRecordLabel({ historyTier: 'clean', historyNote: null })).toBe(
      'Clean medical record',
    );
    expect(durabilityRecordLabel({ historyTier: 'minor', historyNote: 'Ankle 2022' })).toBe(
      'Minor injury history · Ankle 2022',
    );
    expect(
      returningConditionLabel(
        makeHealth({ returnRust: 12.6, minutesLimit: 24, returnGamesRemaining: 2 }),
      ),
    ).toBe('Return rust 13 · 24m limit · 2G left');
  });

  test('event severity falls back to season-ending then games out', () => {
    expect(severityOfInjuryEvent({ severity: 'day-to-day', gamesOut: 5 })).toBe('day-to-day');
    expect(severityOfInjuryEvent({ seasonEnding: true, gamesOut: 5 })).toBe('season-ending');
    expect(severityOfInjuryEvent({ gamesOut: 1 })).toBe('day-to-day');
    expect(severityOfInjuryEvent({ gamesOut: 4 })).toBe('short-term');
  });
});
