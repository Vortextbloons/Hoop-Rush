import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = resolve(SRC_DIR, './entry/..');
export const DEFAULT_MANIFEST = resolve(REPO_ROOT, 'apps/web/static/data/manifest.json');
export const CLI_ENTRY = resolve(SRC_DIR, 'index.ts');
