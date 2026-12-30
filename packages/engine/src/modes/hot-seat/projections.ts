import {
  tradeLeagueSnapshotSchema,
  type HotSeatState,
  type TradeDraftAsset,
  type TradeGmAssignment,
  type TradeLeagueSnapshot,
  type TradePlayer,
  type TradeTeam,
} from '@hoop-rush/data-contracts';
import { computeLeagueStandings, type LeagueStandingRow } from '../../league/season.ts';
import { createTradeLeagueIndex, type TradeLeagueIndex } from '../../trade/valuation.ts';
import { offseasonCapRulesFor, yearsOfServiceForPlayer } from '../../offseason/index.ts';
import { frozenPickAssetIdsForState } from './hard-cap.ts';
import { clamp, compareIds } from './util.ts';

export function playoffTeamsPerConferenceFor(
  teams: readonly { conference: 'east' | 'west' }[],
): number {
  const sizes = { east: 0, west: 0 };
  for (const team of teams) sizes[team.conference] += 1;
  const smallest = Math.min(sizes.east, sizes.west);
  if (smallest < 2) return 2;
  return Math.min(8, Math.max(2, 2 ** Math.floor(Math.log2(smallest - 1))));
}

export function computeHotSeatStandings(
  state: HotSeatState,
  qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams),
): { east: LeagueStandingRow[]; west: LeagueStandingRow[] } {
  return computeLeagueStandings(state.teams, state.season.games, { qualifiedPerConference });
}

function projectedTeamRecord(
  state: HotSeatState,
  teamId: string,
  standingsByTeam: ReadonlyMap<string, LeagueStandingRow>,
): { wins: number; losses: number } {
  const current = standingsByTeam.get(teamId);
  if (current !== undefined && current.gamesPlayed > 0) {
    const wins = Math.round((current.wins / current.gamesPlayed) * 82);
    const clampedWins = clamp(wins, 0, 82);
    return { wins: clampedWins, losses: 82 - clampedWins };
  }
  const archived = state.history[state.history.length - 1]?.standings.find(
    (row) => row.teamId === teamId,
  );
  if (archived !== undefined) {
    return {
      wins: clamp(archived.wins, 0, 82),
      losses: clamp(82 - archived.wins, 0, 82),
    };
  }
  return { wins: 41, losses: 41 };
}

export function toTradeLeagueSnapshot(state: HotSeatState): TradeLeagueSnapshot {
  const standings = computeHotSeatStandings(state);
  const standingsByTeam = new Map<string, LeagueStandingRow>(
    [...standings.east, ...standings.west].map((row) => [row.teamId, row]),
  );
  const assetsByTeam = new Map<string, TradeDraftAsset[]>();
  for (const team of state.teams) assetsByTeam.set(team.teamId, []);
  const maxDraftYear = state.seasonYear + 5;
  for (const asset of state.draftAssets) {
    if (asset.draftYear <= state.seasonYear || asset.draftYear > maxDraftYear) continue;
    const list = assetsByTeam.get(asset.ownerTeamId);
    if (list === undefined) continue;
    if (asset.kind === 'pick') {
      list.push({
        assetId: asset.pickId,
        kind: 'pick',
        originalTeamId: asset.originalTeamId,
        round: asset.round,
        year: asset.draftYear,
        protection: asset.protection,
      });
    } else {
      list.push({
        assetId: asset.pickId,
        kind: 'swap',
        counterpartyTeamId: asset.counterpartyTeamId,
        round: asset.round,
        year: asset.draftYear,
        protection: asset.protection,
      });
    }
  }
  const teams: TradeTeam[] = [...state.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => {
      const record = projectedTeamRecord(state, team.teamId, standingsByTeam);
      return {
        teamId: team.teamId,
        displayName: team.displayName,
        wins: record.wins,
        losses: record.losses,
        draftAssets: (assetsByTeam.get(team.teamId) ?? []).sort((left, right) =>
          compareIds(left.assetId, right.assetId),
        ),
      };
    });
  const players: TradePlayer[] = [...state.players]
    .sort((left, right) => compareIds(left.playerId, right.playerId))
    .map((player) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      age: clamp(Math.round(player.age), 18, 45),
      overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
      positions: [...player.positions.playable],
      yearsOfService: yearsOfServiceForPlayer(
        { age: player.age, draftYear: player.draftYear },
        state.seasonYear,
      ),
      contract: {
        salaryDollars: player.contract.salaryDollars,
        yearsRemaining: player.contract.yearsRemaining,
        rookieScale: player.contract.rookieScale,
        option: player.contract.optionType !== 'none',
        optionType: player.contract.optionType,
        birdRights: player.contract.birdRights,
        ...(player.contract.noTradeClause === true ? { noTradeClause: true } : {}),
      },
    }));
  const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const snapshotAssetIds = new Set(
    teams.flatMap((team) => team.draftAssets.map((asset) => asset.assetId)),
  );
  const frozenPickAssetIds = frozenPickAssetIdsForState(state).filter((assetId) =>
    snapshotAssetIds.has(assetId),
  );
  return tradeLeagueSnapshotSchema.parse({
    schemaVersion: 1,
    seasonYear: state.seasonYear,
    ...(frozenPickAssetIds.length > 0 ? { frozenPickAssetIds } : {}),
    apronThresholds: {
      salaryCapDollars: rules.salaryCapDollars,
      firstApronDollars: rules.firstApronDollars,
      secondApronDollars: rules.secondApronDollars,
    },
    teams,
    players,
  });
}

export function toTradeGmAssignments(state: HotSeatState): TradeGmAssignment[] {
  return [...state.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => ({ teamId: team.teamId, personality: team.gmPersonality }));
}

export function toTradeLeagueIndex(state: HotSeatState): TradeLeagueIndex {
  return createTradeLeagueIndex(
    toTradeLeagueSnapshot(state),
    toTradeGmAssignments(state),
    state.runSeed,
  );
}
