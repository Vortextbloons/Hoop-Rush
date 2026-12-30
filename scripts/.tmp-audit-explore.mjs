import { readFileSync } from 'node:fs';

function show(path, n = 3000) {
  console.log(`\n==== ${path} ====`);
  try { console.log(readFileSync(path, 'utf8').slice(0, n)); } catch (e) { console.log('ERR', e.message); }
}

show('tools/cli/src/commands/bracket-audit.ts', 4500);
show('tools/cli/src/commands/havoc-audit.ts', 2500);
show('tools/cli/src/registry/havoc.ts');
show('packages/engine/src/modes/sandbox/adapters.ts', 2000);
show('packages/engine/src/modes/classic/draft.ts', 2000);
show('packages/engine/src/modes/rewrite/index.ts', 2500);
