// Agent verify harness flags: --all, --fast, --fresh, --fix, --type-lint/--full,
// --pkg=<packages>, --base=<ref>, --json [path], and --build (opt-in apps/web
// production build; default verify/verify:ci skip it because CI has a separate build job).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runStartedAt = Date.now();
const args = process.argv.slice(2);
if (args.some((arg) => /^--(?:task|integration)(?:=|$)/.test(arg))) {
  try {
    if (args.length !== 1 || !args[0].includes('=')) throw Error('Use --task=RUN/TASK or --integration=RUN alone.');
    const { verify } = await import('./agent/verify.mjs');
    process.exit(verify(root, args[0]) ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
const all = args.includes('--all');
const fast = args.includes('--fast');
const fresh = args.includes('--fresh');
const fix = args.includes('--fix');
const build = args.includes('--build');
const typeLint = args.includes('--type-lint') || args.includes('--full');
const pkgFilters = args
  .filter((arg) => arg.startsWith('--pkg='))
  .flatMap((arg) => arg.slice('--pkg='.length).split(','))
  .map((value) => value.trim())
  .filter(Boolean);
const jsonAt = args.indexOf('--json');
const jsonPath =
  jsonAt >= 0
    ? args[jsonAt + 1] === undefined || args[jsonAt + 1].startsWith('--')
      ? join(root, '.verify-report.json')
      : args[jsonAt + 1]
    : null;
const baseArg = args.find((arg) => arg.startsWith('--base='));
const base = baseArg ? baseArg.slice('--base='.length) : 'origin/main';
const baseRef = spawnSync('git', ['rev-parse', '--verify', base], { cwd: root, encoding: 'utf8' }).status === 0 ? base : 'HEAD';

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
  'scripts/verify-agent.mjs',
  'scripts/generate-barrels.mjs',
  'scripts/clean.mjs',
  '.husky/pre-commit',
]);
const hasPkgFilter = pkgFilters.length > 0;
const allChanged =
  !hasPkgFilter &&
  (all || uniquePaths.some((path) => globalChanges.has(path) || path.startsWith('.github/') || path.startsWith('.husky/')));

const selected = new Set(
  hasPkgFilter
    ? packages.filter((pkg) => pkgFilters.includes(pkg.dir) || pkgFilters.includes(pkg.name)).map((pkg) => pkg.name)
    : allChanged
      ? packages.map((pkg) => pkg.name)
      : packages.filter((pkg) => uniquePaths.some((path) => path.startsWith(`${pkg.dir}/`))).map((pkg) => pkg.name),
);

if (!hasPkgFilter) {
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const pkg of packages) {
      if (selected.has(pkg.name)) continue;
      const deps = [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies].flatMap((group) =>
        Object.keys(group ?? {}),
      );
      if (deps.some((dependency) => selected.has(dependency))) {
        selected.add(pkg.name);
        expanded = true;
      }
    }
  }
}

if (fresh) {
  const clean = spawnSync(process.execPath, [join(root, 'scripts/clean.mjs')], { cwd: root, encoding: 'utf8' });
  process.stdout.write(clean.stdout);
}

const results = [];

function compactFailureLines(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean);
  const interesting = lines.filter((line) => /error TS|\(fail\)|FAIL|error:|✖|\[warn\]|expected|Received|Expected/i.test(line));
  const chosen = interesting.length > 0 ? interesting : lines;
  const maxLines = 12;
  const head = chosen.slice(0, maxLines);
  if (chosen.length > maxLines) {
    head.push(`... (${String(chosen.length - maxLines)} more matching lines; rerun with --json)`);
  }
  return head;
}

function runAsync(label, argv, cwd, rerunHint) {
  return new Promise((resolveTask) => {
    const started = Date.now();
    const startOffsetMs = started - runStartedAt;
    const child = spawn(argv[0], argv.slice(1), { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('close', (status) => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      const ms = Date.now() - started;
      const ok = status === 0;
      results.push({
        label,
        ok,
        ms,
        status,
        startOffsetMs,
        endOffsetMs: Date.now() - runStartedAt,
        output: ok ? '' : text,
        rerun: ok ? '' : rerunHint,
      });
      if (ok) {
        process.stdout.write(`PASS ${label} (${String(ms)} ms)\n`);
      } else {
        const lines = compactFailureLines(text)
          .map((line) => `  ${line.slice(0, 240)}`)
          .join('\n');
        process.stdout.write(`FAIL ${label} (${String(ms)} ms)\n${lines}\n  rerun: ${rerunHint}\n`);
      }
      resolveTask(ok);
    });
  });
}

function testFlagsFor(pkg) {
  const baseFlags = (pkg.scripts?.['test:run'] ?? '')
    .replace(/^bun test\s*/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!baseFlags.includes('--only-failures')) baseFlags.push('--only-failures');
  if (!baseFlags.includes('--dots')) baseFlags.push('--dots');
  if (fast && !baseFlags.includes('--bail=1')) baseFlags.push('--bail=1');
  return baseFlags;
}

const ordered = packages.filter((pkg) => selected.has(pkg.name));
if (ordered.length === 0 && !allChanged) {
  process.stdout.write('verify: no affected packages\n');
}

const fmtArgs = fix ? ['fmt', '--write', '.'] : all || hasPkgFilter ? ['fmt', '--check', '.'] : ['fmt', '--check', `--changed=${baseRef}`];
await runAsync(fix ? 'fix:format' : 'format', ['bun', ...fmtArgs], root, 'bun run format');

if (!fix && (all || uniquePaths.some((path) => path.startsWith('scripts/agent/') || path === 'scripts/verify-agent.mjs'))) {
  await runAsync('agent:tests', ['bun', 'run', 'test:agent'], root, 'bun run test:agent');
}

if (fix) {
  await runAsync('barrels:generate', ['bun', 'scripts/generate-barrels.mjs'], root, 'bun run barrels');
} else {
  await runAsync('barrels', ['bun', 'scripts/generate-barrels.mjs', '--check'], root, 'bun run barrels');
}

if (fix) {
  await Promise.all(
    ordered
      .filter((pkg) => pkg.scripts?.['lint:fix'])
      .map((pkg) =>
        runAsync(`${pkg.dir}:lint:fix`, ['bun', 'run', 'lint:fix'], join(root, pkg.dir), `bun run --filter ${pkg.name} lint:fix`),
      ),
  );
} else {
  const staticTasks = [];
  for (const pkg of ordered) {
    const dir = join(root, pkg.dir);
    const scripts = pkg.scripts ?? {};
    const skipSlowStatic = fast && pkg.dir === 'apps/web';
    if (scripts.check && !skipSlowStatic) {
      staticTasks.push(runAsync(`${pkg.dir}:check`, ['bun', 'run', 'check'], dir, `bun run --filter ${pkg.name} check`));
    }
    if (scripts.lint && !fast) {
      staticTasks.push(runAsync(`${pkg.dir}:lint`, ['bun', 'run', 'lint'], dir, `bun run --filter ${pkg.name} lint`));
    }
    if (scripts['lint:type'] && typeLint) {
      staticTasks.push(runAsync(`${pkg.dir}:lint:type`, ['bun', 'run', 'lint:type'], dir, `bun run --filter ${pkg.name} lint:type`));
    }
  }
  await Promise.all(staticTasks);

  const testPackages = ordered.filter((pkg) => pkg.scripts?.['test:run']);
  let nextTest = 0;
  const testWorker = async () => {
    while (nextTest < testPackages.length) {
      const pkg = testPackages[nextTest];
      nextTest += 1;
      if (pkg === undefined) return;
      const dir = join(root, pkg.dir);
      const flags = testFlagsFor(pkg);
      const argv = all ? ['bun', 'test', ...flags] : ['bun', 'test', `--changed=${baseRef}`, ...flags];
      const label = `${pkg.dir}:${all ? 'test:run' : 'test:changed'}`;
      await runAsync(label, argv, dir, `cd ${pkg.dir} && ${argv.join(' ')}`);
    }
  };
  const testConcurrency = Math.min(3, testPackages.length);
  await Promise.all(Array.from({ length: testConcurrency }, () => testWorker()));

  const webPkg = ordered.find((pkg) => pkg.dir === 'apps/web');
  if (build && webPkg?.scripts?.build) {
    await runAsync('apps/web:build', ['bun', 'run', 'build'], join(root, webPkg.dir), 'bun run build');
  }
}

const failures = results.filter((entry) => !entry.ok);
const wallMs = Date.now() - runStartedAt;
if (jsonPath) {
  writeFileSync(
    jsonPath,
    JSON.stringify({ base: baseRef, all, fast, fix, typeLint, wallMs, generatedAt: new Date().toISOString(), results, failures }, null, 2),
  );
}
process.stdout.write(
  `verify: ${String(results.length - failures.length)}/${String(results.length)} passed, ${String(failures.length)} failed (${String(wallMs)} ms wall)\n`,
);
process.exit(failures.length === 0 ? 0 : 1);
