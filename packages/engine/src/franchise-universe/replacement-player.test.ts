import { describe, expect, test } from 'bun:test';
import {
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  franchiseIdSchema,
  playerIdSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type Seed,
} from '@hoop-rush/data-contracts';
import { offseasonCapRulesFor } from '../../offseason/index.ts';
import { createRng } from '../../sim/rng.ts';
import { syntheticNameForSeed } from './player-factory.ts';
import { seasonKeyForYear } from './util.ts';
import { createHotSeatReplacementPlayer } from './replacement-player.ts';
import { hotSeatReplacementSeed } from './seeds.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('hot-seat-replacement-test'));
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function makeReplacement(input: {
  readonly teamId: string;
  readonly index: number;
  readonly takenNames?: ReadonlySet<string>;
  readonly playerIdPrefix?: string;
  readonly seasonYear?: number;
  readonly baseSeasonYear?: number;
  readonly capSeasonYear?: number;
}) {
  const seasonYear = input.seasonYear ?? 2030;
  const teamId = franchiseIdSchema.parse(input.teamId);
  const prefix = input.playerIdPrefix ?? 'hs-depth';
  const playerId = playerIdSchema.parse(
    `${prefix}-${String(seasonYear)}-${input.teamId}-${String(input.index)}`,
  );
  return createHotSeatReplacementPlayer({
    runSeed: RUN_SEED,
    seasonYear,
    seasonKey: seasonKeySchema.parse(seasonKeyForYear(seasonYear)),
    teamId,
    index: input.index,
    playerId,
    takenNames: input.takenNames,
    ...(input.baseSeasonYear === undefined ? {} : { baseSeasonYear: input.baseSeasonYear }),
    ...(input.capSeasonYear === undefined ? {} : { capSeasonYear: input.capSeasonYear }),
  });
}

describe('shared hot-seat replacement factory', () => {
  test('preserves the original seeded draws, salary rules, and caller playerId', () => {
    const player = makeReplacement({ teamId: 'celtics', index: 1 });

    // Independently replay the pre-refactor draw order from the same seed:
    // primary position, then age, then overall target.
    const rng = createRng(hotSeatReplacementSeed(RUN_SEED, 2030, 'celtics', 1));
    const expectedPrimary = POSITIONS[rng.nextInt(0, POSITIONS.length - 1)] ?? 'SF';
    const expectedAge = 24 + rng.nextInt(0, 6);
    rng.nextInt(0, 8);

    expect(String(player.playerId)).toBe('hs-depth-2030-celtics-1');
    expect(player.positions.primary).toBe(expectedPrimary);
    expect(player.age).toBe(expectedAge);
    expect(player.contract.salaryDollars).toBe(OFFSEASON_VETERAN_MINIMUM_DOLLARS);
    expect(player.contract.yearsRemaining).toBe(1);
    expect(player.contract.contractType).toBe('veteran-minimum');
    expect(player.contract.rookieScale).toBe(false);
    expect(player.draftYear).toBeNull();
    expect(player.isRookie).toBe(false);
  });

  test('names come from a separate seed stream and never shift player draws', () => {
    const uncontested = makeReplacement({ teamId: 'celtics', index: 2 });
    // Probe past the name the uncontested draw would have taken.
    const contested = makeReplacement({
      teamId: 'celtics',
      index: 2,
      takenNames: new Set([uncontested.displayName]),
    });

    expect(contested.displayName).not.toBe(uncontested.displayName);
    expect(contested.age).toBe(uncontested.age);
    expect(contested.positions.primary).toBe(uncontested.positions.primary);
    expect(contested.summaryRatings).toEqual(uncontested.summaryRatings);
    expect(contested.playerId).toBe(uncontested.playerId);
  });

  test('is deterministic for the same inputs', () => {
    const first = makeReplacement({ teamId: 'lakers', index: 3, playerIdPrefix: 'hs-rep' });
    const second = makeReplacement({ teamId: 'lakers', index: 3, playerIdPrefix: 'hs-rep' });
    expect(second).toEqual(first);
    expect(String(first.playerId)).toBe('hs-rep-2030-lakers-3');
  });

  test('league-wide generation yields plausible unique names, never placeholder labels', () => {
    const takenNames = new Set<string>(['Kevin Durant', 'LeBron James']);
    const names: string[] = [];
    for (let team = 0; team < 30; team += 1) {
      for (let index = 1; index <= 4; index += 1) {
        const player = makeReplacement({
          teamId: `team-${String(team)}`,
          index,
          takenNames,
        });
        names.push(player.displayName);
        takenNames.add(player.displayName);
      }
    }
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).not.toMatch(/^Replacement\b/);
      expect(name).toContain(' ');
      expect(takenNames.has(name)).toBe(true);
    }
    expect(takenNames.has('Kevin Durant')).toBe(true);
  });

  test('salary grows from the opening season via cap rules without shifting seeded draws', () => {
    const opening = makeReplacement({ teamId: 'celtics', index: 5, baseSeasonYear: 2030 });
    const grown = makeReplacement({
      teamId: 'celtics',
      index: 5,
      baseSeasonYear: 2026,
      capSeasonYear: 2030,
    });
    expect(opening.contract.salaryDollars).toBe(OFFSEASON_VETERAN_MINIMUM_DOLLARS);
    expect(grown.contract.salaryDollars).toBe(
      offseasonCapRulesFor(2030, 2026).veteranMinimumDollars,
    );
    expect(grown.contract.salaryDollars).toBeGreaterThan(OFFSEASON_VETERAN_MINIMUM_DOLLARS);
    // Salary pricing consumes no RNG: position, age, ratings, and name match.
    expect(grown.positions.primary).toBe(opening.positions.primary);
    expect(grown.age).toBe(opening.age);
    expect(grown.summaryRatings).toEqual(opening.summaryRatings);
    expect(grown.displayName).toBe(opening.displayName);
  });

  test('synthetic names probe past 96 forced collisions and preserve the initial choice', () => {
    const seed = seedSchema.parse(seedFromString('hot-seat-name-collision-test'));
    const initial = syntheticNameForSeed({ seed });
    expect(syntheticNameForSeed({ seed, takenNames: new Set() })).toBe(initial);

    // Force collisions one by one from the same seed: the old paired
    // strides repeated after 96 pairs and fell back to a duplicate.
    const takenNames = new Set<string>();
    for (let index = 0; index < 200; index += 1) {
      const name = syntheticNameForSeed({ seed, takenNames });
      expect(takenNames.has(name)).toBe(false);
      takenNames.add(name);
    }
    expect(takenNames.has(initial)).toBe(true);
    expect(takenNames.size).toBe(200);
  });

  test('synthetic name fallback stays unique even when the full pool is taken', () => {
    const seed = seedSchema.parse(seedFromString('hot-seat-name-exhaustion-test'));
    const takenNames = new Set<string>();
    // Exhaust the Cartesian pool through the probing sequence itself:
    // stop as soon as the suffixed fallback appears.
    for (let index = 0; index < 5000; index += 1) {
      const name = syntheticNameForSeed({ seed, takenNames });
      takenNames.add(name);
      if (/\d$/.test(name)) break;
    }
    const fallback = syntheticNameForSeed({ seed, takenNames });
    expect(takenNames.has(fallback)).toBe(false);
    expect(syntheticNameForSeed({ seed, takenNames })).toBe(fallback);
  });

  test('depth players carry a full veteran identity', () => {
    const player = makeReplacement({ teamId: 'celtics', index: 7 });
    expect(player.identity).toBeDefined();
    expect(player.identity?.originLabel).toContain('Veteran ·');
    expect(player.identity?.archetypeDetail.length).toBeGreaterThan(0);
    expect(player.identity?.combine).toBeDefined();
    expect(player.identity?.strengths.length).toBeGreaterThanOrEqual(1);
  });
});
