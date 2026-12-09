export async function sha256Hex(bytes: Uint8Array<ArrayBuffer> | ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto.subtle as SubtleCrypto | undefined;
  if (typeof subtle?.digest !== 'function') {
    const { sha256 } = await import('@noble/hashes/sha2.js');
    return toHex(sha256(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes));
  }
  return toHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifySha256(bytes: ArrayBuffer, expectedHash: string): Promise<void> {
  const digest = await sha256Hex(bytes);
  if (digest !== expectedHash) {
    throw new Error(`content hash mismatch: expected ${expectedHash}, got ${digest}`);
  }
}
