import {
  HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
  hotSeatWorkerMessageSchema,
  hotSeatWorkerRequestSchema,
} from '@hoop-rush/data-contracts';
import { HotSeatWorkerCore } from '../lib/features/hot-seat/hot-seat-worker-core';
import {
  createCodedErrorPoster,
  createParsedMessagePoster,
  listenForWorkerRequests,
} from '../lib/workers/worker-protocol';

const core = new HotSeatWorkerCore({
  baseOrigin: (globalThis as { location?: { origin?: string } }).location?.origin,
});
const FAILURE_MESSAGE = 'unknown hot seat worker failure';

const post = createParsedMessagePoster(hotSeatWorkerMessageSchema);
const postError = createCodedErrorPoster(
  hotSeatWorkerMessageSchema,
  HOT_SEAT_WORKER_WIRE_SCHEMA_VERSION,
  'hot-seat-error',
  FAILURE_MESSAGE,
);

listenForWorkerRequests(
  hotSeatWorkerRequestSchema,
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
