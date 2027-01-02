/**
 * The arcade wire protocol lives in `src/lib/universe/arcade-worker-protocol.ts`
 * so the main-thread transport and this worker share one schema source.
 * This module re-exports it for worker-side imports.
 */
export * from '../lib/universe/arcade-worker-protocol.ts';
