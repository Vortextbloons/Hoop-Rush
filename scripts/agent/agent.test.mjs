import { test, expect, afterEach } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conflicts, pathsIn, store, update } from './state.mjs';

const temp = [];
afterEach(() => {
  for (const path of temp.splice(0)) rmSync(path, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'hoop agent '));
  temp.push(root);
  return root;
}
test('overlapping paths respect case, directory boundaries, and lease expiry', () => {
  const tasks = [{ status: 'active', expires: 20, paths: ['packages/engine/src/game.ts'] }];
  for (const path of ['packages/engine', 'packages/ENGINE/src/game.ts']) expect(conflicts(tasks, [path], 19)).toHaveLength(1);
  expect(conflicts(tasks, ['packages/engine/src/game.tsx'], 19)).toHaveLength(0);
  expect(conflicts(tasks, ['packages'], 20)).toHaveLength(0);
  for (const path of ['../foo', 'C:\\work', '/root', 'x/../y', '.agent/db', '*.ts', '.git/config'])
    expect(() => pathsIn('.', [path])).toThrow();
});

test('expired owners cannot reclaim a reassigned path and failed transactions roll back', () => {
  const root = fixture();
  const opts = { owner: 'a', minutes: 1, goal: 'goal', tests: [] };
  const apply = (command, args, now) => store(root, (runs) => update(runs, command, args, opts, now));
  apply('start', ['one'], 0);
  apply('start', ['two'], 0);
  opts.owner = 'worker';
  apply('claim', ['one', 'old', 'a'], 0);
  expect(() => apply('claim', ['two', 'new', 'a/b'], 1)).toThrow('Conflict');
  expect(store(root)[1].tasks).toHaveLength(0);
  apply('claim', ['two', 'new', 'a/b'], 60001);
  expect(() => apply('renew', ['one', 'old'], 60002)).toThrow('Conflict');
});

test('CLI persists independent assignment and integration evidence and rejects stale results', () => {
  const root = fixture();
  const put = (name, data) => writeFileSync(join(root, name), data);
  mkdirSync(join(root, 'scripts/agent'), { recursive: true });
  for (const script of ['agent/cli.mjs', 'agent/state.mjs', 'agent/verify.mjs', 'verify-agent.mjs'])
    copyFileSync(fileURLToPath(new URL('../' + script, import.meta.url)), join(root, 'scripts', script));
  const run = (bin, args, ok = true) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    const result = spawnSync(bin, args, { cwd: root, encoding: 'utf8', env });
    const output = result.stdout + result.stderr;
    if ((result.status === 0) !== ok) throw Error(args.join(' ') + ' ' + output);
    return output;
  };
  const agent = (args, ok) => run(process.execPath, ['scripts/agent/cli.mjs', ...args.split(' ')], ok);
  const verify = (arg, ok) => run(process.execPath, ['scripts/verify-agent.mjs', arg], ok);
  put('.gitignore', '.agent/\n');
  put('bunfig.toml', '[fmt]\nignorePatterns = [".agent/**"]\n');
  put('package.json', '{"workspaces":[],"scripts":{"test:agent":"bun test ./unit.test.js"}}\n');
  put('scripts/generate-barrels.mjs', '');
  put('unit.test.js', "import { test } from 'bun:test';\ntest('works', () => {});\n");
  put('owned.js', 'export const value = 1;\n');
  run('git', ['init', '-q']);
  run('git', ['add', '.']);
  run('git', [
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture',
    '--no-verify',
    '--no-gpg-sign',
  ]);
  run(process.execPath, ['fmt', '--write', '.']);
  expect(agent('status')).toContain('No runs');
  expect(existsSync(join(root, '.agent'))).toBeFalse();
  agent('start run --owner parent --goal objective');
  agent('claim run task owned.js --owner worker --goal criteria --test unit.test.js');
  agent('conflicts OWNED.js', false);
  agent('renew run task --owner other', false);
  agent('note run --note next');
  expect(agent('resume run')).toContain('next');
  const claim = agent('claim run other second.js --owner sibling --goal unrelated --test unit.test.js');
  expect(claim).not.toContain('criteria');
  for (const flag of ['', ' --json']) {
    const brief = agent('task run task' + flag);
    expect(brief).toContain('criteria');
    expect(brief).not.toContain('sibling');
    expect(brief).not.toContain('unrelated');
    expect(brief).not.toContain('next');
  }
  expect(agent('status')).not.toContain('criteria');
  agent('resume', false);
  agent('release run other --owner sibling --note canceled');
  verify('--integration=run', false);
  put('unrelated.js', 'const  invalid=  2;');
  verify('--task=run/task');
  const done = 'done run task --owner worker --note reviewed';
  put('owned.js', 'export const value = 2;\n');
  agent(done, false);
  verify('--task=run/task');
  agent(done);
  verify('--integration=run', false);
  agent('accept run --owner parent --note reviewed', false);
  run(process.execPath, ['fmt', '--write', 'unrelated.js']);
  verify('--integration=run');
  put('unrelated.js', 'export const value = 3;\n');
  agent('accept run --owner parent --note reviewed', false);
  verify('--integration=run');
  agent('accept run --owner worker --note reviewed', false);
  agent('accept run --owner parent --note reviewed');
  expect(agent('pending --json').trim()).toBe('[]');
  expect(agent('status --json').trim()).toBe('[]');
  expect(agent('status --all')).toContain('accepted');
  const result = JSON.parse(agent('handoff run --json'))[0];
  expect(result.checks.map((c) => c.ok)).toEqual([false, true, true]);
  expect(existsSync(join(root, result.checks.at(-1).report))).toBeTrue();
}, 30000);
