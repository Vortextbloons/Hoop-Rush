import type { CapRushSourcePlayer } from '@hoop-rush/data-contracts';
import {
  buildPlayerProfile,
  defaultSlotForPositions,
  type PlayerProfileInput,
  type PlayerProfileReferences,
  type PlayerProfileStatGroup,
  type PlayerProfileStats,
  type PlayerProfileView,
  type ProfileSample,
} from '#lib/players/player-profile.js';

export interface SourcePlayerProfileOptions {
  readonly slot?: string | null;
  readonly stats?: PlayerProfileStats | null;
  readonly postseason?: readonly PlayerProfileStatGroup[] | null;
}

export function sourcePlayerProfileInput(
  player: CapRushSourcePlayer,
  franchiseLabel: string,
  options: SourcePlayerProfileOptions = {},
): PlayerProfileInput {
  const slot =
    options.slot ?? defaultSlotForPositions(player.positions, player.physical.heightInches);
  return {
    displayName: player.displayName,
    franchiseLabel,
    seasonKey: player.seasonKey,
    positions: player.positions,
    heightInches: player.physical.heightInches,
    weightLbs: player.physical.weightLbs,
    overall: player.originalOverall,
    offense: null,
    defense: null,
    ratings: player.profile.ratings,
    tendencies: player.profile.tendencies,
    anchors: player.profile.anchors ?? null,
    slot,
    ...(options.stats === undefined ? {} : { stats: options.stats }),
    ...(options.postseason === undefined ? {} : { postseason: options.postseason }),
  };
}

export function buildSourcePlayerProfile(
  player: CapRushSourcePlayer,
  franchiseLabel: string,
  references: PlayerProfileReferences | null,
  options: SourcePlayerProfileOptions = {},
): PlayerProfileView {
  const slot =
    options.slot ?? defaultSlotForPositions(player.positions, player.physical.heightInches);
  return buildPlayerProfile(
    sourcePlayerProfileInput(player, franchiseLabel, { ...options, slot }),
    references?.forSlot(slot) ?? null,
  );
}

export function sourcePlayerProfileSamples(
  players: readonly CapRushSourcePlayer[],
): readonly ProfileSample[] {
  return players.map((player) => ({
    positions: player.positions,
    playerId: player.playerId,
    heightInches: player.physical.heightInches,
    ratings: player.profile.ratings,
    tendencies: player.profile.tendencies,
  }));
}
