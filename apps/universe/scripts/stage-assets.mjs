#!/usr/bin/env node
/**
 * Stage the curated static assets this edition needs from the tracked
 * `apps/universe/assets/` tree into `apps/universe/static`.
 *
 * Runs automatically at the start of `dev`, `build`, and `preview` (see
 * package.json) and can be run directly with `bun run stage`. Staged output
 * is gitignored — only `static/.gitkeep` is tracked.
 *
 * Deliberately NOT staged (legacy-only surfaces stay in the legacy edition):
 * pools/, collection/, rewrite/, opponents/, projection/, shared/,
 * players-index.json and the other large generated catalogs, and every
 * multiplayer / cap-rush / rewrite / full-court image. The staged tree is
 * kept well under ~100 MB (the franchise-universe catalog and the draft
 * catalog are the bulk of it).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const universeRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assetsRoot = path.join(universeRoot, 'assets');
const outStatic = path.join(universeRoot, 'static');

const MAX_STAGED_BYTES = 100 * 1024 * 1024;

/** Single files copied verbatim, relative to each static root. */
const FILES = [
  'data/manifest.json',
  'data/draft-catalog.json',
  'data/face-index.json',
  'data/franchise-universe/catalog.json',
  'app-icon-512.png',
  'app-icon-96.png',
  'apple-touch-icon.png',
  'favicon-16.png',
  'favicon-32.png',
  'images/README.md',
  'images/modes/classic.jpg',
  'images/modes/sandbox.jpg',
  'images/modes/havoc.jpg',
  'images/modes/franchise-universe.png',
  'images/heroes/classic.webp',
  'images/heroes/sandbox.webp',
  'images/heroes/havoc.webp',
  'images/heroes/franchise-universe.jpg',
];

/** Directories copied recursively from the assets tree. */
const DIRS = ['data/era-sim', 'fonts'];

function fail(message) {
  console.error(`[stage-assets] ${message}`);
  process.exit(1);
}

if (!existsSync(assetsRoot)) {
  fail(`assets tree not found at ${assetsRoot} — cannot stage assets.`);
}
mkdirSync(outStatic, { recursive: true });

// Clear previously staged output (but keep the tracked .gitkeep placeholder).
for (const entry of readdirSync(outStatic)) {
  if (entry === '.gitkeep') continue;
  rmSync(path.join(outStatic, entry), { recursive: true, force: true });
}

let totalBytes = 0;
let fileCount = 0;

function copyOne(rel) {
  const from = path.join(assetsRoot, rel);
  const to = path.join(outStatic, rel);
  if (!existsSync(from)) fail(`required source asset missing: ${from}`);
  mkdirSync(path.dirname(to), { recursive: true });
  cpSync(from, to);
  totalBytes += statSync(to).size;
  fileCount += 1;
}

for (const rel of FILES) copyOne(rel);

for (const rel of DIRS) {
  const from = path.join(assetsRoot, rel);
  if (!existsSync(from)) fail(`required source directory missing: ${from}`);
  const to = path.join(outStatic, rel);
  cpSync(from, to, { recursive: true });
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        totalBytes += statSync(full).size;
        fileCount += 1;
      }
    }
  };
  walk(to);
}

const mb = (totalBytes / (1024 * 1024)).toFixed(1);
if (totalBytes > MAX_STAGED_BYTES) {
  fail(`staged assets are ${mb} MB, over the ~100 MB budget — trim FILES/DIRS in scripts/stage-assets.mjs.`);
}
console.log(`[stage-assets] staged ${fileCount} files (${mb} MB) from apps/universe/assets into apps/universe/static`);
