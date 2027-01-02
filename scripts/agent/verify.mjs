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
  else {
    const blocking = blockers(run);
    if (blocking.length) throw Error('Complete verified work and resolve outstanding claims first: ' + blocking.join(', '));
    if (!run.tasks.some((t) => t.status === 'done'))
      throw Error('No completed work to verify. Complete and verify at least one task with --task before running --integration.');
  }
  const inputs = task ? [...task.paths, ...task.tests] : undefined;
  const hash = fingerprint(root, inputs);
  const dir = '.agent/reports/' + id;
  mkdirSync(join(root, dir), { recursive: true });
  const report = dir + '/' + (name ?? 'integration') + '-' + crypto.randomUUID() + '.json';
  const results = [];
  function printResult(label, status, output, elapsedMs) {
    const shown = label.length > 160 ? label.slice(0, 157) + '...' : label;
    if (status === 0) return console.log(`PASS ${shown} (${elapsedMs} ms)`);
    console.log(`FAIL ${shown} (${elapsedMs} ms)`);
    const lines = output
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(Boolean)
      .map((line) => (line.length > 240 ? line.slice(0, 237) + '...' : line));
    if (!lines.length) lines.push('(no output)');
    const head = 6;
    const tail = 6;
    if (lines.length <= head + tail) for (const line of lines) console.log('  ' + line);
    else {
      for (const line of lines.slice(0, head)) console.log('  ' + line);
      console.log(`  ... (${lines.length - head - tail} lines omitted; full output in ${report})`);
      for (const line of lines.slice(-tail)) console.log('  ' + line);
    }
  }
  function check(args) {
    const started = Date.now();
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const elapsedMs = Date.now() - started;
    const output = [result.stdout, result.stderr, result.error?.message].filter(Boolean).join('\n');
    results.push({ args, status: result.status, elapsedMs, output });
    printResult(args.join(' '), result.status, output, elapsedMs);
  }
  if (task) {
    const owned = files(root, task.paths).filter(
      (p) => existsSync(join(root, p)) && /\.(?:[cm]?[jt]sx?|css|html|svelte|jsonc?|ya?ml)$/.test(p),
    );
    for (let i = 0; i < owned.length; i += 80) check(['fmt', '--check', ...owned.slice(i, i + 80).map((p) => './' + p)]);
    for (const path of pathsIn(root, task.tests)) {
      if (!existsSync(join(root, path)) || !statSync(join(root, path)).isFile()) {
        const output = 'Missing test: ' + path;
        results.push({ args: ['test', '--timeout', '45000', './' + path], status: 1, elapsedMs: 0, output });
        printResult('test --timeout 45000 ./' + path, 1, output, 0);
      } else check(['test', '--timeout', '45000', './' + path]);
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
