import { expect, test } from 'bun:test';
import { verifySha256 } from './verify-hash.ts';

test('verifies matching content and rejects mismatches without Web Crypto', async () => {
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  try {
    const bytes = new TextEncoder().encode('abc').buffer;
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    await verifySha256(bytes, expected);
    await expect(verifySha256(bytes, '0'.repeat(64))).rejects.toThrow('content hash mismatch');
  } finally {
    if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
    else Reflect.deleteProperty(globalThis, 'crypto');
  }
});
