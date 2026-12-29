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

/**
 * The one-step profile every catalog-backed surface builds: resolve the
 * comparison slot, look up its cohort percentiles, and build the view.
 * Modes pass the franchise label their surface already resolved (the team
 * abbreviation, or the era-aware team label) and their pool references.
 */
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
