import type { UniverseState } from '@hoop-rush/data-contracts';

/**
 * Trade retrospectives & pick tracking, derived from recorded facts:
 * league transactions name the players who moved; the stats table says
 * what they have done since; draft assets say whose pick is whose now.
 * Verdicts compare the value each side received (priced at the time,
 * stored on the transaction) with what the moved players are producing
 * in the current season — an honest "who is winning this deal so far".
 */

export interface TradeRetrospectiveLine {
  readonly playerName: string;
  readonly fromTeamName: string;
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
  const byName = new Map(run.players.map((player) => [player.displayName, player]));
  const freeAgentsByName = new Map(run.freeAgentPlayers.map((player) => [player.displayName, player]));
  const teamNameOf = (teamId: string): string => run.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const results: TradeRetrospective[] = [];

  const deals = [...run.leagueTransactions].reverse().slice(0, Math.max(1, limit));
  for (const deal of deals) {
    const sides = [
      { teamId: deal.teamAId, teamName: deal.teamAName, outgoing: deal.teamAOutgoingPlayerNames, netGain: deal.teamANetGain },
      { teamId: deal.teamBId, teamName: deal.teamBName, outgoing: deal.teamBOutgoingPlayerNames, netGain: deal.teamBNetGain },
      ...(deal.teamCId !== null
        ? [
            {
              teamId: deal.teamCId,
              teamName: deal.teamCName ?? deal.teamCId,
              outgoing: deal.teamCOutgoingPlayerNames,
              netGain: deal.teamCNetGain ?? 0,
            },
          ]
        : []),
    ];
    const lines: TradeRetrospectiveLine[] = [];
    // Current-season production value received per side (moved players only).
    const receivedProduction = new Map<string, number>();
    for (const side of sides) {
      // This side received the OTHER sides' outgoing players.
      for (const other of sides) {
        if (other.teamId === side.teamId) continue;
        for (const name of other.outgoing) {
          const player = byName.get(name) ?? freeAgentsByName.get(name);
          if (player === undefined) continue;
          const row = run.season.playerStats.find((entry) => entry.playerId === player.playerId);
          const games = row?.gamesPlayed ?? 0;
          const production = games === 0 ? 0 : (row!.points + row!.rebounds * 1.2 + row!.assists * 1.5) / games;
          receivedProduction.set(side.teamId, (receivedProduction.get(side.teamId) ?? 0) + production);
        }
      }
    }
    for (const side of sides) {
      for (const name of side.outgoing) {
        const player = byName.get(name) ?? freeAgentsByName.get(name);
        lines.push({
          playerName: name,
          fromTeamName: side.teamName,
          nowTeamName: player === undefined ? null : teamNameOf(player.teamId),
          overall: player === undefined ? null : Math.round(player.summaryRatings.overallRating),
          seasonLine: player === undefined ? null : seasonLineFor(run, player.playerId),
        });
      }
    }
    const ranked = [...sides]
      .map((side) => ({ name: side.teamName, production: receivedProduction.get(side.teamId) ?? 0, netGain: side.netGain }))
      .sort((a, b) => b.production - a.production || b.netGain - a.netGain);
    const leader = ranked[0];
    const playedEnough = lines.some((line) => line.seasonLine !== null);
    const verdict =
      leader === undefined
        ? 'Too early to grade.'
        : !playedEnough
          ? 'Too early to grade — nobody from the deal has logged a line yet.'
          : `${leader.name} are winning the on-court part so far (priced ${leader.netGain >= 0 ? '+' : ''}${leader.netGain.toFixed(1)} at the time).`;
    results.push({
      transactionId: deal.transactionId,
      seasonKey: deal.seasonKey,
      slot: deal.slot,
      summary: deal.summary,
      verdict,
      lines: lines.slice(0, 8),
    });
  }
  return results;
}

/** Your first-round picks league-wide: which ones you still own, which ones rivals own. */
export function trackedUserPicks(run: UniverseState): TrackedUserPick[] {
  const teamNameOf = (teamId: string): string => run.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const picks = run.draftAssets
    .filter(
      (asset): asset is Extract<typeof asset, { kind: 'pick' }> =>
        asset.kind === 'pick' && asset.round === 1 && asset.draftYear > run.seasonYear,
    )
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
