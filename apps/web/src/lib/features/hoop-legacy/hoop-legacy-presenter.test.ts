import { expect, test } from 'bun:test';
import {
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import { HOOP_LEGACY_ERA_IDS, type HoopLegacyEraId } from './hoop-legacy-assets.js';
import {
  hoopLegacyEraLabel,
  hoopLegacyEraOptionsOf,
  hoopLegacyPortraitViewOf,
} from './hoop-legacy-presenter.js';

const MANIFEST: HoopRushManifest = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

async function profileFor(eraId: string): Promise<EraSimulationProfile> {
  const entry = MANIFEST.eraSimulationProfiles.find((profile) => profile.eraId === eraId);
  if (entry === undefined) throw new Error(`missing profile ${eraId}`);
  return parseEraSimulationProfile(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

const PROFILES = await Promise.all(
  HOOP_LEGACY_ERA_IDS.map((eraId: HoopLegacyEraId) => profileFor(eraId)),
);

test('builds all four era choices from the packaged starting rosters and profiles', () => {
  const eras = hoopLegacyEraOptionsOf(MANIFEST, PROFILES);

  expect(eras.map((era) => era.id)).toEqual(['1990s', '2000s', '2010s', '2020s']);
  // Starting seasons come from the packaged manifest entries, not a pinned
  // modern season: the modern snapshot now starts in 2026-27.
  expect(eras.map((era) => era.startingSeasonLabel)).toEqual(
    HOOP_LEGACY_ERA_IDS.map((eraId) => {
      const entry = startingRosterEntryFor(MANIFEST, eraId);
      if (entry === null) throw new Error(`missing starting roster ${eraId}`);
      return entry.seasonKey;
    }),
  );
  expect(eras[0]?.seasonLabels).toHaveLength(10);
  expect(eras[3]?.seasonLabels).toEqual([...(PROFILES[3]?.seasons ?? [])].sort());
  expect(eras.every((era) => era.available !== false)).toBe(true);
  expect(eras.every((era) => era.teams.length >= 4)).toBe(true);
  expect(eras[0]?.teams).toHaveLength(5);
  expect(eras[0]?.teams.at(-1)).toMatchObject({
    abbreviation: 'SUP',
    neutral: true,
    label: '1999-00 Supplemental',
  });
  expect(eras[0]?.teams[0]?.label).toBe('Los Angeles Lakers');
  expect(eras[0]?.teams[0]?.logoCandidates?.length).toBeGreaterThan(0);
  expect(eras[2]?.teams.map((team) => team.label)).toContain('Toronto Raptors');
  expect(eras[3]?.teams.map((team) => team.label)).toContain('Oklahoma City Thunder');
});

test('explains the neutral supplemental roster in the 1990s snapshot', () => {
  const eras = hoopLegacyEraOptionsOf(MANIFEST, PROFILES);
  const nineties = eras[0];

  expect(nineties?.supplementalNote).toContain('30th club');
  expect(nineties?.supplementalNote).toContain('neutral supplemental roster');
  expect(nineties?.description).toContain('1999-00');
});

test('pairs each era with a representative real player from its starting season', () => {
  const eras = hoopLegacyEraOptionsOf(MANIFEST, PROFILES);

  expect(eras[0]?.player?.displayName).toBe("Shaquille O'Neal");
  expect(eras[0]?.player?.seasonLabel).toBe('1999-00');
  expect(eras[1]?.player?.displayName).toBe('LeBron James');
  expect(eras[1]?.player?.seasonLabel).toBe('2009-10');
  expect(eras[2]?.player?.displayName).toBe('Kawhi Leonard');
  expect(eras[2]?.player?.seasonLabel).toBe('2018-19');
  expect(eras[3]?.player?.displayName).toBe('Nikola Jokić');
  expect(eras[3]?.player?.seasonLabel).toBe(eras[3]?.startingSeasonLabel);
});

test('labels the modern era without inventing alternate product names', () => {
  expect(hoopLegacyEraLabel('1990s')).toBe('1990s');
  expect(hoopLegacyEraLabel('2020s')).toBe('Modern');
  expect(hoopLegacyEraLabel('2030s')).toBe('2030s');
});

test('keeps a stable portrait selection and falls back to initials when unpublished', () => {
  const fallback = hoopLegacyPortraitViewOf(null, 'p-hl-test', 'Malachi Rivers');
  expect(fallback.src).toBeNull();
  expect(fallback.initials).toBe('MR');
  expect(fallback.alt).toBe('Portrait of Malachi Rivers');

  const library = {
    schemaVersion: 1 as const,
    namespace: 'hoop-rush-portraits',
    libraryVersion: 'v1',
    assetBase: 'portraits/',
    count: 1,
    totalBytes: 1,
    portraits: [
      {
        id: 'portrait_000001' as const,
        portrait: 'portraits/0000/portrait_000001.webp',
        mask: 'masks/0000/portrait_000001_jersey.webp',
        width: 192,
        height: 192,
        bytes: 1,
        maskBytes: 1,
        appearance: {},
      },
    ],
  };
  const first = hoopLegacyPortraitViewOf(library, 'p-hl-test', 'Malachi Rivers');
  const second = hoopLegacyPortraitViewOf(library, 'p-hl-test', 'Malachi Rivers');
  expect(first.src).toContain('portraits/0000/portrait_000001.webp');
  expect(second.src).toBe(first.src);
});
