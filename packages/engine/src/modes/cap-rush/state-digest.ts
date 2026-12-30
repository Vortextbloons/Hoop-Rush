import type { CapRushDraftState } from '@hoop-rush/data-contracts';
import { canonicalJson, hasCachedCanonicalJson } from '@hoop-rush/data-contracts';
import { cachedLockedStateDigest } from '../state-digest.ts';

export const CAP_RUSH_STATE_DIGEST_PREFIX = 'cap-rush-draft-state-v1';

export function capRushStateDigest(state: CapRushDraftState): string {
  return cachedLockedStateDigest({
    prefix: CAP_RUSH_STATE_DIGEST_PREFIX,
    state,
    cacheableLock:
      state.locked !== null && hasCachedCanonicalJson(state.locked) ? state.locked : null,
    encodeLock: (lock) => canonicalJson(lock),
  });
}
