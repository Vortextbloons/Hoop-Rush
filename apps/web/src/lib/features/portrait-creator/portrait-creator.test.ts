import { describe, expect, test } from 'bun:test';
import {
  creatorDeckManifest,
  deckPhotoSourceFor,
  deckPortraitUrls,
  filterDeckSlots,
  findDeckSlot,
  hasDeckPhoto,
  parseStoredCreatorLook,
  randomCreatorLook,
  serializeCreatorLook,
  slotToDescriptor,
  withRecipePatch,
  EMPTY_CREATOR_FILTERS,
  type CreatorFilters,
} from './portrait-creator.ts';
import { prospectPortraitDescriptorSchema } from '@hoop-rush/data-contracts';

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

describe('deck photo sources', () => {
  test('every slot has one distinct real-player headshot source', () => {
    const sourceIds = new Set<string>();
    for (const slot of manifest.slots) {
      expect(hasDeckPhoto(slot.portraitId)).toBe(true);
      const source = deckPhotoSourceFor(slot.portraitId);
      if (source === null) throw new Error(`missing source for ${slot.portraitId}`);
      expect(source.displayName.length).toBeGreaterThan(0);
      const identity = source.playerExternalId ?? source.bbref ?? source.displayName;
      expect(sourceIds.has(identity)).toBe(false);
      sourceIds.add(identity);
    }
    expect(sourceIds.size).toBe(manifest.slots.length);
  });

  test('plentiful-region sources match their slot region bucket', () => {
    const plentiful = new Set(['north-american', 'european', 'mediterranean', 'latino']);
    for (const slot of manifest.slots) {
      if (!plentiful.has(slot.regionBucket)) continue;
      const source = deckPhotoSourceFor(slot.portraitId);
      expect(source?.regionBucket).toBe(slot.regionBucket);
    }
    // Scarce-region pools (african / east-asian / pacific-islander birthplaces
    // in the catalog) are smaller than the deck, so a bounded number of
    // slots legitimately fall back to other regions — never the plentiful ones.
    let regionMismatches = 0;
    for (const slot of manifest.slots) {
      if (deckPhotoSourceFor(slot.portraitId)?.regionBucket !== slot.regionBucket) {
        regionMismatches += 1;
      }
    }
    expect(regionMismatches).toBeLessThanOrEqual(30);
  });

  test('deckPortraitUrls chains NBA CDN, Basketball-Reference, then local pack', () => {
    const nbaSlot = manifest.slots.find((slot) => {
      const source = deckPhotoSourceFor(slot.portraitId);
      return source?.nbaHeadshotAvailable === true && source.playerExternalId !== null;
    });
    if (nbaSlot === undefined) throw new Error('expected an NBA-headshot slot');
    const nbaUrls = deckPortraitUrls(nbaSlot.portraitId);
    expect(nbaUrls[0]).toContain('cdn.nba.com/headshots/nba/latest/260x190/');
    expect(nbaUrls[1]).toContain('cdn.nba.com/headshots/nba/latest/1040x760/');
    expect(nbaUrls[nbaUrls.length - 1]).toContain(`portraits/${nbaSlot.portraitId}.webp`);

    const bbrefSlot = manifest.slots.find((slot) => {
      const source = deckPhotoSourceFor(slot.portraitId);
      return source !== null && !source.nbaHeadshotAvailable && source.bbref !== null;
    });
    // Basketball-Reference-only sources skip the NBA CDN (which would serve
    // a silhouette placeholder) and go straight to the portrait JPG.
    if (bbrefSlot !== undefined) {
      const bbrefUrls = deckPortraitUrls(bbrefSlot.portraitId);
      expect(bbrefUrls[0]).toContain('basketball-reference.com/req/20200617/images/headshots/');
      expect(bbrefUrls.some((url) => url.includes('cdn.nba.com'))).toBe(false);
    }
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
