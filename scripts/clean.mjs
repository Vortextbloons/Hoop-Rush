import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packages = [
  '',
  'apps/web',
  'packages/application',
  'packages/data-contracts',
  'packages/engine',
  'packages/importer',
  'packages/persistence',
  'packages/test-fixtures',
  'tools/cli',
];

const dirs = [
  'node_modules/.vite',
  'node_modules/.cache',
  '.svelte-kit/cache',
  '.eslintcache',
  '.prettiercache',
  'apps/web/.vite',
  'apps/web/node_modules/.vite',
  'apps/web/.svelte-kit/cache',
];

let removed = 0;
for (const pkg of packages) {
  const dir = join(root, pkg);
  if (!existsSync(dir)) continue;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.tsbuildinfo')) {
      rmSync(join(dir, entry.name), { force: true });
      removed += 1;
    }
  }
}
for (const rel of dirs) {
  const path = join(root, rel);
  if (!existsSync(path)) continue;
  rmSync(path, { recursive: true, force: true });
  removed += 1;
}
process.stdout.write(`clean: removed ${String(removed)} generated cache entries\n`);
