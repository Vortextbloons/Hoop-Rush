import { playerVersionId, type FaceIndexEntry } from '@hoop-rush/data-contracts';
import { getFaceIndex, getPlayersIndex } from '#lib/data.js';
import { cachedAssets } from './cached-assets.js';

export interface PlayerFaceLookupQuery {
  readonly playerId?: string | null;
  readonly playerVersionId?: string | null;
  readonly displayName: string;
  readonly franchiseId?: string | null;
  readonly seasonKey?: string | null;
}

export interface PlayerFaceIndex {
  readonly byVersion: ReadonlyMap<string, FaceIndexEntry>;
  readonly byPlayerId: ReadonlyMap<string, FaceIndexEntry>;
  readonly byDisplayName: ReadonlyMap<string, FaceIndexEntry>;
  readonly entries: readonly FaceIndexEntry[];
}

export interface ResolvePlayerFaceOptions {
  readonly fallbackToDisplayName?: boolean;
}

export function playerFaceIndex(input: {
  readonly players: readonly FaceIndexEntry[];
}): PlayerFaceIndex {
  const byVersion = new Map<string, FaceIndexEntry>();
  const byPlayerId = new Map<string, FaceIndexEntry>();
  const byDisplayName = new Map<string, FaceIndexEntry>();
  for (const entry of input.players) {
    const version = playerVersionId(
      entry.playerId,
      entry.franchiseId,
      entry.eraId,
      entry.seasonKey,
    );
    if (!byVersion.has(version)) byVersion.set(version, entry);
    if (!byPlayerId.has(entry.playerId)) byPlayerId.set(entry.playerId, entry);
    if (!byDisplayName.has(entry.displayName)) byDisplayName.set(entry.displayName, entry);
  }
  return { byVersion, byPlayerId, byDisplayName, entries: input.players };
}

/**
 * Photo lookup rides the slim face index (Dexie-cached), never the full
 * 5MB players index. Manifests predating faceIndex fall back to slimming
 * the full index in memory so older deployments keep working.
 */
export const playerFaces = cachedAssets(async (): Promise<PlayerFaceIndex> => {
  try {
    return playerFaceIndex(await getFaceIndex());
  } catch {
    const full = await getPlayersIndex();
    return playerFaceIndex({
      players: full.players.map((entry) => ({
        playerId: entry.playerId,
        franchiseId: entry.franchiseId,
        eraId: entry.eraId,
        seasonKey: entry.seasonKey,
        displayName: entry.displayName,
        playerExternalId: entry.playerExternalId,
        ...(entry.altIds ? { altIds: entry.altIds } : {}),
      })),
    });
  }
});

export function resolvePlayerFace(
  index: PlayerFaceIndex,
  query: PlayerFaceLookupQuery,
  options: ResolvePlayerFaceOptions = {},
): FaceIndexEntry | null {
  const version = query.playerVersionId ?? null;
  if (version !== null) {
    const face = index.byVersion.get(version);
    if (face !== undefined) return face;
  }

  const playerId = query.playerId || null;
  if (query.franchiseId || query.seasonKey) {
    const scoped = index.entries.find(
      (entry) =>
        (playerId
          ? entry.playerId === playerId
          : options.fallbackToDisplayName && entry.displayName === query.displayName) &&
        (!query.franchiseId || entry.franchiseId === query.franchiseId) &&
        (!query.seasonKey || entry.seasonKey === query.seasonKey),
    );
    if (scoped !== undefined) return scoped;
  }

  if (playerId !== null) {
    return index.byPlayerId.get(playerId) ?? null;
  }

  if (options.fallbackToDisplayName) {
    return index.byDisplayName.get(query.displayName) ?? null;
  }

  return null;
}
