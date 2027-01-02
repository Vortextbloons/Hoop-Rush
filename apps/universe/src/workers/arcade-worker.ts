import { ArcadeWorkerCore } from '../lib/universe/arcade-worker-core.ts';
import {
  ARCADE_WORKER_WIRE_SCHEMA_VERSION,
  parseArcadeWorkerResponse,
  safeParseArcadeWorkerRequest,
  type ArcadeWorkerRequest,
  type ArcadeWorkerResponse,
} from '../lib/universe/arcade-worker-protocol.ts';

/**
 * Standalone arcade (Classic/Sandbox/Havoc) simulation worker entry.
 *
 * Validates every inbound request against the local wire protocol before
 * the core sees it, posts schema-validated streamed/final responses, and
 * lets cancel messages jump the core's serial queue. Asset URLs arrive
 * base-aware from the transport; the worker absolutizes root-relative
 * URLs against its own origin as a fallback.
 */
const core = new ArcadeWorkerCore({ baseOrigin: (globalThis as { location?: { origin?: string } }).location?.origin });

const post = (message: ArcadeWorkerResponse): void => {
  self.postMessage(message);
};

function postError(requestId: string, code: string, error: unknown): void {
  try {
    post(
      parseArcadeWorkerResponse({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId,
        type: 'error',
        code,
        message: (error instanceof Error ? error.message : String(error)).slice(0, 512),
      }),
    );
  } catch {
    // A response that fails its own schema cannot be posted safely.
  }
}

function requestIdOf(data: unknown): string {
  if (typeof data !== 'object' || data === null) return 'unknown';
  const requestId = (data as { requestId?: unknown }).requestId;
  return typeof requestId === 'string' && requestId.length > 0 ? requestId : 'unknown';
}

self.onmessage = ({ data }: MessageEvent<unknown>): void => {
  const parsed = safeParseArcadeWorkerRequest(data);
  if (!parsed.success) {
    postError(requestIdOf(data), 'invalid-request', 'unrecognised arcade worker request');
    return;
  }
  const request: ArcadeWorkerRequest = parsed.data;
  if (request.type === 'cancel') {
    core.cancel(request.targetRequestId);
    return;
  }
  void core
    .handle(request, post)
    .then((message) => {
      if (message !== null) post(message);
    })
    .catch((error: unknown) => {
      postError(request.requestId, 'internal', error);
    });
};
