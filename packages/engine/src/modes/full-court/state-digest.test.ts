import { expect, test } from 'bun:test';
import { fullCourtTestSetup } from './draft-test-support.ts';
import { fullCourtStateDigest } from './state-digest.ts';

test('pins the draft state digest to the external seed derivation versions', () => {
  const setup = fullCourtTestSetup();
  expect(fullCourtStateDigest(setup.state)).toBe('a0fe56686efe17d4b69a81de42f31ab8');
});
