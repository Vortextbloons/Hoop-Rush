import { expect, test } from 'bun:test';
import { fullCourtTestSetup } from './draft-test-support.ts';
import { fullCourtStateDigest } from './state-digest.ts';

test('pins the draft state digest to the external seed derivation versions', () => {
  const setup = fullCourtTestSetup();
  expect(fullCourtStateDigest(setup.state)).toBe('4fc64012743d810e2d67fcec1380bca2');
});
