import { describe, expect, it, vi } from 'bun:test';
import type { FullCourtHistoryRecord, FullCourtPlayoffCheckpoint } from '@hoop-rush/data-contracts';
import type { FullCourtPlayoffLock } from '@hoop-rush/engine';
import type { Persistence } from '#lib/persistence.js';
import {
  awardFullCourtIndividualAchievements,
  awardFullCourtSeasonAchievements,
} from './full-court-profile-achievements.js';

function playerStats(overrides: Record<string, unknown> = {}) {
  return {
    playerId: 'p-1',
    started: true,
    seconds: 2400,
    points: 10,
    rebounds: 4,
    offRebounds: 1,
    defRebounds: 3,
    assists: 2,
    steals: 1,
    blocks: 0,
    turnovers: 1,
    fouls: 2,
    fgm: 4,
    fga: 9,
    tpm: 0,
    tpa: 1,
    ftm: 2,
    fta: 2,
    ...overrides,
  };
}

function lockWith(stats: ReturnType<typeof playerStats>): FullCourtPlayoffLock {
  return {
    seasonLock: {
      season: {
        runId: 'run-1',
        userTeamId: 'user',
        teams: [
          {
            teamId: 'user',
            roster: [{ playerId: 'p-1', displayName: 'Board Man' }],
          },
        ],
      },
    },
    regularScores: [
      {
        gameId: 'regular-1',
        slot: 1,
        homeTeamId: 'user',
        awayTeamId: 'opponent',
        outcome: {
          kind: 'played',
          homePoints: 100,
          awayPoints: 90,
          playerStats: { home: [stats], away: [] },
        },
      },
    ],
  } as unknown as FullCourtPlayoffLock;
}

function profileRepository() {
  const awards: unknown[][] = [];
  return {
    awards,
    loadBound: vi.fn(() => Promise.resolve(null)),
    initialize: vi.fn(() => Promise.resolve({})),
    bind: vi.fn(() => Promise.resolve('profile-1')),
    awardAchievements: vi.fn((...args: unknown[]) => {
      awards.push(args);
      return Promise.resolve([]);
    }),
  };
}

describe('full court individual profile achievements', () => {
  it('awards individual stat lines from the user box score', async () => {
    const repository = profileRepository();
    await awardFullCourtIndividualAchievements(
      lockWith(playerStats({ rebounds: 30 })),
      { games: [] } as unknown as FullCourtPlayoffCheckpoint,
      repository as unknown as Persistence['profileRepository'],
    );
    expect(repository.bind).toHaveBeenCalledWith('full-court:run-1');
    const [bindingId, eventId, candidates] = repository.awards[0] ?? [];
    expect(bindingId).toBe('full-court:run-1');
    expect(eventId).toBe('individual-games');
    expect(
      (candidates as { id: string }[] | undefined)?.some(
        (candidate) => candidate.id === 'board-man-gets-paid',
      ),
    ).toBe(true);
  });

  it('awards season achievements with stored evidence', async () => {
    const repository = profileRepository();
    const record = {
      runId: 'run-1',
      achievements: ['bench-mob', 'strength-in-numbers'],
      achievementEvidence: {
        'bench-mob': 'Bench scored 50 points.',
        'strength-in-numbers': 'Ten players averaged 10+ minutes.',
      },
    } as unknown as FullCourtHistoryRecord;
    await awardFullCourtSeasonAchievements(
      record,
      repository as unknown as Persistence['profileRepository'],
    );
    const [bindingId, eventId, candidates] = repository.awards[0] ?? [];
    expect(bindingId).toBe('full-court:run-1');
    expect(eventId).toBe('season-achievements');
    expect(candidates).toEqual([
      { id: 'bench-mob', evidence: 'Bench scored 50 points.' },
      {
        id: 'strength-in-numbers',
        evidence: 'Ten players averaged 10+ minutes.',
      },
    ]);
  });

  it('ignores the opponent box score', async () => {
    const lock = lockWith(playerStats());
    const score = lock.regularScores[0];
    if (score === undefined) throw new Error('Missing test score');
    (score.outcome as { playerStats: { home: unknown[]; away: unknown[] } }).playerStats = {
      home: [playerStats()],
      away: [playerStats({ playerId: 'opponent-1', rebounds: 30 })],
    };
    const repository = profileRepository();
    await awardFullCourtIndividualAchievements(
      lock,
      { games: [] } as unknown as FullCourtPlayoffCheckpoint,
      repository as unknown as Persistence['profileRepository'],
    );
    const gameAwards = repository.awards.filter(([, eventId]) => eventId === 'individual-games');
    expect(
      gameAwards.some(([, , candidates]) =>
        (candidates as { id: string }[]).some(
          (candidate) => candidate.id === 'board-man-gets-paid',
        ),
      ),
    ).toBe(false);
  });
});
