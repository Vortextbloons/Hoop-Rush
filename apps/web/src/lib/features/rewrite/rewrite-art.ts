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
 * Transparent dark-surface crest candidates for a franchise in a season.
 * Respects era-authentic historical logos first (e.g. Seattle SuperSonics,
 * New Orleans Hornets, New Jersey Nets). When a lineage segment uses the
 * modern NBA CDN vector (`global/L/logo.svg`), prefers its official dark-mode
 * twin (`global/D/logo.svg`) so black wordmarks (Spurs, Bulls, Nets) stay crisp.
 */
export function rewriteTeamLogoCandidates(
  manifest: HoopRushManifest,
  franchiseId: string,
  seasonKey: string,
): string[] {
  const darkSvgs: string[] = [];
  const transparent: string[] = [];
  const legacy: string[] = [];
  const pushUnique = (list: string[], url: string): void => {
    if (url && !list.includes(url)) list.push(url);
  };
  let hasHistoricalMark = false;
  for (const segment of manifest.franchiseLineage) {
    if (segment.modernFranchiseId !== franchiseId) continue;
    const from = segment.validFromSeasonKey;
    const through = segment.validThroughSeasonKey ?? '9999-99';
    if (seasonKey < from || seasonKey > through) continue;
    for (const candidate of segment.logoCandidates ?? []) {
      const url = candidate.url;
      if (!url) continue;
      if (url.includes('cdn.nba.com/logos/nba/') && url.includes('/global/L/logo.svg')) {
        pushUnique(darkSvgs, url.replace('/global/L/logo.svg', '/global/D/logo.svg'));
        pushUnique(transparent, url);
      } else if (url.toLowerCase().endsWith('.gif')) {
        hasHistoricalMark = true;
        pushUnique(legacy, url);
      } else {
        hasHistoricalMark = true;
        pushUnique(transparent, url);
      }
    }
  }
  // Only fall back to the modern franchise dark SVG when no historical logo exists
  // for this season (avoids showing OKC Thunder for the 2003-04 Seattle SuperSonics).
  if (!hasHistoricalMark) {
    const externalId = rewriteTeamExternalId(manifest, franchiseId);
    if (externalId !== null) {
      const darkUrl = `https://cdn.nba.com/logos/nba/${externalId}/global/D/logo.svg`;
      if (!darkSvgs.includes(darkUrl)) darkSvgs.unshift(darkUrl);
    }
    return [...darkSvgs, ...transparent, ...legacy];
  }
  return [...transparent, ...legacy, ...darkSvgs];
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
