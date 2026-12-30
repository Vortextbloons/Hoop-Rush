import { describe, expect, test } from 'bun:test';
import { simulateDraftNight } from '@hoop-rush/engine';
import type { DraftProspect, Position } from '@hoop-rush/data-contracts';
import {
  buildLabDraftNightInput,
  classSeasonKey,
  draftProspectsFromCatalog,
  formatLabDraftLines,
  normalizeLabSeed,
  parseClassYear,
  parseScoutingLevel,
  resolveRealisticPrimaryPosition,
  type LabFranchise,
} from './lab-draft.ts';

const detailedRatings = {
  insideScoring: 70,
  closeShot: 70,
  midrange: 72,
  threePoint: 74,
  freeThrow: 78,
  ballHandling: 68,
  passing: 62,
  offensiveIq: 66,
  offensiveRebound: 55,
  defensiveRebound: 65,
  perimeterDefense: 72,
  interiorDefense: 64,
  steal: 66,
  block: 58,
  defensiveIq: 70,
  speed: 74,
  strength: 66,
  vertical: 76,
};

function fakeCandidate(args: {
  playerId: string;
  displayName: string;
  overall: number;
  seasonKey?: string;
  primary?: Position;
}) {
  return {
    playerId: args.playerId,
    displayName: args.displayName,
    seasonKey: args.seasonKey ?? '2021-22',
    positions: {
      primary: args.primary ?? 'SF',
      secondary: [],
      playable: [args.primary ?? 'SF'],
      normalizationVersion: 'position-v5',
    },
    summaryRatings: {
      overallRating: args.overall,
      offenseRating: args.overall,
      defenseRating: args.overall,
    },
    detailedRatings,
  };
}

function syntheticProspects(count: number): DraftProspect[] {
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  return Array.from({ length: count }, (_, index) => {
    const trueOverall = Math.max(62, 96 - index);
    const primary = positions[index % positions.length] ?? 'SF';
    return {
      prospectId: `prospect-${String(index + 1)}`,
      displayName: `Prospect ${String(index + 1)}`,
      primaryPosition: primary,
      playablePositions: [primary],
      age: 19 + (index % 5),
      trueOverall,
      trueFloorOverall: trueOverall - 6,
      trueCeilingOverall: Math.min(99, trueOverall + 6),
      skills: {
        shooting: 70,
        creation: 70,
        defense: 70,
        rebounding: 65,
        athleticism: 72,
      },
      compArchetype: 'Rotation Swingman',
    };
  });
}

const franchises: LabFranchise[] = Array.from({ length: 30 }, (_, index) => ({
  franchiseId: `franchise-${String(index + 1).padStart(2, '0')}`,
  displayName: `Franchise ${String(index + 1)}`,
}));

describe('lab draft argument helpers', () => {
  test('maps a draft year to its entering season pool key', () => {
    expect(classSeasonKey(2021)).toBe('2021-22');
    expect(classSeasonKey(1999)).toBe('1999-00');
    expect(parseClassYear(undefined)).toBe(2021);
    expect(parseClassYear('2003')).toBe(2003);
    expect(() => parseClassYear('21')).toThrow('--class');
  });

  test('normalizes numeric and hex seeds deterministically', () => {
    expect(normalizeLabSeed('42')).toBe(normalizeLabSeed('42'));
    expect(normalizeLabSeed('42')).toContain('42');
    expect(normalizeLabSeed(undefined)).toBe('draft-lab-1');
    expect(() => normalizeLabSeed('nope')).toThrow('--seed');
    expect(parseScoutingLevel('full-workout')).toBe('full-workout');
    expect(() => parseScoutingLevel('xray')).toThrow('--scouting-level');
  });
});

describe('draftProspectsFromCatalog', () => {
  test('dedupes by player keeping the best-rated row and ranks by overall', () => {
    const prospects = draftProspectsFromCatalog(
      [
        fakeCandidate({ playerId: 'p-1', displayName: 'Alpha', overall: 80 }),
        fakeCandidate({ playerId: 'p-1', displayName: 'Alpha', overall: 88 }),
        fakeCandidate({ playerId: 'p-2', displayName: 'Beta', overall: 84, primary: 'C' }),
        fakeCandidate({ playerId: 'p-3', displayName: 'Gamma', overall: 99, seasonKey: '2020-21' }),
      ],
      '2021-22',
    );
    expect(prospects.map((prospect) => prospect.prospectId)).toEqual(['p-1', 'p-2']);
    expect(prospects[0]?.trueOverall).toBe(88);
    for (const prospect of prospects) {
      expect(prospect.age).toBeGreaterThanOrEqual(19);
      expect(prospect.age).toBeLessThanOrEqual(23);
      expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
      expect(prospect.trueOverall).toBeLessThanOrEqual(prospect.trueCeilingOverall);
      expect(prospect.compArchetype.length).toBeGreaterThan(0);
    }
  });

  test('is deterministic across calls', () => {
    const candidates = [fakeCandidate({ playerId: 'p-9', displayName: 'Delta', overall: 77 })];
    expect(draftProspectsFromCatalog(candidates, '2021-22')).toEqual(
      draftProspectsFromCatalog(candidates, '2021-22'),
    );
  });

  test('resolves group-collapsed PG/SG and PF/SF primaries from skill ratings', () => {
    const shooter = {
      ...fakeCandidate({ playerId: 'sg-1', displayName: 'Shooter', overall: 82, primary: 'PG' }),
      positions: {
        primary: 'PG' as const,
        secondary: ['SG' as const],
        playable: ['PG' as const, 'SG' as const],
        normalizationVersion: 'position-v5',
      },
      detailedRatings: {
        ...detailedRatings,
        threePoint: 90,
        midrange: 84,
        passing: 48,
        ballHandling: 58,
      },
    };
    const bigWing = {
      ...fakeCandidate({ playerId: 'pf-1', displayName: 'BigFour', overall: 82, primary: 'SF' }),
      positions: {
        primary: 'SF' as const,
        secondary: ['PF' as const],
        playable: ['PF' as const, 'SF' as const],
        normalizationVersion: 'position-v5',
      },
      detailedRatings: {
        ...detailedRatings,
        defensiveRebound: 86,
        offensiveRebound: 78,
        interiorDefense: 82,
        strength: 86,
        threePoint: 56,
        speed: 62,
      },
    };
    expect(resolveRealisticPrimaryPosition(shooter)).toBe('SG');
    expect(resolveRealisticPrimaryPosition(bigWing)).toBe('PF');
  });
});

describe('lab scenario and formatting', () => {
  test('builds a 14-team lottery, 16 playoff teams, and illustrative obligations', () => {
    const input = buildLabDraftNightInput({
      prospects: syntheticProspects(72),
      franchises,
      seed: 'draft-lab-7',
      scoutingLevel: 'basic',
    });
    expect(input.lotteryEntries.length).toBe(14);
    expect(input.playoffTeamIds.length).toBe(16);
    expect(input.teams.length).toBe(30);
    expect(input.pickObligations.map((pick) => pick.protection)).toContain('top-3');
    expect(input.pickObligations.map((pick) => pick.protection)).toContain('lottery');
    expect(input.pickObligations.some((pick) => pick.swapCounterpartyTeamId != null)).toBe(true);
    expect(new Set(input.teams.map((team) => team.gmPersonality)).size).toBeGreaterThanOrEqual(2);
  });

  test('formatted report carries lottery, scouting board, and round 1 sections', () => {
    const prospects = syntheticProspects(72);
    const input = buildLabDraftNightInput({
      prospects,
      franchises,
      seed: 'draft-lab-7',
      scoutingLevel: 'full-workout',
    });
    const result = simulateDraftNight(input);
    const again = simulateDraftNight(input);
    expect(again).toEqual(result);
    const lines = formatLabDraftLines(result, {
      classYear: 2021,
      seasonKey: '2021-22',
      seedLabel: 'draft-lab-7',
      scoutingLevel: 'full-workout',
      trueProspects: prospects,
    });
    const text = lines.join('\n');
    expect(text).toContain('Draft Lottery');
    expect(text).toContain('Pick protections & swaps');
    expect(text).toContain('Scouting Board');
    expect(text).toContain('Shades of');
    expect(text).toContain('Round 1');
    expect(text).toContain('Biggest reaches');
    expect(text).toContain('Biggest steals');
    expect(result.draftPicks.length).toBe(60);
  });
});
