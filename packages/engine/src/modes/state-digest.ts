import type { SeasonDigestState } from '@hoop-rush/data-contracts';
import { canonicalJson, seasonDigestState } from '@hoop-rush/data-contracts';

const HASH_OFFSETS = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35] as const;
const lockedPrefixes = new WeakMap<object, { prefix: string; hash: SeasonDigestState }>();

function hexOf(state: SeasonDigestState): string {
  return state.map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

/**
 * Hashes a state record in canonical key order while caching the canonical
 * `locked` prefix per frozen lock object. The cache is keyed by the serialized
 * prefix so a copied and mutated lock still produces the digest of its own
 * bytes instead of a stale cached value.
 */
export function cachedLockedStateDigest<Lock extends object>(input: {
  readonly prefix: string;
  readonly state: { readonly locked: Lock | null };
  readonly cacheableLock: Lock | null;
  readonly encodeLock: (lock: Lock) => string;
}): string {
  const record = input.state as unknown as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const head = `${input.prefix}\u0000{`;
  let hash = seasonDigestState(head, HASH_OFFSETS);
  let prefix = head;
  let trackPrefix = input.cacheableLock !== null;
  let first = true;
  for (const key of keys) {
    const piece = `${first ? '' : ','}${JSON.stringify(key)}:`;
    first = false;
    if (key === 'locked' && input.state.locked !== null) {
      const lock = input.state.locked;
      if (input.cacheableLock !== null) {
        const cached = lockedPrefixes.get(input.cacheableLock);
        if (cached !== undefined && cached.prefix === prefix) {
          hash = cached.hash;
        } else {
          const encoded = input.encodeLock(lock);
          hash = seasonDigestState(piece, hash);
          hash = seasonDigestState(encoded, hash);
          lockedPrefixes.set(input.cacheableLock, { prefix, hash });
        }
      } else {
        const encoded = input.encodeLock(lock);
        hash = seasonDigestState(piece, hash);
        hash = seasonDigestState(encoded, hash);
      }
      trackPrefix = false;
      prefix = '';
      continue;
    }
    const encoded = canonicalJson(record[key]);
    hash = seasonDigestState(piece, hash);
    hash = seasonDigestState(encoded, hash);
    if (trackPrefix) prefix += piece + encoded;
  }
  hash = seasonDigestState('}', hash);
  return hexOf(hash);
}
