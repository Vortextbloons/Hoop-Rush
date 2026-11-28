import {
  franchiseAbbreviation,
  type CapRushSourcePlayer,
  type FullCourtDraftState,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import {
  fullCourtScoutPlayer,
  type FullCourtCatalogIndex,
  type FullCourtGameResult,
  type FullCourtPlayerSeasonRow,
} from '@hoop-rush/engine';
import { teamLabelFor } from '#lib/branding.js';
import { trueShootingRate } from '#lib/format.js';
import {
  buildPlayerProfile,
  defaultSlotForPositions,
  type PlayerProfileStats,
} from '#lib/players/player-profile.js';
import { sourcePlayerProfileInput } from '#lib/players/source-player-profile.js';
import { fullCourtProfileReferences } from './full-court-draft-presentation.ts';

type FullCourtGameLine = FullCourtGameResult['home']['players'][number];

export function fullCourtScoutingOwned(draft: Pick<FullCourtDraftState, 'reports'>): boolean {
  return (draft.reports ?? []).some((report) => report.kind === 'player-scouting');
}

/**
 * Resolves any league player from the loaded catalog, preferring the exact
 * version on the roster and falling back to the player's first catalog version.
 */
export function fullCourtPlayerById(
  index: FullCourtCatalogIndex,
  playerId: string,
  playerVersionId?: string | null,
): CapRushSourcePlayer | null {
  if (playerVersionId !== undefined && playerVersionId !== null) {
    const version = index.byVersionId.get(playerVersionId);
    if (version !== undefined && version.playerId === playerId) return version;
  }
  return index.byPlayerId.get(playerId)?.[0] ?? null;
}

function ratio(made: number, attempted: number): number | null {
  return attempted <= 0 ? null : made / attempted;
}

/** Season production for the Stats tab, read from the same rows as the table. */
export function fullCourtSeasonProfileStats(row: FullCourtPlayerSeasonRow): PlayerProfileStats {
  return {
    gamesPlayed: row.games,
    minutes: row.mpg,
    points: row.ppg,
    rebounds: row.rpg,
    assists: row.apg,
    steals: row.spg,
    blocks: row.bpg,
    turnovers: row.topg,
    fgPct: row.fgPct,
    threePct: row.tpPct,
    ftPct: row.ftPct,
    tsPct: row.tsPct,
    efgPct: ratio(row.fgm + 0.5 * row.tpm, row.fga),
    usageRate: null,
    per: null,
    boxPlusMinus: null,
  };
}

/** Single-game production for a profile opened from the gamecast box. */
export function fullCourtGameProfileStats(line: FullCourtGameLine): PlayerProfileStats {
  return {
    gamesPlayed: 1,
    minutes: line.minutes,
    points: line.points,
    rebounds: line.rebounds.total,
    assists: line.assists,
    steals: line.steals,
    blocks: line.blocks,
    turnovers: line.turnovers,
    fgPct: ratio(line.fieldGoals.made, line.fieldGoals.attempted),
    threePct: ratio(line.threes.made, line.threes.attempted),
    ftPct: ratio(line.freeThrows.made, line.freeThrows.attempted),
    tsPct: trueShootingRate(line.points, line.fieldGoals.attempted, line.freeThrows.attempted),
    efgPct: ratio(line.fieldGoals.made + 0.5 * line.threes.made, line.fieldGoals.attempted),
    usageRate: null,
    per: null,
    boxPlusMinus: null,
  };
}

export function fullCourtScoutProfile(
  index: FullCourtCatalogIndex,
  player: CapRushSourcePlayer,
  manifest: HoopRushManifest | null,
  stats: PlayerProfileStats | null = null,
) {
  const slot = defaultSlotForPositions(player.positions, player.physical.heightInches);
  const reference = fullCourtProfileReferences(index).forSlot(slot) ?? null;
  const label =
    manifest === null
      ? franchiseAbbreviation(player.franchiseId)
      : teamLabelFor(manifest, player.franchiseId, player.eraId);
  return {
    profile: buildPlayerProfile(
      sourcePlayerProfileInput(player, label, { slot, stats }),
      reference,
    ),
    report: fullCourtScoutPlayer(player),
  };
}
