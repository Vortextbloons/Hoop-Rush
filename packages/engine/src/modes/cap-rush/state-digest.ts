import type { CapRushDraftState } from '@hoop-rush/data-contracts';
import { canonicalJson, hasCachedCanonicalJson } from '@hoop-rush/data-contracts';
import { cachedLockedStateDigest } from '../state-digest.ts';

export const CAP_RUSH_STATE_DIGEST_PREFIX = 'cap-rush-draft-state-v1';

/**
 * Digest of a Cap Rush draft state.
 *
 * The frozen `locked` inputs dominate the state size and never change during a
 * season, so their serialization and hash prefix are cached per locked object.
 * The remaining fields hash straight into the running state. That keeps the
 * exact bytes of `seasonDigestHex(prefix + canonicalJson(state))` without
 * materializing the full canonical string on every accepted command.
 */
export function capRushStateDigest(state: CapRushDraftState): string {
  return cachedLockedStateDigest({
    prefix: CAP_RUSH_STATE_DIGEST_PREFIX,
    state,
    cacheableLock:
      state.locked !== null && hasCachedCanonicalJson(state.locked) ? state.locked : null,
    encodeLock: (lock) => canonicalJson(lock),
  });
}
