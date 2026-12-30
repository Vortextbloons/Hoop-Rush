import { parse } from './apps/web/node_modules/svelte/src/compiler/index.js';
import { readFileSync } from 'node:fs';

const src = readFileSync(process.argv[2], 'utf8');
const ast = parse(src, { modernAst: true });
const seen = new Set();
function walk(v) {
  if (Array.isArray(v)) return v.forEach(walk);
  if (v && typeof v === 'object') {
    if (typeof v.type === 'string') seen.add(v.type);
    Object.values(v).forEach(walk);
  }
}
walk(ast);
console.log([...seen].filter((t) => /comment/i.test(t)).join(', ') || '(no comment node types)');
console.log('all types sample:', [...seen].slice(0, 20).join(', '));
