import { describe, expect, test } from 'bun:test';
import type { SeasonDraftCatalog } from '@hoop-rush/data-contracts';
import { jsonPayload, runCli } from '../cli-test-helpers.ts';
import {
  labTrade,
  labTradePayloadSchema,
  parseTradeLabSeason,
  parseTradeLabSeed,
} from './lab-trade.ts';

describe('lab trade argument helpers', () => {
  test('accepts numeric seeds and full hex seeds deterministically', () => {
    const numeric = parseTradeLabSeed('42');
    expect(parseTradeLabSeed('42')).toBe(numeric);
    expect(numeric).not.toBe(parseTradeLabSeed('43'));
    expect(parseTradeLabSeed(undefined)).toBe(parseTradeLabSeed('1'));
    const hex = 'a1b2c3d4e5f60718293a4b5c6d7e8f9a';
    expect(String(parseTradeLabSeed(hex))).toBe(hex);
    expect(() => parseTradeLabSeed('not-a-seed')).toThrow('--seed');
  });

  test('parses season years with the latest catalog season as the default', () => {
    const catalog = {
      candidates: [{ seasonKey: '2026-27' }],
    } as unknown as SeasonDraftCatalog;
    expect(parseTradeLabSeason(undefined, catalog)).toBe(2026);
    expect(parseTradeLabSeason('2020', catalog)).toBe(2020);
    expect(() => parseTradeLabSeason('26', catalog)).toThrow('--season');
    expect(() => parseTradeLabSeason('2027', catalog)).toThrow('--season');
    expect(() => parseTradeLabSeason('2001', catalog)).toThrow('--season');
  });
});

describe('lab trade command', () => {
  test('prints three shop samples and blocks every cheese exploit deterministically', () => {
    const report = labTrade({ season: '2026', seed: '42' });
    expect(report.command).toBe('lab trade');
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labTradePayloadSchema.parse(report.payload);
    expect(payload.seasonYear).toBe(2026);
    expect(payload.seasonKey).toBe('2026-27');
    expect(payload.teamCount).toBe(30);
    expect(payload.playerCount).toBe(300);
    expect(payload.gmAssignments).toHaveLength(30);
    expect(payload.gmCounts).toEqual([
      { personality: 'tank-commander', count: 6 },
      { personality: 'win-now-desperate', count: 6 },
      { personality: 'analytics-lab', count: 7 },
      { personality: 'chaos-gm', count: 5 },
      { personality: 'balanced', count: 6 },
    ]);

    expect(payload.shopSamples).toHaveLength(3);
    expect(payload.shopSamples[0]?.label).toBe('Superstar');
    expect(payload.shopSamples[1]?.label).toContain('Bloated veteran contract');
    expect(payload.shopSamples[2]?.label).toBe('Unprotected 1st-round pick');
    for (const sample of payload.shopSamples) {
      expect(sample.offers.length).toBeGreaterThanOrEqual(3);
      expect(sample.offers.length).toBeLessThanOrEqual(5);
      for (const offer of sample.offers) {
        expect(Number.isFinite(offer.returnValueToShopTeam)).toBe(true);
        expect(offer.proposal.sides.length).toBeGreaterThanOrEqual(2);
        expect(offer.partnerTeamId).not.toBe(sample.teamId);
      }
    }

    expect(payload.cheeseStressTest.map((check) => check.id)).toEqual([
      'four-bench-for-star',
      'dump-bad-contract',
      'second-apron-aggregation',
    ]);
    expect(payload.allCheeseBlocked).toBe(true);
    for (const check of payload.cheeseStressTest) {
      expect(check.blocked).toBe(true);
    }
    const fourBench = payload.cheeseStressTest[0];
    expect(fourBench?.salaryLegal).toBe(true);
    expect(fourBench?.partnerAccepted).toBe(false);
    expect(fourBench?.details.some((detail) => detail.includes('anti-cheese value'))).toBe(true);
    const dump = payload.cheeseStressTest[1];
    expect(dump?.salaryLegal).toBe(false);
    expect(dump?.violations.length).toBeGreaterThan(0);
    const aggregation = payload.cheeseStressTest[2];
    expect(aggregation?.salaryLegal).toBe(false);
    expect(
      aggregation?.violations.some((violation) => violation.code === 'second-apron-aggregation'),
    ).toBe(true);

    const again = labTradePayloadSchema.parse(labTrade({ season: '2026', seed: '42' }).payload);
    expect(again).toEqual(payload);
  });

  test('dispatches through the CLI registry with JSON output', async () => {
    const result = await runCli([
      'lab',
      'trade',
      '--season',
      '2026',
      '--seed',
      '42',
      '--format',
      'json',
    ]);
    expect(result.code).toBe(0);
    const payload = labTradePayloadSchema.parse(jsonPayload(result.stdout, result.stderr));
    expect(payload.allCheeseBlocked).toBe(true);
    expect(payload.shopSamples).toHaveLength(3);
  });
});
