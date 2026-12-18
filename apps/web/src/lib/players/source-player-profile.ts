import type { CapRushSourcePlayer } from '@hoop-rush/data-contracts';
import {
  defaultSlotForPositions,
  type PlayerProfileInput,
  type PlayerProfileStatGroup,
  type PlayerProfileStats,
  type ProfileSample,
} from '#lib/players/player-profile.js';

export interface SourcePlayerProfileOptions {
  /** Slot whose cohort the percentiles come from; defaults to the player's size. */
  readonly slot?: string | null;
  /** Season or single-game production for the Stats tab. */
  readonly stats?: PlayerProfileStats | null;
  readonly postseason?: readonly PlayerProfileStatGroup[] | null;
}

/** Mode-agnostic profile input for a player taken from the packaged catalog. */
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

/** Percentile samples for any catalog pool, so every mode ranks against its owner. */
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
