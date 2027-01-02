/**
 * Minimal worker-side protocol helpers for the Franchise worker, adapted
 * from the legacy `apps/web` worker protocol. Self-contained: no imports
 * from the legacy app. The worker entry validates every inbound request
 * against the data-contracts wire schema before the core sees it, and
 * posts schema-validated error envelopes for failures.
 */

export function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
  options: { code?: boolean; fallback?: string; maxLength?: number } = {},
): (requestId: string, code: string, error: unknown) => void {
  return (requestId, code, error) => {
    self.postMessage(
      schema.parse({
        schemaVersion,
        [discriminator]: name,
        requestId,
        ...(options.code === false ? {} : { code }),
        message: workerErrorMessage(error, options.fallback).slice(0, options.maxLength ?? 512),
      }),
    );
  };
}

export const createCodedErrorPoster = (schema: ErrorPosterSchema, schemaVersion: number, type: string, fallback: string) =>
  createErrorPoster(schema, schemaVersion, 'type', type, { fallback });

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
