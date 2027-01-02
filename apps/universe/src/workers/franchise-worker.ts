import {
  UNIVERSE_WORKER_WIRE_SCHEMA_VERSION,
  universeWorkerMessageSchema,
  universeWorkerRequestSchema,
  type UniverseWorkerMessage,
} from '@hoop-rush/data-contracts';
import { FranchiseWorkerCore } from '../lib/franchise/franchise-worker-core.ts';
import { createCodedErrorPoster, listenForWorkerRequests } from '../lib/workers/franchise-worker-protocol.ts';

const core = new FranchiseWorkerCore({ baseOrigin: (globalThis as { location?: { origin?: string } }).location?.origin });
const FAILURE_MESSAGE = 'unknown franchise worker failure';

// FranchiseWorkerCore validates every normal response against the wire schema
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
    postError('unknown', 'internal', 'unrecognised franchise worker request');
  },
);
