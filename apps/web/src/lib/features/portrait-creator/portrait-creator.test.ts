import { describe, expect, test } from 'bun:test';
import {
  creatorDeckManifest,
  fictionalFaceSourceFor,
  filterDeckSlots,
  findDeckSlot,
  findSlotForAppearance,
  hasFictionalFace,
  parseStoredCreatorLook,
  randomCreatorLook,
  serializeCreatorLook,
  slotToDescriptor,
  withRecipePatch,
  EMPTY_CREATOR_FILTERS,
  type CreatorFilters,
} from './portrait-creator.ts';
import {
  PORTRAIT_HAIR_COLORS,
  PORTRAIT_NOSE_SHAPES,
  PORTRAIT_SKIN_TONES,
  prospectPortraitDescriptorSchema,
} from '@hoop-rush/data-contracts';

const manifest = creatorDeckManifest();

function mustSlot(predicate: (slot: (typeof manifest.slots)[number]) => boolean) {
  const slot = manifest.slots.find(predicate);
  if (slot === undefined) throw new Error('expected a matching mock slot');
  return slot;
}

describe('portrait creator deck', () => {
  test('starts from the mock manifest (300 standard + 28 hero)', () => {
    expect(manifest.standardCount).toBe(300);
    expect(manifest.heroCount).toBe(28);
    expect(filterDeckSlots(manifest, EMPTY_CREATOR_FILTERS)).toHaveLength(328);
  });

  test('filters by tier, build, region, style, and face-gear readiness', () => {
    const heroes: CreatorFilters = { ...EMPTY_CREATOR_FILTERS, tier: 'hero' };
    expect(filterDeckSlots(manifest, heroes)).toHaveLength(28);

    const faceGearReady = filterDeckSlots(manifest, {
      ...EMPTY_CREATOR_FILTERS,
      faceGearReady: true,
    });
    expect(faceGearReady.length).toBeGreaterThan(0);
    expect(faceGearReady.every((slot) => slot.supportsFaceGear)).toBe(true);

    const africanGuards = filterDeckSlots(manifest, {
      ...EMPTY_CREATOR_FILTERS,
      regionBucket: 'african',
      buildVibe: 'guard',
    });
    expect(africanGuards.length).toBeGreaterThan(0);
    expect(
      africanGuards.every((slot) => slot.regionBucket === 'african' && slot.buildVibe === 'guard'),
    ).toBe(true);
  });
});

describe('slotToDescriptor', () => {
  test('builds a schema-valid descriptor from any slot', () => {
    const slot = mustSlot((entry) => entry.tier === 'standard');
    const descriptor = slotToDescriptor(slot);
    expect(prospectPortraitDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.portraitId).toBe(slot.portraitId);
    expect(descriptor.recipe.faceGear).toBe('none');
    expect(descriptor.recipe.mirror).toBe(false);
  });

  test('drops face gear on slots that do not support it', () => {
    const slot = mustSlot((entry) => !entry.supportsFaceGear);
    const descriptor = slotToDescriptor(slot, { faceGear: 'tinted-shades' });
    expect(descriptor.recipe.faceGear).toBe('none');
  });

  test('drops mirror on asymmetrical slots and keeps validated gear on hero slots', () => {
    const asymmetrical = mustSlot((entry) => !entry.symmetrical);
    expect(slotToDescriptor(asymmetrical, { mirror: true }).recipe.mirror).toBe(false);

    const hero = mustSlot((entry) => entry.tier === 'hero');
    const descriptor = slotToDescriptor(hero, {
      mirror: true,
      faceGear: 'terry-headband',
      cropVariant: 'tight',
    });
    expect(descriptor.recipe.mirror).toBe(true);
    expect(descriptor.recipe.faceGear).toBe('terry-headband');
    expect(descriptor.recipe.cropVariant).toBe('tight');
  });

  test('withRecipePatch revalidates against the slot when the face changes', () => {
    const hero = mustSlot((entry) => entry.tier === 'hero');
    const heroLook = slotToDescriptor(hero, { faceGear: 'black-mask' });
    const standard = mustSlot((entry) => !entry.supportsFaceGear);
    const moved = withRecipePatch(standard, heroLook, {
      cropVariant: 'wide',
    });
    expect(moved.portraitId).toBe(standard.portraitId);
    expect(moved.recipe.cropVariant).toBe('wide');
    expect(moved.recipe.faceGear).toBe('none');
  });
});

describe('randomCreatorLook', () => {
  test('is deterministic for a stubbed rng and always schema-valid', () => {
    let state = 42;
    const rng = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    const first = randomCreatorLook(manifest, rng);
    const second = randomCreatorLook(manifest, () => 0.5);
    expect(prospectPortraitDescriptorSchema.safeParse(first.descriptor).success).toBe(true);
    expect(prospectPortraitDescriptorSchema.safeParse(second.descriptor).success).toBe(true);
    expect(findDeckSlot(manifest, first.descriptor.portraitId)?.portraitId).toBe(
      first.slot.portraitId,
    );
  });
});

describe('fictional face sources', () => {
  test('every slot has one distinct fictional SFHQ face with valid traits', () => {
    const sourceFiles = new Set<string>();
    for (const slot of manifest.slots) {
      expect(hasFictionalFace(slot.portraitId)).toBe(true);
      const source = fictionalFaceSourceFor(slot.portraitId);
      if (source === null) throw new Error(`missing source for ${slot.portraitId}`);
      expect(source.sourceFile).toMatch(/^SFHQ_.+\.jpg$/);
      expect(PORTRAIT_SKIN_TONES).toContain(source.skinTone);
      if (source.hairColor !== null) expect(PORTRAIT_HAIR_COLORS).toContain(source.hairColor);
      expect(PORTRAIT_NOSE_SHAPES).toContain(source.noseShape);
      expect(source.predictedAge).toBeGreaterThanOrEqual(18);
      expect(sourceFiles.has(source.sourceFile)).toBe(false);
      sourceFiles.add(source.sourceFile);
    }
    expect(sourceFiles.size).toBe(manifest.slots.length);
  });

  test('slot descriptors carry the face appearance traits', () => {
    const slot = mustSlot((entry) => entry.tier === 'standard');
    const descriptor = slotToDescriptor(slot);
    const source = fictionalFaceSourceFor(slot.portraitId);
    if (source === null) throw new Error('expected a fictional face source');
    expect(descriptor.appearance).toEqual({
      skinTone: source.skinTone,
      hairColor: source.hairColor,
      noseShape: source.noseShape,
    });
  });

  test('legacy descriptors without appearance still parse', () => {
    const slot = mustSlot((entry) => entry.tier === 'hero');
    const legacy = { ...slotToDescriptor(slot) };
    delete legacy.appearance;
    expect(prospectPortraitDescriptorSchema.safeParse(legacy).success).toBe(true);
    const look = { displayName: 'Legacy Look', descriptor: legacy };
    expect(parseStoredCreatorLook(JSON.stringify(look))).not.toBeNull();
  });

  test('trait filters narrow the deck to matching faces only', () => {
    for (const skinTone of PORTRAIT_SKIN_TONES) {
      const filtered = filterDeckSlots(manifest, { ...EMPTY_CREATOR_FILTERS, skinTone });
      expect(filtered.length).toBeGreaterThan(0);
      expect(
        filtered.every((slot) => fictionalFaceSourceFor(slot.portraitId)?.skinTone === skinTone),
      ).toBe(true);
    }
    for (const noseShape of PORTRAIT_NOSE_SHAPES) {
      const filtered = filterDeckSlots(manifest, { ...EMPTY_CREATOR_FILTERS, noseShape });
      expect(filtered.length).toBeGreaterThan(0);
      expect(
        filtered.every((slot) => fictionalFaceSourceFor(slot.portraitId)?.noseShape === noseShape),
      ).toBe(true);
    }
  });

  test('findSlotForAppearance returns the closest slot matching every desired trait', () => {
    const slot = mustSlot((entry) => entry.tier === 'standard');
    const otherTone = PORTRAIT_SKIN_TONES.find((tone) => tone !== 'light') ?? 'deep';
    const target = findSlotForAppearance(manifest, slot, { skinTone: otherTone });
    if (target === null) throw new Error('expected a matching slot');
    expect(fictionalFaceSourceFor(target.portraitId)?.skinTone).toBe(otherTone);
    const descriptor = slotToDescriptor(target, slotToDescriptor(slot).recipe, {
      skinTone: otherTone,
      hairColor: fictionalFaceSourceFor(target.portraitId)?.hairColor ?? null,
      noseShape: fictionalFaceSourceFor(target.portraitId)?.noseShape ?? 'straight',
    });
    expect(prospectPortraitDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.appearance?.skinTone).toBe(otherTone);
  });
});

describe('stored creator look', () => {
  test('round-trips through serialize/parse', () => {
    const slot = mustSlot((entry) => entry.tier === 'hero');
    const look = { displayName: 'Test Prospect', descriptor: slotToDescriptor(slot) };
    const parsed = parseStoredCreatorLook(serializeCreatorLook(look));
    expect(parsed).toEqual(look);
  });

  test('rejects garbage and schema-invalid payloads', () => {
    expect(parseStoredCreatorLook(null)).toBeNull();
    expect(parseStoredCreatorLook('not json')).toBeNull();
    expect(parseStoredCreatorLook('{"displayName":"x"}')).toBeNull();
    expect(
      parseStoredCreatorLook(
        JSON.stringify({ displayName: '', descriptor: { portraitId: 'nope' } }),
      ),
    ).toBeNull();
  });
});
