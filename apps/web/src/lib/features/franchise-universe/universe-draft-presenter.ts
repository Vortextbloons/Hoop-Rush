import type {
  FranchiseId,
  UniverseDraftBoardEntry,
  UniverseDraftBoardView,
  UniverseDraftPickResult,
  UniverseState,
  Position,
} from '@hoop-rush/data-contracts';
import { ownerAbbrOf } from './universe-presentation-teams.ts';

export type PositionFilter = 'ALL' | Position;

type TeamIdentityLike = Parameters<typeof ownerAbbrOf>[1];

export function filterDraftProspects(
  entries: readonly UniverseDraftBoardEntry[],
  search: string,
  position: PositionFilter,
): UniverseDraftBoardEntry[] {
  const query = search.trim().toLowerCase();
  return entries.filter((entry) => {
    if (entry.drafted) return false;
    if (position !== 'ALL' && entry.scouted.primaryPosition !== position) return false;
    if (query !== '' && !entry.scouted.displayName.toLowerCase().includes(query)) return false;
    return true;
  });
}

export function selectDraftProspect(
  entries: readonly UniverseDraftBoardEntry[],
  selectedProspectId: string | null,
  filteredProspects: readonly UniverseDraftBoardEntry[],
): UniverseDraftBoardEntry | null {
  if (selectedProspectId !== null) {
    const chosen = entries.find((entry) => entry.scouted.prospectId === selectedProspectId && !entry.drafted);
    if (chosen !== undefined) return chosen;
  }
  return filteredProspects[0] ?? null;
}

export function draftSlotForPick(draftBoard: Pick<UniverseDraftBoardView, 'order'>, pickNumber: number | null) {
  if (pickNumber === null) return null;
  return draftBoard.order.find((slot) => slot.pickNumber === pickNumber) ?? null;
}

export function userPickCountOf(draftBoard: Pick<UniverseDraftBoardView, 'picks'>, userTeamId: string): number {
  return draftBoard.picks.filter((pick) => pick.teamId === userTeamId).length;
}

export function scoutingLabel(scoutingLevel: string, workedOut: boolean): string {
  if (workedOut || scoutingLevel === 'full-workout') return 'Full workout';
  if (scoutingLevel === 'unscouted') return 'Unscouted';
  return 'Basic scouting';
}

export function portraitIdForEntry(entry: UniverseDraftBoardEntry): string {
  return entry.historicalPlayerId ?? entry.scouted.prospectId;
}

export function portraitIdForPick(pick: UniverseDraftPickResult): string {
  return pick.historicalPlayerId ?? pick.prospectId;
}

export function portraitDescriptorForPick(entries: readonly UniverseDraftBoardEntry[], pick: UniverseDraftPickResult) {
  return entries.find((entry) => entry.scouted.prospectId === pick.prospectId)?.portrait;
}

export function teamAbbrOf(teamById: ReadonlyMap<string, TeamIdentityLike>, teamId: FranchiseId): string {
  return ownerAbbrOf(teamId, teamById.get(teamId));
}

export function formatCombineValue(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined) return '—';
  return `${value}${suffix}`;
}

/** 77 → 6'5"; null/undefined → em dash for unknown physicals. */
export function formatHeightInches(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${String(Math.floor(value / 12))}'${String(value % 12)}"`;
}

export function formatWeightLbs(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${String(value)} lbs`;
}

export function scoreLabel(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'Needs workout';
  return String(score);
}

export function summerInviteCountOf(draftBoard: Pick<UniverseDraftBoardView, 'summerLeagueInviteIds'>) {
  return draftBoard.summerLeagueInviteIds?.length ?? 0;
}

export function summerInvitesRemainingOf(draftBoard: Pick<UniverseDraftBoardView, 'summerLeagueInviteIds'>): number {
  return Math.max(0, 10 - summerInviteCountOf(draftBoard));
}

export function udfaSignedCountOf(draftBoard: Pick<UniverseDraftBoardView, 'udfaSignedProspectIds'>) {
  return draftBoard.udfaSignedProspectIds?.length ?? 0;
}

export function undraftedEntriesOf(entries: readonly UniverseDraftBoardEntry[]): UniverseDraftBoardEntry[] {
  return entries.filter((entry) => entry.undrafted);
}

export function summerLineByProspectIdOf(draftBoard: Pick<UniverseDraftBoardView, 'summerLeagueLines'>) {
  return new Map((draftBoard.summerLeagueLines ?? []).map((line) => [line.prospectId, line]));
}

export function userTwoWayCountOf(run: Pick<UniverseState, 'players' | 'userTeamId'>): number {
  return run.players.filter((player) => player.teamId === run.userTeamId && player.rosterSlot === 'two-way').length;
}
