import type {
  UniverseDraftLedgerEntry,
  UniversePlayer,
  UniverseState,
} from '@hoop-rush/data-contracts';

export type DraftPickStatus = 'on-roster' | 'elsewhere' | 'not-in-league';

export interface DraftRecapPick {
  readonly entryId: string;
  readonly draftYear: number;
  readonly seasonKey: string;
  readonly pickNumber: number;
  readonly round: 1 | 2;
  readonly prospectId: string;
  readonly prospectName: string;
  readonly trueOverall: number;
  readonly scoutedOverall: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly note: string;
  readonly status: DraftPickStatus;
  readonly currentOverall: number | null;
  readonly currentAge: number | null;
  readonly currentTeamAbbreviation: string | null;
  readonly currentPlayerId: string | null;
}

export interface DraftRecapClass {
  readonly draftYear: number;
  readonly label: string;
  readonly picks: readonly DraftRecapPick[];
  readonly bestPick: DraftRecapPick | null;
}

export interface DraftRecapView {
  readonly classes: readonly DraftRecapClass[];
  readonly totalPicks: number;
}

function findDraftedPlayer(
  state: UniverseState,
  entry: UniverseDraftLedgerEntry,
  draftYear: number,
): UniversePlayer | null {
  const candidates = state.players.filter(
    (player) =>
      player.draftYear === draftYear &&
      (player.displayName === entry.prospectName ||
        (entry.historicalPlayerId !== undefined && player.playerId === entry.historicalPlayerId)),
  );
  if (candidates.length === 0) return null;
  return candidates.find((player) => player.teamId === state.userTeamId) ?? candidates[0] ?? null;
}

export function buildUniverseDraftRecap(state: UniverseState): DraftRecapView {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team] as const));
  const entries = state.gmLedger
    .filter((entry): entry is UniverseDraftLedgerEntry => entry.kind === 'draft-pick')
    .map((entry) => {
      const draftYear = Number(entry.seasonKey.slice(0, 4)) + 1;
      const player = findDraftedPlayer(state, entry, draftYear);
      const status: DraftPickStatus =
        player === null
          ? 'not-in-league'
          : player.teamId === state.userTeamId
            ? 'on-roster'
            : 'elsewhere';
      return {
        entryId: entry.entryId,
        draftYear,
        seasonKey: entry.seasonKey,
        pickNumber: entry.pickNumber,
        round: entry.round,
        prospectId: entry.prospectId,
        prospectName: entry.prospectName,
        trueOverall: entry.trueOverall,
        scoutedOverall: entry.scoutedOverall,
        teamId: entry.teamId,
        teamName: entry.teamName,
        note: entry.note,
        status,
        currentOverall: player === null ? null : Math.round(player.summaryRatings.overallRating),
        currentAge: player?.age ?? null,
        currentTeamAbbreviation:
          player === null ? null : (teamById.get(player.teamId)?.abbreviation ?? null),
        currentPlayerId: player?.playerId ?? null,
      } satisfies DraftRecapPick;
    });

  const byYear = new Map<number, DraftRecapPick[]>();
  for (const pick of entries) {
    const list = byYear.get(pick.draftYear);
    if (list === undefined) byYear.set(pick.draftYear, [pick]);
    else list.push(pick);
  }
  const classes: DraftRecapClass[] = [...byYear.entries()]
    .sort((left, right) => right[0] - left[0])
    .map(([draftYear, picks]) => {
      const ordered = [...picks].sort(
        (left, right) =>
          left.pickNumber - right.pickNumber || left.entryId.localeCompare(right.entryId),
      );
      const bestPick =
        [...ordered].sort(
          (left, right) =>
            right.trueOverall - left.trueOverall || left.pickNumber - right.pickNumber,
        )[0] ?? null;
      return {
        draftYear,
        label: `${String(draftYear)} Draft Class`,
        picks: ordered,
        bestPick,
      };
    });

  return { classes, totalPicks: entries.length };
}
