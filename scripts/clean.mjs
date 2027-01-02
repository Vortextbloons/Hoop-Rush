import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function workspaceDirs() {
  const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const patterns = rootPackage.workspaces?.packages ?? rootPackage.workspaces ?? [];
  const dirs = [''];
  for (const pattern of patterns) {
    const [parent, childPattern] = pattern.split('/');
    if (childPattern !== '*') continue;
    const parentPath = join(root, parent);
    if (!existsSync(parentPath)) continue;
    for (const entry of readdirSync(parentPath, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(join(parent, entry.name));
    }
  }
  return dirs;
}

const packages = workspaceDirs();

const dirs = [
  'node_modules/.vite',
  'node_modules/.cache',
  '.svelte-kit/cache',
  '.eslintcache',
  '.eslintcache.typecheck',
  '.bun-test-timings.json',
  '.prettiercache',
  'apps/universe/.vite',
  'apps/universe/node_modules/.vite',
  'apps/universe/.svelte-kit/cache',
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
