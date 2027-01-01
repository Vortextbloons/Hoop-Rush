import {
  type UniverseState,
  type TradeDraftAsset,
  type TradeGmAssignment,
  type TradeLeagueSnapshot,
  type TradePlayer,
  type TradeTeam,
} from '@hoop-rush/data-contracts';
import { computeLeagueStandings, type LeagueStandingRow } from '../league/season.ts';
import { createTradeLeagueIndex, type TradeLeagueIndex } from '../trade/valuation.ts';
import { offseasonCapRulesFor, yearsOfServiceForPlayer } from '../offseason/index.ts';
import { frozenPickAssetIdsForState } from './hard-cap.ts';
import { universeTradeStandardsOf } from './trade-tools.ts';
import { clamp, compareIds } from './util.ts';

export function playoffTeamsPerConferenceFor(teams: readonly { conference: 'east' | 'west' }[]): number {
  const sizes = { east: 0, west: 0 };
  for (const team of teams) sizes[team.conference] += 1;
  const smallest = Math.min(sizes.east, sizes.west);
  if (smallest < 2) return 2;
  return Math.min(8, Math.max(2, 2 ** Math.floor(Math.log2(smallest - 1))));
}

interface StandingsCacheEntry {
  readonly teams: UniverseState['teams'];
  readonly games: UniverseState['season']['games'];
  readonly gameCount: number;
  readonly lastGame: unknown;
  readonly qualifiedPerConference: number;
  readonly result: { east: LeagueStandingRow[]; west: LeagueStandingRow[] };
}

const standingsCache = new WeakMap<UniverseState, StandingsCacheEntry>();

export function computeUniverseStandings(
  state: UniverseState,
  qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams),
): { east: LeagueStandingRow[]; west: LeagueStandingRow[] } {
  const games = state.season.games;
  const cached = standingsCache.get(state);
  if (
    cached !== undefined &&
    cached.teams === state.teams &&
    cached.games === games &&
    cached.gameCount === games.length &&
    cached.lastGame === games[games.length - 1] &&
    cached.qualifiedPerConference === qualifiedPerConference
  ) {
    return cached.result;
  }
  const result = computeLeagueStandings(state.teams, games, { qualifiedPerConference });
  standingsCache.set(state, {
    teams: state.teams,
    games,
    gameCount: games.length,
    lastGame: games[games.length - 1],
    qualifiedPerConference,
    result,
  });
  return result;
}

/** Roster-strength win projection (top-5 average → wins), clamped like the creation-time estimator. */
function rosterProjectedWins(state: UniverseState, teamId: string): number {
  const top5 = state.players
    .filter((player) => (player.teamId as string) === teamId)
    .map((player) => player.summaryRatings.overallRating)
    .sort((a, b) => b - a)
    .slice(0, 5);
  if (top5.length === 0) return 41;
  const average = top5.reduce((sum, value) => sum + value, 0) / top5.length;
  return clamp(Math.round(41 + (average - 82) * 2), 18, 68);
}

function projectedTeamRecord(
  state: UniverseState,
  teamId: string,
  standingsByTeam: ReadonlyMap<string, LeagueStandingRow>,
): { wins: number; losses: number } {
  // Preseason projections seed from roster strength blended with last
  // season's record, then transition smoothly to actual win pace over the
  // first 20 games — so Day-1 pick/swap pricing differentiates contenders
  // from tankers instead of projecting everyone at 41 wins. (Trade
  // snapshot only; displayed standings stay games-based.)
  const archived = state.history[state.history.length - 1]?.standings.find((row) => row.teamId === teamId);
  const rosterWins = rosterProjectedWins(state, teamId);
  const baseWins = archived !== undefined ? Math.round((clamp(archived.wins, 0, 82) + rosterWins) / 2) : rosterWins;
  const current = standingsByTeam.get(teamId);
  if (current !== undefined && current.gamesPlayed > 0) {
    const paceWins = Math.round((current.wins / current.gamesPlayed) * 82);
    const weight = Math.min(1, current.gamesPlayed / 20);
    const wins = clamp(Math.round(baseWins * (1 - weight) + paceWins * weight), 0, 82);
    return { wins, losses: 82 - wins };
  }
  return { wins: baseWins, losses: 82 - baseWins };
}

export function toTradeLeagueSnapshot(state: UniverseState): TradeLeagueSnapshot {
  const standings = computeUniverseStandings(state);
  const standingsByTeam = new Map<string, LeagueStandingRow>([...standings.east, ...standings.west].map((row) => [row.teamId, row]));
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
        draftAssets: (assetsByTeam.get(team.teamId) ?? []).sort((left, right) => compareIds(left.assetId, right.assetId)),
      };
    });
  const players: TradePlayer[] = [...state.players]
    .sort((left, right) => compareIds(left.playerId, right.playerId))
    .map((player) => {
      const impact = player.developmentHistory?.at(-1)?.stats?.impact ?? undefined;
      return {
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: clamp(Math.round(player.age), 18, 45),
        overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
        positions: [...player.positions.playable],
        yearsOfService: yearsOfServiceForPlayer({ age: player.age, draftYear: player.draftYear }, state.seasonYear),
        potentialOverall: clamp(Math.round(player.potentialOverall), 40, 100),
        peakOverall: clamp(Math.round(player.peakOverall), 40, 100),
        durabilityRating: clamp(Math.round(player.durability.rating), 0, 100),
        ...(impact === undefined || impact === null ? {} : { impactIndex: clamp(impact, -25, 25) }),
        ...(player.demandStage === undefined ? {} : { demandStage: player.demandStage }),
        primaryPosition: player.positions.primary,
        ...((state.season.health[player.teamId]?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0
          ? { injuryGamesRemaining: state.season.health[player.teamId]!.players[player.playerId]!.injuryGamesRemaining }
          : {}),
        contract: {
          salaryDollars: player.contract.salaryDollars,
          yearsRemaining: player.contract.yearsRemaining,
          rookieScale: player.contract.rookieScale,
          option: player.contract.optionType !== 'none',
          optionType: player.contract.optionType,
          birdRights: player.contract.birdRights,
          ...(player.contract.noTradeClause === true ? { noTradeClause: true } : {}),
          ...(player.contract.signedSeasonKey === undefined ? {} : { signedSeasonKey: player.contract.signedSeasonKey }),
        },
      };
    });
  const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const snapshotAssetIds = new Set(teams.flatMap((team) => team.draftAssets.map((asset) => asset.assetId)));
  const frozenPickAssetIds = frozenPickAssetIdsForState(state).filter((assetId) => snapshotAssetIds.has(assetId));
  // Internally constructed from validated state; build the typed snapshot
  // directly instead of re-running the full zod schema on every market pass.
  // December-15 lock context activates after the opening-season rollover
  // (opening rosters carry synthetic signedSeasonKey stamps and are
  // grandfathered). Offseason snapshots use slot 82 (unlocked).
  const lockActive = state.seasonYear > state.header.startedSeasonYear;
  const snapshot: TradeLeagueSnapshot = {
    schemaVersion: 1,
    seasonYear: state.seasonYear,
    ...(lockActive
      ? { seasonKey: state.seasonKey, currentSlot: state.phase === 'regular-season' ? state.season.completedRegularSlots : 82 }
      : {}),
    ...(frozenPickAssetIds.length > 0 ? { frozenPickAssetIds } : {}),
    apronThresholds: {
      salaryCapDollars: rules.salaryCapDollars,
      firstApronDollars: rules.firstApronDollars,
      secondApronDollars: rules.secondApronDollars,
    },
    teams,
    players,
  };
  return snapshot;
}

export function toTradeGmAssignments(state: UniverseState): TradeGmAssignment[] {
  return [...state.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => ({ teamId: team.teamId, personality: team.gmPersonality }));
}

export function toTradeLeagueIndex(state: UniverseState): TradeLeagueIndex {
  return {
    ...createTradeLeagueIndex(toTradeLeagueSnapshot(state), toTradeGmAssignments(state), state.runSeed),
    tradeStandards: universeTradeStandardsOf(state),
  };
}
