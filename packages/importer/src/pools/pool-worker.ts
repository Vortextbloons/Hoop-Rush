import { parentPort } from 'node:worker_threads';
import { buildPoolForTarget, type PoolWorkerResult } from './compute.ts';if (parentPort === null) {
  throw new Error('pool worker must run inside a worker thread');
}for (const [franchiseId, eraId] of data.targets) {
  results.push(
    buildPoolForTarget(
      franchiseId,
      eraId,
      data.manifest,
      data.bbrefIds,
      data.withAssets,
      careerLabels,
      true,
    ),
  );
}
parentPort.postMessage({ results } satisfies PoolWorkerResult);
s } satisfies PoolWorkerResult);
