import { formatSigned } from '#lib/format.js';

export function formatImpact(value: number, digits = 1): string {
  return formatSigned(value, digits);
}
