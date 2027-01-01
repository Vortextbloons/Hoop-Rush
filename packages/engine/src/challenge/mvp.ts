import type { ChallengeRun, LeaguePlayerTotals, TeamResult } from '@hoop-rush/data-contracts';
import { franchiseIdSchema, playerIdSchema } from '@hoop-rush/data-contracts';
import {
  accumulateLeagueAppearance,
  compareLeagueValueRanking,
  emptyLeaguePlayerTotals,
  leagueBaselineTrueShooting,
  leagueValueRanking,
  type LeagueValueRanking,
} from '../basketball/statistics/league-value.ts';

export interface LeagueMvp extends Omit<LeagueValueRanking, 'averageCombined'> {
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  isUserTeam: boolean;
}

interface RankedMvp extends LeagueMvp {
  averageCombined: number;
}

function totalsKey(teamId: string, playerId: string): string {
  return `${teamId}:${playerId}`;
}

export function leagueMvp(run: ChallengeRun): LeagueMvp | null {
  const totals = new Map<string, LeaguePlayerTotals>();
  if (run.league) {
    for (const entry of run.league.players) {
      totals.set(totalsKey(entry.teamId, entry.playerId), entry);
    }
  }
  const foldSide = (side: TeamResult, won: boolean): void => {
    for (const box of side.players) {
      const key = totalsKey(side.teamId, box.playerId);
      let entry = totals.get(key);
      if (!entry) {
        entry = emptyLeaguePlayerTotals(side.teamId, box.playerId);
        totals.set(key, entry);
      }
      accumulateLeagueAppearance(entry, box, won);
    }
  };
  for (const game of run.games) {
    foldSide(game.home, game.winner === 'home');
    foldSide(game.away, game.winner === 'away');
  }
  if (totals.size === 0) return null;
  const baselineTs = leagueBaselineTrueShooting(totals.values());
  const playerNameFor = buildPlayerNameLookup(run);
  const ranked: RankedMvp[] = [];
  for (const entry of totals.values()) {
    if (entry.games <= 0) continue;
    ranked.push({
      playerId: entry.playerId,
      playerName: playerNameFor(entry.teamId, entry.playerId),
      teamId: entry.teamId,
      teamName: teamNameFor(run, entry.teamId),
      isUserTeam: entry.teamId === 'user',
      ...leagueValueRanking(entry, baselineTs),
    });
  }
  ranked.sort(compareLeagueValueRanking);
  return ranked[0] ?? null;
}

function teamNameFor(run: ChallengeRun, teamId: string): string {
  if (teamId === 'user') return run.homeDisplayName;
  const opponent = run.bracket.opponents.find((entry) => entry.teamId === teamId);
  return opponent?.displayName ?? teamId;
}

function buildPlayerNameLookup(run: ChallengeRun): (teamId: string, playerId: string) => string {
  const userNames = new Map(run.players.map((p) => [p.playerId, p.displayName]));
  const opponentsByTeamId = new Map(run.bracket.opponents.map((o) => [o.teamId, o]));
  const perTeamCache = new Map<string, Map<string, string>>();
  return (teamId, playerId) => {
    if (teamId === 'user') {
      return userNames.get(playerIdSchema.parse(playerId)) ?? playerId;
    }
    let names = perTeamCache.get(teamId);
    if (!names) {
      names = new Map<string, string>();
      const opponent = opponentsByTeamId.get(franchiseIdSchema.parse(teamId));
      if (opponent) {
        for (const p of opponent.players) names.set(p.playerId, p.displayName);
      }
      perTeamCache.set(teamId, names);
    }
    return names.get(playerId) ?? playerId;
  };
}
