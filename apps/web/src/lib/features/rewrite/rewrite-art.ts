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

/** The exact historical crest for a franchise in a season, newest first. */
export function rewriteTeamLogoCandidates(
  manifest: HoopRushManifest,
  franchiseId: string,
  seasonKey: string,
): string[] {
  const urls: string[] = [];
  for (const segment of manifest.franchiseLineage) {
    if (segment.modernFranchiseId !== franchiseId) continue;
    const from = segment.validFromSeasonKey;
    const through = segment.validThroughSeasonKey ?? '9999-99';
    if (seasonKey < from || seasonKey > through) continue;
    for (const candidate of segment.logoCandidates ?? []) {
      if (!urls.includes(candidate.url)) urls.push(candidate.url);
    }
  }
  return urls;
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
