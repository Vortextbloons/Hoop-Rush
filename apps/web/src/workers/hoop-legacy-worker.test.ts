import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  type HoopLegacyWorkerMessage,
} from '../lib/features/hoop-legacy/hoop-legacy-worker-protocol';

const originalSelf = (globalThis as { self?: unknown }).self;
const fakeSelf = {
  postMessage: (() => {}) as (message: HoopLegacyWorkerMessage) => void,
  onmessage: null as ((event: { data: unknown }) => void) | null,
};

beforeAll(async () => {
  (globalThis as { self?: unknown }).self = fakeSelf;
  await import('./hoop-legacy-worker.ts');
});

afterAll(() => {
  if (originalSelf === undefined) delete (globalThis as { self?: unknown }).self;
  else (globalThis as { self?: unknown }).self = originalSelf;
});

describe('hoop legacy worker errors', () => {
  it('posts the preserved invalid-request envelope', () => {
    const posted: HoopLegacyWorkerMessage[] = [];
    fakeSelf.postMessage = (message) => {
      posted.push(message);
    };
    fakeSelf.onmessage?.({
      data: {
        schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
        type: 'hoop-legacy-simulate-fixture',
      },
    });
    expect(posted).toEqual([
      {
        schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
        requestId: 'unknown',
        type: 'hoop-legacy-error',
        code: 'invalid-request',
        message: 'unknown hoop legacy worker failure',
      },
    ]);
  });
});
