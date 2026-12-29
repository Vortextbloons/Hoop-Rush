import type {
  HoopRushManifest,
  PeakPlayerSeason,
  PlayersIndexEntry,
} from '@hoop-rush/data-contracts';
import { cachedAssets } from '#lib/assets/cached-assets.js';
import { getManifest, getPlayersIndex } from '#lib/data.js';

export interface RewriteArt {
  readonly manifest: HoopRushManifest;
  readonly playersById: ReadonlyMap<string, PlayersIndexEntry>;
}

const defaultArt = cachedAssets(async (): Promise<RewriteArt> => {
  const [manifest, playersIndex] = await Promise.all([
    getManifest(),
    getPlayersIndex().catch(() => null),
  ]);
  const playersById = new Map<string, PlayersIndexEntry>();
  for (const entry of playersIndex?.players ?? []) {
    if (!playersById.has(entry.playerId)) playersById.set(entry.playerId, entry);
  }
  return { manifest, playersById };
});

export function loadRewriteArt(): Promise<RewriteArt> {
  return defaultArt.load();
}

export function rewriteTeamExternalId(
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
 *    stay razor-sharp on obsidian UI, then `global/L/logo.svg`.
 */
export function rewriteTeamLogoCandidates(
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
  const externalId = rewriteTeamExternalId(manifest, franchiseId);
  if (externalId !== null) {
    pushUnique(modernDark, `https://cdn.nba.com/logos/nba/${externalId}/global/D/logo.svg`);
  }
  return [...historical, ...modernDark, ...modernLight];
}

export function rewriteHeadshotPlayer(
  art: RewriteArt,
  player: { readonly playerId: string; readonly playerExternalId: string },
): Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'> {
  const entry = art.playersById.get(player.playerId);
  return {
    playerId: player.playerId,
    playerExternalId: player.playerExternalId,
    altIds: entry?.altIds ?? { nbaHeadshotAvailable: true, photoUrl: null },
  } as Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'>;
}
