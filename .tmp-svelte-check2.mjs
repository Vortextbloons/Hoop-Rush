import { parse } from './apps/web/node_modules/svelte/src/compiler/index.js';
import { readFileSync } from 'node:fs';

const DROP = Symbol('drop');
function stripAst(value) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      const stripped = stripAst(item);
      if (stripped !== DROP) out.push(stripped);
    }
    return out;
  }
  if (value && typeof value === 'object') {
    if (value.type === 'Comment' || value.type === 'CSSComment') return DROP;
    if (value.type === 'Text' && typeof value.data === 'string') {
      const data = value.data.replace(/\s+/g, ' ').trim();
      return data === '' ? DROP : { type: 'Text', data };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'range' || k === 'loc' || k === 'start' || k === 'end' ||
          k === 'comments' || k === 'parent' || k === 'tokens' || k === 'data') continue;
      const stripped = stripAst(v);
      if (stripped !== DROP) out[k] = stripped;
    }
    return out;
  }
  return value;
}

let src = readFileSync(process.argv[2], 'utf8');
// manually remove the 4 html comments and the css block comment (lines 174..)
src = src.replace(/<!--[\s\S]*?-->/g, '');
src = src.replace(/\/\* Photo-backed[\s\S]*?\*\//, '');
const before = JSON.stringify(stripAst(parse(readFileSync(process.argv[2], 'utf8'), { modernAst: true })));
const after = JSON.stringify(stripAst(parse(src, { modernAst: true })));
if (before === after) {
  console.log('MATCH with normalized hash');
} else {
  let i = 0;
  while (before[i] === after[i]) i++;
  console.log('first diff at', i);
  console.log('BEFORE:', before.slice(Math.max(0, i - 150), i + 250));
  console.log('AFTER :', after.slice(Math.max(0, i - 150), i + 250));
}
