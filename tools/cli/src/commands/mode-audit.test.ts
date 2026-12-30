import { describe, expect, test } from 'bun:test';
import { classicAudit, rewriteAudit, sandboxAudit } from './mode-audit.ts';
import {
  classicAuditReportSchema,
  rewriteAuditReportSchema,
  sandboxAuditReportSchema,
} from '../report-schemas.ts';

describe('classic audit', () => {
  test('coverage-checks a slice of pools and completes a seeded draft deterministically', () => {
    const report = classicAudit({ samples: '3' });
    expect(report.ok).toBe(true);
    const payload = classicAuditReportSchema.parse(report.payload);
    expect(payload.poolsChecked).toBe(3);
    expect(payload.picks).toHaveLength(5);
    expect(payload.rolls).toHaveLength(5);
    expect(payload.deterministic).toBe(true);
    expect(payload.minSlotCoverage).toBeGreaterThan(0);
  });
});

describe('sandbox audit', () => {
  test('converts every player in the checked pools through the adapter', () => {
    const report = sandboxAudit({ samples: '2' });
    expect(report.ok).toBe(true);
    const payload = sandboxAuditReportSchema.parse(report.payload);
    expect(payload.poolsChecked).toBe(2);
    expect(payload.playersChecked).toBeGreaterThan(0);
    expect(payload.failures).toBe(0);
  });
});

describe('rewrite audit', () => {
  test('advances one scenario deterministically with schedule accounting', () => {
    const report = rewriteAudit({ samples: '1', slots: '1' });
    expect(report.ok).toBe(true);
    const payload = rewriteAuditReportSchema.parse(report.payload);
    expect(payload.scenarios).toHaveLength(1);
    const row = payload.scenarios[0];
    expect(row?.gamesSimulated).toBeGreaterThan(0);
    expect(row?.userGames).toBeGreaterThan(0);
    expect(row?.deterministic).toBe(true);
  });
});
