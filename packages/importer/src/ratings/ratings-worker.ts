import { parentPort } from 'node:worker_threads';
import { computeForSeason } from './compute.ts';if (parentPort === null) {
  throw new Error('ratings worker must run inside a worker thread');
}
for (const season of data.seasons) {
  computeForSeason(season, data.force, data.overallOnly);
}
parentPort.postMessage({ done: data.seasons.length });
.length });
