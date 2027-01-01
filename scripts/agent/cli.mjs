import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { conflicts, findRun, findTask, fingerprint, pathsIn, store, update } from './state.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const help = `bun run agent <command>
  start RUN --owner PARENT --goal "objective" [--scope "constraints"]
  claim RUN TASK PATH... --owner AGENT --goal "acceptance criteria" --test FILE [--minutes 120]
  renew RUN TASK --owner AGENT [--note "progress"] [--minutes 120]
  done RUN TASK --owner AGENT --note "changes and remaining risks"
  release RUN TASK --owner AGENT --note "why abandoned"
  note RUN --note "decision or next step"
  task RUN TASK | status [RUN] [--all] | resume RUN | handoff RUN | pending [RUN] | conflicts PATH... [--json]
  accept RUN --owner PARENT --note "independent review findings"
  bun run verify --task=RUN/TASK | --integration=RUN
See scripts/agent/README.md for details.`;

function format(run, task) {
  const lines = task ? [run.scope] : [run.id + ' — ' + run.goal, 'Parent: ' + run.parent + ' | ' + run.scope];
  if (!task) for (const n of run.notes) lines.push(n.at + ' ' + n.note);
  const evidence = (check) => {
    if (check) lines.push('  ' + check.kind + ' ' + (check.ok ? 'PASS' : 'FAIL') + ' ' + check.at + ' ' + check.report);
  };
  for (const t of task ? [task] : run.tasks) {
    const status = t.status === 'active' && t.expires <= Date.now() ? 'expired' : t.status;
    lines.push(t.id + ' [' + status + '] ' + t.owner + ' — ' + t.goal, '  ' + t.paths.join(', '));
    lines.push('  Tests: ' + t.tests.join(', '));
    if (t.status === 'active') lines.push('  Lease until ' + new Date(t.expires).toISOString());
    for (const n of t.notes) lines.push('  ' + n.at + ' ' + n.note);
    evidence(t.checks.at(-1));
    if (status === 'active' || status === 'expired')
      lines.push('  ' + (status === 'expired' ? 'Renew claim first. ' : '') + 'bun run verify --task=' + run.id + '/' + t.id);
  }
  if (task) return lines.join('\n');
  evidence(run.checks.at(-1));
  if (run.accepted) lines.push('Accepted ' + run.accepted.at + ' ' + run.accepted.note);
  else lines.push('Pending independent acceptance. Integration command: bun run verify --integration=' + run.id);
  return lines.join('\n');
}

function main() {
  const {
    positionals: [cmd, ...args],
    values: o,
  } = parseArgs({
    allowPositionals: true,
    options: {
      owner: { type: 'string' },
      scope: { type: 'string', default: 'Follow current user instructions. No publishing by default.' },
      goal: { type: 'string' },
      note: { type: 'string' },
      minutes: { type: 'string', default: '120' },
      test: { type: 'string', multiple: true, default: [] },
      json: { type: 'boolean' },
      all: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (!cmd || cmd === 'help' || o.help) return console.log(help);
  const [id, name, ...paths] = args;
  if (cmd === 'conflicts') {
    if (!args.length) throw Error('Supply paths to check.');
    const busy = conflicts(
      store(root).flatMap((r) => r.tasks),
      pathsIn(root, args),
    );
    console.log(
      o.json
        ? JSON.stringify(busy)
        : busy.map((t) => t.run + '/' + t.id + ' ' + t.owner + ' ' + t.paths.join(', ')).join('\n') || 'No conflicts.',
    );
    if (busy.length) process.exitCode = 1;
    return;
  }
  if (cmd === 'task') {
    const run = findRun(store(root), id);
    const t = findTask(run, name);
    const brief = { ...t, notes: t.notes.slice(-1), checks: t.checks.slice(-1) };
    if (brief.status === 'active' && brief.expires <= Date.now()) brief.status = 'expired';
    return console.log(o.json ? JSON.stringify({ ...brief, scope: run.scope }) : format(run, brief));
  }
  if (['resume', 'handoff'].includes(cmd) && !id) throw Error('Supply one run ID.');
  if (['status', 'resume', 'handoff', 'pending'].includes(cmd)) {
    const runs = store(root);
    const selected = id ? [findRun(runs, id)] : runs;
    if (cmd === 'status' || cmd === 'pending') {
      const rows = selected
        .filter((r) => !r.accepted || (cmd === 'status' && (o.all || id)))
        .map((r) => ({
          id: r.id,
          parent: r.parent,
          state: r.accepted ? 'accepted' : 'pending',
          active: r.tasks.filter((t) => t.status === 'active' && t.expires > Date.now()).length,
          expired: r.tasks.filter((t) => t.status === 'active' && t.expires <= Date.now()).length,
        }));
      return console.log(
        o.json
          ? JSON.stringify(rows)
          : rows.map((r) => r.id + ' ' + r.parent + ' ' + r.state + ' active=' + r.active + ' expired=' + r.expired).join('\n') ||
              'No runs.',
      );
    }
    const records = selected;
    return console.log(o.json ? JSON.stringify(records, null, 2) : records.map((r) => format(r)).join('\n\n') || 'No runs.');
  }
  const options = { ...o, minutes: Number(o.minutes) };
  if (!Number.isInteger(options.minutes) || options.minutes < 1 || options.minutes > 1440) throw Error('Lease must be 1–1440 minutes.');
  if (cmd === 'claim') {
    options.tests = pathsIn(root, o.test);
    if (!options.tests.length || options.tests.some((p) => !/[.](test|spec)[.][cm]?[jt]sx?$/.test(p)))
      throw Error('Supply --test with a focused Bun test file (repeatable).');
  }
  if (cmd === 'accept') options.hash = fingerprint(root);
  if (cmd === 'done') {
    const task = findTask(findRun(store(root), id), name);
    options.hash = fingerprint(root, [...task.paths, ...task.tests]);
  }
  store(root, (runs) => update(runs, cmd, [id, name, ...pathsIn(root, paths)], options));
  console.log(cmd + ' ' + id + (name ? '/' + name : '') + ' OK');
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
