import { expect, test } from 'bun:test';
import {
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DEFAULT_TACTICS,
  fullCourtHistoryRecordSchema,
} from '@hoop-rush/data-contracts';
import { fullCourtPlayoffView } from '@hoop-rush/engine';
import { fullCourtHistoryFromSeason } from './history.ts';
import { buildPlayoffRun, finishPlayoffs } from './history-test-support.ts';

test('archives a signed bench aggregate with self-contained season facts', () => {
  const { draft, lock, initialCheckpoint } = buildPlayoffRun({
    runId: 'fc-signed-history',
    scoreStyle: 'signed',
  });
  const finished = finishPlayoffs(lock, initialCheckpoint);
  const record = fullCourtHistoryFromSeason({
    draft,
    coaching: {
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: FULL_COURT_DEFAULT_TACTICS,
    },
    lock,
    checkpoint: finished,
    completedAtIso: '2026-11-24T00:00:00.000Z',
  });
  if (record === null) throw new Error('expected an archived record');
  expect(record.bench).toMatchObject({
    gamesRecorded: CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
    totalBenchPoints: -CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
    averageBenchPoints: -1,
  });
  expect(record.bench.bestGame?.benchPoints).toBe(-1);
  expect(record.seasonFacts.teams).toHaveLength(30);
  expect(record.seasonFacts.playoffs.series).toEqual(fullCourtPlayoffView(lock, finished).series);
  expect(fullCourtHistoryRecordSchema.safeParse(record).success).toBe(true);
});

test('rejects a signed archive whose compact starter evidence is inconsistent', () => {
  const { draft, lock, initialCheckpoint } = buildPlayoffRun({
    runId: 'fc-signed-history',
    scoreStyle: 'signed',
  });
  const finished = finishPlayoffs(lock, initialCheckpoint);
  let corruptedOnce = false;
  const corrupted = {
    ...lock,
    regularScores: lock.regularScores.map((score) => {
      if (corruptedOnce || score.outcome.kind !== 'played') return score;
      const starterPoints = score.outcome.starterPoints;
      if (starterPoints === undefined) return score;
      corruptedOnce = true;
      return {
        ...score,
        outcome: {
          ...score.outcome,
          starterPoints: { ...starterPoints, home: starterPoints.home + 1 },
        },
      };
    }),
  };
  expect(() =>
    fullCourtHistoryFromSeason({
      draft,
      coaching: {
        schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
        tactics: FULL_COURT_DEFAULT_TACTICS,
      },
      lock: corrupted,
      checkpoint: finished,
      completedAtIso: '2026-11-24T00:00:00.000Z',
    }),
  ).toThrow(/must sum to team points/);
});
