import type { UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
import { universeRegularStatsRows } from '@hoop-rush/engine';
import {
  LEADER_BOARD_LIMIT,
  fallbackAbbreviation,
  finalizeEntries,
  sortLeaderDrafts,
  type LeaderDraft,
} from './universe-leaders-core.ts';
import type {
  LeaderBoardView,
  LeaderCategory,
  LeaderCategoryMeta,
  LeaderValueMode,
} from './universe-leaders-meta.ts';

interface TeamAggregate {
  gamesPlayed: number;
  pointsFor: number;
  pointsAgainst: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
}

function emptyTeamAggregate(): TeamAggregate {
  return {
    gamesPlayed: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    rebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

function teamMetricTotal(aggregate: TeamAggregate, category: LeaderCategory): number | null {
  switch (category) {
    case 'points':
      return aggregate.pointsFor;
    case 'oppPoints':
      return aggregate.pointsAgainst;
    case 'rebounds':
      return aggregate.rebounds;
    case 'assists':
      return aggregate.assists;
    case 'steals':
      return aggregate.steals;
    case 'blocks':
      return aggregate.blocks;
    case 'threes':
      return aggregate.tpm;
    case 'turnovers':
      return aggregate.turnovers;
    case 'fgPct':
      return aggregate.fga > 0 ? aggregate.fgm / aggregate.fga : null;
    case 'tpPct':
      return aggregate.tpa > 0 ? aggregate.tpm / aggregate.tpa : null;
    case 'ftPct':
      return aggregate.fta > 0 ? aggregate.ftm / aggregate.fta : null;
    case 'efficiency':
      return (
        aggregate.pointsFor +
        aggregate.rebounds +
        aggregate.assists +
        aggregate.steals +
        aggregate.blocks -
        (aggregate.fga - aggregate.fgm) -
        (aggregate.fta - aggregate.ftm) -
        aggregate.turnovers
      );
    default:
      return null;
  }
}

export function buildTeamLeaderBoard(
  state: UniverseState,
  category: LeaderCategory,
  meta: LeaderCategoryMeta,
  mode: LeaderValueMode,
): LeaderBoardView {
  const regularGames = state.season.games.filter((game) => game.phase === 'regular');
  const aggregates = new Map<string, TeamAggregate>();
  for (const game of regularGames) {
    const home = aggregates.get(game.homeTeamId) ?? emptyTeamAggregate();
    home.gamesPlayed += 1;
    home.pointsFor += game.homePoints;
    home.pointsAgainst += game.awayPoints;
    aggregates.set(game.homeTeamId, home);
    const away = aggregates.get(game.awayTeamId) ?? emptyTeamAggregate();
    away.gamesPlayed += 1;
    away.pointsFor += game.awayPoints;
    away.pointsAgainst += game.homePoints;
    aggregates.set(game.awayTeamId, away);
  }

  if (aggregates.size === 0) {
    return {
      scope: 'teams',
      category,
      mode,
      entries: [],
      userBest: null,
      note: 'No team games recorded',
      emptyMessage: 'Sim regular-season games to populate team rankings.',
      totalCount: 0,
    };
  }

  for (const row of universeRegularStatsRows(state)) {
    const aggregate = aggregates.get(row.teamId);
    if (aggregate === undefined) continue;
    aggregate.rebounds += row.rebounds;
    aggregate.assists += row.assists;
    aggregate.steals += row.steals;
    aggregate.blocks += row.blocks;
    aggregate.turnovers += row.turnovers;
    aggregate.fgm += row.fgm;
    aggregate.fga += row.fga;
    aggregate.tpm += row.tpm;
    aggregate.tpa += row.tpa;
    aggregate.ftm += row.ftm;
    aggregate.fta += row.fta;
  }

  const teamById = new Map<string, FranchiseUniverseTeam>(
    state.teams.map((team) => [team.teamId, team]),
  );
  const drafts: LeaderDraft[] = [];
  for (const [teamId, aggregate] of aggregates) {
    const total = teamMetricTotal(aggregate, category);
    if (total === null || aggregate.gamesPlayed <= 0) continue;
    const value = meta.percentage || mode === 'totals' ? total : total / aggregate.gamesPlayed;
    const team = teamById.get(teamId);
    const teamAbbreviation = team?.abbreviation ?? fallbackAbbreviation(teamId);
    const conference =
      team?.conference === 'east' ? 'East' : team?.conference === 'west' ? 'West' : '';
    drafts.push({
      key: teamId,
      primaryId: teamId,
      displayName: team?.displayName ?? teamId,
      teamId,
      teamAbbreviation,
      teamName: team?.displayName ?? teamId,
      gamesPlayed: aggregate.gamesPlayed,
      detail: [conference, `${String(aggregate.gamesPlayed)} GP`].filter(Boolean).join(' · '),
      value,
      isUserTeam: teamId === state.userTeamId,
      player: null,
    });
  }

  sortLeaderDrafts(drafts, meta);
  const entries = finalizeEntries(drafts, meta, mode, 'teams');
  const note = `${String(entries.length)} teams · ${
    meta.lowerIsBetter ? 'lower is better' : mode === 'totals' ? 'season totals' : 'per game'
  }`;
  return {
    scope: 'teams',
    category,
    mode,
    entries: entries.slice(0, LEADER_BOARD_LIMIT),
    userBest: entries.find((entry) => entry.isUserTeam) ?? null,
    note,
    emptyMessage: entries.length === 0 ? `No qualified ${meta.label} team rankings yet.` : null,
    totalCount: entries.length,
  };
}
