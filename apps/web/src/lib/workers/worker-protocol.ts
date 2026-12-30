import { errorMessageOf } from '#lib/errors.js';
import { sleep } from '#lib/sleep.js';

export function createMessagePoster<Output>(schema: { parse: (value: unknown) => Output }) {
  return (message: Output): void => {
    schema.parse(message);
    self.postMessage(message);
  };
}

export function createParsedMessagePoster(schema: { parse: (value: unknown) => unknown }) {
  return (message: unknown): void => {
    self.postMessage(schema.parse(message));
  };
}

export function workerErrorMessage(error: unknown, fallback?: string): string {
  if (fallback === undefined) return errorMessageOf(error);
  return error instanceof Error ? error.message : fallback;
}

type ErrorPosterSchema = { parse: (value: unknown) => unknown };

export function createErrorPoster(
  schema: ErrorPosterSchema,
  schemaVersion: number,
  discriminator: 'type' | 'kind',
  name: string,
  options: { code?: boolean; fallback?: string; gameNumber?: boolean; maxLength?: number } = {},
): (requestId: string, code: string, error: unknown, gameNumber?: number | null) => void {
  return (requestId, code, error, gameNumber = null) => {
    self.postMessage(
      schema.parse({
        schemaVersion,
        [discriminator]: name,
        requestId,
        ...(options.code === false ? {} : { code }),
        message: workerErrorMessage(error, options.fallback).slice(0, options.maxLength ?? 512),
        ...(options.gameNumber ? { gameNumber } : {}),
      }),
    );
  };
}

// Compat aliases for workers outside this cleanup; new code uses createErrorPoster.
export const createSimpleErrorPoster = (
  schema: ErrorPosterSchema,
  schemaVersion: number,
  type: string,
): ((requestId: string, message: string) => void) => {
  const post = createErrorPoster(schema, schemaVersion, 'type', type, { code: false });
  return (requestId, message) => {
    post(requestId, '', message);
  };
};

export const createCodedErrorPoster = (
  schema: ErrorPosterSchema,
  schemaVersion: number,
  type: string,
  fallback: string,
) => createErrorPoster(schema, schemaVersion, 'type', type, { fallback });

export const createGameErrorPoster = (
  schema: ErrorPosterSchema,
  schemaVersion: number,
  type: string,
) => createErrorPoster(schema, schemaVersion, 'type', type, { gameNumber: true });

export const createKindErrorPoster = (
  schema: ErrorPosterSchema,
  schemaVersion: number,
  kind: string,
  maxLength = 512,
) => createErrorPoster(schema, schemaVersion, 'kind', kind, { maxLength });

export class LockMissingError extends Error {}

/**
 * Single-entry cache keyed by lock key. Workers store the hydrated lock;
 * runners store `true` for a key the worker already holds.
 */
export class LockCache<T> {
  private entry: { readonly lockKey: string; readonly value: T } | null = null;

  get lockKey(): string | null {
    return this.entry?.lockKey ?? null;
  }

  get current(): T | undefined {
    return this.entry?.value;
  }

  has(lockKey: string): boolean {
    return this.entry?.lockKey === lockKey;
  }

  peek(lockKey: string): T | undefined {
    return this.has(lockKey) ? this.entry?.value : undefined;
  }

  set(lockKey: string, value: T): void {
    this.entry = { lockKey, value };
  }

  clear(): void {
    this.entry = null;
  }

  require(lockKey: string, supplied?: T, missingMessage?: string): T {
    if (supplied !== undefined) this.set(lockKey, supplied);
    const value = this.peek(lockKey);
    if (value === undefined) {
      throw new LockMissingError(missingMessage ?? `worker has not hydrated lock ${lockKey}`);
    }
    return value;
  }
}

export function normalizeSimulationError(message: string): string {
  return message.replace(/ failed invariants: [\s\S]*$/, ' failed invariants');
}

export function normalizeShared82SimulationError(message: string): string {
  return normalizeSimulationError(message).replace(
    /^shared82 (?:p1|p2) game (\d+) failed invariants$/,
    'shared82 game $1 failed invariants',
  );
}

export function listenForWorkerRequests<Request>(
  schema: { safeParse(value: unknown): { success: true; data: Request } | { success: false } },
  receive: (request: Request) => void,
  invalid?: () => void,
): void {
  self.onmessage = ({ data }: MessageEvent<unknown>): void => {
    const parsed = schema.safeParse(data);
    if (parsed.success) receive(parsed.data);
    else invalid?.();
  };
}

export function createWorkerYield(intervalMs: number): () => Promise<void> | null {
  let lastYieldAt = Date.now();
  return () => {
    const now = Date.now();
    if (now - lastYieldAt < intervalMs) return null;
    lastYieldAt = now;
    return sleep(0);
  };
}

export function createWorkerProgress(intervalMs: number, start = 0): (force?: boolean) => boolean {
  let lastProgressAt = start;
  return (force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < intervalMs) return false;
    lastProgressAt = now;
    return true;
  };
}

export function listenForWorkerReplies<T extends { requestId: string }>(
  worker: Worker,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  requestId: string,
  receive: (message: T) => void,
  invalid: () => void,
  crashed: () => void,
): void {
  const onmessage = (event: MessageEvent<unknown>) => {
    if (worker.onmessage !== onmessage) return;
    const parsed = schema.safeParse(event.data);
    if (!parsed.success) invalid();
    else if (parsed.data.requestId === requestId) receive(parsed.data);
  };
  worker.onmessage = onmessage;
  worker.onerror = () => {
    if (worker.onmessage === onmessage) crashed();
  };
}

export function stopWorker(worker: Worker | null): void {
  if (worker === null) return;
  worker.onmessage = null;
  worker.onerror = null;
  worker.terminate();
}
