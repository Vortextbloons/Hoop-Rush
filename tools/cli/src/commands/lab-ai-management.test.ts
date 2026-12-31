import { describe, expect, test } from 'bun:test';
import { jsonPayload, runCli } from '../cli-test-helpers.ts';
import { labCommands } from '../registry/lab.ts';
import {
  labAiManagement,
  labAiManagementPayloadSchema,
  parseLivingAiFlags,
} from './lab-ai-management.ts';

function armMetric<T>(
  payload: ReturnType<typeof labAiManagementPayloadSchema.parse>,
  arm: 'baseline' | 'living',
  key: string,
): T {
  const armObject = payload.arms[arm] as unknown as Record<string, unknown>;
  return armObject[key] as T;
}

describe('lab ai-management helpers', () => {
  test('parses living AI flags with all, none, and explicit lists', () => {
    expect(parseLivingAiFlags(undefined)).toEqual({
      rotations: true,
      rest: true,
      training: true,
      injuryCover: true,
      pivots: true,
      trades: true,
    });
    expect(parseLivingAiFlags('none')).toEqual({
      rotations: false,
      rest: false,
      training: false,
      injuryCover: false,
      pivots: false,
      trades: false,
    });
    expect(parseLivingAiFlags('rotations,rest,injury-cover')).toEqual({
      rotations: true,
      rest: true,
      training: false,
      injuryCover: true,
      pivots: false,
      trades: false,
    });
    expect(() => parseLivingAiFlags('rotations,nonsense')).toThrow('--flags');
  });

  test('registers behind the lab registry with explicit experiment options', () => {
    const spec = labCommands.find((command) => command.name === 'lab ai-management');
    expect(spec).toBeDefined();
    expect(spec?.options).toMatchObject({
      seed: 'string',
      teams: 'string',
      season: 'string',
      flags: 'string',
      manifest: 'string',
    });
  });
});

describe('lab ai-management command', () => {
  test('runs a deterministic 6-team A/B season with all report sections', () => {
    const report = labAiManagement({ seed: '7', teams: '6' });
    expect(report.ok).toBe(true);
    expect(report.command).toBe('lab ai-management');
    expect(report.failures).toEqual([]);
    const payload = labAiManagementPayloadSchema.parse(report.payload);
    expect(payload.schemaVersion).toBe(1);
    expect(payload.command).toBe('lab ai-management');
    expect(payload.teams).toBe(6);
    expect(payload.deadlineSlot).toBe(52);
    expect(payload.baseTimelines).toHaveLength(6);
    expect(payload.snapshotContract.baseline.plans).toBe(0);
    expect(payload.snapshotContract.living.plans).toBe(6);
    expect(payload.snapshotContract.baseline.version).toBe(1);
    expect(payload.snapshotContract.baseline.resumeOk).toBe(true);
    expect(payload.snapshotContract.living.resumeOk).toBe(true);
    expect(payload.trainingGrowth).toBeDefined();
    expect(payload.seasonYear).toBeGreaterThanOrEqual(2002);
    expect(payload.flags).toEqual({
      rotations: true,
      rest: true,
      training: true,
      injuryCover: true,
      pivots: true,
      trades: true,
    });
    const baselineSanity = armMetric<{ hardIssues: string[] }>(payload, 'baseline', 'sanity');
    const livingSanity = armMetric<{ hardIssues: string[] }>(payload, 'living', 'sanity');
    expect(baselineSanity.hardIssues).toEqual([]);
    expect(livingSanity.hardIssues).toEqual([]);
    const livingStorylines = armMetric<{
      total: number;
      extras: {
        roleCoverCallups: number;
        restPrimeTime: number;
        restNotable: number;
        restQuiet: number;
        otherRestEvents: number;
      };
    }>(payload, 'living', 'storylines');
    expect(livingStorylines.total).toBeGreaterThan(0);
    expect(livingStorylines.extras.roleCoverCallups).toBeGreaterThanOrEqual(0);
    const livingVerification = armMetric<{ okay: boolean }>(payload, 'living', 'tradeVerification');
    expect(livingVerification.okay).toBe(true);
    const livingHealth = armMetric<{ starRestGames: number }>(payload, 'living', 'health');
    expect(livingHealth.starRestGames).toBe(
      livingStorylines.extras.restPrimeTime +
        livingStorylines.extras.restNotable +
        livingStorylines.extras.restQuiet,
    );
    expect(livingStorylines.extras.otherRestEvents).toBeGreaterThanOrEqual(0);

    const text = report.details.join('\n');
    expect(text).toContain('STANDINGS & PARITY DIFF');
    expect(text).toContain('ROTATION & HEALTH REALITY CHECK');
    expect(text).toContain('TRANSACTION & DEADLINE DIGEST');
    expect(text).toContain('STORYLINE DENSITY TEST');
    expect(text).toContain('LIVING-AI SNAPSHOT CONTRACT');
    expect(text).toContain('resume determinism PASS');
    expect(text).toContain('BALANCE SANITY CHECK');
    expect(text).toContain('Trade sanity (living): PASS');
    expect(text).toContain('Smart training focus (living):');
    expect(text).toContain('Training growth check');
    expect(text).toContain('Development-focus growth');
    expect(text).toContain('Initial timelines:');
    expect(text).not.toContain('undefined');

    const again = labAiManagement({ seed: '7', teams: '6' });
    expect(labAiManagementPayloadSchema.parse(again.payload)).toEqual(payload);
  }, 90_000);

  test('flags=none disables living policies behind the experimental flag', () => {
    const report = labAiManagement({ seed: '1', teams: '6', flags: 'none' });
    expect(report.ok).toBe(true);
    const payload = labAiManagementPayloadSchema.parse(report.payload);
    expect(payload.flags).toEqual({
      rotations: false,
      rest: false,
      training: false,
      injuryCover: false,
      pivots: false,
      trades: false,
    });
    const livingDigest = armMetric<{
      signings: unknown[];
      callups: unknown[];
      trades: unknown[];
    }>(payload, 'living', 'digest');
    expect(livingDigest.callups).toEqual([]);
    expect(livingDigest.trades).toEqual([]);
    expect(livingDigest.signings).toEqual([]);
    const livingStorylines = armMetric<{
      restControversies: number;
      extras: { timelinePivots: number; roleCoverCallups: number };
    }>(payload, 'living', 'storylines');
    expect(livingStorylines.restControversies).toBe(0);
    expect(livingStorylines.extras.timelinePivots).toBe(0);
    expect(livingStorylines.extras.roleCoverCallups).toBe(0);
  }, 90_000);

  test('dispatches through the CLI registry with JSON output', async () => {
    const result = await runCli([
      'lab',
      'ai-management',
      '--teams',
      '6',
      '--seed',
      '7',
      '--flags',
      'none',
      '--format',
      'json',
    ]);
    expect(result.code).toBe(0);
    const payload = labAiManagementPayloadSchema.parse(jsonPayload(result.stdout, result.stderr));
    expect(payload.command).toBe('lab ai-management');
    expect(payload.teams).toBe(6);
    expect(payload.flags.rotations).toBe(false);
  }, 90_000);

  test('rejects invalid team counts, season labels, and flags', () => {
    expect(() => labAiManagement({ teams: '5' })).toThrow('--teams');
    expect(() => labAiManagement({ teams: '32' })).toThrow('--teams');
    expect(() => labAiManagement({ teams: '6', season: '26' })).toThrow('--season');
    expect(() => labAiManagement({ teams: '6', season: '1999' })).toThrow('--season');
    expect(() => labAiManagement({ teams: '6', flags: 'bogus' })).toThrow('--flags');
  });
});
