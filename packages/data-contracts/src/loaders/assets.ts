import type { HoopRushManifest } from '../manifest.ts';
import type { PlayerExternalId, TeamExternalId } from '../ids.ts';
import type { PeakPlayerSeason } from '../player-season.ts';
import { franchiseLogoSlug } from '../franchise.ts';
function applyTemplate(
  template: string | null | undefined,
  token: string,
  value: string,
): string | null {
  return template ? template.replace(token, value) : null;
}
export function resolveHeadshotUrl(
  manifest: HoopRushManifest,
  playerExternalId: PlayerExternalId,
): string | null {
  return applyTemplate(manifest.assets.headshotUrlTemplate, '{playerExternalId}', playerExternalId);
}
export function resolveSecondaryHeadshotUrl(
  manifest: HoopRushManifest,
  player: Pick<PeakPlayerSeason, 'playerExternalId' | 'altIds'>,
): string | null {
  const bbrefId = player.altIds?.bbref ?? null;
  if (!bbrefId) return null;
  return applyTemplate(manifest.assets.headshotUrlTemplateSecondary, '{altIds.bbref}', bbrefId);
}
export function resolveHeadshotUrls(
  manifest: HoopRushManifest,
  player: Pick<PeakPlayerSeason, 'playerExternalId' | 'altIds'>,
): string[] {
  const urls: string[] = [];
  const primary = resolveHeadshotUrl(manifest, player.playerExternalId);
  const nbaAvailable = player.altIds?.nbaHeadshotAvailable ?? true;
  if (primary && nbaAvailable) {
    if (primary.startsWith('https://cdn.nba.com/headshots/nba/latest/1040x760/')) {
      urls.push(primary.replace('/1040x760/', '/260x190/'));
    }
    urls.push(primary);
  }
  const secondary = resolveSecondaryHeadshotUrl(manifest, player);
  if (secondary) urls.push(secondary);
  const photoUrl = player.altIds?.photoUrl ?? null;
  if (photoUrl) urls.push(photoUrl);
  return urls;
}
export function isNbaCdnHeadshotUrl(url: string): boolean {
  return url.includes('cdn.nba.com/headshots/');
}
export function shouldStallTimeoutHeadshot(
  url: string,
  urls: string[],
  attempt: number,
  player: Pick<PeakPlayerSeason, 'altIds'>,
): boolean {
  if (!isNbaCdnHeadshotUrl(url)) return true;
  if (player.altIds?.nbaHeadshotAvailable !== true) return true;
  return urls.slice(attempt + 1).some((candidate) => candidate.includes('basketball-reference'));
}
export function resolveLogoUrl(
  manifest: HoopRushManifest,
  teamExternalId: TeamExternalId,
): string | null {
  return applyTemplate(manifest.assets.logoUrlTemplate, '{teamExternalId}', teamExternalId);
}
export function resolveSecondaryLogoUrl(
  manifest: HoopRushManifest,
  franchiseId: string,
): string | null {
  return applyTemplate(
    manifest.assets.logoUrlTemplateSecondary,
    '{teamAbbreviation}',
    franchiseLogoSlug(franchiseId),
  );
}
export function resolveLogoUrls(
  manifest: HoopRushManifest,
  franchiseId: string,
  teamExternalId: TeamExternalId,
): string[] {
  const urls: string[] = [];
  const primary = resolveLogoUrl(manifest, teamExternalId);
  if (primary) urls.push(primary);
  const secondary = resolveSecondaryLogoUrl(manifest, franchiseId);
  if (secondary) urls.push(secondary);
  return urls;
}
export function resolveLogoUrlsWithHistorical(
  manifest: HoopRushManifest,
  franchiseId: string,
  teamExternalId: TeamExternalId,
  historicalLogoCandidates: readonly string[],
): string[] {
  const urls: string[] = [];
  for (const url of historicalLogoCandidates) {
    if (!urls.includes(url)) urls.push(url);
  }
  for (const url of resolveLogoUrls(manifest, franchiseId, teamExternalId)) {
    if (!urls.includes(url)) urls.push(url);
  }
  return urls;
}
