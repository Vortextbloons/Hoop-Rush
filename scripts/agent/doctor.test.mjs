import { test, expect, afterEach } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const temp = [];
afterEach(() => {
  for (const path of temp.splice(0)) rmSync(path, { recursive: true, force: true });
});
function doctor(cwd, ...args) {
  return spawnSync(process.execPath, ['scripts/agent/cli.mjs', 'doctor', ...args], { cwd, encoding: 'utf8' });
}

test('doctor reports the workspace and Bun version for a configured checkout', () => {
  const text = doctor(workspace);
  expect(text.status).toBe(0);
  expect(text.stdout).toContain('Workspace: ' + workspace);
  expect(text.stdout).toContain('Bun: ' + Bun.version);
  expect(text.stdout).toContain('representative dependencies resolved');

  const result = doctor(workspace, '--json');
  expect(result.status).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({ ok: true, workspace, bun: Bun.version, missing: [], fix: null });
  expect(report.checked).toBeGreaterThan(0);
});

test('doctor fails clearly for an isolated fixture with missing dependencies and no coordination storage', () => {
  const root = mkdtempSync(join(tmpdir(), 'hoop doctor '));
  temp.push(root);
  for (const dir of [
    'packages/engine',
    'packages/test-fixtures',
    'packages/data-contracts',
    'packages/application',
    'packages/persistence',
    'apps/web',
  ])
    mkdirSync(join(root, dir), { recursive: true });
  mkdirSync(join(root, 'scripts/agent'), { recursive: true });
  for (const script of ['agent/cli.mjs', 'agent/state.mjs'])
    copyFileSync(fileURLToPath(new URL('../' + script, import.meta.url)), join(root, 'scripts', script));

  const result = doctor(root, '--json');
  expect(result.status).toBe(1);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({ ok: false, workspace: resolve(root), bun: Bun.version });
  expect(report.fix).toContain('bun install');
  for (const [from, name] of [
    ['packages/engine', '@hoop-rush/data-contracts'],
    ['packages/engine', '@hoop-rush/test-fixtures'],
    ['packages/test-fixtures', '@hoop-rush/data-contracts'],
    ['packages/data-contracts', 'zod'],
    ['packages/data-contracts', '@noble/hashes/sha2.js'],
    ['packages/application', '@hoop-rush/engine'],
    ['packages/persistence', 'dexie'],
    ['apps/web', 'svelte'],
    ['apps/web', '@supabase/supabase-js'],
  ])
    expect(report.missing.some((item) => item.from === from && item.package === name)).toBeTrue();

  const text = doctor(root);
  expect(text.status).toBe(1);
  expect(text.stdout).toContain('Workspace: ' + resolve(root));
  expect(text.stdout).toContain('Bun: ' + Bun.version);
  expect(text.stdout).toContain('packages/engine -> @hoop-rush/data-contracts');
  expect(text.stdout).toContain('bun install');
  expect(existsSync(join(root, '.agent'))).toBeFalse();
});
