import { test, expect, afterEach } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const temp = [];
afterEach(() => {
  for (const path of temp.splice(0)) rmSync(path, { recursive: true, force: true });
});

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const marker = (label) => `bun -e "require('node:fs').writeFileSync('${label}','1')"`;

function write(root, name, data) {
  mkdirSync(join(root, dirname(name)), { recursive: true });
  writeFileSync(join(root, name), data);
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
  if (result.status !== 0) throw Error(args.join(' ') + '\n' + result.stdout + result.stderr);
  return result.stdout;
}

function pkg(name, scripts, extra = {}) {
  return JSON.stringify(
    {
      name,
      version: '1.0.0',
      private: true,
      scripts: { check: marker('ran-check'), lint: marker('ran-lint'), 'test:run': 'bun test', ...scripts },
      ...extra,
    },
    null,
    2,
  );
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'hoop verify plan '));
  temp.push(root);
  write(root, '.gitignore', '.agent/\n.verify-report.json\n');
  write(root, 'bunfig.toml', '[fmt]\nignorePatterns = [".agent/**"]\n');
  write(
    root,
    'package.json',
    JSON.stringify(
      { name: 'fixture-root', private: true, workspaces: ['packages/*', 'apps/*'], scripts: { 'test:agent': 'bun test ./scripts/agent' } },
      null,
      2,
    ),
  );
  write(root, 'scripts/generate-barrels.mjs', '');
  mkdirSync(join(root, 'scripts/agent'), { recursive: true });
  copyFileSync(fileURLToPath(new URL('../verify-agent.mjs', import.meta.url)), join(root, 'scripts/verify-agent.mjs'));

  write(root, 'packages/engine/package.json', pkg('@hoop-rush/engine', { 'lint:type': marker('ran-lint-type') }));
  write(
    root,
    'packages/application/package.json',
    pkg('@hoop-rush/application', {}, { dependencies: { '@hoop-rush/engine': 'workspace:*' } }),
  );
  write(root, 'packages/contracts/package.json', pkg('@hoop-rush/contracts', {}));
  write(
    root,
    'apps/universe/package.json',
    pkg(
      '@hoop-rush/universe',
      { build: marker('ran-build'), 'lint:type': marker('ran-lint-type') },
      { dependencies: { '@hoop-rush/application': 'workspace:*' } },
    ),
  );
  write(root, 'packages/engine/src/game.ts', 'export const game = 1;\n');

  git(root, ['init', '-q']);
  git(root, ['add', '.']);
  git(root, [
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture',
    '--no-verify',
    '--no-gpg-sign',
  ]);
  return root;
}

function plan(root, args) {
  return spawnSync(process.execPath, ['scripts/verify-agent.mjs', ...args], { cwd: root, encoding: 'utf8', env });
}

function snapshot(root) {
  const entries = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!prefix && entry.name === '.git') continue;
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        entries.push(`${name}/`);
        walk(full, name);
      } else entries.push(`${name}:${readFileSync(full).toString('base64')}`);
    }
  };
  walk(root, '');
  return entries;
}

test('plan shows affected direct and dependent packages, agent tests, and exact scopes without side effects', () => {
  const root = fixture();
  write(root, 'packages/engine/src/change.ts', 'export const changed = true;\n');
  write(root, 'scripts/agent/sample.test.mjs', "import { test } from 'bun:test';\ntest('sample', () => {});\n");
  const before = snapshot(root);

  const result = plan(root, ['--plan']);
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  const out = result.stdout;
  expect(out).toContain('verify plan (read-only; no checks run)');
  expect(out).toContain('base: HEAD (requested origin/main)');
  expect(out).toContain('scope: changed');
  expect(out).toContain('affected packages (3): 1 direct, 2 dependents');
  const directLine = out.split('\n').find((line) => line.startsWith('  direct: '));
  expect(directLine).toContain('packages/engine (@hoop-rush/engine)');
  const dependentsLine = out.split('\n').find((line) => line.startsWith('  dependents: '));
  expect(dependentsLine).toContain('packages/application (@hoop-rush/application)');
  expect(dependentsLine).toContain('apps/universe (@hoop-rush/universe)');
  expect(out).not.toContain('@hoop-rush/contracts');
  expect(out).toContain('agent tests: run - bun run test:agent');
  expect(out).toContain('format: bun fmt --check --changed=HEAD');
  expect(out).toContain('barrels: bun scripts/generate-barrels.mjs --check');
  expect(out).toContain('packages/engine:check: bun run check (cwd packages/engine)');
  expect(out).toContain('packages/engine:lint: bun run lint (cwd packages/engine)');
  expect(out).toContain('apps/universe:check: bun run check (cwd apps/universe)');
  expect(out).toContain('packages/engine:test:changed: bun test --changed=HEAD --only-failures --dots (cwd packages/engine)');
  expect(out).toContain('apps/universe:test:changed: bun test --changed=HEAD --only-failures --dots (cwd apps/universe)');
  expect(out).not.toContain('apps/universe:build');
  expect(snapshot(root)).toEqual(before);
});

test('plan honors --fast, --all, --pkg, --build, and no-change workspaces', () => {
  const root = fixture();
  const cleanBefore = snapshot(root);
  const clean = plan(root, ['--plan']);
  expect(clean.status).toBe(0);
  expect(clean.stdout).toContain('affected packages (0): 0 direct, 0 dependents');
  expect(clean.stdout).toContain('  none');
  expect(clean.stdout).toContain('agent tests: skip');
  expect(clean.stdout).toContain('checks (2):');
  expect(clean.stdout).toContain('tests (0):\n  none');
  expect(snapshot(root)).toEqual(cleanBefore);

  write(root, 'packages/engine/src/change.ts', 'export const changed = true;\n');
  const before = snapshot(root);

  const fast = plan(root, ['--plan', '--fast']);
  expect(fast.status).toBe(0);
  expect(fast.stdout).toContain('scope: changed --fast');
  expect(fast.stdout).toContain('agent tests: skip');
  expect(fast.stdout).toContain('packages/engine:check: bun run check (cwd packages/engine)');
  expect(fast.stdout).not.toMatch(/:lint(?::type)?:/);
  expect(fast.stdout).not.toContain('apps/universe:check:');
  expect(fast.stdout).toContain(
    'packages/engine:test:changed: bun test --changed=HEAD --only-failures --dots --bail=1 (cwd packages/engine)',
  );

  const all = plan(root, ['--plan', '--all', '--type-lint']);
  expect(all.status).toBe(0);
  expect(all.stdout).toContain('scope: --all --type-lint');
  expect(all.stdout).toContain('affected packages (4): 4 direct, 0 dependents');
  const allDirectLine = all.stdout.split('\n').find((line) => line.startsWith('  direct: '));
  for (const entry of [
    'packages/engine (@hoop-rush/engine)',
    'packages/application (@hoop-rush/application)',
    'packages/contracts (@hoop-rush/contracts)',
    'apps/universe (@hoop-rush/universe)',
  ])
    expect(allDirectLine).toContain(entry);
  expect(all.stdout).toContain('agent tests: run - bun run test:agent (--all)');
  expect(all.stdout).toContain('format: bun fmt --check .');
  expect(all.stdout).toContain('packages/engine:lint:type: bun run lint:type (cwd packages/engine)');
  expect(all.stdout).toContain('packages/contracts:check: bun run check (cwd packages/contracts)');
  expect(all.stdout).toContain('packages/contracts:test:run: bun test --only-failures --dots (cwd packages/contracts)');
  expect(all.stdout).not.toContain('--changed=');

  const filtered = plan(root, ['--plan', '--pkg=packages/application']);
  expect(filtered.status).toBe(0);
  expect(filtered.stdout).toContain('scope: --pkg=packages/application');
  expect(filtered.stdout).toContain('affected packages (1): 1 direct, 0 dependents');
  expect(filtered.stdout).toContain('direct: packages/application (@hoop-rush/application)');
  expect(filtered.stdout).toContain('format: bun fmt --check .');
  expect(filtered.stdout).not.toContain('packages/engine');
  expect(filtered.stdout).not.toContain('apps/universe');
  expect(filtered.stdout).toContain(
    'packages/application:test:changed: bun test --changed=HEAD --only-failures --dots (cwd packages/application)',
  );

  const named = plan(root, ['--plan', '--pkg=@hoop-rush/universe', '--build']);
  expect(named.status).toBe(0);
  expect(named.stdout).toContain('scope: --pkg=@hoop-rush/universe --build');
  expect(named.stdout).toContain('affected packages (1): 1 direct, 0 dependents');
  expect(named.stdout).toContain('apps/universe:build: bun run build (cwd apps/universe)');
  expect(snapshot(root)).toEqual(before);
});

test('plan rejects mutating, report, and coordination flags without writing anything', () => {
  const root = fixture();
  const before = snapshot(root);
  for (const args of [
    ['--plan', '--fix'],
    ['--plan', '--fresh'],
    ['--plan', '--json'],
    ['--plan', '--json', 'report.json'],
    ['--plan', '--json=report.json'],
    ['--plan', '--task=run/task'],
    ['--plan', '--integration=run'],
    ['--plan', '--task'],
  ]) {
    const result = plan(root, args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot be combined');
    expect(snapshot(root)).toEqual(before);
  }
  expect(snapshot(root)).not.toContain('.agent/');
  expect(snapshot(root)).not.toContain('report.json');
});
