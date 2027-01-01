import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, maxBuffer: 128 * 1024 * 1024 });
}

export function pathsIn(root, inputs) {
  return [
    ...new Set(
      inputs.map((input) => {
        const path = input.replaceAll('\\', '/').replace(/\/+$/, '');
        if (
          !path ||
          /[:*?"<>|\x00-\x1f]/.test(path) ||
          path.startsWith('-') ||
          path.split('/').some((part) => !part || /^\.\.?$|^\.git$|^\.agent$|[. ]$/i.test(part))
        ) {
          throw Error('Expected a literal repository-relative path: ' + input);
        }
        let entry = root;
        for (const part of path.split('/')) {
          entry = join(entry, part);
          if (existsSync(entry) && lstatSync(entry).isSymbolicLink()) throw Error('Symlink in path: ' + path);
        }
        return path;
      }),
    ),
  ];
}

export function covers(parent, path) {
  return (path.toLowerCase() + '/').startsWith(parent.toLowerCase() + '/');
}

export function conflicts(tasks, paths, now = Date.now()) {
  return tasks.filter(
    (t) => t.status === 'active' && t.expires > now && t.paths.some((a) => paths.some((b) => covers(a, b) || covers(b, a))),
  );
}

export function files(root, paths) {
  return git(root, '--literal-pathspecs', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths)
    .toString()
    .split('\0')
    .filter(Boolean);
}

export function fingerprint(root, paths) {
  const hash = createHash('sha256');
  hash.update(git(root, 'rev-parse', 'HEAD'));
  if (!paths) hash.update(git(root, 'diff', '--no-ext-diff', '--no-textconv', '--binary', 'HEAD', '--'));
  const names = paths
    ? files(root, paths)
    : git(root, 'ls-files', '-z', '--others', '--exclude-standard').toString().split('\0').filter(Boolean);
  for (const name of names.sort()) {
    const path = join(root, name);
    hash.update(name + '\0');
    if (!existsSync(path)) {
      hash.update('deleted\0');
      continue;
    }
    if (relative(realpathSync(root), realpathSync(path)).startsWith('..') || !lstatSync(path).isFile())
      throw Error('Unsupported verification input: ' + name);
    hash.update(createHash('sha256').update(readFileSync(path)).digest());
  }
  return hash.digest('hex');
}

export function store(root, change) {
  const dir = resolve(root, '.agent');
  const file = join(dir, 'runs.sqlite');
  if (!change && !existsSync(file)) return [];
  if (change) mkdirSync(dir, { recursive: true });
  const db = new Database(file, { readonly: !change, create: Boolean(change) });
  try {
    db.exec('PRAGMA busy_timeout=5000');
    if (change) db.exec('CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
    const read = () => JSON.parse(db.query('SELECT data FROM workspace WHERE id=1').get()?.data ?? '[]');
    if (!change) return read();
    return db
      .transaction(() => {
        const runs = read();
        const result = change(runs);
        db.run('INSERT OR REPLACE INTO workspace VALUES (1, ?)', [JSON.stringify(runs)]);
        return result;
      })
      .immediate();
  } finally {
    db.close();
  }
}

export function findRun(runs, id) {
  const run = runs.find((r) => r.id === id);
  if (!run) throw Error('Unknown run: ' + id);
  return run;
}

export function findTask(run, id) {
  const task = run.tasks.find((t) => t.id === id);
  if (!task) throw Error('Unknown assignment: ' + id);
  return task;
}

export function active(task) {
  if (task.status !== 'active' || task.expires <= Date.now()) throw Error('Claim inactive or expired. Renew before working.');
}

export function blockers(run) {
  return run.tasks.filter((t) => !['done', 'released'].includes(t.status)).map((t) => t.id);
}

export function update(runs, command, args, options, now = Date.now()) {
  const [id, name, ...paths] = args;
  const valid = (value) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value ?? '');
  if (!valid(id)) throw Error('Use a lowercase run ID.');
  const at = new Date(now).toISOString();
  if (command === 'start') {
    if (runs.some((r) => r.id === id)) throw Error('Run already exists.');
    if (!options.goal || !options.owner) throw Error('Specify --goal and --owner.');
    runs.push({ id, goal: options.goal, parent: options.owner, scope: options.scope, created: at, tasks: [], notes: [], checks: [] });
    return;
  }
  const run = findRun(runs, id);
  if (run.accepted) throw Error('Run already accepted.');
  if (command === 'accept') {
    if (options.owner !== run.parent) throw Error('Acceptance belongs to ' + run.parent);
    const check = run.checks.at(-1);
    if (
      !check?.ok ||
      check.kind !== 'integration' ||
      check.revision !== run.revision ||
      check.hash !== options.hash ||
      blockers(run).length ||
      !options.note
    )
      throw Error('Need current passing integration and --note documenting review.');
    run.accepted = { at, owner: run.parent, note: options.note };
    return;
  }
  run.revision = (run.revision ?? 0) + 1;
  if (command === 'note') {
    if (!options.note) throw Error('Specify --note.');
    run.notes.push({ at, note: options.note });
    return;
  }
  if (!valid(name) || !options.owner) throw Error('Specify a task ID and --owner.');
  if (command === 'claim') {
    if (options.owner === run.parent) throw Error('Use distinct parent and implementation owners.');
    if (run.tasks.some((t) => t.id === name) || !paths.length || !options.goal)
      throw Error('Use a new task ID, --goal and at least one path.');
    run.tasks.push({ id: name, run: id, owner: options.owner, goal: options.goal, paths, tests: options.tests, checks: [], notes: [] });
  }
  const t = findTask(run, name);
  if (t.owner !== options.owner) throw Error('Claim belongs to ' + t.owner);
  if (['claim', 'renew'].includes(command)) {
    const others = runs.flatMap((r) => r.tasks).filter((other) => other !== t);
    const busy = conflicts(others, t.paths, now);
    if (busy.length)
      throw Error('Conflict with ' + busy.map((b) => b.run + '/' + b.id + ' (' + b.owner + '): ' + b.paths.join(', ')).join('; '));
    t.status = 'active';
    t.expires = now + options.minutes * 60000;
    t.version = (t.version ?? 0) + 1;
  } else if (command === 'done') {
    active(t);
    const check = t.checks.at(-1);
    if (!check?.ok || check.hash !== options.hash || check.version !== t.version || !options.note)
      throw Error('Need current passing task verification and --note for handoff.');
    t.status = 'done';
  } else if (command === 'release') {
    if (t.status !== 'active') throw Error('Only outstanding claims can be released.');
    if (!options.note) throw Error('Explain abandoned work using --note.');
    t.status = 'released';
  } else throw Error('Unknown command: ' + command);
  t.updated = at;
  if (options.note) t.notes.push({ at, note: options.note });
}
