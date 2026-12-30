import { readFileSync, readdirSync, existsSync } from 'node:fs';

function show(path, n = 3500, from = 0) {
  console.log(`\n==== ${path} (from ${from}) ====`);
  try { console.log(readFileSync(path, 'utf8').slice(from, from + n)); } catch (e) { console.log('ERR', e.message); }
}
function grep(path, re) {
  const t = readFileSync(path, 'utf8');
  const lines = t.split('\n');
  console.log(`\n-- grep ${re} in ${path} --`);
  lines.forEach((l, i) => { if (re.test(l)) console.log(`${i + 1}: ${l.trim().slice(0, 160)}`); });
}

show('tools/cli/src/commands/data-loader.ts', 4000);
// manifest keys
try {
  const m = JSON.parse(readFileSync('apps/web/static/data/manifest.json', 'utf8'));
  console.log('\nmanifest top-level keys:', Object.keys(m).join(', '));
  for (const k of Object.keys(m)) {
    const v = m[k];
    console.log(k, Array.isArray(v) ? `array[${v.length}]` : typeof v === 'object' && v ? Object.keys(v).slice(0, 8).join(',') : String(v).slice(0, 60));
  }
} catch (e) { console.log('manifest ERR', e.message); }

console.log('\nstatic/data dirs:', existsSync('apps/web/static/data') ? readdirSync('apps/web/static/data').join(', ') : 'none');

grep('packages/engine/src/index.ts', /fullC.?court|rewrite|classic|sandbox/i);
show('packages/application/src/full-court/index.ts', 3000);
grep('packages/engine/src/modes/rewrite/coaching.ts', /export function createRewriteRun|export interface|export type/);
grep('packages/engine/src/modes/classic/draft.ts', /export function createClassicDraft|export function draftClassicPlayer/);
grep('tools/cli/src/commands/challenge.ts', /export function|export const/);
grep('tools/cli/src/report-schemas.ts', /Schema = |Schema=z|export const \w+Schema/);
