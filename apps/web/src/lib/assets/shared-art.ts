import type {
  FaceIndexEntry,
  HoopRushManifest,
  PeakPlayerSeason,
} from '@hoop-rush/data-contracts';
import { getManifest } from '#lib/data.js';
import { cachedAssets } from './cached-assets.js';
import {
  playerFaces,
  resolvePlayerFace,
  type PlayerFaceIndex,
  type PlayerFaceLookupQuery,
} from './player-face-lookup.js';

export const HEADSHOT_STALL_TIMEOUT_MS = 2500;

export interface SharedArt {
  readonly manifest: HoopRushManifest;
  readonly faceIndex: PlayerFaceIndex | null;
}

const defaultArt = cachedAssets(async (): Promise<SharedArt> => {
  const [manifest, faceIndex] = await Promise.all([
    getManifest(),
    playerFaces.load().catch(() => null),
  ]);
  return { manifest, faceIndex };
});

export interface TeamIdentity {
  readonly teamId: string;
  readonly abbreviation: string;
  readonly colors: {
    readonly primary: string;
    readonly secondary: string;
  };
}

export interface TeamBadgeFallback {
  readonly abbreviation: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
}

export function teamBadgeFallback(
  team: Pick<TeamIdentity, 'abbreviation' | 'colors'>,
): TeamBadgeFallback {
  return {
    abbreviation: team.abbreviation,
    primaryColor: team.colors.primary,
    secondaryColor: team.colors.secondary,
  };
}

export function loadSharedArt(): Promise<SharedArt> {
  return defaultArt.load();
}

export type HeadshotPlayer = Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'>;

export function headshotPlayerFor(
  player: {
    readonly playerId: string;
    readonly playerExternalId?: string | null;
    readonly altIds?: PeakPlayerSeason['altIds'] | null;
  },
  entry: Pick<FaceIndexEntry, 'playerExternalId' | 'altIds'> | null,
): HeadshotPlayer {
  return {
    playerId: player.playerId,
    playerExternalId: player.playerExternalId ?? entry?.playerExternalId ?? '',
    altIds: player.altIds ?? entry?.altIds ?? { nbaHeadshotAvailable: true, photoUrl: null },
  } as HeadshotPlayer;
}

export function faceEntryFor(
  art: SharedArt,
  query: PlayerFaceLookupQuery & {
    readonly playerExternalId?: string | null;
    readonly altIds?: PeakPlayerSeason['altIds'] | null;
  },
): FaceIndexEntry | null {
  if (art.faceIndex === null) return null;
  return resolvePlayerFace(art.faceIndex, query, { fallbackToDisplayName: true });
}

export function isLegacyHeadshotUrl(url: string): boolean {
  return url.includes('basketball-reference');
}
