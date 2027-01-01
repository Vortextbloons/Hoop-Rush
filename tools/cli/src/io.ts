import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { REPO_ROOT } from './paths.ts';
export { sha256Hex } from '@hoop-rush/importer';
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function resolveBaselinePath(value: string): string {
  return isAbsolute(value) ? value : resolve(REPO_ROOT, value);
}
export function latestCatalogSeasonYear(candidates: readonly { seasonKey: string }[]): number {
  let latest = 2002;
  for (const candidate of candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}
export function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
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
