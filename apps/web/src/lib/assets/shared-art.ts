import type {
  HoopRushManifest,
  PeakPlayerSeason,
  PlayersIndexEntry,
} from '@hoop-rush/data-contracts';
import { getManifest } from '#lib/data.js';
import { cachedAssets } from './cached-assets.js';
import {
  playerFaces,
  resolvePlayerFace,
  type PlayerFaceIndex,
  type PlayerFaceLookupQuery,
} from './player-face-lookup.js';

/**
 * How long an eager headshot may stall before the next candidate is tried.
 * Shared by every face surface so a hung CDN image falls back at the same pace
 * everywhere (NBA CDN first, then basketball-reference / photo URL).
 */
export const HEADSHOT_STALL_TIMEOUT_MS = 12000;

export interface SharedArt {
  readonly manifest: HoopRushManifest;
  /** Shared face lookup index, or null when the players index could not load. */
  readonly faceIndex: PlayerFaceIndex | null;
}

const defaultArt = cachedAssets(async (): Promise<SharedArt> => {
  const [manifest, faceIndex] = await Promise.all([
    getManifest(),
    playerFaces.load().catch(() => null),
  ]);
  return { manifest, faceIndex };
});

/**
 * The smallest team shape a crest/badge needs. Any league team (modern or
 * historical) satisfies it structurally, so callers pass the team itself
 * instead of mapping id/abbreviation/colors per call site.
 */
export interface TeamIdentity {
  readonly teamId: string;
  readonly abbreviation: string;
  readonly colors: {
    readonly primary: string;
    readonly secondary: string;
  };
}

/** Abbreviation badge fields derived from a team identity. */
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

/** Loads the shared manifest + face index once for every portrait/logo. */
export function loadSharedArt(): Promise<SharedArt> {
  return defaultArt.load();
}

export type HeadshotPlayer = Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'>;

/**
 * Builds the headshot subject for a face: the caller's own external id and
 * alt ids win, the resolved catalog entry fills whatever is missing so the
 * secondary (basketball-reference) and photo candidates still resolve.
 */
export function headshotPlayerFor(
  player: {
    readonly playerId: string;
    readonly playerExternalId?: string | null;
    readonly altIds?: PeakPlayerSeason['altIds'] | null;
  },
  entry: PlayersIndexEntry | null,
): HeadshotPlayer {
  return {
    playerId: player.playerId,
    playerExternalId: player.playerExternalId ?? entry?.playerExternalId ?? '',
    altIds: player.altIds ?? entry?.altIds ?? { nbaHeadshotAvailable: true, photoUrl: null },
  } as HeadshotPlayer;
}

/** Resolves the catalog entry a face should borrow alt ids from, when art is loaded. */
export function faceEntryFor(
  art: SharedArt,
  query: PlayerFaceLookupQuery & {
    readonly playerExternalId?: string | null;
    readonly altIds?: PeakPlayerSeason['altIds'] | null;
  },
): PlayersIndexEntry | null {
  if (art.faceIndex === null) return null;
  return resolvePlayerFace(art.faceIndex, query, { fallbackToDisplayName: true });
}

/** Legacy basketball-reference portraits need masking/softening vs CDN cutouts. */
export function isLegacyHeadshotUrl(url: string): boolean {
  return url.includes('basketball-reference');
}
