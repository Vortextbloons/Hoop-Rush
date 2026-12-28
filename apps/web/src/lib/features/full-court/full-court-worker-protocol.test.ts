import { describe, expect, it } from 'bun:test';
import {
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  idSchema,
  seedSchema,
} from '@hoop-rush/data-contracts';
import {
  fullCourtWorkerAiGamesRequestSchema,
  fullCourtWorkerGameRequestSchema,
  fullCourtWorkerPracticeRequestSchema,
  fullCourtWorkerRequestSchema,
  fullCourtWorkerSlotRequestSchema,
  fullCourtWorkerSlotResultSchema,
  fullCourtWorkerUserSlotRequestSchema,
} from './full-court-worker-protocol';
import { fullCourtTestPlayoffLock, fullCourtTestSeasonLock } from './full-court-test-support';
import type { z } from 'zod';

const LOCK = fullCourtTestSeasonLock();
const PLAYOFFS = fullCourtTestPlayoffLock(LOCK);
const OPENING_FIXTURE = LOCK.season.games[0];
if (OPENING_FIXTURE === undefined) throw new Error('missing opening fixture');
const RUN_ID = LOCK.season.runId;
const DIGEST = LOCK.digest;
const OTHER_RUN_ID = idSchema.parse('other-worker-run');
const OTHER_DIGEST = seedSchema.parse('b'.repeat(32));
const OTHER_DIGEST_2 = seedSchema.parse('c'.repeat(32));
const CHECKPOINT = {
  schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  runId: RUN_ID,
  lockDigest: DIGEST,
  completedThroughSlot: 0,
  healthByTeam: {},
};

const slotRequest = {
  schemaVersion: 1,
  type: 'full-court-simulate-slot',
  requestId: 'req-slot',
  runId: RUN_ID,
  lockDigest: DIGEST,
  lock: LOCK,
  checkpoint: CHECKPOINT,
};
const userSlotRequest = {
  schemaVersion: 1,
  type: 'full-court-simulate-user-slot',
  requestId: 'req-user-slot',
  runId: RUN_ID,
  lockDigest: DIGEST,
  checkpoint: CHECKPOINT,
};
const aiGamesRequest = {
  schemaVersion: 1,
  type: 'full-court-simulate-ai-games',
  requestId: 'req-ai',
  runId: RUN_ID,
  lockDigest: DIGEST,
  lock: LOCK,
  checkpoint: CHECKPOINT,
  gameIds: [OPENING_FIXTURE.gameId],
};
const practiceRequest = {
  schemaVersion: 1,
  type: 'full-court-simulate-practice',
  requestId: 'req-practice',
  runId: RUN_ID,
  lockDigest: DIGEST,
  lock: LOCK,
  seed: DIGEST,
  opponentTeamId: 'opponent-team',
};
const playoffPayload = {
  digest: PLAYOFFS.lock.digest,
  seasonLockDigest: DIGEST,
  seasonLock: LOCK,
  standings: PLAYOFFS.lock.standings,
  initialHealth: PLAYOFFS.lock.initialHealth,
  regularScores: PLAYOFFS.lock.regularScores,
  firstGameDay: PLAYOFFS.lock.firstGameDay,
};
const gameRequest = {
  schemaVersion: 1,
  type: 'full-court-simulate-game',
  requestId: 'req-game',
  runId: RUN_ID,
  lockDigest: PLAYOFFS.lock.digest,
  playoffLock: playoffPayload,
  checkpoint: PLAYOFFS.checkpoint,
};

function issuesOf(schema: z.ZodType, value: unknown) {
  const parsed = schema.safeParse(value);
  expect(parsed.success).toBe(false);
  if (parsed.success) return [];
  return parsed.error.issues.map(({ path, message }) => ({ path, message }));
}

describe('Full Court worker request envelopes', () => {
  it('accepts all five request kinds and their options', () => {
    expect(
      fullCourtWorkerSlotRequestSchema.safeParse({ ...slotRequest, options: { record: true } })
        .success,
    ).toBe(true);
    expect(fullCourtWorkerUserSlotRequestSchema.safeParse(userSlotRequest).success).toBe(true);
    expect(
      fullCourtWorkerAiGamesRequestSchema.safeParse({ ...aiGamesRequest, lock: undefined }).success,
    ).toBe(true);
    expect(fullCourtWorkerPracticeRequestSchema.safeParse(practiceRequest).success).toBe(true);
    expect(
      fullCourtWorkerGameRequestSchema.safeParse({ ...gameRequest, aiOffset: 7, options: {} })
        .success,
    ).toBe(true);
    for (const request of [
      slotRequest,
      userSlotRequest,
      aiGamesRequest,
      practiceRequest,
      gameRequest,
    ]) {
      expect(fullCourtWorkerRequestSchema.safeParse(request).success).toBe(true);
    }
  });

  it('reports checkpoint and season-lock mismatches in the original order', () => {
    const seasonMismatch = {
      runId: OTHER_RUN_ID,
      lockDigest: OTHER_DIGEST,
    };
    const seasonRequests = [
      [fullCourtWorkerSlotRequestSchema, slotRequest],
      [fullCourtWorkerUserSlotRequestSchema, { ...userSlotRequest, lock: LOCK }],
      [fullCourtWorkerAiGamesRequestSchema, aiGamesRequest],
    ] as const;
    for (const [schema, base] of seasonRequests) {
      expect(issuesOf(schema, { ...base, ...seasonMismatch })).toEqual([
        { path: [], message: 'checkpoint run does not match the request' },
        { path: [], message: 'checkpoint lock does not match the request' },
        { path: [], message: 'locked season run does not match the request' },
        { path: [], message: 'locked season digest does not match the request' },
      ]);
    }
    expect(
      issuesOf(fullCourtWorkerPracticeRequestSchema, { ...practiceRequest, ...seasonMismatch }),
    ).toEqual([
      { path: [], message: 'locked season run does not match the practice request' },
      { path: [], message: 'locked season digest does not match the practice request' },
    ]);
    expect(
      issuesOf(fullCourtWorkerGameRequestSchema, {
        ...gameRequest,
        runId: OTHER_RUN_ID,
        lockDigest: OTHER_DIGEST_2,
        playoffLock: {
          ...playoffPayload,
          digest: OTHER_DIGEST,
          seasonLockDigest: OTHER_DIGEST_2,
        },
      }),
    ).toEqual([
      { path: [], message: 'checkpoint run does not match the request' },
      { path: [], message: 'checkpoint lock does not match the request' },
      { path: [], message: 'playoff lock does not match the request' },
      { path: [], message: 'locked season run does not match the request' },
      { path: [], message: 'locked season digest does not match the playoff inputs' },
    ]);
  });

  it('keeps result decision validation on the shared fixture schema', () => {
    const slotResult = (outcome: unknown) =>
      fullCourtWorkerSlotResultSchema.safeParse({
        schemaVersion: 1,
        type: 'full-court-slot-result',
        requestId: 'req-result',
        outcome,
      });
    expect(slotResult({ kind: 'season-complete' }).success).toBe(true);
    expect(
      slotResult({ kind: 'decision', reason: 'confirm-forfeit', fixture: OPENING_FIXTURE }).success,
    ).toBe(true);
    expect(slotResult({ kind: 'decision', reason: 'confirm-forfeit', fixture: {} }).success).toBe(
      false,
    );
  });
});
