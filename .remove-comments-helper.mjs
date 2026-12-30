
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';

const parser = await import('file:///C:/Users/isaac/Desktop/DevProjects/Web%20Apps/Hoop%20Rush/node_modules/.bun/%40typescript-eslint%2Bparser%408.79.0%2B17932bb412b4580b/node_modules/%40typescript-eslint/parser/dist/index.js');
let svelteParse = null;
try {
  const mod = await import('file:///C:/Users/isaac/Desktop/DevProjects/Web%20Apps/Hoop%20Rush/apps/web/node_modules/svelte/src/compiler/index.js');
  svelteParse = mod.parse;
} catch {
  svelteParse = null;
}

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
      if (k === 'styles' && typeof v === 'string') {
        out[k] = v.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ');
        continue;
      }
      const stripped = stripAst(v);
      if (stripped !== DROP) out[k] = stripped;
    }
    return out;
  }
  return value;
}

function hashOf(ast) {
  return createHash('sha256').update(JSON.stringify(stripAst(ast))).digest('hex');
}

const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  if (!line.trim()) continue;
  const req = JSON.parse(line);
  try {
    if (req.mode === 'svelte') {
      if (!svelteParse) {
        process.stdout.write(JSON.stringify({ id: req.id, unavailable: true }) + '\n');
        continue;
      }
      const ast = svelteParse(req.text, { modernAst: true });
      process.stdout.write(JSON.stringify({ id: req.id, hash: hashOf(ast) }) + '\n');
      continue;
    }
    const result = parser.parseForESLint(req.text, {
      loc: true,
      range: true,
      comment: true,
      jsx: false,
      filePath: req.filePath,
    });
    const comments = (result.ast.comments ?? []).map((c) => [c.range[0], c.range[1], c.type]);
    process.stdout.write(JSON.stringify({ id: req.id, comments, hash: hashOf(result.ast) }) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ id: req.id, error: String((e && e.message) || e) }) + '\n');
  }
}
