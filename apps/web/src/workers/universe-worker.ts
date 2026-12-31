import {
  UNIVERSE_WORKER_WIRE_SCHEMA_VERSION,
  universeWorkerMessageSchema,
  universeWorkerRequestSchema,
  type UniverseWorkerMessage,
} from '@hoop-rush/data-contracts';
import { UniverseWorkerCore } from '../lib/features/franchise-universe/universe-worker-core';
import { createCodedErrorPoster, listenForWorkerRequests } from '../lib/workers/worker-protocol';

const core = new UniverseWorkerCore({
  baseOrigin: (globalThis as { location?: { origin?: string } }).location?.origin,
});
const FAILURE_MESSAGE = 'unknown hot seat worker failure';

// UniverseWorkerCore validates every normal response against the wire schema
// before returning it, so posting it raw avoids a second full-state parse.
const post = (message: UniverseWorkerMessage): void => {
  self.postMessage(message);
};
const postError = createCodedErrorPoster(
  universeWorkerMessageSchema,
  UNIVERSE_WORKER_WIRE_SCHEMA_VERSION,
  'hot-seat-error',
  FAILURE_MESSAGE,
);

listenForWorkerRequests(
  universeWorkerRequestSchema,
  (request) => {
    if (request.type === 'hot-seat-cancel') {
      core.cancel(request.targetRequestId);
      return;
    }
    void core
      .handle(request)
      .then((message) => {
        if (message !== null) post(message);
      })
      .catch((error: unknown) => {
        postError(request.requestId, 'internal', error);
      });
  },
  () => {
    postError('unknown', 'internal', 'unrecognised hot seat worker request');
  },
);
