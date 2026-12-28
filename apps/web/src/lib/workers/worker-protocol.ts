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

export function createSimpleErrorPoster(
  schema: { parse: (value: unknown) => unknown },
  schemaVersion: number,
  type: string,
): (requestId: string, message: string) => void {
  return (requestId, message) => {
    self.postMessage(
      schema.parse({ schemaVersion, type, requestId, message: message.slice(0, 512) }),
    );
  };
}

export function createCodedErrorPoster(
  schema: { parse: (value: unknown) => unknown },
  schemaVersion: number,
  type: string,
  fallback: string,
): (requestId: string, code: string, error: unknown) => void {
  return (requestId, code, error) => {
    const message = workerErrorMessage(error, fallback);
    self.postMessage(
      schema.parse({ schemaVersion, type, requestId, code, message: message.slice(0, 512) }),
    );
  };
}

export function createGameErrorPoster(
  schema: { parse: (value: unknown) => unknown },
  schemaVersion: number,
  type: string,
): (requestId: string, code: string, message: string, gameNumber: number | null) => void {
  return (requestId, code, message, gameNumber) => {
    const truncated = message.slice(0, 512);
    self.postMessage(
      schema.parse({ schemaVersion, type, requestId, code, message: truncated, gameNumber }),
    );
  };
}

export function createKindErrorPoster(
  schema: { parse: (value: unknown) => unknown },
  schemaVersion: number,
  kind: string,
  maxLength = 512,
): (requestId: string, code: string, message: string) => void {
  return (requestId, code, message) => {
    self.postMessage(
      schema.parse({ schemaVersion, kind, requestId, code, message: message.slice(0, maxLength) }),
    );
  };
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
