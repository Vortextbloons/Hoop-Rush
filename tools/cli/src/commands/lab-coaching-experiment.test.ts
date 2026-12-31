import { describe, expect, test } from 'bun:test';
import { labCommands } from '../registry/lab.ts';
import { jsonPayload, runCli } from '../cli-test-helpers.ts';
import {
  labCoachingExperiment,
  labCoachingExperimentPayloadSchema,
  resolveCoachingLabSeed,
} from './lab-coaching-experiment.ts';

describe('lab coaching-experiment', () => {
  test('registers behind the lab registry with experimental flags', () => {
    const spec = labCommands.find((command) => command.name === 'lab coaching-experiment');
    expect(spec).toBeDefined();
    expect(spec?.options).toMatchObject({
      seed: 'string',
      games: 'string',
      era: 'string',
      'season-teams': 'string',
      'season-games': 'string',
      manifest: 'string',
    });
  });

  test('resolves numeric and hex seeds deterministically', () => {
    const one = resolveCoachingLabSeed('1');
    expect(resolveCoachingLabSeed('1')).toBe(one);
    expect(resolveCoachingLabSeed(undefined)).toBe(one);
    expect(resolveCoachingLabSeed('2')).not.toBe(one);
    const hex = 'abcdef0123456789abcdef0123456789';
    expect(String(resolveCoachingLabSeed(hex))).toBe(hex);
    expect(() => resolveCoachingLabSeed('not-a-seed')).toThrow('--seed');
  });

  test('rejects out-of-range experiment sizing', () => {
    expect(() => labCoachingExperiment({ games: '19' })).toThrow('--games');
    expect(() => labCoachingExperiment({ seasonTeams: '5' })).toThrow('--season-teams');
    expect(() => labCoachingExperiment({ seasonGames: '1' })).toThrow('--season-games');
    expect(() => labCoachingExperiment({ era: 'nonexistent-era' })).toThrow('--era');
  });

  test('runs a seeded A/B with RPS matrices, fingerprints, levers, spotlights, season check, and guardrails', () => {
    const report = labCoachingExperiment({
      seed: '1',
      games: '100',
      era: '2020s',
      seasonTeams: '4',
      seasonGames: '4',
    });
    expect(report.command).toBe('lab coaching-experiment');
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labCoachingExperimentPayloadSchema.parse(report.payload);
    expect(payload.command).toBe('lab coaching-experiment');
    expect(payload.teamCount).toBe(30);
    expect(payload.sampleGames).toBe(100);
    expect(payload.seasonTeams).toBe(4);
    expect(payload.seasonGamesPerTeam).toBe(4);
    expect(payload.schemes).toHaveLength(5);
    expect(payload.preps).toHaveLength(4);

    expect(payload.leagueSummary.baseline.games).toBe(100);
    expect(payload.leagueSummary.schemePrep.games).toBe(100);
    expect(payload.leagueSummary.schemesLevers.games).toBe(100);
    expect(payload.leagueSummary.baseline.offRtg).toBeGreaterThan(105);
    expect(payload.leagueSummary.baseline.offRtg).toBeLessThan(125);
    expect(payload.guardrails.profileTargets.offensiveRating).toBeCloseTo(112.17, 0);
    expect(payload.pairedOutcomes.baselineVsSchemePrep.games).toBe(100);

    expect(payload.rps.schemePrep.matchups.rows).toHaveLength(5);
    expect(payload.rps.schemePrep.matchups.columns).toHaveLength(5);
    expect(payload.rps.schemePrep.vsPrep.columns).toHaveLength(4);
    expect(payload.rps.schemesLevers.schemes).toHaveLength(5);
    expect(payload.rps.dominantCheese).toEqual([]);
    for (const row of payload.rps.baselineControl) {
      expect(row.winPct).toBeCloseTo(0.5, 5);
      expect(row.netRtg).toBeCloseTo(0, 5);
    }

    expect(payload.fingerprint.baseline.games).toBe(200);
    expect(payload.fingerprint.schemes).toHaveLength(5);
    expect(payload.fingerprint.checks.every((check) => check.pass)).toBe(true);

    expect(payload.levers.timeoutEvents).toBeGreaterThan(0);
    expect(payload.levers.closing.swaps).toBeGreaterThanOrEqual(0);
    expect(payload.levers.challenges.attempts).toBeGreaterThanOrEqual(0);
    expect(payload.levers.challenges.attempts).toBe(
      payload.levers.challenges.wins + payload.levers.challenges.losses,
    );

    expect(payload.spotlights.length).toBeGreaterThanOrEqual(1);
    expect(payload.spotlights.length).toBeLessThanOrEqual(2);
    for (const spotlight of payload.spotlights) {
      expect(spotlight.baselineTrace.length).toBeGreaterThan(0);
      expect(spotlight.leversTrace.length).toBeGreaterThan(0);
    }

    expect(payload.season.teams).toHaveLength(4);
    expect(payload.season.identities).toHaveLength(3);
    expect(payload.season.identities.map((row) => row.identity)).toEqual([
      'contender',
      'balanced',
      'tanker',
    ]);
    expect(
      payload.season.identities.find((row) => row.identity === 'contender')?.leversPrepCounterRate,
    ).toBe(1);

    for (const arm of payload.guardrails.arms) {
      expect(arm.violations).toEqual([]);
      expect(arm.metrics.every((metric) => metric.ok)).toBe(true);
    }

    const text = report.details.join('\n');
    expect(text).toContain('SIDE-BY-SIDE LEAGUE SUMMARY');
    expect(text).toContain('ROCK-PAPER-SCISSORS');
    expect(text).toContain('STYLISTIC FINGERPRINT');
    expect(text).toContain('IN-GAME LEVER IMPACT');
    expect(text).toContain('SPOTLIGHT GAME TRACE');
    expect(text).toContain('FULL-SEASON SPOT CHECK');
    expect(text).toContain('CALIBRATION GUARDRAIL CHECK');
    expect(text).toContain('No shipped defaults, UI, or persistence were changed.');
  }, 120_000);

  test('is deterministic across repeated runs with identical flags', () => {
    const args = {
      seed: '3',
      games: '20',
      era: '2020s',
      seasonTeams: '4',
      seasonGames: '2',
    };
    const first = labCoachingExperiment(args);
    const second = labCoachingExperiment(args);
    expect(second.payload).toEqual(first.payload);
  }, 60_000);

  test('dispatches through the CLI registry with JSON output', async () => {
    const result = await runCli([
      'lab',
      'coaching-experiment',
      '--seed',
      '1',
      '--games',
      '20',
      '--era',
      '2020s',
      '--season-teams',
      '4',
      '--season-games',
      '2',
      '--format',
      'json',
    ]);
    const payload = labCoachingExperimentPayloadSchema.parse(
      jsonPayload(result.stdout, result.stderr),
    );
    expect(payload.command).toBe('lab coaching-experiment');
    expect(payload.sampleGames).toBe(20);
    expect(payload.season.teams).toHaveLength(4);
  }, 60_000);
});
