import type { HoopRushManifest } from '@hoop-rush/data-contracts';

export function franchiseTeamExternalId(
  manifest: HoopRushManifest,
  franchiseId: string,
): string | null {
  return (
    manifest.modernFranchiseSlots.find((slot) => slot.franchiseId === franchiseId)
      ?.teamExternalId ?? null
  );
}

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

export function isLegacyRasterLogoUrl(url: string): boolean {
  return url.toLowerCase().endsWith('.gif');
}
