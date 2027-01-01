import type { UniverseDraftPickAsset, UniverseState } from '@hoop-rush/data-contracts';

/**
 * Trade retrospectives & pick tracking, derived from recorded facts.
 * Attribution is by stable player id and the deal's destination cycle
 * (side i's players go to side i+1): a three-team deal credits each
 * player to exactly one receiving team. Older deals recorded before
 * id tracking are shown by name for context but never graded, and no
 * verdict declares an on-court winner — full-season lines include
 * pre-trade production and acquired picks may not have conveyed yet.
 */

export interface TradeRetrospectiveLine {
  readonly playerName: string;
  readonly fromTeamName: string;
  /** Team that received this player in the deal (destination cycle). */
  readonly receivedByTeamName: string;
  readonly nowTeamName: string | null;
  readonly overall: number | null;
  readonly seasonLine: string | null;
}

export interface TradeRetrospective {
  readonly transactionId: string;
  readonly seasonKey: string;
  readonly slot: number | null;
  readonly summary: string;
  readonly verdict: string;
  readonly tracked: boolean;
  readonly lines: readonly TradeRetrospectiveLine[];
}

export interface TrackedUserPick {
  readonly pickId: string;
  readonly label: string;
  readonly detail: string;
  readonly tone: 'positive' | 'negative' | 'neutral';
}

function seasonLineFor(run: UniverseState, playerId: string): string | null {
  const row = run.season.playerStats.find((entry) => entry.playerId === playerId);
  if (row === undefined || row.gamesPlayed === 0) return null;
  const ppg = (row.points / row.gamesPlayed).toFixed(1);
  const rpg = (row.rebounds / row.gamesPlayed).toFixed(1);
  const apg = (row.assists / row.gamesPlayed).toFixed(1);
  return `${ppg} PTS · ${rpg} REB · ${apg} AST (${String(row.gamesPlayed)} games)`;
}

export function tradeRetrospectivesFor(run: UniverseState, limit = 4): TradeRetrospective[] {
  const byId = new Map([...run.players, ...run.freeAgentPlayers].map((player) => [player.playerId, player]));
  const byName = new Map([...run.players, ...run.freeAgentPlayers].map((player) => [player.displayName, player]));
  const teamNameOf = (teamId: string): string => run.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const results: TradeRetrospective[] = [];

  const deals = [...run.leagueTransactions].reverse().slice(0, Math.max(1, limit));
  for (const deal of deals) {
    const sides = [
      {
        teamId: deal.teamAId,
        teamName: deal.teamAName,
        names: deal.teamAOutgoingPlayerNames,
        ids: deal.teamAOutgoingPlayerIds ?? [],
        netGain: deal.teamANetGain,
      },
      {
        teamId: deal.teamBId,
        teamName: deal.teamBName,
        names: deal.teamBOutgoingPlayerNames,
        ids: deal.teamBOutgoingPlayerIds ?? [],
        netGain: deal.teamBNetGain,
      },
      ...(deal.teamCId !== null
        ? [
            {
              teamId: deal.teamCId,
              teamName: deal.teamCName ?? deal.teamCId,
              names: deal.teamCOutgoingPlayerNames,
              ids: deal.teamCOutgoingPlayerIds ?? [],
              netGain: deal.teamCNetGain ?? 0,
            },
          ]
        : []),
    ];
    const destinationOf = (sideIndex: number): string => sides[(sideIndex + 1) % sides.length]?.teamName ?? '—';
    const tracked = sides.every((side) => side.names.length === 0 || side.ids.length === side.names.length);

    const lines: TradeRetrospectiveLine[] = [];
    sides.forEach((side, sideIndex) => {
      side.names.forEach((name, playerIndex) => {
        const playerId = tracked ? side.ids[playerIndex] : undefined;
        const player = (playerId !== undefined ? byId.get(playerId) : undefined) ?? byName.get(name);
        lines.push({
          playerName: name,
          fromTeamName: side.teamName,
          receivedByTeamName: destinationOf(sideIndex),
          nowTeamName: player === undefined ? null : teamNameOf(player.teamId),
          overall: player === undefined ? null : Math.round(player.summaryRatings.overallRating),
          seasonLine: player === undefined ? null : seasonLineFor(run, player.playerId),
        });
      });
    });

    let verdict: string;
    if (!tracked) {
      verdict = 'Older deal predates player-level tracking — shown for context, not graded.';
    } else {
      const bestPriced = [...sides].sort((a, b) => b.netGain - a.netGain)[0];
      verdict =
        bestPriced === undefined
          ? 'No winner declared — returns are still settling.'
          : `Priced at the time: ${bestPriced.teamName} ${bestPriced.netGain >= 0 ? '+' : ''}${bestPriced.netGain.toFixed(1)} by valuation. No on-court winner is declared — lines below are full-season, and acquired picks may not have conveyed yet.`;
    }

    results.push({
      transactionId: deal.transactionId,
      seasonKey: deal.seasonKey,
      slot: deal.slot,
      summary: deal.summary,
      verdict,
      tracked,
      lines: lines.slice(0, 8),
    });
  }
  return results;
}

/** Your first-round picks league-wide: which ones you still own, which ones rivals own. */
export function trackedUserPicks(run: UniverseState): TrackedUserPick[] {
  const teamNameOf = (teamId: string): string => run.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const picks = run.draftAssets
    .filter((asset): asset is UniverseDraftPickAsset => asset.kind === 'pick' && asset.round === 1 && asset.draftYear > run.seasonYear)
    .sort((a, b) => a.draftYear - b.draftYear || a.pickId.localeCompare(b.pickId));
  const tracked: TrackedUserPick[] = [];
  for (const pick of picks) {
    const isMine = pick.ownerTeamId === run.userTeamId;
    const originallyMine = pick.originalTeamId === run.userTeamId;
    if (!isMine && !originallyMine) continue;
    const label = `${String(pick.draftYear)} 1st-round pick (${pick.protection})`;
    tracked.push({
      pickId: pick.pickId,
      label,
      detail: isMine
        ? originallyMine
          ? `Your own pick — still yours. Protect it or spend it knowing the year.`
          : `Acquired from ${teamNameOf(pick.originalTeamId)} — extra lottery equity in the chamber.`
        : `Owned by ${teamNameOf(pick.ownerTeamId)} — a rival holds your ${String(pick.draftYear)} first. Every loss costs more than pride.`,
      tone: isMine ? 'positive' : 'negative',
    });
  }
  return tracked.slice(0, 6);
}
