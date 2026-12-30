import { expect, test } from 'bun:test';
import {
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  CAP_RUSH_PLAYOFF_ROUNDS,
  CAP_RUSH_SERIES_WINS,
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DEFAULT_TACTICS,
  type FullCourtCoachingPlan,
  type FullCourtHistoryRecord,
} from '@hoop-rush/data-contracts';
import {
  archiveFullCourtRun,
  fullCourtHistoryFromSeason,
  type FullCourtHistoryRepository,
} from './history.ts';
import { buildPlayoffRun, finishPlayoffs } from './history-test-support.ts';

test('returns null before finals finish and reconciles teamBonusPoints + Bench Mob after completion', async () => {
  const { draft, lock, initialCheckpoint } = buildPlayoffRun({ userQualifies: true });
  const coaching: FullCourtCoachingPlan = {
    schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
    tactics: FULL_COURT_DEFAULT_TACTICS,
  };
  expect(
    fullCourtHistoryFromSeason({
      draft,
      coaching,
      lock,
      checkpoint: initialCheckpoint,
      completedAtIso: '2026-10-01T00:00:00.000Z',
    }),
  ).toBeNull();

  const finished = finishPlayoffs(lock, initialCheckpoint);
  const stored = new Map<string, FullCourtHistoryRecord>();
  let saveCalls = 0;
  const repo: FullCourtHistoryRepository = {
    load(runId) {
      return Promise.resolve(stored.get(runId) ?? null);
    },
    list() {
      return Promise.resolve([...stored.values()]);
    },
    save(record) {
      saveCalls += 1;
      if (stored.has(record.runId)) return Promise.resolve('existing');
      stored.set(record.runId, record);
      return Promise.resolve('saved');
    },
  };

  const first = await archiveFullCourtRun(
    {
      draft,
      coaching,
      lock,
      checkpoint: finished,
      completedAtIso: '2026-10-02T00:00:00.000Z',
    },
    repo,
  );
  expect(first).not.toBeNull();
  expect(first?.draft.variant).toBe('standard');
  expect(first?.regularSeason.wins).toBe(CAP_RUSH_CONFERENCE_GAMES_PER_TEAM);
  expect(first?.playoffs.status).toBe('champion');
  expect(first?.playoffs.seriesWon).toBe(CAP_RUSH_PLAYOFF_ROUNDS);
  // Bench scored 50 against 66 starter + 4 teamBonus = 120 team points; >=50 triggers Bench Mob.
  expect(first?.achievements).toContain('bench-mob');
  expect(first?.achievementEvidence?.['bench-mob']).toContain('Bench scored');
  expect(first?.regularSeason).toMatchObject({
    wins: CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
    losses: 0,
    pointDifferential: 30 * CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  });
  expect(first?.bench.gamesRecorded).toBe(CAP_RUSH_CONFERENCE_GAMES_PER_TEAM);
  expect(first?.seasonFacts.teams).toHaveLength(30);
  expect(first?.seasonFacts.versions.catalogAssetHash).toMatch(/^[0-9a-f]{64}$/);
  expect(first?.seasonFacts.versions.profileDigest).toMatch(/^[0-9a-f]{64}$/);
  expect(first?.seasonFacts.standings.qualifiedTeamIds).toHaveLength(16);
  expect(first?.seasonFacts.awards.mvp.id).toBe('mvp');
  expect(first?.seasonFacts.playoffs.championTeamId).toBe(first?.playoffs.championTeamId);
  expect(saveCalls).toBe(1);

  // Resume call returns the archived record without rewriting.
  const resumed = await archiveFullCourtRun(
    {
      draft,
      coaching,
      lock,
      checkpoint: finished,
      completedAtIso: '2026-10-09T00:00:00.000Z',
    },
    repo,
  );
  expect(resumed).toEqual(first);
  expect(saveCalls).toBe(1);
});

test('records non-qualified runs once the bracket finishes', () => {
  const { draft, lock, initialCheckpoint } = buildPlayoffRun({ userQualifies: false });
  const finished = finishPlayoffs(lock, initialCheckpoint);
  const record = fullCourtHistoryFromSeason({
    draft,
    coaching: {
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: FULL_COURT_DEFAULT_TACTICS,
    },
    lock,
    checkpoint: finished,
    completedAtIso: '2026-10-03T00:00:00.000Z',
  });
  expect(record?.playoffs.status).toBe('not-qualified');
  expect(record?.playoffs.seriesWon).toBe(0);
  expect(record?.playoffs.eliminatedRound).toBeNull();
  expect(record?.playoffs.championTeamId).not.toBe(record?.teamId);
  expect(record?.achievements).toContain('bench-mob');
  expect(CAP_RUSH_SERIES_WINS).toBe(4);
});

test('numbers user playoff bench games by user games played rather than total bracket games', () => {
  const { draft, lock, initialCheckpoint } = buildPlayoffRun({ userQualifies: true });
  const finished = finishPlayoffs(lock, initialCheckpoint, {
    userBenchPoints: (checkpointGameIndex) => (checkpointGameIndex >= 40 ? 60 : 40),
  });
  expect(finished.games.length).toBeGreaterThan(40);
  const record = fullCourtHistoryFromSeason({
    draft,
    coaching: {
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: FULL_COURT_DEFAULT_TACTICS,
    },
    lock,
    checkpoint: finished,
    completedAtIso: '2026-10-04T00:00:00.000Z',
  });
  expect(record?.bench.bestGame?.benchPoints).toBe(60);
  expect(record?.bench.bestGame?.gameNumber).toBeGreaterThan(CAP_RUSH_CONFERENCE_GAMES_PER_TEAM);
  expect(record?.bench.bestGame?.gameNumber).toBeLessThanOrEqual(
    CAP_RUSH_CONFERENCE_GAMES_PER_TEAM + CAP_RUSH_PLAYOFF_ROUNDS * (CAP_RUSH_SERIES_WINS * 2 - 1),
  );
});
