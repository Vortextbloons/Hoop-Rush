import {
  playerVersionId,
  type PlayersIndex,
  type PlayersIndexEntry,
} from '@hoop-rush/data-contracts';
import { getPlayersIndex } from '#lib/data.js';
import { cachedAssets } from './cached-assets.js';

export interface PlayerFaceLookupQuery {
  readonly playerId?: string | null;
  readonly playerVersionId?: string | null;
  readonly displayName: string;
  readonly franchiseId?: string | null;
  readonly seasonKey?: string | null;
}

export interface PlayerFaceIndex {
  readonly byVersion: ReadonlyMap<string, PlayersIndexEntry>;
  readonly byPlayerId: ReadonlyMap<string, PlayersIndexEntry>;
  readonly byDisplayName: ReadonlyMap<string, PlayersIndexEntry>;
  readonly entries: readonly PlayersIndexEntry[];
}

export interface ResolvePlayerFaceOptions {
  readonly fallbackToDisplayName?: boolean;
}

export function playerFaceIndex(playersIndex: PlayersIndex): PlayerFaceIndex {
  const byVersion = new Map<string, PlayersIndexEntry>();
  const byPlayerId = new Map<string, PlayersIndexEntry>();
  const byDisplayName = new Map<string, PlayersIndexEntry>();
  for (const entry of playersIndex.players) {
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
  return { byVersion, byPlayerId, byDisplayName, entries: playersIndex.players };
}

export const playerFaces = cachedAssets(async () => playerFaceIndex(await getPlayersIndex()));

export function resolvePlayerFace(
  index: PlayerFaceIndex,
  query: PlayerFaceLookupQuery,
  options: ResolvePlayerFaceOptions = {},
): PlayersIndexEntry | null {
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
