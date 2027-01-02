import { describe, expect, test } from 'bun:test';
import {
  eraIdSchema,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  type FaceIndex,
  type FaceIndexEntry,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import { EDITION_IMAGE_CACHE_NAME } from '../edition.ts';
import { cachedImageObjectUrl, IMAGE_CACHE_NAME, isCacheableImageUrl } from '../assets/image-cache.ts';
import { resolveManifestRelativeUrl } from '../data/asset-paths.ts';
import { colorsForName, faceEntryFor, headshotUrlFor, headshotUrlsFor, initialsFor } from './player-face.ts';

type LooseEntryOverrides = {
  playerId?: string;
  franchiseId?: string;
  eraId?: string;
  seasonKey?: string;
  displayName?: string;
  playerExternalId?: string;
  altIds?: FaceIndexEntry['altIds'];
};

function entry(overrides: LooseEntryOverrides = {}): FaceIndexEntry {
  return {
    playerId: playerIdSchema.parse(overrides.playerId ?? 'p-1'),
    franchiseId: franchiseIdSchema.parse(overrides.franchiseId ?? 'lakers'),
    eraId: eraIdSchema.parse(overrides.eraId ?? '2020s'),
    seasonKey: seasonKeySchema.parse(overrides.seasonKey ?? '2023-24'),
    displayName: overrides.displayName ?? 'LeBron James',
    playerExternalId: overrides.playerExternalId ?? '2544',
    altIds: 'altIds' in overrides ? overrides.altIds : { bbref: 'jamesle01', nbaHeadshotAvailable: true },
  };
}

const faceIndex: FaceIndex = {
  schemaVersion: 1,
  dataVersion: 'test-v1',
  players: [
    entry(),
    entry({
      playerId: 'p-2',
      franchiseId: 'warriors',
      displayName: 'Stephen Curry',
      playerExternalId: '201939',
      altIds: { bbref: 'curryst01', nbaHeadshotAvailable: true },
    }),
    entry({
      playerId: 'p-3',
      franchiseId: 'blazers',
      eraId: '1970s',
      seasonKey: '1970-71',
      displayName: 'Rick Adelman',
      playerExternalId: '76015',
      altIds: { bbref: 'adelmri01', nbaHeadshotAvailable: false },
    }),
  ],
};

function manifestWith(assets: Partial<HoopRushManifest['assets']>): HoopRushManifest {
  return {
    assets: {
      headshotUrlTemplate: 'https://cdn.nba.com/headshots/nba/latest/1040x760/{playerExternalId}.png',
      headshotUrlTemplateSecondary: 'https://www.basketball-reference.com/req/20200617/images/headshots/{altIds.bbref}.jpg',
      logoUrlTemplate: null,
      logoUrlTemplateSecondary: null,
      source: 'test',
      cacheVersion: 'v1',
      ...assets,
    },
  } as unknown as HoopRushManifest;
}

const manifest = manifestWith({});

describe('initialsFor', () => {
  test('takes first and last name initials', () => {
    expect(initialsFor('LeBron James')).toBe('LJ');
    expect(initialsFor('Stephen Curry')).toBe('SC');
  });

  test('handles single names, suffixes, and scenario season suffixes', () => {
    expect(initialsFor('Wilt')).toBe('W');
    expect(initialsFor('Magic Johnson Jr.')).toBe('MJ');
    expect(initialsFor("LeBron James '04")).toBe('LJ');
  });

  test('falls back to ? for empty names', () => {
    expect(initialsFor('')).toBe('?');
    expect(initialsFor(null)).toBe('?');
    expect(initialsFor(undefined)).toBe('?');
  });
});

describe('faceEntryFor', () => {
  test('resolves by playerId', () => {
    expect(String(faceEntryFor(faceIndex, { playerId: 'p-2' })?.playerId)).toBe('p-2');
    expect(faceEntryFor(faceIndex, { playerId: 'p-2' })?.displayName).toBe('Stephen Curry');
  });

  test('resolves by playerVersionId', () => {
    const target = faceIndex.players[2];
    if (target === undefined) throw new Error('fixture missing');
    const version = playerVersionId(target.playerId, target.franchiseId, target.eraId, target.seasonKey);
    expect(String(faceEntryFor(faceIndex, { playerVersionId: version })?.playerId)).toBe('p-3');
  });

  test('resolves by displayName, case-insensitively', () => {
    expect(String(faceEntryFor(faceIndex, { displayName: 'Stephen Curry' })?.playerId)).toBe('p-2');
    expect(String(faceEntryFor(faceIndex, { displayName: 'stephen curry' })?.playerId)).toBe('p-2');
    expect(String(faceEntryFor(faceIndex, { displayName: "Stephen Curry '24" })?.playerId)).toBe('p-2');
  });

  test('returns null for unknown players and missing indexes', () => {
    expect(faceEntryFor(faceIndex, { playerId: 'p-unknown', displayName: 'Nobody Here' })).toBeNull();
    expect(faceEntryFor(null, { playerId: 'p-1' })).toBeNull();
    expect(faceEntryFor(undefined, { playerId: 'p-1' })).toBeNull();
  });
});

describe('headshot URLs', () => {
  test('substitutes the primary template', () => {
    expect(headshotUrlFor(entry(), manifest)).toBe('https://cdn.nba.com/headshots/nba/latest/1040x760/2544.png');
  });

  test('skips the unavailable NBA headshot and uses the bbref secondary', () => {
    const adelman = entry({ altIds: { bbref: 'adelmri01', nbaHeadshotAvailable: false } });
    expect(headshotUrlFor(adelman, manifest)).toBe('https://www.basketball-reference.com/req/20200617/images/headshots/adelmri01.jpg');
  });

  test('lists primary, secondary, and photo candidates without duplicates', () => {
    const withPhoto = entry({ altIds: { bbref: 'jamesle01', photoUrl: 'https://example.com/lebron.jpg' } });
    expect(headshotUrlsFor(withPhoto, manifest)).toEqual([
      'https://cdn.nba.com/headshots/nba/latest/1040x760/2544.png',
      'https://www.basketball-reference.com/req/20200617/images/headshots/jamesle01.jpg',
      'https://example.com/lebron.jpg',
    ]);
  });

  test('returns null when templates or ids are unavailable', () => {
    expect(headshotUrlFor(entry(), manifestWith({ headshotUrlTemplate: null, headshotUrlTemplateSecondary: null }))).toBeNull();
    expect(headshotUrlFor(entry({ playerExternalId: '', altIds: undefined }), manifest)).toBeNull();
    expect(headshotUrlFor(null, manifest)).toBeNull();
    expect(headshotUrlFor(entry(), null)).toBeNull();
    expect(headshotUrlsFor(entry(), manifestWith({ headshotUrlTemplate: 'not a url {playerExternalId}' }))).toEqual([
      'https://www.basketball-reference.com/req/20200617/images/headshots/jamesle01.jpg',
    ]);
  });
});

describe('colorsForName', () => {
  test('is deterministic with a hue in range', () => {
    const first = colorsForName('LeBron James');
    expect(colorsForName('LeBron James')).toEqual(first);
    expect(first.hue).toBeGreaterThanOrEqual(0);
    expect(first.hue).toBeLessThan(360);
    expect(first.background).toContain('hsl(');
    expect(first.foreground).toContain('hsl(');
  });
});

describe('image cache namespace', () => {
  test('uses the edition cache name, never the legacy one', () => {
    expect(IMAGE_CACHE_NAME).toBe(EDITION_IMAGE_CACHE_NAME);
    expect(IMAGE_CACHE_NAME).toBe('hr-universe-images-v1');
    expect(IMAGE_CACHE_NAME).not.toBe('hr-images-v1');
  });
});

describe('isCacheableImageUrl', () => {
  const origin = 'https://hoop.example.com';

  test('allows same-origin absolute and relative URLs', () => {
    expect(isCacheableImageUrl('https://hoop.example.com/images/lebron.png', origin)).toBe(true);
    expect(isCacheableImageUrl('/images/lebron.png', origin)).toBe(true);
    expect(isCacheableImageUrl('images/lebron.png', origin)).toBe(true);
  });

  test('rejects cross-origin URLs such as CDN headshots', () => {
    expect(isCacheableImageUrl('https://cdn.nba.com/headshots/nba/latest/1040x760/2544.png', origin)).toBe(false);
    expect(isCacheableImageUrl('http://hoop.example.com/images/lebron.png', origin)).toBe(false);
    expect(isCacheableImageUrl('https://hoop.example.com:8443/images/lebron.png', origin)).toBe(false);
    expect(isCacheableImageUrl('//cdn.nba.com/headshots/2544.png', origin)).toBe(false);
  });

  test('rejects invalid URLs and unknown origins without a browser', () => {
    expect(isCacheableImageUrl('', origin)).toBe(false);
    expect(isCacheableImageUrl('http://', origin)).toBe(false);
    expect(isCacheableImageUrl('https://hoop.example.com/images/lebron.png', '')).toBe(false);
    expect(isCacheableImageUrl('/images/lebron.png', 'not a url')).toBe(false);
  });

  test('cachedImageObjectUrl skips fetch for cross-origin URLs', async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('must not fetch cross-origin images');
    }) as unknown as typeof fetch;
    try {
      const url = 'https://cdn.nba.com/headshots/nba/latest/1040x760/2544.png';
      await expect(cachedImageObjectUrl(url, origin)).resolves.toBeNull();
      await expect(cachedImageObjectUrl(url)).resolves.toBeNull();
      expect(fetchCalls).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('resolveManifestRelativeUrl', () => {
  test('resolves entries against the manifest directory under a base path', () => {
    expect(resolveManifestRelativeUrl('/hoop-rush/data/manifest.json', 'era-sim/1960s.json')).toBe('/hoop-rush/data/era-sim/1960s.json');
    expect(resolveManifestRelativeUrl('/data/manifest.json', 'draft-catalog.json')).toBe('/data/draft-catalog.json');
  });

  test('resolves against absolute manifest URLs and passes absolute entries through', () => {
    expect(resolveManifestRelativeUrl('https://example.com/sub/data/manifest.json', 'face-index.json')).toBe(
      'https://example.com/sub/data/face-index.json',
    );
    expect(resolveManifestRelativeUrl('/data/manifest.json', 'https://cdn.example.com/x.json')).toBe('https://cdn.example.com/x.json');
  });
});
