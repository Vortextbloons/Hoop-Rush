/* eslint-disable @typescript-eslint/await-thenable, @typescript-eslint/no-confusing-void-expression -- bun-types declares .resolves/.rejects matchers as void; Bun docs require awaiting them */
import { describe, expect, it } from 'bun:test';
import {
  FULL_COURT_HEALTH_PROFILE_VERSION,
  fullCourtHealthProfileSetSchema,
  idSchema,
  seedSchema,
  type FullCourtCoachingRule,
  type FullCourtHealthProfileSet,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  createFullCourtSeasonCheckpoint,
  fullCourtTrainingCampSeed,
  lockFullCourtRegularSeason,
  prepareFullCourtPlayoffAiGame,
  simulateFullCourtAiGames,
  simulateFullCourtPlayoffGame,
  simulateFullCourtSeasonSlot,
  simulateFullCourtTrainingCamp,
  simulateFullCourtUserSlot,
  type FullCourtRegularSeason,
  type FullCourtSeasonSlotOptions,
} from '@hoop-rush/engine';
import {
  fullCourtWorkerGameRequestSchema,
  type FullCourtWorkerMessage,
} from './full-court-worker-protocol';
import { createFullCourtWorkerRunner } from './full-court-worker-runner';
import { fullCourtTestPlayoffLock, fullCourtTestSeasonLock } from './full-court-test-support';

class FakeWorker {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: unknown): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>);
  }

  asWorker(): Worker {
    return this as unknown as Worker;
  }
}

const LOCK = fullCourtTestSeasonLock();
const PLAYOFFS = fullCourtTestPlayoffLock(LOCK);
const CHECKPOINT = createFullCourtSeasonCheckpoint(LOCK);

function slotResult(requestId: string): FullCourtWorkerMessage {
  return {
    schemaVersion: 1,
    type: 'full-court-slot-result',
    requestId,
    outcome: { kind: 'season-complete' },
  };
}

function gameResult(requestId: string): FullCourtWorkerMessage {
  return {
    schemaVersion: 1,
    type: 'full-court-game-result',
    requestId,
    outcome: { kind: 'playoffs-complete' },
  };
}

function errorMessage(requestId: string): FullCourtWorkerMessage {
  return {
    schemaVersion: 1,
    type: 'full-court-error',
    requestId,
    code: 'internal',
    message: 'boom',
  };
}

function requestIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `full-court-test-${String(next)}`;
  };
}

function postedRequest(fake: FakeWorker, index: number): Record<string, unknown> {
  const request = fake.posted[index];
  if (typeof request !== 'object' || request === null) throw new Error('missing request');
  return request as Record<string, unknown>;
}

const CATALOG_HASH = 'a'.repeat(64);

function profilesOf(season: FullCourtRegularSeason): FullCourtHealthProfileSet {
  const players: Record<string, unknown> = {};
  for (const team of season.teams) {
    for (const player of team.roster) {
      if (player.playerVersionId === undefined) throw new Error('Missing test player version');
      players[player.playerVersionId] = {
        cohortId: 'test-cohort',
        episodesPer10kAppearances: 100,
        playerEvidence: { source: 'population' },
      };
    }
  }
  return fullCourtHealthProfileSetSchema.parse({
    version: FULL_COURT_HEALTH_PROFILE_VERSION,
    catalogHash: CATALOG_HASH,
    evidenceHash: 'b'.repeat(64),
    cohorts: { 'test-cohort': { observedAppearances: 1_000, durationCounts: [1, 0, 0, 0] } },
    players,
  });
}

function installWorkerLanes(hardwareConcurrency: number): {
  readonly workers: FakeWorker[];
  restore(): void;
} {
  const workers: FakeWorker[] = [];
  const originalWorker = (globalThis as { Worker?: typeof Worker }).Worker;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  class PoolWorker extends FakeWorker {
    constructor() {
      super();
      workers.push(this);
    }
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { hardwareConcurrency },
  });
  (globalThis as { Worker?: typeof Worker }).Worker = PoolWorker as unknown as typeof Worker;
  return {
    workers,
    restore() {
      (globalThis as { Worker?: typeof Worker }).Worker = originalWorker;
      if (originalNavigator === undefined)
        delete (globalThis as { navigator?: Navigator }).navigator;
      else Object.defineProperty(globalThis, 'navigator', originalNavigator);
    },
  };
}

describe('FullCourtWorkerRunner', () => {
  it('prefetches independent playoff games and appends them in serial bracket order', async () => {
    const harness = installWorkerLanes(7);
    const runner = createFullCourtWorkerRunner({ newRequestId: requestIds() });
    try {
      let checkpoint = PLAYOFFS.checkpoint;
      const engine = createEngineContext();
      let preparedGames = 0;
      let primaryGames = 0;
      for (let index = 0; index < 32; index += 1) {
        const pending = runner.simulateGame(PLAYOFFS.lock, checkpoint);
        for (const fake of harness.workers) {
          for (const posted of fake.posted.splice(0)) {
            const request = fullCourtWorkerGameRequestSchema.parse(posted);
            const envelope = {
              schemaVersion: 1,
              requestId: request.requestId,
            } as const;
            if (request.aiOffset === undefined) {
              primaryGames += 1;
              fake.emit({
                ...envelope,
                type: 'full-court-game-result',
                outcome: simulateFullCourtPlayoffGame(
                  PLAYOFFS.lock,
                  request.checkpoint,
                  engine,
                  request.options,
                ),
              } satisfies FullCourtWorkerMessage);
            } else {
              preparedGames += 1;
              fake.emit({
                ...envelope,
                type: 'full-court-prepared-game-result',
                result: prepareFullCourtPlayoffAiGame(
                  PLAYOFFS.lock,
                  request.checkpoint,
                  engine,
                  request.aiOffset,
                ),
              } satisfies FullCourtWorkerMessage);
            }
          }
        }
        const outcome = await pending;
        expect(outcome).toEqual(simulateFullCourtPlayoffGame(PLAYOFFS.lock, checkpoint, engine));
        if (outcome.kind !== 'simulated') throw new Error('Expected a playoff game');
        checkpoint = outcome.checkpoint;
      }
      expect(preparedGames).toBeGreaterThan(16);
      expect(primaryGames).toBeLessThan(16);
    } finally {
      runner.dispose();
      harness.restore();
    }
  });

  it('keeps season simulation on one worker with two reported cores', async () => {
    const harness = installWorkerLanes(2);
    const runner = createFullCourtWorkerRunner({ newRequestId: requestIds() });
    try {
      const result = runner.simulateSlot(LOCK, CHECKPOINT);
      expect(harness.workers).toHaveLength(1);
      const worker = harness.workers[0];
      if (worker === undefined) throw new Error('Missing season worker');
      expect(postedRequest(worker, 0).type).toBe('full-court-simulate-slot');
      runner.dispose();
      await expect(result).rejects.toThrow('disposed');
    } finally {
      runner.dispose();
      harness.restore();
    }
  });

  it('sends the locked season once and references it by run and digest later', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const first = runner.simulateSlot(LOCK, CHECKPOINT);
    expect(postedRequest(fake, 0)).toMatchObject({
      type: 'full-court-simulate-slot',
      runId: LOCK.season.runId,
      lockDigest: LOCK.digest,
      lock: LOCK,
    });
    fake.emit(slotResult('full-court-test-1'));
    await expect(first).resolves.toMatchObject({ kind: 'season-complete' });

    const second = runner.simulateSlot(LOCK, CHECKPOINT);
    expect(postedRequest(fake, 1)).toMatchObject({
      type: 'full-court-simulate-slot',
      runId: LOCK.season.runId,
      lockDigest: LOCK.digest,
    });
    expect(postedRequest(fake, 1)).not.toHaveProperty('lock');
    fake.emit(slotResult('full-court-test-2'));
    await second;

    const changed = { ...LOCK, digest: seedSchema.parse('b'.repeat(32)) };
    const third = runner.simulateSlot(changed, {
      ...CHECKPOINT,
      lockDigest: changed.digest,
    });
    expect(postedRequest(fake, 2)).toHaveProperty('lock', changed);
    fake.emit(slotResult('full-court-test-3'));
    await third;

    const otherRun = {
      ...LOCK,
      season: { ...LOCK.season, runId: idSchema.parse('full-court-other-run') },
      digest: seedSchema.parse('c'.repeat(32)),
    };
    const fourth = runner.simulateSlot(otherRun, {
      ...CHECKPOINT,
      runId: otherRun.season.runId,
      lockDigest: otherRun.digest,
    });
    expect(postedRequest(fake, 3)).toHaveProperty('lock', otherRun);
    fake.emit(slotResult('full-court-test-4'));
    await fourth;
  });

  it('returns a rest or forfeit decision before dispatching any AI lane job', async () => {
    const harness = installWorkerLanes(4);
    try {
      const runner = createFullCourtWorkerRunner({ newRequestId: requestIds() });
      const fixture = LOCK.season.games.find(
        (game) =>
          game.slot === 1 &&
          (game.homeTeamId === LOCK.season.userTeamId ||
            game.awayTeamId === LOCK.season.userTeamId),
      );
      if (fixture === undefined) throw new Error('missing opening fixture');

      const rest = runner.simulateSlot(LOCK, CHECKPOINT);
      const main = harness.workers[0];
      if (main === undefined) throw new Error('missing main worker');
      const restRequest = postedRequest(main, 0);
      expect(restRequest.type).toBe('full-court-simulate-user-slot');
      main.emit({
        schemaVersion: 1,
        type: 'full-court-user-slot-result',
        requestId: restRequest.requestId as string,
        outcome: { kind: 'decision', reason: 'rest-conflict', fixture },
      });
      await expect(rest).resolves.toMatchObject({ kind: 'decision', reason: 'rest-conflict' });
      // Only the main worker was ever created: no AI lane ran for the decision.
      expect(harness.workers).toHaveLength(1);

      const forfeit = runner.simulateSlot(LOCK, CHECKPOINT);
      const forfeitRequest = postedRequest(main, 1);
      main.emit({
        schemaVersion: 1,
        type: 'full-court-user-slot-result',
        requestId: forfeitRequest.requestId as string,
        outcome: { kind: 'decision', reason: 'confirm-forfeit', fixture },
      });
      await expect(forfeit).resolves.toMatchObject({ kind: 'decision', reason: 'confirm-forfeit' });
      expect(harness.workers).toHaveLength(1);
      runner.dispose();
    } finally {
      harness.restore();
    }
  });

  it('starts batch AI fixtures alongside the user game and assembles the same result', async () => {
    const harness = installWorkerLanes(4);
    try {
      const runner = createFullCourtWorkerRunner({ newRequestId: requestIds() });
      const profiles = profilesOf(LOCK.season);
      const lock = lockFullCourtRegularSeason(LOCK.season, {
        profiles,
        catalogAssetHash: CATALOG_HASH,
      });
      const checkpoint = createFullCourtSeasonCheckpoint(lock);
      const options: FullCourtSeasonSlotOptions = {
        perkEffects: {
          campFocus: 'conditioning',
          sportsScience: true,
          insurance: true,
          homeFortress: true,
        },
      };

      const pending = runner.simulateSlot(lock, checkpoint, options, true);
      const main = harness.workers[0];
      if (main === undefined) throw new Error('missing main worker');
      const userRequest = postedRequest(main, 0);
      expect(userRequest).toMatchObject({
        type: 'full-court-simulate-user-slot',
        lock: { digest: lock.digest, injuryProfiles: { catalogHash: CATALOG_HASH } },
        options,
      });
      expect(harness.workers).toHaveLength(3);
      expect(harness.workers.slice(1).map((lane) => postedRequest(lane, 0).type)).toEqual([
        'full-court-simulate-ai-games',
        'full-court-simulate-ai-games',
      ]);
      await expect(runner.simulateSlot(lock, checkpoint, options, true)).rejects.toThrow(
        'already running',
      );
      const userOutcome = simulateFullCourtUserSlot(
        lock,
        checkpoint,
        createEngineContext(),
        options,
      );
      expect(userOutcome.kind).toBe('user-ready');
      main.emit({
        schemaVersion: 1,
        type: 'full-court-user-slot-result',
        requestId: userRequest.requestId as string,
        outcome: userOutcome,
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      const lanes = harness.workers.slice(1);
      expect(lanes).toHaveLength(2);
      expect(lanes.every((lane) => lane.posted.length === 1)).toBe(true);
      const chunkSizes = [];
      for (const lane of [...lanes, main]) {
        const request = postedRequest(lane, lane === main ? 1 : 0);
        expect(request).toMatchObject({
          type: 'full-court-simulate-ai-games',
        });
        if (lane === main) expect(request).not.toHaveProperty('lock');
        else expect(request).toHaveProperty('lock.digest', lock.digest);
        chunkSizes.push((request.gameIds as string[]).length);
        const chunk = simulateFullCourtAiGames(
          lock,
          checkpoint,
          request.gameIds as string[],
          createEngineContext(),
        );
        lane.emit({
          schemaVersion: 1,
          type: 'full-court-ai-games-result',
          requestId: request.requestId as string,
          chunk,
        });
      }

      expect(chunkSizes).toEqual([5, 5, 4]);
      const expected = simulateFullCourtSeasonSlot(
        lock,
        checkpoint,
        createEngineContext(),
        options,
      );
      await expect(pending).resolves.toEqual(expected);
      runner.dispose();
    } finally {
      harness.restore();
    }
  });

  it('discards batches started before a user decision and can retry the slot', async () => {
    const harness = installWorkerLanes(3);
    const runner = createFullCourtWorkerRunner({ newRequestId: requestIds() });
    try {
      const pending = runner.simulateSlot(LOCK, CHECKPOINT, {}, true);
      const [main, auxiliary] = harness.workers;
      const fixture = LOCK.season.games.find(
        (game) =>
          game.slot === 1 &&
          (game.homeTeamId === LOCK.season.userTeamId ||
            game.awayTeamId === LOCK.season.userTeamId),
      );
      if (main === undefined || auxiliary === undefined || fixture === undefined)
        throw new Error('missing workers or fixture');
      const outcome = { kind: 'decision', reason: 'confirm-forfeit', fixture } as const;
      main.emit({
        schemaVersion: 1,
        type: 'full-court-user-slot-result',
        requestId: postedRequest(main, 0).requestId,
        outcome,
      });
      await expect(pending).resolves.toEqual(outcome);
      expect(auxiliary.terminated).toBe(true);
      expect(main.posted).toHaveLength(1);

      const retry = runner.simulateSlot(LOCK, CHECKPOINT, {}, true);
      const nextAuxiliary = harness.workers[2];
      if (nextAuxiliary === undefined) throw new Error('missing replacement worker');
      expect(postedRequest(nextAuxiliary, 0)).toHaveProperty('lock.digest', LOCK.digest);
      main.emit({
        schemaVersion: 1,
        type: 'full-court-user-slot-result',
        requestId: postedRequest(main, 1).requestId,
        outcome,
      });
      await expect(retry).resolves.toEqual(outcome);
    } finally {
      runner.dispose();
      harness.restore();
    }
  });

  it('validates and forwards ordered coaching rules in slot options', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const userTeam = LOCK.season.teams.find(({ teamId }) => teamId === LOCK.season.userTeamId);
    if (userTeam === undefined) throw new Error('missing user team');
    const rules: FullCourtCoachingRule[] = [
      {
        ruleId: 'closing',
        kind: 'closing-lineup',
        secondsRemainingMax: 360,
        scoreMarginMax: 8,
        lineup: userTeam.roster.slice(0, 5).map(({ playerId }) => playerId),
      },
    ];
    const pending = runner.simulateSlot(LOCK, CHECKPOINT, { rules });
    expect(postedRequest(fake, 0)).toMatchObject({ options: { rules } });
    fake.emit(slotResult('full-court-test-1'));
    await pending;

    const invalid = runner.simulateSlot(LOCK, CHECKPOINT, {
      rules: [
        {
          ruleId: 'bad',
          kind: 'foul-trouble',
          playerId: 'p1',
          foulLimit: 9,
        } as unknown as FullCourtCoachingRule,
      ],
    });
    await expect(invalid).rejects.toThrow('invalid full court worker request');
  });

  it('validates and forwards an offensive hierarchy in slot options', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const userTeam = LOCK.season.teams.find(({ teamId }) => teamId === LOCK.season.userTeamId);
    if (userTeam === undefined) throw new Error('missing user team');
    const hierarchy = {
      primaryPlayerId: userTeam.roster[0]?.playerId ?? '',
      secondaryPlayerId: userTeam.roster[1]?.playerId ?? '',
      floorGeneralPlayerId: userTeam.roster[2]?.playerId ?? '',
    };
    const pending = runner.simulateSlot(LOCK, CHECKPOINT, { hierarchy });
    expect(postedRequest(fake, 0)).toMatchObject({ options: { hierarchy } });
    fake.emit(slotResult('full-court-test-1'));
    await pending;

    const duplicated = runner.simulateSlot(LOCK, CHECKPOINT, {
      hierarchy: { primaryPlayerId: 'p1', secondaryPlayerId: 'p1' },
    });
    await expect(duplicated).rejects.toThrow('invalid full court worker request');

    const empty = runner.simulateSlot(LOCK, CHECKPOINT, { hierarchy: {} });
    await expect(empty).rejects.toThrow('invalid full court worker request');
  });

  it('validates and forwards a star-staggering rotation through slot, playoff, and practice jobs', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const rotation = { staggerStars: true };

    const slot = runner.simulateSlot(LOCK, CHECKPOINT, { rotation });
    expect(postedRequest(fake, 0)).toMatchObject({ options: { rotation } });
    fake.emit(slotResult('full-court-test-1'));
    await slot;

    const game = runner.simulateGame(PLAYOFFS.lock, PLAYOFFS.checkpoint, { rotation });
    expect(postedRequest(fake, 1)).toMatchObject({ options: { rotation } });
    fake.emit(gameResult('full-court-test-2'));
    await game;

    const fixture = LOCK.season.games.find(
      (entry) =>
        entry.slot === 1 &&
        (entry.homeTeamId === LOCK.season.userTeamId ||
          entry.awayTeamId === LOCK.season.userTeamId),
    );
    if (fixture === undefined) throw new Error('missing opening fixture');
    const opponentTeamId =
      fixture.homeTeamId === LOCK.season.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
    const seed = fullCourtTrainingCampSeed(LOCK.season.runSeed, 'fcs-stagger-test');
    const report = simulateFullCourtTrainingCamp(
      LOCK.season,
      { seed, opponentTeamId, rotation },
      createEngineContext(),
    );
    const simulatePractice = runner.simulatePractice?.bind(runner);
    if (simulatePractice === undefined) throw new Error('practice runner is unavailable');
    const practice = simulatePractice(LOCK, {
      seed,
      opponentTeamId,
      options: { rotation },
    });
    expect(postedRequest(fake, 2)).toMatchObject({
      type: 'full-court-simulate-practice',
      options: { rotation },
    });
    fake.emit({
      schemaVersion: 1,
      type: 'full-court-practice-result',
      requestId: 'full-court-test-3',
      report,
    });
    await practice;

    const invalid = runner.simulateSlot(LOCK, CHECKPOINT, {
      rotation: { staggerStars: 'yes' } as unknown as { staggerStars: boolean },
    });
    await expect(invalid).rejects.toThrow('invalid full court worker request');
  });

  it('bootstraps playoff inputs with the season lock, then only references the cache', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const first = runner.simulateGame(PLAYOFFS.lock, PLAYOFFS.checkpoint);
    const request = postedRequest(fake, 0);
    expect(request).toMatchObject({
      type: 'full-court-simulate-game',
      runId: LOCK.season.runId,
      lockDigest: PLAYOFFS.lock.digest,
    });
    expect(request.playoffLock).toMatchObject({
      digest: PLAYOFFS.lock.digest,
      seasonLockDigest: LOCK.digest,
      seasonLock: LOCK,
    });
    fake.emit(gameResult('full-court-test-1'));
    await expect(first).resolves.toMatchObject({ kind: 'playoffs-complete' });

    const second = runner.simulateGame(PLAYOFFS.lock, PLAYOFFS.checkpoint);
    expect(postedRequest(fake, 1)).not.toHaveProperty('playoffLock');
    fake.emit(gameResult('full-court-test-2'));
    await second;

    // The playoff bootstrap hydrated the season too, so a later slot reuses it.
    const slot = runner.simulateSlot(LOCK, CHECKPOINT);
    expect(postedRequest(fake, 2)).not.toHaveProperty('lock');
    fake.emit(slotResult('full-court-test-3'));
    await slot;
  });

  it('omits the nested season lock after a slot already hydrated it', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const slot = runner.simulateSlot(LOCK, CHECKPOINT);
    fake.emit(slotResult('full-court-test-1'));
    await slot;

    const game = runner.simulateGame(PLAYOFFS.lock, PLAYOFFS.checkpoint);
    const request = postedRequest(fake, 1);
    expect(request.playoffLock).toMatchObject({
      digest: PLAYOFFS.lock.digest,
      seasonLockDigest: LOCK.digest,
    });
    expect(
      (request.playoffLock as Record<string, unknown> | undefined)?.seasonLock,
    ).toBeUndefined();
    fake.emit(gameResult('full-court-test-2'));
    await game;
  });

  it('rehydrates after a worker error and rejects concurrent jobs', async () => {
    let current = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => current.asWorker(),
      newRequestId: requestIds(),
    });
    const failed = runner.simulateSlot(LOCK, CHECKPOINT);
    const concurrent = runner.simulateSlot(LOCK, CHECKPOINT);
    await expect(concurrent).rejects.toThrow('a full court job is already running');
    current.emit(errorMessage('full-court-test-1'));
    await expect(failed).rejects.toThrow('internal: boom');
    expect(current.terminated).toBe(true);

    const replacement = new FakeWorker();
    current = replacement;
    const next = runner.simulateSlot(LOCK, CHECKPOINT);
    expect(postedRequest(replacement, 0)).toHaveProperty('lock', LOCK);
    replacement.emit(slotResult(postedRequest(replacement, 0).requestId as string));
    await next;
  });

  it('sends the locked season with a practice request and returns the compact report', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const fixture = LOCK.season.games.find(
      (game) =>
        game.slot === 1 &&
        (game.homeTeamId === LOCK.season.userTeamId || game.awayTeamId === LOCK.season.userTeamId),
    );
    if (fixture === undefined) throw new Error('missing opening fixture');
    const opponentTeamId =
      fixture.homeTeamId === LOCK.season.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
    const seed = fullCourtTrainingCampSeed(LOCK.season.runSeed, 'fcs-practice-test');
    const report = simulateFullCourtTrainingCamp(
      LOCK.season,
      { seed, opponentTeamId },
      createEngineContext(),
    );
    const simulatePractice = runner.simulatePractice?.bind(runner);
    if (simulatePractice === undefined) throw new Error('practice runner is unavailable');
    const pending = simulatePractice(LOCK, { seed, opponentTeamId });
    expect(postedRequest(fake, 0)).toMatchObject({
      type: 'full-court-simulate-practice',
      runId: LOCK.season.runId,
      lockDigest: LOCK.digest,
      lock: LOCK,
      seed,
      opponentTeamId,
    });
    fake.emit({
      schemaVersion: 1,
      type: 'full-court-practice-result',
      requestId: 'full-court-test-1',
      report,
    });
    await expect(pending).resolves.toEqual(report);

    const second = simulatePractice(LOCK, { seed, opponentTeamId });
    expect(postedRequest(fake, 1)).not.toHaveProperty('lock');
    fake.emit({
      schemaVersion: 1,
      type: 'full-court-practice-result',
      requestId: 'full-court-test-2',
      report,
    });
    await second;
  });

  it('disposes the worker and rejects an in-flight job', async () => {
    const fake = new FakeWorker();
    const runner = createFullCourtWorkerRunner({
      createWorker: () => fake.asWorker(),
      newRequestId: requestIds(),
    });
    const pending = runner.simulateGame(PLAYOFFS.lock, PLAYOFFS.checkpoint);
    runner.dispose();
    await expect(pending).rejects.toThrow('disposed');
    expect(fake.terminated).toBe(true);
  });
});
