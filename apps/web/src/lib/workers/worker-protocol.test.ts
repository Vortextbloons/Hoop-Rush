import { afterEach, describe, expect, it } from 'bun:test';
import {
  createCodedErrorPoster,
  createGameErrorPoster,
  createKindErrorPoster,
  createMessagePoster,
  createParsedMessagePoster,
  createSimpleErrorPoster,
  createWorkerProgress,
  createWorkerYield,
  listenForWorkerRequests,
  workerErrorMessage,
} from './worker-protocol.js';

interface FakeSelf {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

const originalSelf = (globalThis as { self?: unknown }).self;
const originalDateNow = Date.now;

afterEach(() => {
  if (originalSelf === undefined) delete (globalThis as { self?: unknown }).self;
  else (globalThis as { self?: unknown }).self = originalSelf;
  Date.now = originalDateNow;
});

function installSelf(): { self: FakeSelf; posted: unknown[] } {
  const posted: unknown[] = [];
  const self: FakeSelf = {
    postMessage: (message) => {
      posted.push(message);
    },
    onmessage: null,
  };
  (globalThis as { self?: unknown }).self = self;
  return { self, posted };
}

describe('worker protocol helpers', () => {
  it('keeps original payloads for validated posters and parsed payloads for parsed posters', () => {
    const { posted } = installSelf();
    const seen: unknown[] = [];
    const schema = {
      parse(value: unknown): string {
        seen.push(value);
        return `parsed:${String(value)}`;
      },
    };
    const postValidated = createMessagePoster(schema);
    const postParsed = createParsedMessagePoster(schema);
    const original = { raw: true };
    const postValidatedRecord = createMessagePoster({
      parse(value: unknown): unknown {
        seen.push(value);
        return { parsed: true };
      },
    });
    postValidated('raw');
    postParsed('raw');
    postValidatedRecord(original);
    expect(posted).toEqual(['raw', 'parsed:raw', original]);
    expect(seen).toEqual(['raw', 'raw', original]);
  });

  it('preserves the worker error message fallback semantics', () => {
    expect(workerErrorMessage(new Error('boom'))).toBe('boom');
    expect(workerErrorMessage('plain')).toBe('plain');
    expect(workerErrorMessage(new Error('boom'), 'fallback')).toBe('boom');
    expect(workerErrorMessage('plain', 'fallback')).toBe('fallback');
  });

  it('builds validated error envelopes with truncation and schema parsing', () => {
    const { posted } = installSelf();
    const schema = {
      parse(value: unknown): unknown {
        return { ...(value as Record<string, unknown>), parsed: true };
      },
    };
    const long = 'x'.repeat(600);
    createSimpleErrorPoster(schema, 1, 'simple-error')('req-1', long);
    createCodedErrorPoster(schema, 2, 'coded-error', 'fallback')('req-2', 'code', 'plain');
    createCodedErrorPoster(schema, 2, 'coded-error', 'fallback')('req-3', 'code', new Error(long));
    createGameErrorPoster(schema, 3, 'game-error')('req-4', 'code', long, 5);
    createKindErrorPoster(schema, 4, 'kind-error', 400)('req-5', 'code', long);
    expect(posted).toEqual([
      {
        schemaVersion: 1,
        type: 'simple-error',
        requestId: 'req-1',
        message: 'x'.repeat(512),
        parsed: true,
      },
      {
        schemaVersion: 2,
        type: 'coded-error',
        requestId: 'req-2',
        code: 'code',
        message: 'fallback',
        parsed: true,
      },
      {
        schemaVersion: 2,
        type: 'coded-error',
        requestId: 'req-3',
        code: 'code',
        message: long.slice(0, 512),
        parsed: true,
      },
      {
        schemaVersion: 3,
        type: 'game-error',
        requestId: 'req-4',
        code: 'code',
        message: long.slice(0, 512),
        gameNumber: 5,
        parsed: true,
      },
      {
        schemaVersion: 4,
        kind: 'kind-error',
        requestId: 'req-5',
        code: 'code',
        message: long.slice(0, 400),
        parsed: true,
      },
    ]);
  });

  it('routes valid requests and calls the invalid hook without throwing when omitted', () => {
    const { self } = installSelf();
    const schema = {
      safeParse(value: unknown) {
        if (typeof value === 'string') return { success: true as const, data: value };
        return { success: false as const };
      },
    };
    const received: string[] = [];
    let invalidCalls = 0;
    listenForWorkerRequests<string>(
      schema,
      (request) => {
        received.push(request);
      },
      () => {
        invalidCalls += 1;
      },
    );
    self.onmessage?.({ data: 'ok' });
    self.onmessage?.({ data: 41 });
    expect(received).toEqual(['ok']);
    expect(invalidCalls).toBe(1);

    listenForWorkerRequests<string>(schema, (request) => {
      received.push(request);
    });
    self.onmessage?.({ data: 41 });
    expect(received).toEqual(['ok']);
  });

  it('preserves per-instance progress clocks and forced progress', () => {
    let now = 1_000;
    Date.now = () => now;
    const fromZero = createWorkerProgress(250);
    now = 249;
    expect(fromZero()).toBe(false);
    now = 250;
    expect(fromZero()).toBe(true);
    const fromNow = createWorkerProgress(250, Date.now());
    now = 499;
    expect(fromZero()).toBe(false);
    expect(fromNow()).toBe(false);
    now = 500;
    expect(fromNow()).toBe(true);
    expect(fromZero(true)).toBe(true);
    now = 700;
    expect(fromNow()).toBe(false);
    expect(fromZero()).toBe(false);
    now = 750;
    expect(fromNow()).toBe(true);
  });

  it('returns null between yields and sleeps only when the threshold is reached', async () => {
    let now = 1_000;
    Date.now = () => now;
    const yieldDue = createWorkerYield(8);
    now = 1_007;
    expect(yieldDue()).toBeNull();
    now = 1_008;
    const first = yieldDue();
    expect(first).toBeInstanceOf(Promise);
    await first;
    now = 1_015;
    expect(yieldDue()).toBeNull();
    now = 1_016;
    const second = yieldDue();
    expect(second).toBeInstanceOf(Promise);
    await second;
  });
});
