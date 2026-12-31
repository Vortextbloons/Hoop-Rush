import { createPackagedData, resolveEraProfile } from './commands/data-loader.ts';
import { buildInput, fixtureSeed, loadFixture, runSingleGame } from './commands/sim.ts';
import { checkGameResult, simulateGame, createEngineContext } from '@hoop-rush/engine';

const N = 200;
function bench(label: string, fn: (i: number) => unknown) {
  const t0 = performance.now();
  let sink = 0;
  for (let i = 0; i < N; i += 1) {
    const r = fn(i);
    sink += typeof r === 'number' ? r : 1;
  }
  const dt = performance.now() - t0;
  console.log(`${label}: ${dt.toFixed(1)}ms total, ${(dt / N).toFixed(3)}ms/op (sink=${sink})`);
  return dt;
}

bench('loadFixture', () => loadFixture('equal').home.displayName.length);
bench('createPackagedData+eraProfile', () => {
  const p = resolveEraProfile(createPackagedData(), undefined);
  return p.profileVersion.length;
});

const fixture = loadFixture('equal');
const profile = resolveEraProfile(createPackagedData(), undefined);

bench(
  'buildInput (incl zod parse)',
  (i) =>
    buildInput({ fixture, profile, seed: fixtureSeed('equal', i), variant: false }).seed.length,
);

const inputs = Array.from({ length: N }, (_, i) =>
  buildInput({ fixture, profile, seed: fixtureSeed('equal', i), variant: false }),
);
const ctx = createEngineContext();
bench('simulateGame raw (prebuilt inputs)', (i) => simulateGame(inputs[i]!, ctx).home.box.points);
bench('runSingleGame (new ctx + timing)', (i) => runSingleGame(inputs[i]!).result.home.box.points);
const results = inputs.map((inp) => simulateGame(inp, ctx));
bench('checkGameResult', (i) => checkGameResult(results[i]!).length);
bench('createEngineContext', () => createEngineContext().engineVersion.length);
