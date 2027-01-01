import { describe, expect, test } from 'bun:test';
import {
  APPEARANCE_SKIN_TONE_PALETTES,
  NEUTRAL_JERSEY_COLORS,
  appearanceCompatibilityIssues,
  appearanceFromLegacyPortrait,
  appearanceSimilarity,
  isSameAppearance,
  playerAppearanceConfigSchema,
  prospectPortraitDescriptorSchema,
  type PortraitRegionBucket,
} from '@hoop-rush/data-contracts';
import { generatePlayerAppearance, generateUniquePlayerAppearance } from './appearance.ts';

const HERITAGES: readonly PortraitRegionBucket[] = [
  'north-american',
  'african',
  'european',
  'mediterranean',
  'latino',
  'east-asian',
  'pacific-islander',
];

describe('generatePlayerAppearance', () => {
  test('is deterministic per seed and varies across seeds', () => {
    const first = generatePlayerAppearance({ seed: 'appearance-seed-1', age: 22, heritageBucket: 'african' });
    const second = generatePlayerAppearance({ seed: 'appearance-seed-1', age: 22, heritageBucket: 'african' });
    expect(second).toEqual(first);
    const other = generatePlayerAppearance({ seed: 'appearance-seed-2', age: 22, heritageBucket: 'african' });
    expect(other).not.toEqual(first);
  });

  test('every draw is schema-valid, compatible, and basketball-kitted', () => {
    for (let i = 0; i < 400; i += 1) {
      const appearance = generatePlayerAppearance({
        seed: `appearance-draw-${i}`,
        age: 18 + (i % 25),
        heritageBucket: HERITAGES[i % HERITAGES.length],
        heightInches: 68 + (i % 24),
        primaryPosition: (['PG', 'SG', 'SF', 'PF', 'C'] as const)[i % 5],
      });
      expect(playerAppearanceConfigSchema.safeParse(appearance).success).toBe(true);
      expect(appearanceCompatibilityIssues(appearance)).toEqual([]);
      expect(APPEARANCE_SKIN_TONE_PALETTES.light).toBeDefined();
      expect([...appearance.teamColors]).toEqual([...NEUTRAL_JERSEY_COLORS]);
      expect(appearance.jersey.id.startsWith('jersey')).toBe(true);
      expect(appearance.hair.id.startsWith('female')).toBe(false);
    }
  });

  test('facial hair is age-weighted: teenagers are mostly clean-shaven, veterans are not', () => {
    const noneShare = (age: number): number => {
      let none = 0;
      const draws = 300;
      for (let i = 0; i < draws; i += 1) {
        const appearance = generatePlayerAppearance({ seed: `age-${age}-${i}`, age });
        if (appearance.facialHair.id === 'none') none += 1;
      }
      return none / draws;
    };
    expect(noneShare(18)).toBeGreaterThan(0.5);
    expect(noneShare(34)).toBeLessThan(0.35);
  });

  test('skin tone stays inside the heritage family', () => {
    const family = (buckets: readonly (keyof typeof APPEARANCE_SKIN_TONE_PALETTES)[]): ReadonlySet<string> =>
      new Set(buckets.flatMap((bucket) => [...APPEARANCE_SKIN_TONE_PALETTES[bucket]]));
    const african = family(['brown', 'deep', 'tan', 'medium']);
    const european = family(['light', 'medium', 'tan']);
    for (let i = 0; i < 120; i += 1) {
      const africanFace = generatePlayerAppearance({ seed: `heritage-af-${i}`, heritageBucket: 'african', age: 22 });
      expect(african.has(africanFace.body.color)).toBe(true);
      const europeanFace = generatePlayerAppearance({ seed: `heritage-eu-${i}`, heritageBucket: 'european', age: 22 });
      expect(european.has(europeanFace.body.color)).toBe(true);
    }
  });

  test('hints pin the authored features', () => {
    const appearance = generatePlayerAppearance({
      seed: 'hinted',
      age: 27,
      hints: { hairId: 'bald', skinColor: '#8d5a3b', accessoriesId: 'headband' },
    });
    expect(appearance.hair.id).toBe('bald');
    expect(appearance.body.color).toBe('#8d5a3b');
    expect(appearance.accessories.id).toBe('headband');
  });
});

describe('generateUniquePlayerAppearance', () => {
  test('rerolls an identical face instead of dealing a duplicate', () => {
    const original = generatePlayerAppearance({ seed: 'unique-seed', age: 24 });
    const result = generateUniquePlayerAppearance({
      seed: 'unique-seed',
      age: 24,
      existingGroups: [{ appearances: [original], threshold: 0.85 }],
    });
    expect(result.attempts).toBeGreaterThan(1);
    expect(isSameAppearance(result.appearance, original)).toBe(false);
    expect(appearanceSimilarity(result.appearance, original)).toBeLessThan(0.85);
  });

  test('a fresh league slot accepts immediately', () => {
    const result = generateUniquePlayerAppearance({ seed: 'clean-seed', age: 24, existingGroups: [] });
    expect(result.attempts).toBe(1);
    expect(result.rerolls).toBe(0);
  });

  test('similarity is 1 for a face against itself and lower for a redraw', () => {
    const appearance = generatePlayerAppearance({ seed: 'similarity-seed', age: 26 });
    expect(appearanceSimilarity(appearance, appearance)).toBeCloseTo(1, 5);
    const redraw = generatePlayerAppearance({ seed: 'similarity-other', age: 26 });
    expect(appearanceSimilarity(appearance, redraw)).toBeLessThan(0.85);
  });
});

describe('appearanceFromLegacyPortrait', () => {
  test('preserves skin family, haircut, hair color, and face gear from the old deck', () => {
    const descriptor = prospectPortraitDescriptorSchema.parse({
      portraitId: 'pp-std-042',
      tier: 'standard',
      buildVibe: 'wing',
      ageLook: 'prime',
      regionBucket: 'african',
      symmetrical: false,
      supportsFaceGear: true,
      styleTag: 'bald',
      familyPoolTag: 'test-family',
      recipe: {
        mirror: false,
        cropVariant: 'standard',
        collarVibe: 'tank',
        lightingMood: 'team-glow',
        eraFilter: '2020s',
        faceGear: 'terry-headband',
        rimTintTeamId: null,
      },
      appearance: { skinTone: 'deep', hairColor: 'black', noseShape: 'wide' },
      bloodlinePoolTag: null,
      source: { kind: 'deck', deckId: 'test' },
    });
    const appearance = appearanceFromLegacyPortrait(descriptor, 'legacy-player-1');
    expect(playerAppearanceConfigSchema.safeParse(appearance).success).toBe(true);
    expect(appearance.hair.id).toBe('bald');
    expect(APPEARANCE_SKIN_TONE_PALETTES.deep.includes(appearance.body.color as (typeof APPEARANCE_SKIN_TONE_PALETTES.deep)[number])).toBe(
      true,
    );
    expect(appearance.accessories.id).toBe('headband');
    // Deterministic: migrating the same save twice converges on one face.
    expect(appearanceFromLegacyPortrait(descriptor, 'legacy-player-1')).toEqual(appearance);
  });
});
