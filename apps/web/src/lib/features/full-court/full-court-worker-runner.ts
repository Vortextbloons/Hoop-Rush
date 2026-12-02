import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  NBA_TEAM_COUNT,
  canonicalJson,
  type FullCourtPlayoffScore,
  type FullCourtPlayoffCheckpoint,
  type FullCourtPracticeReport,
  type FullCourtSeasonCheckpoint,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  assembleFullCourtSlot,
  fullCourtIndependentPlayoffFixtures,
  type prepareFullCourtPlayoffAiGame,
  type FullCourtAiGameChunk,
  type FullCourtPlayoffGameOutcome,
  type FullCourtPlayoffLock,
  type FullCourtSeasonLock,
  type FullCourtSeasonSlotOptions,
  type FullCourtSeasonSlotOutcome,
  type FullCourtTrainingCampOptions,
  type FullCourtUserSlotOutcome,
} from '@hoop-rush/engine';
import { newRequestId } from '#lib/ids.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';
import {
  FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
  fullCourtWorkerMessageSchema,
  fullCourtWorkerRequestSchema,
  type FullCourtWorkerAiGamesRequestInput,
  type FullCourtWorkerGameRequestInput,
  type FullCourtWorkerMessage,
  type FullCourtWorkerPlayoffPayloadInput,
  type FullCourtWorkerPracticeRequestInput,
  type FullCourtWorkerRequestInput,
  type FullCourtWorkerSlotRequestInput,
  type FullCourtWorkerUserSlotRequestInput,
} from './full-court-worker-protocol';

export interface FullCourtWorkerRunnerOptions {
  createWorker?: () => Worker;
  newRequestId?: () => string;
}

export interface FullCourtWorkerRunner {
  simulateSlot(
    lock: FullCourtSeasonLock,
    checkpoint: FullCourtSeasonCheckpoint,
    options?: FullCourtSeasonSlotOptions,
    overlapAiGames?: boolean,
  ): Promise<FullCourtSeasonSlotOutcome>;
  simulateGame(
    lock: FullCourtPlayoffLock,
    checkpoint: FullCourtPlayoffCheckpoint,
    options?: FullCourtSeasonSlotOptions,
  ): Promise<FullCourtPlayoffGameOutcome>;
  simulatePractice?(
    lock: FullCourtSeasonLock,
    input: {
      readonly seed: Seed;
      readonly opponentTeamId: string;
      readonly options?: FullCourtTrainingCampOptions;
    },
  ): Promise<FullCourtPracticeReport>;
  dispose(): void;
}

function defaultWorker(): Worker {
  return new Worker(new URL('../../../workers/full-court-worker.ts', import.meta.url), {
    type: 'module',
  });
}

interface HydratedSeason {
  readonly runId: string;
  readonly digest: Seed;
}

interface HydratedPlayoffs extends HydratedSeason {
  readonly seasonDigest: Seed;
}

interface AuxLane {
  readonly transport: StreamingWorkerRunner<FullCourtWorkerMessage>;
  hydratedSeason: HydratedSeason | null;
  hydratedPlayoffs: HydratedPlayoffs | null;
}

interface PreparedPlayoffGame {
  readonly base: FullCourtPlayoffCheckpoint;
  readonly index: number;
  readonly result: Promise<ReturnType<typeof prepareFullCourtPlayoffAiGame> | null>;
}

class BrowserFullCourtWorkerRunner implements FullCourtWorkerRunner {
  private readonly transport: StreamingWorkerRunner<FullCourtWorkerMessage>;
  private readonly lanes: AuxLane[] = [];
  private readonly nextRequestId: () => string;
  private hydratedSeason: HydratedSeason | null = null;
  private hydratedPlayoffs: HydratedPlayoffs | null = null;
  private readonly preparedPlayoffs = new Map<string, PreparedPlayoffGame>();
  private awaitingPreparedPlayoff = false;
  private generation = 0;

  constructor(options: FullCourtWorkerRunnerOptions) {
    this.nextRequestId = options.newRequestId ?? (() => newRequestId('full-court'));
    const create = options.createWorker ?? defaultWorker;
    const createTransport = () =>
      new StreamingWorkerRunner({
        createWorker: create,
        responseSchema: fullCourtWorkerMessageSchema,
        invalidMessage: 'the full court worker sent an unrecognised message',
        crashed: 'the full court worker crashed',
      });
    this.transport = createTransport();
    if (
      options.createWorker === undefined &&
      typeof navigator !== 'undefined' &&
      navigator.hardwareConcurrency > 2
    ) {
      const auxCount = Math.min(5, navigator.hardwareConcurrency - 2);
      for (let index = 0; index < auxCount; index += 1) {
        this.lanes.push({
          transport: createTransport(),
          hydratedSeason: null,
          hydratedPlayoffs: null,
        });
      }
    }
  }

  simulateSlot(
    lock: FullCourtSeasonLock,
    checkpoint: FullCourtSeasonCheckpoint,
    options: FullCourtSeasonSlotOptions = {},
    overlapAiGames = false,
  ): Promise<FullCourtSeasonSlotOutcome> {
    if (
      this.awaitingPreparedPlayoff ||
      this.transport.busy ||
      this.lanes.some(({ transport }) => transport.busy)
    ) {
      return Promise.reject(new Error('a full court job is already running'));
    }
    if (
      this.lanes.length > 0 &&
      checkpoint.completedThroughSlot < NBA_REGULAR_SEASON_GAMES_PER_TEAM
    ) {
      return this.simulateSlotParallel(lock, checkpoint, options, overlapAiGames);
    }
    return this.runSingleSlot(lock, checkpoint, options);
  }

  private async simulateSlotParallel(
    lock: FullCourtSeasonLock,
    checkpoint: FullCourtSeasonCheckpoint,
    options: FullCourtSeasonSlotOptions,
    overlapAiGames: boolean,
  ): Promise<FullCourtSeasonSlotOutcome> {
    const slot = checkpoint.completedThroughSlot + 1;
    const entries = lock.season.games.filter((game) => game.slot === slot);
    const userTeamId = lock.season.userTeamId;
    const aiGameIds = entries
      .filter((game) => game.homeTeamId !== userTeamId && game.awayTeamId !== userTeamId)
      .map((game) => game.gameId);
    if (entries.length !== NBA_TEAM_COUNT / 2 || aiGameIds.length !== entries.length - 1) {
      // Fall back to single-worker validation if the schedule is malformed.
      return this.runSingleSlot(lock, checkpoint, options);
    }
    const runId = lock.season.runId;
    const generation = this.generation;
    const includeUserLock = !this.seasonIsHydrated(runId, lock.digest);
    const userRequest: FullCourtWorkerUserSlotRequestInput = {
      schemaVersion: FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
      type: 'full-court-simulate-user-slot',
      requestId: this.nextRequestId(),
      runId,
      lockDigest: lock.digest,
      ...(includeUserLock ? { lock } : {}),
      checkpoint,
      options,
    };

    const userJob = this.runSeasonJob<FullCourtUserSlotOutcome>(userRequest, (message) =>
      message.type === 'full-court-user-slot-result' ? message.outcome : null,
    );
    if (!overlapAiGames) {
      const userOutcome = await userJob;
      if (userOutcome.kind !== 'user-ready') return userOutcome;
    }

    const activeLanes = Math.min(this.lanes.length + 1, aiGameIds.length);
    const aiPromises: Promise<FullCourtAiGameChunk | null>[] = [];
    for (let laneIndex = 0; laneIndex < activeLanes; laneIndex += 1) {
      const start = Math.ceil((laneIndex * aiGameIds.length) / activeLanes);
      const end = Math.ceil(((laneIndex + 1) * aiGameIds.length) / activeLanes);
      const lane = laneIndex === activeLanes - 1 ? undefined : this.lanes[laneIndex];
      const includeLaneLock =
        lane !== undefined &&
        (lane.hydratedSeason?.runId !== runId || lane.hydratedSeason.digest !== lock.digest);
      const gameIds = aiGameIds.slice(start, end);
      const healthByTeam: FullCourtSeasonCheckpoint['healthByTeam'] = {};
      for (const fixture of entries) {
        if (!gameIds.includes(fixture.gameId)) continue;
        for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
          const health = checkpoint.healthByTeam[teamId];
          if (health !== undefined) healthByTeam[teamId] = health;
        }
      }
      const aiRequest: FullCourtWorkerAiGamesRequestInput = {
        schemaVersion: FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
        type: 'full-court-simulate-ai-games',
        requestId: this.nextRequestId(),
        runId,
        lockDigest: lock.digest,
        ...(includeLaneLock ? { lock } : {}),
        checkpoint: { ...checkpoint, healthByTeam },
        gameIds,
      };
      const completeOf = (message: FullCourtWorkerMessage) =>
        message.type === 'full-court-ai-games-result' ? message.chunk : null;
      if (lane === undefined) {
        aiPromises.push(
          userJob.then((outcome) =>
            outcome.kind === 'user-ready' && this.generation === generation
              ? this.runSeasonJob(aiRequest, completeOf)
              : null,
          ),
        );
        continue;
      }
      aiPromises.push(
        this.runOnTransport(lane.transport, aiRequest, completeOf).then(
          (chunk) => {
            if (this.generation === generation)
              lane.hydratedSeason = { runId, digest: lock.digest };
            return chunk;
          },
          (error: unknown) => {
            if (this.generation === generation) lane.hydratedSeason = null;
            throw error;
          },
        ),
      );
    }

    const settledAi = Promise.allSettled(aiPromises);
    const discardAi = async () => {
      if (this.generation === generation) {
        for (const lane of this.lanes) {
          lane.transport.dispose('the full court user game did not complete');
        }
      }
      await settledAi;
      if (this.generation === generation) {
        for (const lane of this.lanes) lane.hydratedSeason = null;
      }
    };
    const userOutcome = await userJob.catch(async (error: unknown) => {
      await discardAi();
      throw error;
    });
    if (userOutcome.kind !== 'user-ready') {
      await discardAi();
      return userOutcome;
    }
    const settled = await settledAi;
    if (this.generation !== generation)
      throw new Error('the full court worker runner was disposed');

    const aiChunks = settled.map((result) => {
      if (result.status === 'rejected') throw result.reason;
      if (result.value === null) throw new Error('a full court AI job returned no result');
      return result.value;
    });
    return assembleFullCourtSlot(lock, checkpoint, userOutcome, aiChunks);
  }

  private runSingleSlot(
    lock: FullCourtSeasonLock,
    checkpoint: FullCourtSeasonCheckpoint,
    options: FullCourtSeasonSlotOptions,
  ): Promise<FullCourtSeasonSlotOutcome> {
    const runId = lock.season.runId;
    const includeLock = !this.seasonIsHydrated(runId, lock.digest);
    const request: FullCourtWorkerSlotRequestInput = {
      schemaVersion: FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
      type: 'full-court-simulate-slot',
      requestId: this.nextRequestId(),
      runId,
      lockDigest: lock.digest,
      ...(includeLock ? { lock } : {}),
      checkpoint,
      options,
    };
    return this.runSeasonJob<FullCourtSeasonSlotOutcome>(request, (message) =>
      message.type === 'full-court-slot-result' ? message.outcome : null,
    );
  }

  simulatePractice(
    lock: FullCourtSeasonLock,
    input: {
      readonly seed: Seed;
      readonly opponentTeamId: string;
      readonly options?: FullCourtTrainingCampOptions;
    },
  ): Promise<FullCourtPracticeReport> {
    const runId = lock.season.runId;
    const includeLock = !this.seasonIsHydrated(runId, lock.digest);
    const request: FullCourtWorkerPracticeRequestInput = {
      schemaVersion: FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
      type: 'full-court-simulate-practice',
      requestId: this.nextRequestId(),
      runId,
      lockDigest: lock.digest,
      ...(includeLock ? { lock } : {}),
      seed: input.seed,
      opponentTeamId: input.opponentTeamId,
      ...(input.options === undefined ? {} : { options: input.options }),
    };
    return this.runSeasonJob<FullCourtPracticeReport>(request, (message) =>
      message.type === 'full-court-practice-result' ? message.report : null,
    );
  }

  async simulateGame(
    lock: FullCourtPlayoffLock,
    checkpoint: FullCourtPlayoffCheckpoint,
    options: FullCourtSeasonSlotOptions = {},
  ): Promise<FullCourtPlayoffGameOutcome> {
    if (this.awaitingPreparedPlayoff || this.transport.busy) {
      throw new Error('a full court job is already running');
    }
    if (this.lanes.length > 0 && options.record !== true) {
      const fixtures = fullCourtIndependentPlayoffFixtures(lock, checkpoint);
      const first = fixtures[0];
      if (first !== undefined) {
        const prepared = this.preparedPlayoffs.get(first.gameId);
        this.preparedPlayoffs.delete(first.gameId);
        const playsFixtureTeam = (game: FullCourtPlayoffScore) =>
          game.homeTeamId === first.homeTeamId ||
          game.awayTeamId === first.homeTeamId ||
          game.homeTeamId === first.awayTeamId ||
          game.awayTeamId === first.awayTeamId;
        if (
          prepared !== undefined &&
          prepared.base.runId === checkpoint.runId &&
          prepared.base.lockDigest === checkpoint.lockDigest &&
          prepared.index === checkpoint.games.length &&
          [first.homeTeamId, first.awayTeamId].every(
            (id) =>
              canonicalJson(prepared.base.healthByTeam[id]) ===
              canonicalJson(checkpoint.healthByTeam[id]),
          ) &&
          canonicalJson(prepared.base.games.filter(playsFixtureTeam)) ===
            canonicalJson(checkpoint.games.filter(playsFixtureTeam))
        ) {
          const generation = this.generation;
          this.awaitingPreparedPlayoff = true;
          const outcome = await prepared.result.finally(() => {
            this.awaitingPreparedPlayoff = false;
          });
          if (this.generation !== generation) {
            throw new Error('the full court worker runner was disposed');
          }
          if (outcome?.score.gameId === first.gameId) {
            return {
              kind: 'simulated',
              game: outcome.game,
              checkpoint: {
                ...checkpoint,
                games: [...checkpoint.games, outcome.score],
                healthByTeam: {
                  ...checkpoint.healthByTeam,
                  [first.homeTeamId]: outcome.game.health.home,
                  [first.awayTeamId]: outcome.game.health.away,
                },
              },
            };
          }
        }
        for (const [gameId, job] of this.preparedPlayoffs) {
          if (
            job.base.runId !== checkpoint.runId ||
            job.base.lockDigest !== checkpoint.lockDigest ||
            job.index <= checkpoint.games.length
          ) {
            this.preparedPlayoffs.delete(gameId);
          }
        }
        const primary = this.runPlayoffGame(lock, checkpoint, options);
        const lanes = this.lanes.filter(({ transport }) => !transport.busy);
        for (const [index, fixture] of fixtures.slice(1).entries()) {
          if (fixture.userSide !== null || this.preparedPlayoffs.has(fixture.gameId)) continue;
          const lane = lanes.shift();
          if (lane === undefined) break;
          const offset = index + 1;
          const result = this.runPlayoffJob(
            lock,
            checkpoint,
            {},
            (message) =>
              message.type === 'full-court-prepared-game-result' ? message.result : null,
            lane,
            offset,
          ).catch(() => null);
          this.preparedPlayoffs.set(fixture.gameId, {
            base: checkpoint,
            index: checkpoint.games.length + offset,
            result,
          });
        }
        return primary;
      }
    }
    return this.runPlayoffGame(lock, checkpoint, options);
  }

  private runPlayoffGame(
    lock: FullCourtPlayoffLock,
    checkpoint: FullCourtPlayoffCheckpoint,
    options: FullCourtSeasonSlotOptions,
  ): Promise<FullCourtPlayoffGameOutcome> {
    return this.runPlayoffJob(lock, checkpoint, options, (message) =>
      message.type === 'full-court-game-result' ? message.outcome : null,
    );
  }

  private runPlayoffJob<T>(
    lock: FullCourtPlayoffLock,
    checkpoint: FullCourtPlayoffCheckpoint,
    options: FullCourtSeasonSlotOptions,
    completeOf: (message: FullCourtWorkerMessage) => T | null,
    lane?: AuxLane,
    aiOffset?: number,
  ): Promise<T> {
    const runId = lock.seasonLock.season.runId;
    const seasonDigest = lock.seasonLock.digest;
    const season = lane === undefined ? this.hydratedSeason : lane.hydratedSeason;
    const playoffs = lane === undefined ? this.hydratedPlayoffs : lane.hydratedPlayoffs;
    const includeSeason = season?.runId !== runId || season.digest !== seasonDigest;
    const includePlayoffs =
      includeSeason ||
      playoffs?.runId !== runId ||
      playoffs.digest !== lock.digest ||
      playoffs.seasonDigest !== seasonDigest;
    const playoffLock: FullCourtWorkerPlayoffPayloadInput = {
      digest: lock.digest,
      seasonLockDigest: seasonDigest,
      ...(includeSeason ? { seasonLock: lock.seasonLock } : {}),
      standings: lock.standings,
      initialHealth: lock.initialHealth,
      regularScores: lock.regularScores,
      firstGameDay: lock.firstGameDay,
    };
    const request: FullCourtWorkerGameRequestInput = {
      schemaVersion: FULL_COURT_WORKER_WIRE_SCHEMA_VERSION,
      type: 'full-court-simulate-game',
      requestId: this.nextRequestId(),
      runId,
      lockDigest: lock.digest,
      ...(includePlayoffs ? { playoffLock } : {}),
      checkpoint,
      options,
      ...(aiOffset === undefined ? {} : { aiOffset }),
    };
    if (lane !== undefined) {
      const generation = this.generation;
      return this.runOnTransport(lane.transport, request, completeOf).then(
        (result) => {
          if (this.generation === generation) {
            lane.hydratedSeason = { runId, digest: seasonDigest };
            lane.hydratedPlayoffs = { runId, digest: lock.digest, seasonDigest };
          }
          return result;
        },
        (error: unknown) => {
          lane.hydratedSeason = null;
          lane.hydratedPlayoffs = null;
          throw error;
        },
      );
    }
    return this.runJob(request, completeOf, () => {
      this.hydratedSeason = { runId, digest: seasonDigest };
      this.hydratedPlayoffs = { runId, digest: lock.digest, seasonDigest };
    });
  }

  dispose(): void {
    this.generation += 1;
    this.clearHydration();
    this.transport.dispose('the full court worker runner was disposed');
    for (const lane of this.lanes) {
      lane.transport.dispose('the full court worker runner was disposed');
    }
  }

  private runSeasonJob<T>(
    request:
      | FullCourtWorkerSlotRequestInput
      | FullCourtWorkerAiGamesRequestInput
      | FullCourtWorkerUserSlotRequestInput
      | FullCourtWorkerPracticeRequestInput,
    completeOf: (message: FullCourtWorkerMessage) => T | null,
  ): Promise<T> {
    const { runId, lockDigest: digest } = request;
    return this.runJob(request, completeOf, () => {
      this.hydratedSeason = { runId, digest };
      if (this.hydratedPlayoffs?.runId !== runId) this.hydratedPlayoffs = null;
    });
  }

  private async runJob<T>(
    request: FullCourtWorkerRequestInput,
    completeOf: (message: FullCourtWorkerMessage) => T | null,
    hydrate: () => void,
  ): Promise<T> {
    const generation = this.generation;
    try {
      const result = await this.runOnTransport(this.transport, request, completeOf);
      if (this.generation === generation) hydrate();
      return result;
    } catch (error) {
      if (this.generation === generation) this.clearHydration();
      throw error;
    }
  }

  private async runOnTransport<T>(
    transport: StreamingWorkerRunner<FullCourtWorkerMessage>,
    request: FullCourtWorkerRequestInput,
    completeOf: (message: FullCourtWorkerMessage) => T | null,
  ): Promise<T> {
    if (transport.busy) throw new Error('a full court job is already running');
    if (request.type !== 'full-court-simulate-game' || request.aiOffset === undefined) {
      const validated = fullCourtWorkerRequestSchema.safeParse(request);
      if (!validated.success) {
        throw new Error(`invalid full court worker request: ${validated.error.message}`);
      }
    }
    return transport.run({
      request,
      requestId: request.requestId,
      concurrent: { kind: 'reject', message: 'a full court job is already running' },
      completeOf,
      errorOf: (message) =>
        message.type === 'full-court-error'
          ? new Error(`${message.code}: ${message.message}`)
          : null,
      drainOnError: false,
      handle: () => {},
    });
  }

  private seasonIsHydrated(runId: string, digest: Seed): boolean {
    return this.hydratedSeason?.runId === runId && this.hydratedSeason.digest === digest;
  }

  private clearHydration(): void {
    this.hydratedSeason = null;
    this.hydratedPlayoffs = null;
    this.preparedPlayoffs.clear();
    for (const lane of this.lanes) {
      lane.hydratedSeason = null;
      lane.hydratedPlayoffs = null;
    }
  }
}

export function createFullCourtWorkerRunner(
  options: FullCourtWorkerRunnerOptions = {},
): FullCourtWorkerRunner {
  return new BrowserFullCourtWorkerRunner(options);
}
