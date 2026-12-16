import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Materializes the retired frozen TypeScript runtime from git on demand.
 *
 * The tree under `scripts/sim-wasm/legacy-runtime/` used to be checked in
 * (38 files). It is now extracted from the pinned commit below — only that
 * subtree, never engine files at any commit — into a gitignored cache:
 *
 *   <repo>/.cache/sim-wasm-legacy-runtime/<full-pin-sha>/
 *
 * (`.cache/` is already ignored in `.gitignore`. Set
 * `HOOP_LEGACY_RUNTIME_CACHE_DIR` to materialize into a different base
 * directory, e.g. an OS tmpdir shared between clones.)
 *
 * Pin rationale: `3cfe4bb2…` is the last commit whose legacy-runtime tree
 * matches the checked-in copy. Its Cap Rush apron pass-interception values
 * (0.012 first-apron / 0.05 second-apron) match the current Rust
 * `possession.rs`, whereas the older engine snapshot named in the legacy
 * README (`3e17805c3…`) used 0.015 / 0.07. Pinning the README snapshot or
 * any engine tree would therefore compare against the wrong reference.
 *
 * Extraction is per-file `git show <pin>:<path>` (portable, no tar). The
 * only rewrite applied to extracted TypeScript is the same one the
 * checked-in copy carried: `@hoop-rush/data-contracts` imports rewritten
 * to a relative path — here recomputed so it resolves from the materialized
 * location to `<repo>/packages/data-contracts/src/index.ts`. Extraction
 * happens in a sibling temp directory and is renamed into place only after
 * the marker (full pin SHA + file list) is written, so a valid cache is
 * never partially visible and a warm cache can be reused offline.
 *
 * Cold-cache limitation: if the pinned commit object is missing (shallow
 * clone), one `git fetch --depth 1 origin <full-sha>` is attempted. If the
 * object is still unavailable (offline, or the remote refuses the fetch),
 * this throws an actionable error naming the pin and the remedy instead of
 * silently falling back to any other reference.
 */
export const LEGACY_RUNTIME_PIN = '3cfe4bb21a82f1be6d544dc25b1a610fcb6509c8';

const LEGACY_RUNTIME_PREFIX = 'scripts/sim-wasm/legacy-runtime';
const MARKER_FILE = '.legacy-runtime-materialized.json';
const DATA_CONTRACTS_INDEX = 'packages/data-contracts/src/index.ts';

export interface LegacyRuntimeMaterializeOptions {
  /** Repository used for git reads and data-contracts resolution. Defaults to this file's repo. */
  readonly repoRoot?: string;
  /** Cache base directory. The materialized root is `<cacheDir>/<pin>`. */
  readonly cacheDir?: string;
  /** Full 40-character commit SHA to materialize. Defaults to the frozen pin. */
  readonly pin?: string;
  /** Attempt one shallow fetch of the pin when its object is missing. Defaults to true. */
  readonly fetchIfMissing?: boolean;
}

interface LegacyRuntimeMarker {
  readonly pin: string;
  readonly sourcePrefix: string;
  readonly files: readonly string[];
}

const materializedRoots = new Map<string, string>();

function defaultRepoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../..');
}

function git(repoRoot: string, args: readonly string[]): Buffer {
  // Capture stdout/stderr instead of inheriting them: availability probes
  // fail routinely on shallow clones and must not spew `fatal:` noise;
  // a failed fetch's stderr is folded into the actionable error instead.
  return execFileSync('git', [...args], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  }) as Buffer;
}

function stderrSnippet(error: unknown): string {
  const stderr = (error as { readonly stderr?: Buffer | string }).stderr;
  return stderr === undefined ? '' : stderr.toString().trim().slice(0, 500);
}

function unavailableMessage(args: {
  readonly pin: string;
  readonly repoRoot: string;
  readonly cacheBase: string;
  readonly fetchAttempted: boolean;
  readonly fetchError: string;
}): string {
  const lines = [
    `Legacy TypeScript runtime pin ${args.pin} is not available in this clone, ` +
      `so the retired ${LEGACY_RUNTIME_PREFIX} reference cannot be materialized from git.`,
  ];
  if (args.fetchAttempted) {
    lines.push(
      `Attempted once: git fetch --depth 1 origin ${args.pin}` +
        (args.fetchError === '' ? '' : ` (failed: ${args.fetchError})`),
    );
  } else {
    lines.push('Automatic fetch of the pin was disabled by the caller.');
  }
  lines.push(
    `Remedy: with network access, run \`git fetch --depth 1 origin ${args.pin}\` ` +
      `(or a full \`git fetch origin\`) in ${args.repoRoot}, then re-run. ` +
      'Shallow or offline clones without the pinned tree object cannot run the legacy ' +
      `parity capture/benchmark until the pin is fetched or a warm materialized cache ` +
      `is restored under ${args.cacheBase} (or HOOP_LEGACY_RUNTIME_CACHE_DIR).`,
  );
  return lines.join('\n');
}

function isValidMaterialized(root: string, pin: string): boolean {
  let marker: LegacyRuntimeMarker;
  try {
    marker = JSON.parse(readFileSync(join(root, MARKER_FILE), 'utf8')) as LegacyRuntimeMarker;
  } catch {
    return false;
  }
  return (
    marker.pin === pin &&
    marker.sourcePrefix === LEGACY_RUNTIME_PREFIX &&
    Array.isArray(marker.files) &&
    marker.files.length > 0 &&
    marker.files.every((file) => existsSync(join(root, ...file.split('/'))))
  );
}

function pinCommitAvailable(repoRoot: string, pin: string): boolean {
  try {
    git(repoRoot, ['cat-file', '-e', `${pin}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function listPinnedFiles(
  repoRoot: string,
  pin: string,
  cacheBase: string,
  options: LegacyRuntimeMaterializeOptions,
): string[] {
  if (!pinCommitAvailable(repoRoot, pin)) {
    const fetchAttempted = options.fetchIfMissing !== false;
    let fetchError = '';
    if (fetchAttempted) {
      try {
        git(repoRoot, ['fetch', '--depth', '1', 'origin', pin]);
      } catch (error) {
        fetchError = stderrSnippet(error);
      }
    }
    if (!pinCommitAvailable(repoRoot, pin)) {
      throw new Error(unavailableMessage({ pin, repoRoot, cacheBase, fetchAttempted, fetchError }));
    }
  }
  const files = git(repoRoot, ['ls-tree', '-r', '--name-only', pin, '--', LEGACY_RUNTIME_PREFIX])
    .toString('utf8')
    .split(/\r?\n/)
    .filter((line) => line !== '');
  if (files.length === 0) {
    throw new Error(
      `Legacy runtime pin ${pin} has no tree at ${LEGACY_RUNTIME_PREFIX}; ` +
        'refusing to materialize an empty reference.',
    );
  }
  return files;
}

/**
 * Rewrites data-contracts import specifiers (already relative in the pinned
 * files, tailored to the old checked-in location) so they resolve from the
 * materialized file to the live data-contracts package in this repo.
 */
function rewriteDataContractsImports(content: string, destFile: string, repoRoot: string): string {
  const target = join(repoRoot, ...DATA_CONTRACTS_INDEX.split('/'));
  let specifier = relative(dirname(destFile), target).replaceAll(sep, '/');
  if (!specifier.startsWith('.')) specifier = `./${specifier}`;
  return content.replace(
    /(['"])[^'"]*?packages\/data-contracts\/src\/index\.ts\1/g,
    (_match, quote: string) => `${quote}${specifier}${quote}`,
  );
}

function extractPinnedTree(args: {
  readonly repoRoot: string;
  readonly cacheBase: string;
  readonly pin: string;
  readonly root: string;
  readonly options: LegacyRuntimeMaterializeOptions;
}): string {
  const { repoRoot, cacheBase, pin, root, options } = args;
  const files = listPinnedFiles(repoRoot, pin, cacheBase, options);
  mkdirSync(cacheBase, { recursive: true });
  // Sibling of the final root, so import rewrites computed against the temp
  // path stay correct after the rename.
  const tmpRoot = join(cacheBase, `.${pin}.tmp-${String(process.pid)}-${String(Date.now())}`);
  rmSync(tmpRoot, { recursive: true, force: true });
  mkdirSync(tmpRoot, { recursive: true });
  const relativeFiles: string[] = [];
  try {
    for (const repoPath of files) {
      const relativePath = repoPath.slice(LEGACY_RUNTIME_PREFIX.length + 1);
      relativeFiles.push(relativePath);
      const dest = join(tmpRoot, ...relativePath.split('/'));
      mkdirSync(dirname(dest), { recursive: true });
      const content = git(repoRoot, ['show', `${pin}:${repoPath}`]);
      if (relativePath.endsWith('.ts')) {
        writeFileSync(dest, rewriteDataContractsImports(content.toString('utf8'), dest, repoRoot));
      } else {
        writeFileSync(dest, content);
      }
    }
    const marker: LegacyRuntimeMarker = {
      pin,
      sourcePrefix: LEGACY_RUNTIME_PREFIX,
      files: relativeFiles,
    };
    writeFileSync(join(tmpRoot, MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`);
  } catch (error) {
    rmSync(tmpRoot, { recursive: true, force: true });
    throw error;
  }
  if (isValidMaterialized(root, pin)) {
    rmSync(tmpRoot, { recursive: true, force: true });
    return root;
  }
  rmSync(root, { recursive: true, force: true });
  renameSync(tmpRoot, root);
  return root;
}

/**
 * Returns the absolute path of the materialized legacy-runtime tree,
 * extracting it from the pinned commit first if no valid warm cache exists.
 */
export function ensureLegacyRuntimeMaterialized(
  options: LegacyRuntimeMaterializeOptions = {},
): string {
  const pin = options.pin ?? LEGACY_RUNTIME_PIN;
  if (!/^[0-9a-f]{40}$/i.test(pin)) {
    throw new Error(
      `Legacy runtime pin must be a full 40-character commit SHA (got "${pin}"); ` +
        'short or branch pins would make the parity reference non-reproducible.',
    );
  }
  const repoRoot = resolve(options.repoRoot ?? defaultRepoRoot());
  const cacheBase = resolve(
    options.cacheDir ??
      process.env.HOOP_LEGACY_RUNTIME_CACHE_DIR ??
      join(repoRoot, '.cache', 'sim-wasm-legacy-runtime'),
  );
  const key = `${repoRoot}\0${cacheBase}\0${pin}`;
  const memoized = materializedRoots.get(key);
  if (memoized !== undefined) return memoized;
  const root = join(cacheBase, pin);
  const resolved = isValidMaterialized(root, pin)
    ? root
    : extractPinnedTree({ repoRoot, cacheBase, pin, root, options });
  materializedRoots.set(key, resolved);
  return resolved;
}

/**
 * Dynamically imports a module from the materialized tree by its path
 * relative to the legacy-runtime root (e.g. `sim/kernel.ts`). The generic
 * parameter carries the module shape; callers pass the structurally
 * identical production module type, as the pinned tree preserves the
 * original `packages/engine/src` layout.
 */
export async function importLegacyRuntime<T>(
  relativePath: string,
  options: LegacyRuntimeMaterializeOptions = {},
): Promise<T> {
  const root = ensureLegacyRuntimeMaterialized(options);
  const url = pathToFileURL(join(root, ...relativePath.split('/'))).href;
  return (await import(url)) as T;
}
