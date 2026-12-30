import type { HavocAuditFinding, HavocGameInput, HavocGameResult } from '@hoop-rush/data-contracts';
import { havocGameInputDigest } from '../digests.ts';

export interface HavocSoloAuditFacts {
  readonly inputDigest?: string;
}

export function auditHavocSoloIdentity(
  input: HavocGameInput,
  result: HavocGameResult,
  facts: HavocSoloAuditFacts = {},
): HavocAuditFinding[] {
  const findings: HavocAuditFinding[] = [];
  if (result.humanSide !== input.humanSide) {
    findings.push({ code: 'input-identity', message: 'result human side differs from input' });
  }
  if (result.inputDigest !== (facts.inputDigest ?? havocGameInputDigest(input))) {
    findings.push({
      code: 'input-digest',
      message: 'result input digest does not match the supplied input',
    });
  }
  return findings;
}
