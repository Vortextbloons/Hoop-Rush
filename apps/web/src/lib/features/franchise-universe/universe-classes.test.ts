import { describe, expect, test } from 'bun:test';
import type {
  HotSeatPlayer,
  HotSeatPlayerSeasonStats,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import { buildHotSeatClassBoards, isRookiePlayer, isSophomorePlayer } from './universe-classes.ts';

const TEAMS = [
  { teamId: 'thunder', displayName: 'Oklahoma City Thunder', abbreviation: 'OKC' },
  { teamId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL' },
] as unknown as readonly HotSeatTeam[];

function player(overrides: {
  readonly playerId: string;
  readonly teamId?: string;
  readonly displayName?: string;
  readonly isRookie?: boolean;
  readonly draftYear?: number | null;
  readonly age?: number;
}): HotSeatPlayer {
  return {
    playerId: overrides.playerId,
    teamId: overrides.teamId ?? 'thunder',
    displayName: overrides.displayName ?? overrides.playerId,
    isRookie: overrides.isRookie ?? false,
    draftYear: overrides.draftYear ?? null,
    age: overrides.age ?? 20,
  } as unknown as HotSeatPlayer;
}

function statLine(overrides: {
  readonly playerId: string;
  readonly teamId?: string;
  readonly gamesPlayed?: number;
  readonly points?: number;
  readonly rebounds?: number;
  readonly assists?: number;
  readonly tpm?: number;
  readonly minutes?: number;
}): HotSeatPlayerSeasonStats {
  const games = overrides.gamesPlayed ?? 10;
  const minutes = overrides.minutes ?? 30;
  return {
    playerId: overrides.playerId,
    teamId: overrides.teamId ?? 'thunder',
    gamesPlayed: games,
    starts: games,
    seconds: games * minutes * 60,
    points: overrides.points ?? 0,
    rebounds: overrides.rebounds ?? 0,
    offRebounds: 0,
    assists: overrides.assists ?? 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: overrides.tpm ?? 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  } as unknown as HotSeatPlayerSeasonStats;
}

describe('buildHotSeatClassBoards', () => {
  test('identifies rookies and sophomores from roster class flags', () => {
    expect(isRookiePlayer(player({ playerId: 'r1', isRookie: true, draftYear: 2013 }))).toBe(true);
    expect(
      isSophomorePlayer(player({ playerId: 's1', isRookie: false, draftYear: 2013 }), 2014),
    ).toBe(true);
    expect(
      isSophomorePlayer(player({ playerId: 'v1', isRookie: false, draftYear: 2012 }), 2014),
    ).toBe(false);
  });

  test('ranks rookies by ladder score and sophomores by year-over-year improvement', () => {
    const state = {
      seasonYear: 2014,
      teams: TEAMS,
      players: [
        player({ playerId: 'r1', displayName: 'Rookie One', isRookie: true, draftYear: 2014 }),
        player({
          playerId: 'r2',
          teamId: 'lakers',
          displayName: 'Rookie Two',
          isRookie: true,
          draftYear: 2014,
        }),
        player({ playerId: 's1', displayName: 'Soph One', draftYear: 2013 }),
        player({
          playerId: 's2',
          teamId: 'lakers',
          displayName: 'Soph Two',
          draftYear: 2013,
        }),
      ],
      season: {
        regularPlayerStats: [
          statLine({
            playerId: 'r1',
            gamesPlayed: 10,
            points: 200,
            rebounds: 60,
            assists: 40,
            minutes: 32,
          }),
          statLine({
            playerId: 'r2',
            teamId: 'lakers',
            gamesPlayed: 10,
            points: 120,
            rebounds: 40,
            assists: 20,
            minutes: 24,
          }),
          statLine({
            playerId: 's1',
            gamesPlayed: 10,
            points: 220,
            rebounds: 70,
            assists: 50,
            minutes: 34,
          }),
          statLine({
            playerId: 's2',
            teamId: 'lakers',
            gamesPlayed: 10,
            points: 140,
            rebounds: 50,
            assists: 30,
            minutes: 30,
          }),
        ],
        priorRegularStats: [
          statLine({
            playerId: 's1',
            gamesPlayed: 10,
            points: 100,
            rebounds: 40,
            assists: 20,
            minutes: 30,
          }),
          statLine({
            playerId: 's2',
            teamId: 'lakers',
            gamesPlayed: 10,
            points: 130,
            rebounds: 50,
            assists: 30,
            minutes: 30,
          }),
        ],
      },
    } as unknown as HotSeatState;

    const boards = buildHotSeatClassBoards(state);
    expect(boards.rookies.map((entry) => entry.playerId)).toEqual(['r1', 'r2']);
    expect(boards.rookies[0]?.ladderScore).toBeGreaterThan(boards.rookies[1]?.ladderScore ?? 0);
    expect(boards.sophomoreBaselineAvailable).toBe(true);
    expect(boards.sophomores.map((entry) => entry.playerId)).toEqual(['s1', 's2']);
    expect(boards.sophomores[0]?.leap).toBeGreaterThan(boards.sophomores[1]?.leap ?? 0);
    expect(boards.sophomores[0]?.priorEfficiencyPerGame).toBeCloseTo(16, 5);
  });

  test('falls back to current efficiency when no prior-season baseline exists', () => {
    const state = {
      seasonYear: 2014,
      teams: TEAMS,
      players: [
        player({ playerId: 's1', draftYear: 2013 }),
        player({ playerId: 's2', teamId: 'lakers', draftYear: 2013 }),
      ],
      season: {
        regularPlayerStats: [
          statLine({ playerId: 's1', gamesPlayed: 5, points: 100, rebounds: 30, assists: 20 }),
          statLine({
            playerId: 's2',
            teamId: 'lakers',
            gamesPlayed: 5,
            points: 40,
            rebounds: 10,
            assists: 10,
          }),
        ],
        priorRegularStats: undefined,
      },
    } as unknown as HotSeatState;
    const boards = buildHotSeatClassBoards(state);
    expect(boards.sophomoreBaselineAvailable).toBe(false);
    expect(boards.sophomores.map((entry) => entry.playerId)).toEqual(['s1', 's2']);
    expect(boards.sophomores[0]?.leap).toBeNull();
  });
});
