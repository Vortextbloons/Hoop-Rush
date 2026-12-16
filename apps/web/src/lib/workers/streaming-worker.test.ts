/* eslint-disable @typescript-eslint/await-thenable, @typescript-eslint/no-confusing-void-expression -- bun-types@1.4.4 declares .resolves/.rejects matchers as void; Bun docs require awaiting them */
import { describe, expect, it } from 'bun:test';
import { StreamingWorkerRunner, type StreamingWorkerSpec } from './streaming-worker.js';

interface StubMessage {
  requestId: string;
  kind: 'tick' | 'done' | 'fail';
  value?: number;
}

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

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  crash(): void {
    this.onerror?.(new Event('error') as ErrorEvent);
  }

  asWorker(): Worker {
    return this as unknown as Worker;
  }
}

function stubSpec(overrides: Partial<StreamingWorkerSpec<StubMessage>> = {}): {
  spec: StreamingWorkerSpec<StubMessage>;
  workers: FakeWorker[];
} {
  const workers: FakeWorker[] = [];
  const spec: StreamingWorkerSpec<StubMessage> = {
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker.asWorker();
    },
    responseSchema: {
      safeParse(value: unknown) {
        if (
          typeof value === 'object' &&
          value !== null &&
          'requestId' in value &&
          'kind' in value
        ) {
          return { success: true, data: value as StubMessage };
        }
        return { success: false, error: null };
      },
    },
    invalidMessage: 'invalid stub message',
    crashed: 'stub worker crashed',
    ...overrides,
  };
  return { spec, workers };
}

function workerAt(workers: FakeWorker[], index: number): FakeWorker {
  const worker = workers[index];
  if (worker === undefined) throw new Error(`missing fake worker ${String(index)}`);
  return worker;
}

function runJob(runner: StreamingWorkerRunner<StubMessage>, requestId: string) {
  return runner.run<number>({
    request: { requestId },
    requestId,
    concurrent: { kind: 'reject', message: 'busy' },
    completeOf: (message) => (message.kind === 'done' ? (message.value ?? 0) : null),
    errorOf: (message) => (message.kind === 'fail' ? new Error('stub failure') : null),
    drainOnError: false,
    handle: () => {},
  });
}

describe('StreamingWorkerRunner reuseWorker', () => {
  it('keeps the worker for reuse after completion by default', async () => {
    const { spec, workers } = stubSpec();
    const runner = new StreamingWorkerRunner(spec);
    const first = runJob(runner, 'req-1');
    workerAt(workers, 0).emit({ requestId: 'req-1', kind: 'done', value: 1 });
    await expect(first).resolves.toBe(1);
    expect(workerAt(workers, 0).terminated).toBe(false);

    const second = runJob(runner, 'req-2');
    expect(workers).toHaveLength(1);
    workerAt(workers, 0).emit({ requestId: 'req-2', kind: 'done', value: 2 });
    await expect(second).resolves.toBe(2);
    runner.dispose('disposed');
    expect(workerAt(workers, 0).terminated).toBe(true);
  });

  it('terminates the worker after completion when reuseWorker is false', async () => {
    const { spec, workers } = stubSpec({ reuseWorker: false });
    const runner = new StreamingWorkerRunner(spec);
    const first = runJob(runner, 'req-1');
    workerAt(workers, 0).emit({ requestId: 'req-1', kind: 'done', value: 1 });
    await expect(first).resolves.toBe(1);
    expect(workerAt(workers, 0).terminated).toBe(true);

    const second = runJob(runner, 'req-2');
    expect(workers).toHaveLength(2);
    workerAt(workers, 1).emit({ requestId: 'req-2', kind: 'done', value: 2 });
    await expect(second).resolves.toBe(2);
    expect(workerAt(workers, 1).terminated).toBe(true);
  });

  it('terminates the worker on failure regardless of reuseWorker', async () => {
    const { spec, workers } = stubSpec({ reuseWorker: false });
    const runner = new StreamingWorkerRunner(spec);
    const first = runJob(runner, 'req-1');
    workerAt(workers, 0).emit({ requestId: 'req-1', kind: 'fail' });
    await expect(first).rejects.toThrow('stub failure');
    expect(workerAt(workers, 0).terminated).toBe(true);

    const second = runJob(runner, 'req-2');
    expect(workers).toHaveLength(2);
    workerAt(workers, 1).crash();
    await expect(second).rejects.toThrow('stub worker crashed');
    expect(workerAt(workers, 1).terminated).toBe(true);
  });
});
