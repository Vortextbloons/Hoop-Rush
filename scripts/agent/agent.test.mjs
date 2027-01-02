import { test, expect, afterEach } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conflicts, pathsIn, store, update } from './state.mjs';
import { verify as verifyRun } from './verify.mjs';

const temp = [];
afterEach(() => {
  for (const path of temp.splice(0)) rmSync(path, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'hoop agent '));
  temp.push(root);
  return root;
}
function copyAgentScripts(root, scripts) {
  mkdirSync(join(root, 'scripts/agent'), { recursive: true });
  for (const script of scripts) copyFileSync(fileURLToPath(new URL('../' + script, import.meta.url)), join(root, 'scripts', script));
  const doctor = fileURLToPath(new URL('../agent/doctor.mjs', import.meta.url));
  if (existsSync(doctor)) copyFileSync(doctor, join(root, 'scripts/agent/doctor.mjs'));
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

function cliFixture(files = {}) {
  const root = fixture();
  const put = (name, data) => {
    mkdirSync(join(root, dirname(name)), { recursive: true });
    writeFileSync(join(root, name), data);
  };
  copyAgentScripts(root, ['agent/cli.mjs', 'agent/state.mjs', 'agent/verify.mjs', 'verify-agent.mjs']);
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
  for (const [name, data] of Object.entries(files)) put(name, data);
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
  return { root, put, run, agent, verify };
}

test('CLI persists independent assignment and integration evidence and rejects stale results', () => {
  const { root, put, run, agent, verify } = cliFixture({
    'unit.test.js': "import { test } from 'bun:test';\ntest('works', () => {});\n",
    'owned.js': 'export const value = 1;\n',
  });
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

test('staged checks both sides of renames and overlapping work without changing the index', () => {
  const { root, run, agent, put } = cliFixture({ 'elsewhere/old name.js': 'export const moved = true;\n' });
  store(root, (runs) => {
    runs.push({ id: 'delivery', tasks: [{ id: 'ready', status: 'done', paths: ['owned'] }] });
  });
  expect(JSON.parse(agent('staged delivery --json'))).toEqual({ staged: 0, outside: [], busy: [] });
  put('owned/feature.js', 'export const value = 2;\n');
  run('git', ['add', 'owned/feature.js']);
  expect(agent('staged delivery')).toContain('1 staged');
  run('git', ['mv', 'elsewhere/old name.js', 'owned/new name.js']);
  const index = run('git', ['ls-files', '--stage']);
  expect(JSON.parse(agent('staged delivery --json', false)).outside).toEqual(['elsewhere/old name.js']);
  agent('start next --owner lead --goal followup');
  agent('claim next work owned/feature.js --owner worker --goal private --test unit.test.js');
  const report = JSON.parse(agent('staged delivery --json', false));
  expect(report.busy).toEqual(['next/work']);
  expect(run('git', ['ls-files', '--stage'])).toBe(index);
});

test('JSON resume and handoff report expired claims without mutating or truncating records', () => {
  const root = fixture();
  copyAgentScripts(root, ['agent/cli.mjs', 'agent/state.mjs']);
  store(root, (runs) => {
    update(runs, 'start', ['stale-run'], { owner: 'lead', goal: 'Objective' }, 0);
    update(runs, 'note', ['stale-run'], { note: 'lead context' }, 1);
    const claim = { owner: 'worker', goal: 'Criteria', minutes: 1, tests: ['unit.test.js'] };
    update(runs, 'claim', ['stale-run', 'stale-task', 'owned.js'], { ...claim, note: 'first update' }, 2);
    update(runs, 'renew', ['stale-run', 'stale-task'], { ...claim, note: 'latest update' }, 3);
    runs[0].tasks[0].checks.push({ report: 'first report' }, { report: 'latest report' });
  });
  const original = store(root);
  const agent = (...args) => {
    const result = spawnSync(process.execPath, ['scripts/agent/cli.mjs', ...args], { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw Error(args.join(' ') + ' ' + result.stdout + result.stderr);
    return result.stdout;
  };
  for (const command of ['resume', 'handoff']) {
    const [record] = JSON.parse(agent(command, 'stale-run', '--json'));
    expect(record.tasks[0].status).toBe('expired');
    expect(record.notes).toHaveLength(1);
    expect(record.tasks[0].notes.map((n) => n.note)).toEqual(['first update', 'latest update']);
    expect(record.tasks[0].checks.map((c) => c.report)).toEqual(['first report', 'latest report']);
    expect(agent(command, 'stale-run')).toContain('stale-task [expired]');
  }
  expect(JSON.parse(agent('task', 'stale-run', 'stale-task', '--json')).status).toBe('expired');
  expect(JSON.parse(agent('status', '--json'))[0]).toMatchObject({ active: 0, expired: 1 });
  expect(store(root)).toEqual(original);
});

test('integration identifies outstanding claims or missing completed work', () => {
  const root = fixture();
  store(root, (runs) => {
    runs.push({ id: 'empty', tasks: [{ id: 'abandoned', status: 'released' }] });
    runs.push({ id: 'busy', tasks: [{ id: 'active-one', status: 'active' }] });
  });
  expect(() => verifyRun(root, '--integration=empty')).toThrow('No completed work to verify');
  expect(() => verifyRun(root, '--integration=busy')).toThrow('active-one');
});

function claimTasks(root, tasks) {
  store(root, (runs) => {
    update(runs, 'start', ['run'], { owner: 'lead', goal: 'Objective' });
    for (const task of tasks)
      update(runs, 'claim', ['run', task.id, task.path], { owner: 'worker', goal: 'Criteria', minutes: 120, tests: task.tests });
  });
}
function reportFrom(root, text) {
  const report = text.trim().split(/\r?\n/).at(-1).split(' ').at(-1);
  return JSON.parse(readFileSync(join(root, report), 'utf8'));
}

test('verify prints compact PASS lines with elapsed ms and keeps full output in the report', () => {
  const { root, verify } = cliFixture({
    'owned.js': 'export const value = 1;\n',
    'unit.test.js':
      "import { test, expect } from 'bun:test';\ntest('noisy pass', () => { for (let i = 1; i <= 30; i++) console.log('noise-line-' + i); expect(1).toBe(1); });\n",
  });
  claimTasks(root, [{ id: 'task', path: 'owned.js', tests: ['unit.test.js'] }]);
  const text = verify('--task=run/task');
  const report = reportFrom(root, text);
  expect(text).toMatch(/PASS fmt --check \.\/owned\.js \(\d+ ms\)/);
  expect(text).toMatch(/PASS test --timeout 45000 \.\/unit\.test\.js \(\d+ ms\)/);
  expect(text).not.toContain('noise-line-');
  expect(report.ok).toBe(true);
  expect(report.stable).toBe(true);
  expect(report.results).toHaveLength(2);
  for (const result of report.results) {
    expect(result.args).toBeArray();
    expect(result.elapsedMs).toBeNumber();
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
  }
  expect(report.results.at(-1).output).toContain('noise-line-30');
}, 30000);

test('verify bounds failure context to first and last lines, keeps full report, and reports missing tests', () => {
  const { root, verify } = cliFixture({
    'owned.js': 'export const value = 1;\n',
    'second.js': 'export const other = 2;\n',
    'unit.test.js':
      "import { test, expect } from 'bun:test';\ntest('noisy fail', () => { for (let i = 1; i <= 30; i++) console.log('diag-line-' + i); expect(1).toBe(2); });\n",
  });
  claimTasks(root, [
    { id: 'task', path: 'owned.js', tests: ['unit.test.js'] },
    { id: 'missing-task', path: 'second.js', tests: ['missing.test.js'] },
  ]);
  const failedText = verify('--task=run/task', false);
  const failed = reportFrom(root, failedText);
  expect(failedText).toMatch(/FAIL test --timeout 45000 \.\/unit\.test\.js \(\d+ ms\)/);
  expect(failedText).toMatch(/\(\d+ lines omitted; full output in \.agent\/reports\/run\/task-/);
  expect(failedText).not.toContain('diag-line-15');
  const outputLines = failed.results
    .at(-1)
    .output.split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  expect(failedText).toContain(outputLines[0]);
  expect(failedText).toContain(outputLines.at(-1));
  expect(failed.ok).toBe(false);
  expect(failed.results.at(-1).elapsedMs).toBeNumber();
  expect(failed.results.at(-1).output).toContain('diag-line-15');
  expect(failed.results.at(-1).output).toContain('diag-line-30');
  const missingText = verify('--task=run/missing-task', false);
  const missing = reportFrom(root, missingText);
  expect(missingText).toContain('FAIL test --timeout 45000 ./missing.test.js (0 ms)');
  expect(missingText).toContain('Missing test: missing.test.js');
  expect(missing.results.at(-1)).toMatchObject({ status: 1, elapsedMs: 0 });
  expect(missing.results.at(-1).output).toBe('Missing test: missing.test.js');
}, 30000);
