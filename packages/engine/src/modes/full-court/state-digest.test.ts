import { expect, test } from 'bun:test';
import { fullCourtTestSetup } from './draft-test-support.ts';
import { fullCourtStateDigest } from './state-digest.ts';

test('pins the draft state digest to the external seed derivation versions', () => {
  const setup = fullCourtTestSetup();
  expect(fullCourtStateDigest(setup.state)).toBe('abb5340a8bc928d64a80b8f49411bd9a');
});
