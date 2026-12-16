import { describe, expect, it } from 'bun:test';
import { createEngineContext, createGameInput, simulateGame } from '@hoop-rush/engine';
import { workerMessageSchema, type GameResult } from '@hoop-rush/data-contracts';
import { buildChallengeRun, buildEraSimulationProfile } from '@hoop-rush/test-fixtures';
import type {
  ChallengeJobEvents,
  ChallengeJobSimulationInput,
} from '@hoop-rush/application/challenge';
import { ChallengeWorkerJob } from './challenge-job';

class FakeWorker {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: { requestId?: string; type?: string }[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.posted.push(message as { requestId?: string; type?: string });
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: unknown): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>);
  }

  crash(): void {
    this.onerror?.(new Event('error') as ErrorEvent);
  }

  asWorker(): Worker {
    return this as unknown as Worker;
  }
}

function buildHarness(): { job: ChallengeWorkerJob; workers: FakeWorker[] } {
  const workers: FakeWorker[] = [];
  const job = new ChallengeWorkerJob({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker.asWorker();
    },
  });
  return { job, workers };
}

function workerAt(workers: FakeWorker[], index: number): FakeWorker {
  const worker = workers[index];
  if (worker === undefined) throw new Error(`missing fake worker ${String(index)}`);
  return worker;
}

function input(): ChallengeJobSimulationInput {
  return {
    run: buildChallengeRun(),
    profile: buildEraSimulationProfile(),
    startGameNumber: 1,
  };
}

function events(): ChallengeJobEvents & { results: GameResult[][]; errors: string[] } {
  const results: GameResult[][] = [];
  const errors: string[] = [];
  return {
    results,
    errors,
    onResults: (batch) => {
      results.push(batch);
    },
    onError: (message) => {
      errors.push(message);
    },
  };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function simulatedResult(): GameResult {
  const run = buildChallengeRun();
  const profile = buildEraSimulationProfile();
  return simulateGame(createGameInput(run, profile, 1), createEngineContext());
}

describe('ChallengeWorkerJob', () => {
  it('forwards result batches and reuses the worker and request id across simulations', async () => {
    const { job, workers } = buildHarness();
    const first = events();
    job.startSimulation(input(), first);
    const worker = workerAt(workers, 0);
    const requestId = worker.posted[0]?.requestId;
    if (requestId === undefined) throw new Error('no request was posted');
    const result = simulatedResult();
    const wire = workerMessageSchema.parse({
      schemaVersion: 1,
      type: 'results',
      requestId,
      fromGameNumber: 1,
      results: [result],
    });
    worker.emit(wire);
    if (wire.type !== 'results') throw new Error('expected a results message');
    expect(first.results).toEqual([wire.results]);
    worker.emit({
      schemaVersion: 1,
      type: 'complete',
      requestId,
      gamesDelivered: 1,
      cancelled: false,
    });
    await tick();
    expect(first.errors).toEqual([]);

    const second = events();
    job.startSimulation(input(), second);
    expect(workers).toHaveLength(1);
    expect(worker.posted[1]?.requestId).toBe(requestId);
    job.dispose();
  });

  it('forwards worker errors and maps invalid messages and crashes to the job errors', async () => {
    const { job, workers } = buildHarness();
    const first = events();
    job.startSimulation(input(), first);
    const worker = workerAt(workers, 0);
    const requestId = worker.posted[0]?.requestId;
    if (requestId === undefined) throw new Error('no request was posted');
    worker.emit({ schemaVersion: 1, type: 'error', requestId, message: 'boom' });
    await tick();
    expect(first.errors).toEqual(['boom']);

    const second = events();
    job.startSimulation(input(), second);
    const replacement = workerAt(workers, 1);
    replacement.emit({ schemaVersion: 1, type: 'results' });
    await tick();
    expect(second.errors).toEqual(['the simulation worker returned an invalid message']);

    const third = events();
    job.startSimulation(input(), third);
    workerAt(workers, 2).crash();
    await tick();
    expect(third.errors).toEqual(['the simulation worker crashed']);
    job.dispose();
  });

  it('cancels by terminating the worker and starts the next simulation under a fresh request id', async () => {
    const { job, workers } = buildHarness();
    const first = events();
    job.startSimulation(input(), first);
    const worker = workerAt(workers, 0);
    const firstRequestId = worker.posted[0]?.requestId;
    job.cancel();
    expect(worker.terminated).toBe(true);
    await tick();
    expect(first.errors).toEqual([]);

    const second = events();
    job.startSimulation(input(), second);
    const replacement = workerAt(workers, 1);
    expect(replacement.posted[0]?.requestId).not.toBe(firstRequestId);
    job.dispose();
  });
});
