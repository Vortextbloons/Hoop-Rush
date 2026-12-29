import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const all = args.includes('--all');
const fresh = args.includes('--fresh');
const fix = args.includes('--fix');
const jsonAt = args.indexOf('--json');
const jsonPath =
  jsonAt >= 0
    ? args[jsonAt + 1] === undefined || args[jsonAt + 1].startsWith('--')
      ? join(root, '.verify-report.json')
      : args[jsonAt + 1]
    : null;
const baseArg = args.find((arg) => arg.startsWith('--base='));
const base = baseArg ? baseArg.slice('--base='.length) : 'origin/main';
const baseRef =
  spawnSync('git', ['rev-parse', '--verify', base], { cwd: root, encoding: 'utf8' }).status === 0
    ? base
    : 'HEAD';

function gitLines(command) {
  const result = spawnSync('git', command, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.split(/\r?\n/).filter(Boolean) : [];
}

const changedPaths = all
  ? []
  : [
      ...gitLines(['diff', '--name-only', baseRef]),
      ...gitLines(['diff', '--name-only', 'HEAD']),
      ...gitLines(['ls-files', '--others', '--exclude-standard']),
    ];
const uniquePaths = [...new Set(changedPaths)];

const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const patterns = rootPackage.workspaces?.packages ?? rootPackage.workspaces;
const packageDirs = patterns.flatMap((pattern) => {
  const [parent, childPattern] = pattern.split('/');
  if (childPattern !== '*') return [];
  return readdirSync(join(root, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(parent, entry.name));
});
const packages = packageDirs.flatMap((dir) => {
  const packagePath = join(root, dir, 'package.json');
  if (!existsSync(packagePath)) return [];
  return [{ dir: dir.replaceAll('\\', '/'), ...JSON.parse(readFileSync(packagePath, 'utf8')) }];
});

const globalChanges = new Set([
  'package.json',
  'bun.lock',
  'bunfig.toml',
  'tsconfig.base.json',
  'eslint.config.js',
  'eslint.base.config.js',
  '.github/workflows/verify.yml',
  '.github/actions/setup-repo/action.yml',
]);
const allChanged = all || uniquePaths.some((path) => globalChanges.has(path));
const selected = new Set(
  allChanged
    ? packages.map((pkg) => pkg.name)
    : packages
        .filter((pkg) => uniquePaths.some((path) => path.startsWith(`${pkg.dir}/`)))
        .map((pkg) => pkg.name),
);
let expanded = true;
while (expanded) {
  expanded = false;
  for (const pkg of packages) {
    if (selected.has(pkg.name)) continue;
    const deps = [
      pkg.dependencies,
      pkg.devDependencies,
      pkg.optionalDependencies,
      pkg.peerDependencies,
    ].flatMap((group) => Object.keys(group ?? {}));
    if (deps.some((dependency) => selected.has(dependency))) {
      selected.add(pkg.name);
      expanded = true;
    }
  }
}

if (fresh) {
  const clean = spawnSync(process.execPath, [join(root, 'scripts/clean.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  process.stdout.write(clean.stdout);
}

const results = [];
function run(label, argv, cwd) {
  const started = Date.now();
  const output = spawnSync(argv[0], argv.slice(1), {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const text = `${output.stdout ?? ''}${output.stderr ?? ''}`.trim();
  const ok = output.status === 0;
  results.push({
    label,
    ok,
    ms: Date.now() - started,
    status: output.status,
    output: ok ? '' : text,
  });
  const firstError =
    text.split(/\r?\n/).find((line) => /error|FAIL|\(fail\)|error TS/.test(line)) ??
    text.split(/\r?\n/)[0] ??
    '';
  process.stdout.write(
    `${ok ? 'PASS' : 'FAIL'} ${label} (${Date.now() - started} ms)${ok ? '' : `\n  ${firstError.slice(0, 240)}`}\n`,
  );
  return ok;
}

const ordered = packages.filter((pkg) => selected.has(pkg.name));
if (ordered.length === 0 && !allChanged) {
  process.stdout.write('verify: no affected packages\n');
}

// Global formatting is the fastest gate, run natively through Bun.
function bunFmt() {
  const started = Date.now();
  const argv = ['fmt', fix ? '--write' : '--check', '.'];
  const output = spawnSync('bun', argv, { cwd: root, encoding: 'utf8' });
  const text = `${output.stdout ?? ''}${output.stderr ?? ''}`.trim();
  const ok = output.status === 0;
  results.push({
    label: fix ? 'fix:format' : 'format',
    ok,
    ms: Date.now() - started,
    status: output.status,
    output: ok ? '' : text,
  });
  process.stdout.write(
    `${ok ? 'PASS' : 'FAIL'} ${fix ? 'fix:format' : 'format'} (${Date.now() - started} ms)${ok ? '' : `\n  ${text.split(/\r?\n/).find((l) => l.includes('warn')) ?? ''}`}\n`,
  );
}
bunFmt();

for (const pkg of ordered) {
  const dir = join(root, pkg.dir);
  if (fix) {
    run(`${pkg.dir}:lint:fix`, ['bun', 'run', 'lint:fix'], dir);
    continue;
  }
  run(`${pkg.dir}:check`, ['bun', 'run', 'check'], dir);
  run(`${pkg.dir}:lint`, ['bun', 'run', 'lint'], dir);
  if (all) {
    run(`${pkg.dir}:test:run`, ['bun', 'run', 'test:run'], dir);
  } else {
    const baseFlags = (pkg.scripts?.['test:run'] ?? '')
      .replace(/^bun test\s*/, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    run(`${pkg.dir}:test:changed`, ['bun', 'test', `--changed=${baseRef}`, ...baseFlags], dir);
  }
}

const failures = results.filter((entry) => !entry.ok);
if (jsonPath)
  writeFileSync(jsonPath, JSON.stringify({ base: baseRef, all, fix, results, failures }, null, 2));
process.stdout.write(
  `verify: ${String(results.length - failures.length)}/${String(results.length)} passed, ${String(failures.length)} failed\n`,
);
process.exit(failures.length === 0 ? 0 : 1);
