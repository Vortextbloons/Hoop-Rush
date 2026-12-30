import { readJson as readImporterJson } from '@hoop-rush/importer';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
export { sha256Hex } from '@hoop-rush/importer';
export function readJson(path: string): unknown {
  try {
    return readImporterJson(path);
  } catch (error) {
    throw new Error(`cannot read ${path}: ${(error as Error).message}`);
  }
}
export function atomicWriteFileSync(target: string, content: string): void {
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${String(Date.now())}-${String(Math.random()).slice(2)}`;
  writeFileSync(tmp, content);
  renameSync(tmp, target);
}
