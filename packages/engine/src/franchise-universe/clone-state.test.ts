import { describe, expect, test } from 'bun:test';
import { cloneUniverseState } from './clone-state.ts';

describe('cloneUniverseState', () => {
  test('matches structuredClone for plain Universe data', () => {
    const shared = { value: 1, optional: undefined };
    const source: Record<string, unknown> = {
      text: 'hello',
      count: 3,
      flag: true,
      nothing: null,
      optional: undefined,
      list: [1, { nested: [2, 3] }],
      sparse: new Array(3),
      sharedA: shared,
      sharedB: shared,
    };
    (source.sparse as unknown[])[1] = 'middle';
    const clone = cloneUniverseState(source);
    expect(clone).toEqual(structuredClone(source));
    expect(clone).not.toBe(source);
    expect(clone.sharedA as object).toBe(clone.sharedB as object);
    expect(clone.sharedA as object).not.toBe(shared);
    expect(Object.hasOwn(clone, 'optional')).toBe(true);
    expect(1 in (clone.sparse as unknown[])).toBe(true);
    expect(0 in (clone.sparse as unknown[])).toBe(false);
  });

  test('preserves cycles and leaves the source untouched', () => {
    const source: Record<string, unknown> = { name: 'root', child: { list: [1, 2] } };
    source.self = source;
    const clone = cloneUniverseState(source);
    expect(clone.self).toBe(clone);
    expect(clone.child).not.toBe(source.child);
    expect(source.name).toBe('root');
  });
});
