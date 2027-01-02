/**
 * Structural clone for persisted Universe data (plain JSON-shaped objects and
 * arrays). Matches structuredClone for that graph: own enumerable string
 * keys, holes, undefined values, and shared references/cycles are preserved.
 * A hand-written walk is several times faster than structuredClone on the
 * multi-megabyte save state cloned by every accepted command.
 */
export function cloneUniverseState<T>(value: T): T {
  return cloneUniverseValue(value as unknown, new WeakMap<object, unknown>()) as T;
}

function cloneUniverseValue(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== 'object') return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length);
    seen.set(value, out);
    for (let index = 0; index < value.length; index += 1) {
      if (index in value) out[index] = cloneUniverseValue(value[index], seen);
    }
    return out;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    // Persisted state is plain data; anything exotic keeps native semantics.
    return structuredClone(value);
  }
  const out: Record<string, unknown> = {};
  seen.set(value, out);
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    out[key] = cloneUniverseValue(record[key], seen);
  }
  return out;
}
