import { describe, expect, it } from 'bun:test';
import {
  FIXED_FIVE_DUEL_TAPE_VERSION,
  FIXED_FIVE_WORKER_WIRE_VERSION,
  fixedFiveWorkerMessageSchema,
  idSchema,
  seedSchema,
  type FixedFiveDuelGameOutput,
  type FixedFiveWorkerRequest,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  duelGameSimulationInput,
  fixedFiveDuelGameInputDigest,
  fixedFiveDuelGameResultDigest,
  fixedFiveDuelGameTapeDigest,
  simulateRecordedDuelGame,
} from '@hoop-rush/engine';
import { buildEraSimulationProfile, buildLegalSimulationTeam } from '@hoop-rush/test-fixtures';
import type { FixedFiveRunnerEvent } from '@hoop-rush/application/fixed-five';
import { FixedFiveRunner } from './fixed-five-runner';

class FakeWorker {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: FixedFiveWorkerRequest[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.posted.push(message as FixedFiveWorkerRequest);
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

function buildHarness(): {
  runner: FixedFiveRunner;
  workers: FakeWorker[];
  events: FixedFiveRunnerEvent[];
} {
  const workers: FakeWorker[] = [];
  const events: FixedFiveRunnerEvent[] = [];
  const runner = new FixedFiveRunner(
    (event) => {
      events.push(event);
    },
    {
      createWorker: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker.asWorker();
      },
    },
  );
  return { runner, workers, events };
}

function workerAt(workers: FakeWorker[], index: number): FakeWorker {
  const worker = workers[index];
  if (worker === undefined) throw new Error(`missing fake worker ${String(index)}`);
  return worker;
}

const ROOT_SEED = seedSchema.parse('a'.repeat(32));

function duelInput() {
  return {
    rootSeed: ROOT_SEED,
    p1Team: buildLegalSimulationTeam({ teamId: 'p1-team', displayName: 'P1' }),
    p2Team: buildLegalSimulationTeam({ teamId: 'p2-team', displayName: 'P2' }),
    profile: buildEraSimulationProfile(),
    dataVersion: 'data-v1',
    engineVersion: 'engine-v1',
  };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('FixedFiveRunner', () => {
  it('dispatches progress, results, and completion for a streaming duel and terminates its worker', async () => {
    const { runner, workers, events } = buildHarness();
    runner.runDuel(duelInput());
    const worker = workerAt(workers, 0);
    const requestId = worker.posted[0]?.requestId;
    if (requestId === undefined) throw new Error('no request was posted');
    expect(worker.posted[0]?.type).toBe('fixed-five-duel');

    worker.emit({
      schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
      type: 'fixed-five-progress',
      requestId,
      completedGames: 3,
      totalGames: 7,
    });
    expect(events).toEqual([{ kind: 'progress', completedGames: 3, totalGames: 7 }]);

    worker.emit({
      schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
      type: 'fixed-five-complete',
      requestId,
      gamesDelivered: 7,
      cancelled: false,
    });
    await tick();
    expect(events).toEqual([
      { kind: 'progress', completedGames: 3, totalGames: 7 },
      { kind: 'complete', gamesDelivered: 7 },
    ]);
    expect(worker.terminated).toBe(true);
    runner.dispose();
  });

  it('delivers a duel-game output as the terminal event', async () => {
    const { runner, workers, events } = buildHarness();
    const input = duelInput();
    runner.runDuelGame({ roomId: 'room-1', gameNumber: 1, ...input });
    const worker = workerAt(workers, 0);
    const requestId = worker.posted[0]?.requestId;
    if (requestId === undefined) throw new Error('no request was posted');

    const simulationInput = {
      p1Team: input.p1Team,
      p2Team: input.p2Team,
      profile: input.profile,
      rootSeed: input.rootSeed,
      dataVersion: input.dataVersion,
    };
    const context = createEngineContext({ engineVersion: input.engineVersion });
    const recorded = simulateRecordedDuelGame(simulationInput, 1, context);
    const output: FixedFiveDuelGameOutput = {
      schemaVersion: FIXED_FIVE_DUEL_TAPE_VERSION,
      roomId: idSchema.parse('room-1'),
      gameNumber: recorded.gameNumber,
      homeParticipantId: recorded.homeParticipantId,
      awayParticipantId: recorded.awayParticipantId,
      seed: recorded.seed,
      result: recorded.result,
      tape: recorded.tape,
      inputDigest: fixedFiveDuelGameInputDigest(duelGameSimulationInput(simulationInput, 1)),
      resultDigest: fixedFiveDuelGameResultDigest(recorded.result),
      tapeDigest: fixedFiveDuelGameTapeDigest(recorded.tape),
    };
    const wire = fixedFiveWorkerMessageSchema.parse({
      schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
      type: 'fixed-five-duel-game',
      requestId,
      output,
    });
    worker.emit(wire);
    await tick();
    if (wire.type !== 'fixed-five-duel-game') throw new Error('expected a duel-game message');
    expect(events).toEqual([{ kind: 'duel-game', output: wire.output }]);
    expect(worker.terminated).toBe(true);
    runner.dispose();
  });

  it('maps worker errors, invalid messages, and crashes to error events', async () => {
    const { runner, workers, events } = buildHarness();
    runner.runDuel(duelInput());
    const first = workerAt(workers, 0);
    const firstId = first.posted[0]?.requestId;
    if (firstId === undefined) throw new Error('no request was posted');
    first.emit({
      schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
      type: 'fixed-five-error',
      requestId: firstId,
      message: 'boom',
    });
    await tick();
    expect(events).toEqual([{ kind: 'error', message: 'boom' }]);

    runner.runDuel(duelInput());
    workerAt(workers, 1).emit({ schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION, type: 'nope' });
    await tick();
    expect(events).toEqual([
      { kind: 'error', message: 'boom' },
      { kind: 'error', message: 'fixed-five worker returned an invalid message' },
    ]);

    runner.runDuel(duelInput());
    workerAt(workers, 2).crash();
    await tick();
    expect(events).toEqual([
      { kind: 'error', message: 'boom' },
      { kind: 'error', message: 'fixed-five worker returned an invalid message' },
      { kind: 'error', message: 'the fixed-five worker crashed' },
    ]);
    runner.dispose();
  });

  it('cancels on the wire, terminates the worker, and emits nothing', async () => {
    const { runner, workers, events } = buildHarness();
    runner.runDuel(duelInput());
    const worker = workerAt(workers, 0);
    const requestId = worker.posted[0]?.requestId;
    runner.cancel();
    expect(worker.posted[1]).toMatchObject({ type: 'fixed-five-cancel', requestId });
    expect(worker.terminated).toBe(true);
    await tick();
    expect(events).toEqual([]);
  });

  it('supersedes the previous run on the wire with a fresh worker and no error event', async () => {
    const { runner, workers, events } = buildHarness();
    runner.runDuel(duelInput());
    const first = workerAt(workers, 0);
    const firstId = first.posted[0]?.requestId;
    runner.runDuel(duelInput());
    expect(workers).toHaveLength(2);
    expect(first.terminated).toBe(true);
    expect(first.posted[1]).toMatchObject({ type: 'fixed-five-cancel', requestId: firstId });
    await tick();
    expect(events).toEqual([]);
    runner.dispose();
  });
});
