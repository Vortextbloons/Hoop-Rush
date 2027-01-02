import { z } from 'zod';
import { seedSchema, type Seed } from './ids.ts';

export type JsonData = null | boolean | number | string | readonly JsonData[] | { readonly [key: string]: JsonData | undefined };

export function canonicalJsonData(value: JsonData): string {
  const parts: string[] = [];
  if (encodeCanonical(value, parts, true)) return parts.join('');
  // Exotic inputs (class instances, toJSON, bigint, top-level undefined) keep the
  // historical JSON round-trip behavior exactly.
  return canonicalJson(JSON.parse(JSON.stringify(value)) as JsonData);
}

export function canonicalJsonDataDigest(prefix: string, value: JsonData): string {
  return seasonDigestHex(prefix + canonicalJsonData(value));
}
const hex32Digest = z.string().regex(/^[0-9a-f]{32}$/);
export const seasonCheckpointDigestSchema = hex32Digest;
export const FNV_OFFSET_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;
export function fnv1a32(material: string, offset = FNV_OFFSET_32): number {
  let hash = offset | 0;
  for (let i = 0; i < material.length; i += 1) {
    hash ^= material.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME_32);
  }
  return hash >>> 0;
}
export function hex32(value: number): string {
  return value.toString(16).padStart(8, '0');
}
export function seedFromString(value: string): string {
  return fnv1a32(value).toString(16).padStart(8, '0').repeat(4);
}
const HASH_OFFSETS = [FNV_OFFSET_32, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35] as const;
export type SeasonDigestState = readonly [number, number, number, number];
export function seasonDigestState(material: string, offsets: SeasonDigestState = HASH_OFFSETS): SeasonDigestState {
  let h0 = offsets[0] | 0;
  let h1 = offsets[1] | 0;
  let h2 = offsets[2] | 0;
  let h3 = offsets[3] | 0;
  for (let i = 0; i < material.length; i += 1) {
    const code = material.charCodeAt(i);
    h0 ^= code;
    h0 = Math.imul(h0, FNV_PRIME_32);
    h1 ^= code;
    h1 = Math.imul(h1, FNV_PRIME_32);
    h2 ^= code;
    h2 = Math.imul(h2, FNV_PRIME_32);
    h3 ^= code;
    h3 = Math.imul(h3, FNV_PRIME_32);
  }
  return [h0, h1, h2, h3];
}
export function seasonDigestHex(material: string, offsets?: SeasonDigestState): string {
  const [h0, h1, h2, h3] = seasonDigestState(material, offsets);
  return hex32(h0 >>> 0) + hex32(h1 >>> 0) + hex32(h2 >>> 0) + hex32(h3 >>> 0);
}

export function createSeedDerivation(derivationVersion: string, seedRoot: string): (...parts: readonly (string | number)[]) => Seed {
  return (...parts) =>
    seedSchema.parse(seasonDigestHex([derivationVersion, seedRoot, ...parts.map((part) => String(part))].join('\u0000')));
}
const immutableJson = new WeakMap<object, string>();

export function hasCachedCanonicalJson(value: object): boolean {
  return immutableJson.has(value);
}

function freezeCanonicalJson<T extends object>(value: T): T {
  function freeze(entry: unknown): void {
    if (entry === null || typeof entry !== 'object') return;
    if (immutableJson.has(entry)) return;
    for (const child of Object.values(entry)) freeze(child);
    Object.freeze(entry);
    immutableJson.set(entry, canonicalJson(entry));
  }
  freeze(value);
  return value;
}

export function immutableCanonicalSchema<T extends object>(schema: z.ZodType<T>) {
  const validated = new WeakSet<object>();
  return z.union([
    z.custom<T>((value) => typeof value === 'object' && value !== null && validated.has(value)),
    schema.transform((value) => {
      freezeCanonicalJson(value);
      validated.add(value);
      return value;
    }),
  ]);
}

const encodedKeyCache = new Map<string, string>();

function encodedKey(key: string): string {
  let encoded = encodedKeyCache.get(key);
  if (encoded === undefined) {
    encoded = JSON.stringify(key);
    if (encodedKeyCache.size < 4096) encodedKeyCache.set(key, encoded);
  }
  return encoded;
}

/**
 * Shared canonical encoder writing into `parts`. General mode preserves
 * canonicalJson's historical output byte-for-byte; JsonData mode is
 * round-trip faithful for plain data and returns false for exotic values.
 */
function encodeCanonical(value: unknown, parts: string[], jsonData: boolean): boolean {
  if (value === null) {
    parts.push('null');
    return true;
  }
  if (!jsonData && typeof value === 'object') {
    const cached = immutableJson.get(value);
    if (cached !== undefined) {
      parts.push(cached);
      return true;
    }
  }
  if (Array.isArray(value)) {
    if (jsonData && typeof (value as { toJSON?: unknown }).toJSON === 'function') return false;
    parts.push('[');
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) parts.push(',');
      const entry: unknown = value[i];
      if (jsonData && (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol')) {
        parts.push('null');
      } else if (!encodeCanonical(entry, parts, jsonData)) {
        return false;
      }
    }
    parts.push(']');
    return true;
  }
  if (typeof value === 'object') {
    if (jsonData) {
      const proto: unknown = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return false;
      if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return false;
    }
    const record = value as Record<string, unknown>;
    parts.push('{');
    let first = true;
    for (const key of Object.keys(record).sort()) {
      const entry: unknown = record[key];
      if (entry === undefined) continue;
      if (jsonData && (typeof entry === 'function' || typeof entry === 'symbol')) continue;
      if (!first) parts.push(',');
      first = false;
      parts.push(encodedKey(key), ':');
      if (!encodeCanonical(entry, parts, jsonData)) return false;
    }
    parts.push('}');
    return true;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    parts.push(JSON.stringify(value));
    return true;
  }
  if (jsonData) return false;
  parts.push(jsonStringify(value) ?? 'undefined');
  return true;
}

/** JSON.stringify returns undefined at runtime for undefined/function/symbol
 * values, despite its declared string return type. */
function jsonStringify(value: unknown): string | undefined {
  return JSON.stringify(value);
}

export function canonicalJson(value: unknown): string {
  if (typeof value !== 'object') return jsonStringify(value) as string;
  const parts: string[] = [];
  encodeCanonical(value, parts, false);
  return parts.join('');
}
