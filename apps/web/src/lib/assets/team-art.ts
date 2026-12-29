import type { HoopRushManifest } from '@hoop-rush/data-contracts';

/** Modern NBA CDN id for a franchise, used to build official logo URLs. */
export function franchiseTeamExternalId(
  manifest: HoopRushManifest,
  franchiseId: string,
): string | null {
  return (
    manifest.modernFranchiseSlots.find((slot) => slot.franchiseId === franchiseId)
      ?.teamExternalId ?? null
  );
}

/**
 * Era-accurate crest candidates for a franchise in a season.
 * 1. Historical lineage marks (SuperSonics, NJ Nets, NO Hornets, Vancouver Grizzlies,
 *    Washington Bullets, etc.) ALWAYS come first so relocated/renamed teams display
 *    their actual era logo instead of the modern franchise mark.
 * 2. When no historical mark exists (or as fallback), prefers NBA CDN's official
 *    dark-surface vector (`global/D/logo.svg`) so black wordmarks (Spurs, Bulls, Nets)
 *    stay razor-sharp on dark UI, then `global/L/logo.svg`.
 */
export function teamLogoCandidates(
  manifest: HoopRushManifest,
  franchiseId: string,
  seasonKey: string,
): string[] {
  const historical: string[] = [];
  const modernDark: string[] = [];
  const modernLight: string[] = [];
  const pushUnique = (list: string[], url: string): void => {
    if (url && !list.includes(url)) list.push(url);
  };
  for (const segment of manifest.franchiseLineage) {
    if (segment.modernFranchiseId !== franchiseId) continue;
    const from = segment.validFromSeasonKey;
    const through = segment.validThroughSeasonKey ?? '9999-99';
    if (seasonKey < from || seasonKey > through) continue;
    for (const candidate of segment.logoCandidates ?? []) {
      const url = candidate.url;
      if (!url) continue;
      if (url.includes('cdn.nba.com/logos/nba/') && url.includes('/global/L/logo.svg')) {
        pushUnique(modernDark, url.replace('/global/L/logo.svg', '/global/D/logo.svg'));
        pushUnique(modernLight, url);
      } else {
        pushUnique(historical, url);
      }
    }
  }
  const externalId = franchiseTeamExternalId(manifest, franchiseId);
  if (externalId !== null) {
    pushUnique(modernDark, `https://cdn.nba.com/logos/nba/${externalId}/global/D/logo.svg`);
  }
  return [...historical, ...modernDark, ...modernLight];
}

/** Historical crests are often legacy raster GIFs rather than crisp SVGs. */
export function isLegacyRasterLogoUrl(url: string): boolean {
  return url.toLowerCase().endsWith('.gif');
}
