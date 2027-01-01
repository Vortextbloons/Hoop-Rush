import { UNIVERSE_MIN_ROSTER_SIZE, LINEUP_STRUCTURE, positionSchema, type Position } from '@hoop-rush/data-contracts';
import { fantasyDraftCanFieldStartingFive } from '@hoop-rush/engine';
import type { UniverseSeasonPlayer } from '../../entry/universe-types.js';

/**
 * Pure selection logic for FantasyDraftSetup. Legality uses the exact
 * playable-position matching the engine builder enforces
 * (`fantasyDraftCanFieldStartingFive`): five distinct starters, one per
 * slot in LINEUP_STRUCTURE order, drawn from each player's playable
 * positions — not just natural (primary) spots. Pool rows are the
 * application's draft-player view (plain-string ids/positions, validated
 * upstream by the worker's branded wire schema); branded ids are only
 * required at the `onstart` boundary, where the component parses them.
 */

export const FANTASY_DRAFT_SLOTS: readonly Position[] = LINEUP_STRUCTURE;
export type FantasyDraftPositionFilter = Position | 'all';

export const FANTASY_DRAFT_REQUIRED_PICKS: number = UNIVERSE_MIN_ROSTER_SIZE;

export interface FantasySelectionSummary {
  readonly picked: readonly UniverseSeasonPlayer[];
  /** Picks playable at each slot (a player counts once per playable slot). */
  readonly coverage: Readonly<Record<Position, number>>;
  /** Slots no picked player can play. Informational; legality is the matcher. */
  readonly missingSlots: readonly Position[];
  /** Engine matcher verdict: a distinct legal starting five exists. */
  readonly canFieldFive: boolean;
  readonly averageOverall: number | null;
  /** The matched starting five in slot order (empty when no legal five). */
  readonly previewStarters: readonly UniverseSeasonPlayer[];
  readonly complete: boolean;
}

function byOverallDesc(a: UniverseSeasonPlayer, b: UniverseSeasonPlayer): number {
  return b.overall - a.overall || a.displayName.localeCompare(b.displayName) || a.playerId.localeCompare(b.playerId);
}

/**
 * The starting-five assignment the preview shows. Mirrors the engine
 * matcher's search (slots in order, players in the order given) so the
 * previewed five is a real legal five whenever the matcher passes.
 * Pass the picked list sorted by overall desc for a deterministic,
 * best-first assignment.
 */
export function fantasyDraftStartingFive(picked: readonly UniverseSeasonPlayer[]): readonly UniverseSeasonPlayer[] {
  const assigned = new Array<boolean>(picked.length).fill(false);
  const bySlot = new Array<UniverseSeasonPlayer | undefined>(FANTASY_DRAFT_SLOTS.length);
  const place = (slotIndex: number): boolean => {
    if (slotIndex >= FANTASY_DRAFT_SLOTS.length) return true;
    const slot = FANTASY_DRAFT_SLOTS[slotIndex];
    if (slot === undefined) return false;
    for (let index = 0; index < picked.length; index += 1) {
      if (assigned[index] === true) continue;
      const player = picked[index];
      if (player === undefined || !player.playable.includes(slot)) continue;
      assigned[index] = true;
      bySlot[slotIndex] = player;
      if (place(slotIndex + 1)) return true;
      assigned[index] = false;
      bySlot[slotIndex] = undefined;
    }
    return false;
  };
  if (!place(0)) return [];
  return bySlot.filter((player): player is UniverseSeasonPlayer => player !== undefined);
}

export function summarizeFantasySelection(pool: readonly UniverseSeasonPlayer[], pickedIds: readonly string[]): FantasySelectionSummary {
  const pickedSet = new Set(pickedIds);
  const picked = pool.filter((player) => pickedSet.has(player.playerId)).sort(byOverallDesc);
  const coverage: Record<Position, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
  for (const player of picked) {
    for (const slot of FANTASY_DRAFT_SLOTS) {
      if (player.playable.includes(slot)) coverage[slot] += 1;
    }
  }
  const missingSlots = FANTASY_DRAFT_SLOTS.filter((slot) => coverage[slot] === 0);
  // Same matcher as the engine builder. Rows arrive as plain strings from
  // the validated wire view; parse to branded Positions for the call.
  const canFieldFive =
    picked.length > 0 &&
    fantasyDraftCanFieldStartingFive(
      picked.map((player) => ({ positions: { playable: player.playable.map((slot) => positionSchema.parse(slot)) } })),
    );
  const averageOverall =
    picked.length === 0 ? null : Math.round((picked.reduce((sum, player) => sum + player.overall, 0) / picked.length) * 10) / 10;
  return {
    picked,
    coverage,
    missingSlots,
    canFieldFive,
    averageOverall,
    previewStarters: canFieldFive ? fantasyDraftStartingFive(picked) : [],
    complete: picked.length === FANTASY_DRAFT_REQUIRED_PICKS && canFieldFive,
  };
}

/**
 * Complete a partial draft to a legal twelve following a preference order
 * (best-overall for auto-fill, shuffled for randomize). Existing picks are
 * kept first; the matched starting five is secured from picks + pool, any
 * excess bench picks drop lowest-overall first, then the rest of the
 * roster fills in preference order. Returns the input unchanged when the
 * pool cannot field a legal five at all.
 */
export function completeFantasyPicks(
  pool: readonly UniverseSeasonPlayer[],
  pickedIds: readonly string[],
  preference: readonly UniverseSeasonPlayer[],
): readonly string[] {
  const byId = new Map<string, UniverseSeasonPlayer>(pool.map((player) => [String(player.playerId), player]));
  const picked = pickedIds.map((id) => byId.get(id)).filter((player): player is UniverseSeasonPlayer => player !== undefined);
  const pickedIdSet = new Set(picked.map((player) => player.playerId));
  const orderedPool = preference.filter((player) => byId.has(player.playerId));
  const union = [...picked, ...orderedPool.filter((player) => !pickedIdSet.has(player.playerId))];
  const starters = fantasyDraftStartingFive(union);
  if (starters.length === 0) return pickedIds;

  const finalIds = new Set(pickedIds);
  for (const starter of starters) finalIds.add(starter.playerId);
  if (finalIds.size > FANTASY_DRAFT_REQUIRED_PICKS) {
    const starterIds = new Set(starters.map((player) => player.playerId));
    const droppable = picked
      .filter((player) => !starterIds.has(player.playerId))
      .sort((a, b) => a.overall - b.overall || b.displayName.localeCompare(a.displayName));
    for (const player of droppable) {
      if (finalIds.size <= FANTASY_DRAFT_REQUIRED_PICKS) break;
      finalIds.delete(player.playerId);
    }
  }
  for (const player of orderedPool) {
    if (finalIds.size >= FANTASY_DRAFT_REQUIRED_PICKS) break;
    finalIds.add(player.playerId);
  }
  if (finalIds.size < FANTASY_DRAFT_REQUIRED_PICKS) return pickedIds;
  return [...finalIds];
}

/** Toggle one pick, capped at the required roster size. Returns a new list. */
export function toggleFantasyPick(pickedIds: readonly string[], playerId: string): readonly string[] {
  if (pickedIds.includes(playerId)) {
    return pickedIds.filter((id) => id !== playerId);
  }
  if (pickedIds.length >= FANTASY_DRAFT_REQUIRED_PICKS) return pickedIds;
  return [...pickedIds, playerId];
}

export function fantasySlotPoolCounts(pool: readonly UniverseSeasonPlayer[]): Readonly<Record<Position, number>> {
  const counts: Record<Position, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
  for (const player of pool) {
    for (const slot of FANTASY_DRAFT_SLOTS) {
      if (player.playable.includes(slot)) counts[slot] += 1;
    }
  }
  return counts;
}

/** Search + playable-position filter, best players first. */
export function filterFantasyPool(
  pool: readonly UniverseSeasonPlayer[],
  query: string,
  positionFilter: FantasyDraftPositionFilter,
): readonly UniverseSeasonPlayer[] {
  const term = query.trim().toLowerCase();
  return pool
    .filter((player) => {
      if (positionFilter !== 'all' && !player.playable.includes(positionFilter)) {
        return false;
      }
      if (term.length === 0) return true;
      return (
        player.displayName.toLowerCase().includes(term) ||
        player.name.toLowerCase().includes(term) ||
        player.teamId.toLowerCase().includes(term)
      );
    })
    .sort(byOverallDesc);
}
