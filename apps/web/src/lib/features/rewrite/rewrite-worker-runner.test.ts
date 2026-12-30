import { describe, expect, it } from 'bun:test';
import {
  seedSchema,
  type EraSimulationProfile,
  type RewriteRunState,
  type RewriteScenario,
} from '@hoop-rush/data-contracts';
import { createRewriteWorkerRunner } from './rewrite-worker-runner';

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

function minimalState(overrides: Partial<RewriteRunState> = {}): RewriteRunState {
  return {
    schemaVersion: 1,
    runId: 'rewrite-run-1',
    runSeed: seedSchema.parse('0123456789abcdef'),
    scenarioId: '1995-96-bulls',
    status: 'active',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    completedAtIso: null,
    coaching: {
      systemId: 'triangle',
      gameplan: { pace: 2, helpDefense: 2, crashBoards: 2, runSets: 4, defensiveAggression: 2 },
      defaultEmphasis: 'balanced',
      trainingFocus: 'conditioning',
      developmentPlayerId: null,
      tiers: {},
    },
    identityFit: 92,
    playbookMastery: 35,
    completedRegularSlots: 0,
    games: [],
    health: {},
    playoffs: { series: [], championTeamId: null, userFinish: null },
    emphasisOverride: null,
    ...overrides,
  };
}

const scenario = {} as RewriteScenario;
const profile = {} as EraSimulationProfile;

function setup() {
  const workers: FakeWorker[] = [];
  let counter = 0;
  const runner = createRewriteWorkerRunner({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker.asWorker();
    },
    newRequestId: () => `req-${String(++counter)}`,
  });
  return { runner, workers };
}

describe('rewrite worker runner', () => {
  it('posts a regular request, forwards progress, and resolves the simulated state', async () => {
    const { runner, workers } = setup();
    const progress: unknown[] = [];
    const simulated = minimalState({ completedRegularSlots: 2 });
    const promise = runner.simulateRegular(minimalState(), scenario, profile, 2, (value) => {
      progress.push(value);
    });
    const worker = workers[0];
    if (worker === undefined) throw new Error('no worker created');
    expect(worker.posted).toEqual([
      expect.objectContaining({
        schemaVersion: 1,
        type: 'rewrite-simulate-regular',
        requestId: 'req-1',
        count: 2,
      }),
    ]);
    worker.emit({
      schemaVersion: 1,
      type: 'rewrite-progress',
      requestId: 'req-1',
      completed: 1,
      total: 2,
      latest: {
        slot: 1,
        userGameId: 'rw-1-a-b',
        opponentAbbreviation: 'BOS',
        userPoints: 110,
        opponentPoints: 100,
        won: true,
      },
    });
    worker.emit({
      schemaVersion: 1,
      type: 'rewrite-simulated',
      requestId: 'req-1',
      state: simulated,
    });
    await expect(promise).resolves.toEqual(simulated);
    expect(progress).toHaveLength(1);
    expect(progress[0]).toMatchObject({
      completed: 1,
      total: 2,
      latest: { won: true },
    });
    runner.dispose();
  });

  it('rejects a concurrent job while one is running', async () => {
    const { runner, workers } = setup();
    const first = runner.simulateRegular(minimalState(), scenario, profile, 1);
    await expect(runner.simulatePlayoff(minimalState(), scenario, profile)).rejects.toThrow(
      'already running',
    );
    workers[0]?.emit({
      schemaVersion: 1,
      type: 'rewrite-simulated',
      requestId: 'req-1',
      state: minimalState({ completedRegularSlots: 1 }),
    });
    await expect(first).resolves.toMatchObject({ completedRegularSlots: 1 });
    runner.dispose();
  });

  it('posts a rewrite-cancel request when cancelled', async () => {
    const { runner, workers } = setup();
    const pending = runner.simulateRegular(minimalState(), scenario, profile, 2);
    runner.cancel();
    expect(workers[0]?.posted[1]).toEqual({
      schemaVersion: 1,
      type: 'rewrite-cancel',
      requestId: 'req-1',
    });
    workers[0]?.emit({
      schemaVersion: 1,
      type: 'rewrite-error',
      requestId: 'req-1',
      code: 'cancelled',
      message: 'rewrite simulation cancelled',
    });
    await expect(pending).rejects.toThrow('cancelled: rewrite simulation cancelled');
    runner.dispose();
  });

  it('surfaces worker errors and replaces the worker for the next job', async () => {
    const { runner, workers } = setup();
    const failing = runner.simulatePlayoff(minimalState(), scenario, profile);
    workers[0]?.emit({
      schemaVersion: 1,
      type: 'rewrite-error',
      requestId: 'req-1',
      code: 'internal',
      message: 'boom',
    });
    await expect(failing).rejects.toThrow('internal: boom');
    expect(workers[0]?.terminated).toBe(true);

    const next = runner.simulateRegular(minimalState(), scenario, profile, 1);
    expect(workers).toHaveLength(2);
    workers[1]?.emit({
      schemaVersion: 1,
      type: 'rewrite-simulated',
      requestId: 'req-2',
      state: minimalState({ completedRegularSlots: 1 }),
    });
    await expect(next).resolves.toMatchObject({ completedRegularSlots: 1 });
    runner.dispose();
  });
});
