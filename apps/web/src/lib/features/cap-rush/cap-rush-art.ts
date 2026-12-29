import {
  playerVersionId,
  type CapRushSourcePlayer,
  type HavocSourcePlayer,
  type HavocTeamInput,
  type CapRushRosterMetadata,
  type HoopRushManifest,
  type PlayersIndexEntry,
} from '@hoop-rush/data-contracts';
import { loadCapRushRosterMetadata } from '#lib/data-assets.js';
import { capRushOpponentMetadataOf } from './cap-rush-opponent-metadata.js';
import { getManifest } from '#lib/data.js';
import { playerFaces, type PlayerFaceIndex } from '#lib/assets/player-face-lookup.js';
import { franchiseIdentityOf, type FranchiseIdentity } from '#lib/branding.js';

export interface CapRushArt {
  readonly manifest: HoopRushManifest;
  opponentMetadataFor(source: HavocSourcePlayer): CapRushRosterMetadata['players'][number] | null;
  opponentSeasonFor(team: HavocTeamInput): string | null;
  faceFor(player: CapRushSourcePlayer): PlayersIndexEntry | null;
  faceForPlayerId(playerId: string): PlayersIndexEntry | null;
  teamFor(franchiseId: string): FranchiseIdentity | null;
}

export async function loadCapRushArt(): Promise<CapRushArt> {
  const manifest = await getManifest();
  const [faceIndex, rosterMetadata] = await Promise.all([
    playerFaces.load().catch((): PlayerFaceIndex | null => null),
    loadCapRushRosterMetadata().catch(() => null),
  ]);
  const teams = new Map<string, FranchiseIdentity>();
  return {
    manifest,
    opponentMetadataFor(source) {
      return rosterMetadata === null ? null : capRushOpponentMetadataOf(source, rosterMetadata);
    },
    opponentSeasonFor(team) {
      const seasons = new Set(
        team.starters.flatMap((starter) => {
          const matched =
            rosterMetadata === null
              ? null
              : capRushOpponentMetadataOf(starter.source, rosterMetadata);
          const season = starter.source.seasonKey ?? matched?.seasonKey;
          return season === undefined ? [] : [season];
        }),
      );
      return seasons.size === 1 ? ([...seasons][0] ?? null) : null;
    },
    faceFor(player) {
      // Exact season tuple only: a person-level fallback would show the wrong era portrait.
      if (faceIndex === null) return null;
      return (
        faceIndex.byVersion.get(
          playerVersionId(player.playerId, player.franchiseId, player.eraId, player.seasonKey),
        ) ?? null
      );
    },
    faceForPlayerId(playerId) {
      return faceIndex?.byPlayerId.get(playerId) ?? null;
    },
    teamFor(franchiseId) {
      const cached = teams.get(franchiseId);
      if (cached !== undefined) return cached;
      const identity = franchiseIdentityOf(manifest, franchiseId);
      if (identity !== null) teams.set(franchiseId, identity);
      return identity;
    },
  };
}
