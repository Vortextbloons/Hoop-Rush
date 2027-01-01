import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { active, blockers, files, findRun, findTask, fingerprint, pathsIn, store } from './state.mjs';

export function verify(root, arg) {
  const integration = arg.startsWith('--integration=');
  const ids = arg.slice(arg.indexOf('=') + 1).split('/');
  if (ids.length !== (integration ? 1 : 2)) throw Error('Expected --task=RUN/TASK or --integration=RUN.');
  const [id, name] = ids;
  const run = findRun(store(root), id);
  if (run.accepted) throw Error('Run already accepted.');
  const task = integration ? null : findTask(run, name);
  if (task) active(task);
  else if (blockers(run).length || !run.tasks.some((t) => t.status === 'done'))
    throw Error('Complete verified work and resolve outstanding claims first: ' + blockers(run).join(', '));
  const inputs = task ? [...task.paths, ...task.tests] : undefined;
  const hash = fingerprint(root, inputs);
  const dir = '.agent/reports/' + id;
  mkdirSync(join(root, dir), { recursive: true });
  const report = dir + '/' + (name ?? 'integration') + '-' + crypto.randomUUID() + '.json';
  const results = [];
  function check(args) {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const output = [result.stdout, result.stderr, result.error?.message].filter(Boolean).join('\n');
    results.push({ args, status: result.status, output });
    console.log(output.trim());
  }
  if (task) {
    const owned = files(root, task.paths).filter(
      (p) => existsSync(join(root, p)) && /\.(?:[cm]?[jt]sx?|css|html|svelte|jsonc?|ya?ml)$/.test(p),
    );
    for (let i = 0; i < owned.length; i += 80) check(['fmt', '--check', ...owned.slice(i, i + 80).map((p) => './' + p)]);
    for (const path of pathsIn(root, task.tests)) {
      if (!existsSync(join(root, path)) || !statSync(join(root, path)).isFile())
        results.push({ status: 1, output: 'Missing test: ' + path });
      else check(['test', '--timeout', '45000', './' + path]);
    }
  } else {
    check(['scripts/verify-agent.mjs', '--all', '--json', report.replace('.json', '.suite.json')]);
    const tests = [...new Set(run.tasks.filter((t) => t.status === 'done').flatMap((t) => t.tests))];
    for (const test of tests) check(['test', '--timeout', '45000', './' + test]);
  }
  const stable = hash === fingerprint(root, inputs);
  const record = {
    kind: integration ? 'integration' : 'task',
    at: new Date().toISOString(),
    report,
    hash,
    revision: run.revision,
    version: task?.version,
    ok: stable && results.length > 0 && results.every((r) => r.status === 0),
  };
  store(root, (runs) => {
    const current = findRun(runs, id);
    const target = task ? findTask(current, name) : current;
    if (
      current.accepted ||
      (task
        ? target.version !== task.version || target.status !== 'active' || target.expires <= Date.now()
        : current.revision !== run.revision)
    )
      throw Error('Assignment changed during verification. Recheck the current run.');
    writeFileSync(join(root, report), JSON.stringify({ ...record, stable, inputs, results }, null, 2));
    target.checks.push(record);
  });
  if (!stable) console.error('Verification inputs changed during checks.');
  console.log((record.ok ? 'PASS ' : 'FAIL ') + report);
  return record.ok;
}
