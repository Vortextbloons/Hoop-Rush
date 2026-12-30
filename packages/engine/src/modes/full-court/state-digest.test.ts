import { expect, test } from 'bun:test';
import { fullCourtTestSetup } from './draft-test-support.ts';
import { fullCourtStateDigest } from './state-digest.ts';

test('pins the draft state digest to the external seed derivation versions', () => {
  const setup = fullCourtTestSetup();
  // Re-pinned after the intentional nonlinear shooting change (draft picks
  // follow projections, so the resulting draft state legitimately differs),
  // and again after the ratings-v7.1 overall rework changed derivation
  // versions and the packaged catalog.
  expect(fullCourtStateDigest(setup.state)).toBe('4fc64012743d810e2d67fcec1380bca2');
});
