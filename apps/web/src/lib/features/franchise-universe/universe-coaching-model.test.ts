import { describe, expect, test } from 'bun:test';
import type { PlayerId, UniversePlayer } from '@hoop-rush/data-contracts';
import { featuredSkillsOf, recommendedDevelopmentPlayerOf } from './universe-coaching-model.ts';

function player(patch: { id: string; age: number; potential: number; overall: number; ratings?: Record<string, number> }): UniversePlayer {
  return {
    playerId: patch.id as PlayerId,
    age: patch.age,
    potentialOverall: patch.potential,
    summaryRatings: { overallRating: patch.overall },
    detailedRatings: patch.ratings ?? {},
  } as unknown as UniversePlayer;
}

describe('recommendedDevelopmentPlayerOf', () => {
  test('picks the young player with the most headroom, ignoring veterans', () => {
    const veteran = player({ id: 'vet', age: 30, potential: 99, overall: 60 });
    const peaked = player({ id: 'peaked', age: 22, potential: 80, overall: 78 });
    const rising = player({ id: 'rising', age: 21, potential: 92, overall: 70 });
    expect(recommendedDevelopmentPlayerOf([veteran, peaked, rising])?.playerId).toBe('rising' as PlayerId);
  });

  test('returns null when nobody is 24 or younger', () => {
    expect(recommendedDevelopmentPlayerOf([player({ id: 'vet', age: 25, potential: 90, overall: 80 })])).toBeNull();
    expect(recommendedDevelopmentPlayerOf([])).toBeNull();
  });
});

describe('featuredSkillsOf', () => {
  test('returns the top three numeric skills, spaced and rounded', () => {
    const star = player({
      id: 'star',
      age: 22,
      potential: 90,
      overall: 80,
      ratings: { threePoint: 88.4, ballHandling: 91.6, strength: 70, vertical: 84.5 },
    });
    expect(featuredSkillsOf(star)).toEqual([
      { label: 'ball Handling', value: 92 },
      { label: 'three Point', value: 88 },
      { label: 'vertical', value: 85 },
    ]);
  });

  test('returns an empty list without a player', () => {
    expect(featuredSkillsOf(null)).toEqual([]);
  });
});
