import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_ERA_ID } from '@hoop-rush/data-contracts';
import { parseSeed, requireSeed } from './args.ts';
import { challengeNameWidth, formatChallengeTable } from './commands/challenge.ts';
import { createPackagedData, resolveEraProfile } from './commands/data-loader.ts';
import { formatPercent, round3, spread } from './stats.ts';

const VALID_SEED = parseSeed('a1b2c3d4e5f60718293a4b5c6d7e8f9a');

describe('seed option helpers', () => {
  test('requireSeed returns a valid hex seed unchanged', () => {
    expect(requireSeed(VALID_SEED, 'sim game requires --seed <hex>')).toBe(VALID_SEED);
    expect(parseSeed(VALID_SEED)).toBe(VALID_SEED);
  });

  test('requireSeed reports the missing-seed message for undefined and null', () => {
    expect(() => requireSeed(undefined, 'sim game requires --seed <hex>')).toThrow(
      'sim game requires --seed <hex>',
    );
    expect(() => requireSeed(null, 'havoc simulate requires --seed <hex>')).toThrow(
      'havoc simulate requires --seed <hex>',
    );
  });

  test('requireSeed and parseSeed reject non-hex seeds with the caller message', () => {
    expect(() => requireSeed('nope', 'missing')).toThrow('--seed must be hex (got "nope")');
    expect(() => parseSeed('x', '--seed must be hex (at least 16 characters)')).toThrow(
      '--seed must be hex (at least 16 characters)',
    );
  });
});

describe('shared stats helpers', () => {
  test('formatPercent formats a share with the requested digits', () => {
    expect(formatPercent(0.5)).toBe('50.0%');
    expect(formatPercent(1 / 3)).toBe('33.3%');
    expect(formatPercent(0.25, 2)).toBe('25.00%');
  });

  test('spread matches the challenge-average summary statistics', () => {
    expect(spread([])).toEqual({ mean: 0, min: 0, max: 0, stddev: 0 });
    expect(spread([1, 2, 3])).toEqual({ mean: 2, min: 1, max: 3, stddev: 0.816 });
  });

  test('round3 rounds to three decimals', () => {
    expect(round3(1.23456)).toBe(1.235);
    expect(round3(2)).toBe(2);
  });
});

describe('formatChallengeTable', () => {
  const shooting = {
    fieldGoals: { made: 9, attempted: 20 },
    threes: { made: 2, attempted: 5 },
    freeThrows: { made: 4, attempted: 4 },
  };

  test('renders header, player, and totals lines with shooting splits', () => {
    const lines = formatChallengeTable(
      [
        {
          name: 'Al',
          gamesPlayed: 10,
          perGame: [30, 25, 6, 5, 1, 0.5, 2, 3],
          ...shooting,
        },
      ],
      {
        gamesPlayed: 10,
        stats: ['300', '250', '60', '50', '10', '5', '20', '30'],
        ...shooting,
      },
    );
    expect(lines).toHaveLength(3);
    const [header, playerLine, totalsLine] = lines;
    expect(header).toContain('Player');
    expect(header).toContain('MPG');
    expect(header?.indexOf('PPG')).toBeLessThan(header?.indexOf('RPG') ?? -1);
    expect(playerLine?.startsWith('Al')).toBe(true);
    expect(playerLine).toContain('30.0');
    expect(playerLine).toContain('9/20');
    expect(playerLine).toContain('45.0%');
    expect(playerLine).toContain('40.0%');
    expect(playerLine).toContain('100.0%');
    expect(totalsLine?.startsWith('Totals')).toBe(true);
    expect(totalsLine).toContain('300');
    expect(totalsLine).toContain('9/20');
  });

  test('challengeNameWidth floors at 6 and otherwise uses the longest name', () => {
    expect(challengeNameWidth([])).toBe(6);
    expect(challengeNameWidth(['Al'])).toBe(6);
    expect(challengeNameWidth(['Al', 'Longname Player'])).toBe(15);
  });
});

describe('packaged data helpers', () => {
  test('resolveEraProfile defaults to the packaged era and honors a profile file override', () => {
    const data = createPackagedData();
    const profile = resolveEraProfile(data, undefined);
    expect(profile.eraId as string).toBe(DEFAULT_ERA_ID);
    expect(resolveEraProfile(data, undefined, profile.eraId)).toBe(profile);

    const dir = mkdtempSync(join(tmpdir(), 'hoop-rush-cli-helpers-'));
    try {
      const path = join(dir, 'profile.json');
      writeFileSync(path, JSON.stringify(profile));
      expect(resolveEraProfile(data, path).profileVersion).toBe(profile.profileVersion);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
