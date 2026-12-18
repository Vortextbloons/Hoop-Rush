import type { HavocRunState } from '@hoop-rush/data-contracts';
import { canonicalHavocLockedInputs, hasFrozenHavocLockedInputs } from '@hoop-rush/data-contracts';
import { cachedLockedStateDigest } from '../state-digest.ts';

export const HAVOC_STATE_DIGEST_PREFIX = 'havoc-run-state-v1';

export function HavocStateDigest(state: HavocRunState): string {
  return cachedLockedStateDigest({
    prefix: HAVOC_STATE_DIGEST_PREFIX,
    state,
    cacheableLock:
      state.locked !== null && hasFrozenHavocLockedInputs(state.locked) ? state.locked : null,
    encodeLock: canonicalHavocLockedInputs,
  });
}
