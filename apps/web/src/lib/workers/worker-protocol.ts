import { errorMessageOf } from '#lib/errors.js';export function workerErrorMessage(error: unknown, fallback?: string): string {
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
export const createCodedErrorPoster = (
  schema: ErrorPosterSchema,
  schemaVersion: number,
  type: string,
  fallback: string,
) => createErrorPoster(schema, schemaVersion, 'type', type, { fallback });export class LockMissingError extends Error {}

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
}export function listenForWorkerRequests<Request>(
  schema: { safeParse(value: unknown): { success: true; data: Request } | { success: false } },
  receive: (request: Request) => void,
  invalid?: () => void,
): void {
  self.onmessage = ({ data }: MessageEvent<unknown>): void => {
    const parsed = schema.safeParse(data);
    if (parsed.success) receive(parsed.data);
    else invalid?.();
  };
}export function listenForWorkerReplies<T extends { requestId: string }>(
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
