import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = resolve(SRC_DIR, '../../..');
export const DATA_DIR = resolve(REPO_ROOT, 'apps/universe/assets/data');
export const DEFAULT_MANIFEST = resolve(DATA_DIR, 'manifest.json');
export const FRANCHISE_UNIVERSE_CATALOG = resolve(DATA_DIR, 'franchise-universe/catalog.json');
export const CLI_ENTRY = resolve(SRC_DIR, 'index.ts');
