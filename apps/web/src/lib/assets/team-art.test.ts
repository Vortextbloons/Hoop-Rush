import { describe, expect, test } from 'bun:test';
import type { HoopRushManifest } from '@hoop-rush/data-contracts';
import { franchiseTeamExternalId, isLegacyRasterLogoUrl, teamLogoCandidates } from './team-art';

function manifest(overrides: Record<string, unknown> = {}): HoopRushManifest {
  return {
    modernFranchiseSlots: [
      { franchiseId: 'okc', teamExternalId: '1610612760', displayName: 'Thunder' },
      { franchiseId: 'sas', teamExternalId: '1610612759', displayName: 'Spurs' },
    ],
    franchiseLineage: [
      {
        modernFranchiseId: 'okc',
        validFromSeasonKey: '1967-68',
        validThroughSeasonKey: '2007-08',
        logoCandidates: [{ url: 'https://cdn.nba.com/logos/nba/1610612760/historical.gif' }],
      },
      {
        modernFranchiseId: 'sas',
        validFromSeasonKey: '1976-77',
        validThroughSeasonKey: null,
        logoCandidates: [{ url: 'https://cdn.nba.com/logos/nba/1610612759/global/L/logo.svg' }],
      },
    ],
    ...overrides,
  } as unknown as HoopRushManifest;
}

describe('team-art', () => {
  test('historical lineage marks come first within their season window', () => {
    const urls = teamLogoCandidates(manifest(), 'okc', '1995-96');
    expect(urls[0]).toBe('https://cdn.nba.com/logos/nba/1610612760/historical.gif');
    expect(urls).toContain('https://cdn.nba.com/logos/nba/1610612760/global/D/logo.svg');
    // Out of window: the historical mark drops out, modern dark SVG remains.
    expect(teamLogoCandidates(manifest(), 'okc', '2020-21')).not.toContain(
      'https://cdn.nba.com/logos/nba/1610612760/historical.gif',
    );
  });

  test('modern light SVGs gain a dark-surface twin ahead of the light one', () => {
    expect(teamLogoCandidates(manifest(), 'sas', '2020-21')).toEqual([
      'https://cdn.nba.com/logos/nba/1610612759/global/D/logo.svg',
      'https://cdn.nba.com/logos/nba/1610612759/global/L/logo.svg',
    ]);
  });

  test('franchise external id lookup and legacy raster detection', () => {
    expect(franchiseTeamExternalId(manifest(), 'sas')).toBe('1610612759');
    expect(franchiseTeamExternalId(manifest(), 'unknown')).toBeNull();
    expect(isLegacyRasterLogoUrl('https://example.com/crest.GIF')).toBe(true);
    expect(isLegacyRasterLogoUrl('https://example.com/crest.svg')).toBe(false);
  });
});
