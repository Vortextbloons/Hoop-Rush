import type {
  FranchiseId,
  HotSeatDraftBoardEntry,
  HotSeatDraftBoardView,
  HotSeatDraftPickResult,
  HotSeatState,
  Position,
} from '@hoop-rush/data-contracts';
import { ownerAbbrOf } from './hot-seat-presentation-teams.ts';

export type PositionFilter = 'ALL' | Position;

type TeamIdentityLike = Parameters<typeof ownerAbbrOf>[1];

export function filterDraftProspects(
  entries: readonly HotSeatDraftBoardEntry[],
  search: string,
  position: PositionFilter,
): HotSeatDraftBoardEntry[] {
  const query = search.trim().toLowerCase();
  return entries.filter((entry) => {
    if (entry.drafted) return false;
    if (position !== 'ALL' && entry.scouted.primaryPosition !== position) return false;
    if (query !== '' && !entry.scouted.displayName.toLowerCase().includes(query)) return false;
    return true;
  });
}

export function selectDraftProspect(
  entries: readonly HotSeatDraftBoardEntry[],
  selectedProspectId: string | null,
  filteredProspects: readonly HotSeatDraftBoardEntry[],
): HotSeatDraftBoardEntry | null {
  if (selectedProspectId !== null) {
    const chosen = entries.find(
      (entry) => entry.scouted.prospectId === selectedProspectId && !entry.drafted,
    );
    if (chosen !== undefined) return chosen;
  }
  return filteredProspects[0] ?? null;
}

export function draftSlotForPick(
  draftBoard: Pick<HotSeatDraftBoardView, 'order'>,
  pickNumber: number | null,
) {
  if (pickNumber === null) return null;
  return draftBoard.order.find((slot) => slot.pickNumber === pickNumber) ?? null;
}

export function userPickCountOf(
  draftBoard: Pick<HotSeatDraftBoardView, 'picks'>,
  userTeamId: string,
): number {
  return draftBoard.picks.filter((pick) => pick.teamId === userTeamId).length;
}

export function scoutingLabel(scoutingLevel: string, workedOut: boolean): string {
  if (workedOut || scoutingLevel === 'full-workout') return 'Full workout';
  if (scoutingLevel === 'unscouted') return 'Unscouted';
  return 'Basic scouting';
}

export function portraitIdForEntry(entry: HotSeatDraftBoardEntry): string {
  return entry.historicalPlayerId ?? entry.scouted.prospectId;
}

export function portraitIdForPick(pick: HotSeatDraftPickResult): string {
  return pick.historicalPlayerId ?? pick.prospectId;
}

export function portraitDescriptorForPick(
  entries: readonly HotSeatDraftBoardEntry[],
  pick: HotSeatDraftPickResult,
) {
  return entries.find((entry) => entry.scouted.prospectId === pick.prospectId)?.portrait;
}

export function teamAbbrOf(
  teamById: ReadonlyMap<string, TeamIdentityLike>,
  teamId: FranchiseId,
): string {
  return ownerAbbrOf(teamId, teamById.get(teamId));
}

export function formatCombineValue(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined) return '—';
  return `${value}${suffix}`;
}

export function scoreLabel(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'Needs workout';
  return String(score);
}

export function summerInviteCountOf(
  draftBoard: Pick<HotSeatDraftBoardView, 'summerLeagueInviteIds'>,
) {
  return draftBoard.summerLeagueInviteIds?.length ?? 0;
}

export function summerInvitesRemainingOf(
  draftBoard: Pick<HotSeatDraftBoardView, 'summerLeagueInviteIds'>,
): number {
  return Math.max(0, 10 - summerInviteCountOf(draftBoard));
}

export function udfaSignedCountOf(
  draftBoard: Pick<HotSeatDraftBoardView, 'udfaSignedProspectIds'>,
) {
  return draftBoard.udfaSignedProspectIds?.length ?? 0;
}

export function undraftedEntriesOf(
  entries: readonly HotSeatDraftBoardEntry[],
): HotSeatDraftBoardEntry[] {
  return entries.filter((entry) => entry.undrafted);
}

export function summerLineByProspectIdOf(
  draftBoard: Pick<HotSeatDraftBoardView, 'summerLeagueLines'>,
) {
  return new Map((draftBoard.summerLeagueLines ?? []).map((line) => [line.prospectId, line]));
}

export function userTwoWayCountOf(run: Pick<HotSeatState, 'players' | 'userTeamId'>): number {
  return run.players.filter(
    (player) => player.teamId === run.userTeamId && player.rosterSlot === 'two-way',
  ).length;
}
