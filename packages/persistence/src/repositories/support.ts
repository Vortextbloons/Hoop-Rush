import type { Table } from 'dexie';
import { canonicalJson } from '@hoop-rush/data-contracts';

export interface ParseableSchema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { message: string } };
}

export function parseRecord<T>(
  schema: ParseableSchema<T>,
  value: unknown,
  label: string,
  onInvalid: (diagnostic: string, value: unknown) => Error,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw onInvalid(`${label}: ${parsed.error.message}`, value);
  return parsed.data;
}

export function parseOptionalRecord<T>(
  schema: ParseableSchema<T>,
  value: unknown,
  label: string,
  onInvalid: (diagnostic: string, value: unknown) => Error,
): T | null {
  return value === undefined ? null : parseRecord(schema, value, label, onInvalid);
}

export function saveSchemaVersionOf(row: unknown): number | null {
  if (typeof row !== 'object' || row === null || !Object.hasOwn(row, 'saveSchemaVersion')) {
    return null;
  }
  const version = (row as { saveSchemaVersion?: unknown }).saveSchemaVersion;
  return typeof version === 'number' ? version : null;
}

export function assertSaveSchemaVersion(row: unknown, expected: number, onMismatch: (message: string) => Error): void {
  const version = saveSchemaVersionOf(row);
  if (version !== expected) {
    throw onMismatch(`stored save schema ${version === null ? 'unknown' : String(version)} does not match current ${String(expected)}`);
  }
}

interface ZodIssueLike {
  readonly code?: unknown;
  readonly values?: unknown;
  readonly expected?: unknown;
  readonly path?: unknown;
  readonly errors?: unknown;
}

function collectIssues(
  issues: readonly ZodIssueLike[],
  prefix: readonly unknown[],
  out: { issue: ZodIssueLike; path: readonly unknown[] }[],
): void {
  for (const issue of issues) {
    const path = [...prefix, ...(Array.isArray(issue.path) ? (issue.path as readonly unknown[]) : [])];
    out.push({ issue, path });
    if (Array.isArray(issue.errors)) {
      collectIssues(issue.errors as ZodIssueLike[], path, out);
    }
  }
}

function displayVersionValue(value: unknown): string {
  if (value === undefined) return 'missing';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return 'unknown';
}

function valueAtPath(row: unknown, path: readonly unknown[]): unknown {
  let value: unknown = row;
  for (const segment of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment as string];
  }
  return value;
}

export function versionLiteralDiagnostics(row: unknown, error: unknown): string[] {
  const issues = (error as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(issues)) return [];
  const collected: { issue: ZodIssueLike; path: readonly unknown[] }[] = [];
  collectIssues(issues as ZodIssueLike[], [], collected);
  const diagnostics = new Set<string>();
  for (const { issue, path } of collected) {
    if (issue.code !== 'invalid_value' && issue.code !== 'invalid_literal') continue;
    const leaf = path[path.length - 1];
    if (typeof leaf !== 'string' || !/version/i.test(leaf)) continue;
    const expectedValues = Array.isArray(issue.values) ? issue.values : issue.expected === undefined ? [] : [issue.expected];
    for (const expected of expectedValues) {
      if (typeof expected !== 'string') continue;
      const received = valueAtPath(row, path);
      const at = path.map((segment) => String(segment)).join('.');
      diagnostics.add(`${at}: ${displayVersionValue(received)} does not match current ${expected}`);
    }
  }
  return [...diagnostics];
}

export function parseVersionedRecord<T>(input: {
  schema: ParseableSchema<T>;
  row: unknown;
  label: string;
  expectedVersion?: number;
  unsupported: (message: string) => Error;
  corrupt: (message: string) => Error;
  staleVersionMessage?: (label: string, stale: readonly string[], errorMessage: string) => string;
}): T {
  if (input.expectedVersion !== undefined) {
    assertSaveSchemaVersion(input.row, input.expectedVersion, input.unsupported);
  }
  const parsed = input.schema.safeParse(input.row);
  if (parsed.success) return parsed.data;
  const stale = versionLiteralDiagnostics(input.row, parsed.error);
  if (stale.length > 0) {
    throw input.unsupported(input.staleVersionMessage?.(input.label, stale, parsed.error.message) ?? `${input.label}: ${stale.join('; ')}`);
  }
  throw input.corrupt(`${input.label}: ${parsed.error.message}`);
}

export type InvariantFunction = (condition: unknown, message: string) => asserts condition;

export function makeInvariant(fail: (message: string) => Error): InvariantFunction {
  return (condition: unknown, message: string): asserts condition => {
    if (!condition) throw fail(message);
  };
}

export function runIdOfRow(row: unknown): string | null {
  if (typeof row !== 'object' || row === null) return null;
  const runId = (row as { runId?: unknown }).runId;
  return typeof runId === 'string' ? runId : null;
}

export async function getParsedRecord<T, TKey>(
  table: Pick<Table<T, TKey>, 'get'>,
  key: TKey,
  parse: (row: unknown) => T,
): Promise<T | null> {
  const row = await table.get(key);
  return row === undefined ? null : parse(row);
}

export function canonicalEquals(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}
