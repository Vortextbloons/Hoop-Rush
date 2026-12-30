import { describe, expect, test } from 'bun:test';
import type { SeasonDraftCatalog } from '@hoop-rush/data-contracts';
import { jsonPayload, runCli } from '../cli-test-helpers.ts';
import {
  labFreeAgency,
  labFreeAgencyPayloadSchema,
  parseFreeAgencyLabSeason,
  parseFreeAgencyLabSeed,
} from './lab-free-agency.ts';

describe('lab free-agency argument helpers', () => {
  test('accepts numeric seeds and full hex seeds deterministically', () => {
    const numeric = parseFreeAgencyLabSeed('42');
    expect(parseFreeAgencyLabSeed('42')).toBe(numeric);
    expect(numeric).not.toBe(parseFreeAgencyLabSeed('43'));
    expect(parseFreeAgencyLabSeed(undefined)).toBe(parseFreeAgencyLabSeed('1'));
    const hex = 'a1b2c3d4e5f60718293a4b5c6d7e8f9a';
    expect(String(parseFreeAgencyLabSeed(hex))).toBe(hex);
    expect(() => parseFreeAgencyLabSeed('not-a-seed')).toThrow('--seed');
  });

  test('parses season years with the latest catalog season as the default', () => {
    const catalog = {
      candidates: [{ seasonKey: '2026-27' }],
    } as unknown as SeasonDraftCatalog;
    expect(parseFreeAgencyLabSeason(undefined, catalog)).toBe(2026);
    expect(parseFreeAgencyLabSeason('2020', catalog)).toBe(2020);
    expect(() => parseFreeAgencyLabSeason('26', catalog)).toThrow('--season');
    expect(() => parseFreeAgencyLabSeason('2027', catalog)).toThrow('--season');
    expect(() => parseFreeAgencyLabSeason('2001', catalog)).toThrow('--season');
  });
});

describe('lab free-agency command', () => {
  test('prints the cap snapshot, signings/snubs, and star patience stress test deterministically', () => {
    const report = labFreeAgency({ season: '2026', seed: '42' });
    expect(report.command).toBe('lab free-agency');
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labFreeAgencyPayloadSchema.parse(report.payload);
    expect(payload.seasonYear).toBe(2026);
    expect(payload.seasonKey).toBe('2026-27');
    expect(payload.teamCount).toBe(30);
    expect(payload.playerCount).toBe(300);
    expect(payload.capSnapshot.thresholds).toEqual({
      capLineDollars: 125_000_000,
      firstApronDollars: 150_000_000,
      secondApronDollars: 175_000_000,
    });
    expect(payload.capSnapshot.teams).toHaveLength(30);
    const groupCount =
      payload.capSnapshot.groups.maxCapSpace.length +
      payload.capSnapshot.groups.cappedOut.length +
      payload.capSnapshot.groups.hardCappedFirstApron.length +
      payload.capSnapshot.groups.hardCappedSecondApron.length;
    expect(groupCount).toBe(30);
    expect(payload.capSnapshot.groups.maxCapSpace.length).toBeGreaterThan(0);
    expect(payload.capSnapshot.maxCapSpaceDollars).toBeGreaterThan(0);

    expect(payload.offseasonSummary.freeAgentCount).toBeGreaterThan(0);
    expect(payload.offseasonSummary.signingCount).toBe(payload.offseasonSummary.freeAgentCount);
    expect(payload.offseasonSummary.unsignedCount).toBe(0);
    expect(payload.offseasonSummary.waveSummaries).toHaveLength(3);
    expect(
      payload.offseasonSummary.motivationCounts.reduce((total, entry) => total + entry.count, 0),
    ).toBe(payload.offseasonSummary.freeAgentCount);
    for (const entry of payload.offseasonSummary.motivationCounts) {
      expect(entry.count).toBeGreaterThan(0);
    }
    expect(payload.offseasonSummary.optionDecisionCount).toBeGreaterThan(0);
    expect(payload.offseasonSummary.extensionOfferedCount).toBeGreaterThan(0);
    expect(payload.offseasonSummary.leagueStarPatience.tracked).toBeGreaterThan(0);

    expect(payload.topSignings.length).toBeGreaterThanOrEqual(8);
    expect(payload.topSignings.length).toBeLessThanOrEqual(12);
    for (const signing of payload.topSignings) {
      expect(signing.reason.length).toBeGreaterThan(0);
      expect(signing.teamId).not.toBe('');
      expect(signing.contract.totalDollars).toBeGreaterThan(0);
    }
    expect(payload.topSignings.some((signing) => signing.runnerUpContract !== null)).toBe(true);
    expect(payload.topSignings.some((signing) => signing.motivation === 'ring-chaser')).toBe(true);
    expect(payload.topSignings.some((signing) => signing.motivation === 'loyalist')).toBe(true);

    const stress = payload.starPatienceStressTest;
    expect(stress.stuck.finalBand).toBe('trade-demand');
    expect(stress.stuck.events.map((event) => event.kind)).toEqual([
      'leak-rumor',
      'extension-refusal',
      'trade-demand',
    ]);
    expect(stress.stuck.extensionRefused).toBe(true);
    expect(stress.stuck.tradeDemanded).toBe(true);
    expect(stress.contender.finalBand).toBe('content');
    expect(stress.contender.extensionAccepted).toBe(true);
    expect(stress.contender.tradeDemanded).toBe(false);
    expect(stress.contender.events).toEqual([]);

    const text = report.details.join('\n');
    expect(text).toContain('CAP & APRON SNAPSHOT');
    expect(text).toContain('Holding max cap space');
    expect(text).toContain('Capped out');
    expect(text).toContain('Hard-capped at 1st apron');
    expect(text).toContain('Hard-capped at 2nd apron');
    expect(text).toContain('TOP SIGNINGS & SNUBS');
    expect(text).toContain('Runner-Up Offer Turned Down');
    expect(text).toContain('STAR PATIENCE STRESS TEST');
    expect(text).toContain('Superstar stuck on a 28-win treadmill');
    expect(text).toContain('Superstar on a 58-win contender');

    const again = labFreeAgencyPayloadSchema.parse(
      labFreeAgency({ season: '2026', seed: '42' }).payload,
    );
    expect(again).toEqual(payload);
  });

  test('dispatches through the CLI registry with JSON output', async () => {
    const result = await runCli([
      'lab',
      'free-agency',
      '--season',
      '2026',
      '--seed',
      '42',
      '--format',
      'json',
    ]);
    expect(result.code).toBe(0);
    const payload = labFreeAgencyPayloadSchema.parse(jsonPayload(result.stdout, result.stderr));
    expect(payload.command).toBe('lab free-agency');
    expect(payload.capSnapshot.teams).toHaveLength(30);
    expect(payload.topSignings.length).toBeGreaterThanOrEqual(8);
    expect(payload.starPatienceStressTest.stuck.tradeDemanded).toBe(true);
  });
});
