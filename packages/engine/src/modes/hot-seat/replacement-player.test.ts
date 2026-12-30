import { describe, expect, test } from 'bun:test';
import {
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  franchiseIdSchema,
  playerIdSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type FranchiseId,
  type PlayerId,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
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
}) {
  const teamId = franchiseIdSchema.parse(input.teamId) as FranchiseId;
  const prefix = input.playerIdPrefix ?? 'hs-depth';
  const playerId = playerIdSchema.parse(
    `${prefix}-2030-${input.teamId}-${String(input.index)}`,
  ) as PlayerId;
  return createHotSeatReplacementPlayer({
    runSeed: RUN_SEED,
    seasonYear: 2030,
    seasonKey: seasonKeySchema.parse(seasonKeyForYear(2030)),
    teamId,
    index: input.index,
    playerId,
    takenNames: input.takenNames,
  });
}

describe('shared hot-seat replacement factory', () => {
  test('preserves the original seeded draws, salary rules, and caller playerId', () => {
    const player = makeReplacement({ teamId: 'celtics', index: 1 });

    // Independently replay the pre-refactor draw order from the same seed:
    // primary position, then age, then overall target.
    const rng = createRng(hotSeatReplacementSeed(RUN_SEED, 2030, 'celtics', 1));
    const expectedPrimary =
      POSITIONS[rng.nextInt(0, POSITIONS.length - 1)] ?? 'SF';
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
});
