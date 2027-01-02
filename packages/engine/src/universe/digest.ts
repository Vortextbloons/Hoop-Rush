import { seasonDigestHex } from '@hoop-rush/data-contracts';

export function universeDigest(material: string): string {
  return `${seasonDigestHex(material)}${seasonDigestHex(`universe-digest-v1:${material}`)}`;
}
