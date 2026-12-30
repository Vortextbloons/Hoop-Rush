import { readFileSync, readdirSync } from 'node:fs';

function slice(path, fromLine, toLine) {
  const lines = readFileSync(path, 'utf8').split('\n');
  console.log(`\n==== ${path} L${fromLine}-${toLine} ====`);
  console.log(lines.slice(fromLine - 1, toLine).join('\n'));
}
function grep(path, re) {
  const lines = readFileSync(path, 'utf8').split('\n');
  console.log(`\n-- grep in ${path} --`);
  lines.forEach((l, i) => { if (re.test(l)) console.log(`${i + 1}: ${l.trim().slice(0, 170)}`); });
}

slice('packages/engine/src/modes/rewrite/coaching.ts', 40, 102);
slice('packages/engine/src/modes/rewrite/simulate.ts', 1, 60);
slice('packages/engine/src/modes/classic/draft.ts', 120, 175);
slice('packages/engine/src/modes/classic/draft.ts', 250, 300);
grep('tools/cli/src/commands/data-loader.ts', /^\s+(pool|eraProfile|draftCatalog|fullCourt|rewrite|bracket|playersIndex|collection|availability)\w*\(/);
grep('tools/cli/src/commands/data-loader.ts', /rewrite|fullCourtHealth/i);
console.log('\nrewrite static:', readdirSync('apps/web/static/data/rewrite').join(', '));
console.log('hot-seat static:', readdirSync('apps/web/static/data/hot-seat').join(', '));
grep('packages/engine/src/modes/full-court/draft-catalog.ts', /export (function|const|interface|type)/);
grep('packages/engine/src/modes/full-court/league.ts', /export (function|const)/);
grep('packages/engine/src/modes/full-court/regular-season.ts', /export (function|const)/);
grep('packages/engine/src/index.ts', /full-court|FullCourt/);
