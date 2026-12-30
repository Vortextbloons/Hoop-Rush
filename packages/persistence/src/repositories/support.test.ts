import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import {
  makeInvariant,
  parseVersionedRecord,
  runIdOfRow,
  type InvariantFunction,
} from './support.ts';

describe('runIdOfRow', () => {
  test('returns the run id carried by an active-run row', () => {
    expect(runIdOfRow({ runId: 'run-1' })).toBe('run-1');
  });

  test('returns null for missing or malformed rows', () => {
    expect(runIdOfRow(undefined)).toBeNull();
    expect(runIdOfRow(null)).toBeNull();
    expect(runIdOfRow('run-1')).toBeNull();
    expect(runIdOfRow({})).toBeNull();
    expect(runIdOfRow({ runId: 7 })).toBeNull();
  });
});

describe('makeInvariant', () => {
  const invariant: InvariantFunction = makeInvariant((message) => new Error(message));

  test('passes truthy conditions and throws the bound error otherwise', () => {
    expect(() => invariant(true, 'nope')).not.toThrow();
    expect(() => invariant(false, 'broken invariant')).toThrow('broken invariant');
    expect(() => invariant(null, 'broken invariant')).toThrow('broken invariant');
  });

  test('narrows the checked value for callers', () => {
    const loadValue = (): string | null => 'run-1';
    const value = loadValue();
    invariant(value !== null, 'value is required');
    expect(value.length).toBe(5);
  });
});

describe('parseVersionedRecord', () => {
  const schema = z.object({
    saveSchemaVersion: z.literal(2),
    rulesVersion: z.literal('v2'),
    name: z.string(),
  });
  const unsupported = (message: string): Error => new Error(`unsupported: ${message}`);
  const corrupt = (message: string): Error => new Error(`corrupt: ${message}`);
  const parse = (row: unknown) =>
    parseVersionedRecord({
      schema,
      row,
      label: 'row',
      expectedVersion: 2,
      unsupported,
      corrupt,
    });

  test('parses a current record', () => {
    expect(parse({ saveSchemaVersion: 2, rulesVersion: 'v2', name: 'a' })).toEqual({
      saveSchemaVersion: 2,
      rulesVersion: 'v2',
      name: 'a',
    });
  });

  test('reports an envelope version mismatch as unsupported', () => {
    expect(() => parse({ saveSchemaVersion: 1, rulesVersion: 'v2', name: 'a' })).toThrow(
      'unsupported: stored save schema 1 does not match current 2',
    );
  });

  test('reports a stale nested version literal as unsupported', () => {
    expect(() => parse({ saveSchemaVersion: 2, rulesVersion: 'v1', name: 'a' })).toThrow(
      'unsupported: row: rulesVersion: v1 does not match current v2',
    );
  });

  test('reports other malformed records as corrupt', () => {
    expect(() => parse({ saveSchemaVersion: 2, rulesVersion: 'v2', name: 3 })).toThrow(
      'corrupt: row:',
    );
  });

  test('without an expected version, nested states still map stale literals', () => {
    const stateSchema = z.object({ rulesVersion: z.literal('v2') });
    expect(() =>
      parseVersionedRecord({
        schema: stateSchema,
        row: { rulesVersion: 'v1' },
        label: 'state',
        unsupported,
        corrupt,
      }),
    ).toThrow('unsupported: state: rulesVersion: v1 does not match current v2');
  });
});
