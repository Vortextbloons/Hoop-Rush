import type { HavocRunState, SeasonDigestState } from '@hoop-rush/data-contracts';
import {
  canonicalHavocLockedInputs,
  canonicalJson,
  hasFrozenHavocLockedInputs,
  seasonDigestState,
} from '@hoop-rush/data-contracts';

export const HAVOC_STATE_DIGEST_PREFIX = 'havoc-run-state-v1';
const HASH_OFFSETS = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35] as const;
const lockedPrefixes = new WeakMap<object, { prefix: string; hash: SeasonDigestState }>();

function hexOf(state: SeasonDigestState): string {
  return state.map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

export function HavocStateDigest(state: HavocRunState): string {
  const record: Record<string, unknown> = state;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const head = `${HAVOC_STATE_DIGEST_PREFIX}\u0000{`;
  let hash = seasonDigestState(head, HASH_OFFSETS);
  let prefix = head;
  const cacheableLock =
    state.locked !== null && hasFrozenHavocLockedInputs(state.locked) ? state.locked : null;
  let trackPrefix = cacheableLock !== null;
  let first = true;
  for (const key of keys) {
    const piece = `${first ? '' : ','}${JSON.stringify(key)}:`;
    first = false;
    if (key === 'locked' && state.locked !== null) {
      if (cacheableLock !== null) {
        const cached = lockedPrefixes.get(cacheableLock);
        if (cached !== undefined && cached.prefix === prefix) {
          hash = cached.hash;
        } else {
          const encoded = canonicalHavocLockedInputs(state.locked);
          hash = seasonDigestState(piece, hash);
          hash = seasonDigestState(encoded, hash);
          lockedPrefixes.set(cacheableLock, { prefix, hash });
        }
      } else {
        const encoded = canonicalHavocLockedInputs(state.locked);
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
