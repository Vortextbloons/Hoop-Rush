import { expect, mock, test } from 'bun:test';
import {
  FULL_COURT_HEALTH_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  type FullCourtSeasonCheckpoint,
  type FullCourtTeamHealth,
} from '@hoop-rush/data-contracts';
import type { FullCourtSeasonLock, FullCourtSeasonSlotOutcome } from '@hoop-rush/engine';
import {
  advanceFullCourtSeasonSlot,
  startFullCourtSeason,
  type FullCourtSeasonRepository,
} from './season.ts';

const LOCK_DIGEST = 'a'.repeat(32);
const TEAM_IDS = Array.from({ length: 30 }, (_, index) => `t${String(index)}`);

function seasonLock(): FullCourtSeasonLock {
  return {
    digest: LOCK_DIGEST,
    season: {
      runId: 'run',
      runSeed: 'a'.repeat(32),
      userTeamId: TEAM_IDS[0],
      teams: TEAM_IDS.map((teamId) => ({ teamId, displayName: teamId })),
      games: Array.from({ length: 15 }, (_, index) => ({
        gameId: `g${String(index + 1)}`,
        slot: 1,
        dayOffset: 1,
        homeTeamId: TEAM_IDS[index * 2],
        awayTeamId: TEAM_IDS[index * 2 + 1],
      })),
    },
  } as unknown as FullCourtSeasonLock;
}

function checkpoint(completedThroughSlot: number): FullCourtSeasonCheckpoint {
  return {
    schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
    runId: 'run',
    lockDigest: LOCK_DIGEST,
    completedThroughSlot,
    healthByTeam: {},
  } as FullCourtSeasonCheckpoint;
}

function healthByTeam(): Record<string, FullCourtTeamHealth> {
  return Object.fromEntries(
    TEAM_IDS.map((teamId) => [
      teamId,
      { teamId, version: FULL_COURT_HEALTH_VERSION, throughDay: 1, players: {} },
    ]),
  );
}

function simulatedSlot(lock: FullCourtSeasonLock): FullCourtSeasonSlotOutcome {
  const scores = lock.season.games.map((game) => ({
    ...game,
    outcome: { kind: 'played' as const, homePoints: 101, awayPoints: 99 },
  }));
  return {
    kind: 'simulated',
    checkpoint: {
      ...checkpoint(1),
      healthByTeam: healthByTeam(),
    },
    scores,
    userGame: { kind: 'played' },
  } as unknown as FullCourtSeasonSlotOutcome;
}

test('startFullCourtSeason returns an existing checkpoint without recreating it', async () => {
  const existing = checkpoint(12);
  const repository = {
    load: mock(() => Promise.resolve(existing)),
    listScores: mock(() => Promise.resolve([])),
    create: mock(() => Promise.resolve()),
    commitSlot: mock(() => Promise.resolve({ status: 'committed' as const })),
  } satisfies FullCourtSeasonRepository;

  expect(await startFullCourtSeason(seasonLock(), repository)).toBe(existing);
  expect(repository.create).toHaveBeenCalledTimes(0);
});

test('treats a replayed slot commit as a successful simulation after a lost response', async () => {
  const lock = seasonLock();
  const outcome = simulatedSlot(lock);
  const repository = {
    load: mock(() => Promise.resolve(checkpoint(0))),
    listScores: mock(() => Promise.resolve([])),
    create: mock(() => Promise.resolve()),
    commitSlot: mock(() => Promise.resolve({ status: 'replayed' as const })),
  } satisfies FullCourtSeasonRepository;

  const result = await advanceFullCourtSeasonSlot(
    { lock, expectedThroughSlot: 0 },
    { repository, simulateSlot: () => outcome },
  );

  expect(result).toEqual(outcome);
  expect(repository.commitSlot).toHaveBeenCalledTimes(1);
});

test('reuses a committed checkpoint while checking for a competing save on failure', async () => {
  const lock = seasonLock();
  const outcome = simulatedSlot(lock);
  const repository = {
    load: mock(() => Promise.resolve(checkpoint(2))),
    listScores: mock(() => Promise.resolve([])),
    create: mock(() => Promise.resolve()),
    commitSlot: mock(() => Promise.resolve({ status: 'committed' as const })),
  } satisfies FullCourtSeasonRepository;
  const input = { lock, expectedThroughSlot: 0, previouslyCommitted: checkpoint(0) };
  const dependencies = { repository, simulateSlot: () => outcome };

  expect(await advanceFullCourtSeasonSlot(input, dependencies)).toEqual(outcome);
  expect(repository.load).toHaveBeenCalledTimes(0);

  repository.commitSlot.mockImplementationOnce(() => Promise.reject(new Error('stale save')));
  expect(await advanceFullCourtSeasonSlot(input, dependencies)).toEqual({
    kind: 'stale',
    completedThroughSlot: 2,
  });
  expect(repository.load).toHaveBeenCalledTimes(1);
});
