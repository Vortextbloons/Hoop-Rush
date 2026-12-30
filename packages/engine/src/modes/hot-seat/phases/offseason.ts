import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  type FranchiseId,
  type HotSeatContract,
  type HotSeatPlayer,
  type HotSeatState,
  type OffseasonExtension,
  type OffseasonOptionDecision,
  type OffseasonSigning,
  type PlayerId,
  type StarPlayoffResult,
} from '@hoop-rush/data-contracts';
import { runOffseasonFreeAgency } from '../../../offseason/index.ts';
import { toTradeGmAssignments, toTradeLeagueSnapshot } from '../projections.ts';
import { finishForLostRoundForTotal } from './playoffs.ts';
import { ensureHealthForRoster } from './game-sim.ts';
import { syncHotSeatCoachingTiers } from '../state.ts';
import { hotSeatOffseasonSeed } from '../seeds.ts';
import { compareIds, seasonKeyForYear } from '../util.ts';

function starPlayoffResultForTeam(state: HotSeatState, teamId: string): StarPlayoffResult {
  const playoffs = state.playoffs;
  if (playoffs === null) return 'missed-playoffs';
  if (playoffs.championTeamId === teamId) return 'champion';
  const series = playoffs.series.find(
    (entry) => entry.highTeamId === teamId || entry.lowTeamId === teamId,
  );
  if (series === undefined) return 'missed-playoffs';
  const losses = series.games.filter((game) => game.winnerTeamId !== teamId).length;
  const wins = series.games.filter((game) => game.winnerTeamId === teamId).length;
  if (wins > losses) {
    const later = playoffs.series.find(
      (entry) =>
        entry.round > series.round && (entry.highTeamId === teamId || entry.lowTeamId === teamId),
    );
    if (later === undefined) return 'finals';
    const laterWins = later.games.filter((game) => game.winnerTeamId === teamId).length;
    const laterLosses = later.games.filter((game) => game.winnerTeamId !== teamId).length;
    if (laterWins > laterLosses) {
      return later.round === playoffs.totalRounds
        ? 'champion'
        : starPlayoffResultForRound(later.round, playoffs.totalRounds);
    }
    return starPlayoffResultForRound(later.round, playoffs.totalRounds);
  }
  return starPlayoffResultForRound(series.round, playoffs.totalRounds);
}

function starPlayoffResultForRound(round: number, totalRounds: number): StarPlayoffResult {
  const finish = finishForLostRoundForTotal(round, totalRounds);
  if (finish === 'champion') return 'champion';
  if (finish === 'finals') return 'finals';
  if (finish === 'conference-finals') return 'conference-finals';
  if (finish === 'semifinals') return 'second-round';
  if (finish === 'first-round') return 'first-round';
  return 'missed-playoffs';
}

function playoffResultsByTeam(state: HotSeatState): Record<string, StarPlayoffResult> {
  const map: Record<string, StarPlayoffResult> = {};
  for (const team of state.teams) {
    map[team.teamId] = starPlayoffResultForTeam(state, team.teamId);
  }
  return map;
}

function contractForPlayer(input: {
  existing: HotSeatContract;
  finalSalaryDollars: number;
  finalYearsRemaining: number;
  nextSeasonKey: HotSeatState['seasonKey'];
  signing?: OffseasonSigning | undefined;
  extension?: OffseasonExtension | undefined;
  optionDecision?: OffseasonOptionDecision | undefined;
  rookieScale: boolean;
  birdRights: boolean;
}): HotSeatContract {
  const { existing, nextSeasonKey } = input;
  if (input.signing !== undefined) {
    const offer = input.signing.contract;
    return {
      salaryDollars: offer.firstYearSalaryDollars,
      yearsRemaining: offer.years,
      optionType: offer.option,
      rookieScale: offer.contractType === 'rookie-scale',
      birdRights: offer.contractType === 'bird-rights',
      contractType: offer.contractType,
      signedSeasonKey: nextSeasonKey,
    };
  }
  if (input.extension !== undefined && input.extension.accepted) {
    return {
      salaryDollars: input.extension.newSalaryDollars,
      yearsRemaining: input.extension.newYearsRemaining,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      contractType: 'bird-rights',
      signedSeasonKey: nextSeasonKey,
    };
  }
  if (input.optionDecision !== undefined && input.optionDecision.exercised) {
    return {
      ...existing,
      salaryDollars: input.finalSalaryDollars,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: input.rookieScale,
      birdRights: input.birdRights,
      signedSeasonKey: nextSeasonKey,
    };
  }
  return {
    ...existing,
    salaryDollars: input.finalSalaryDollars,
    yearsRemaining: input.finalYearsRemaining,
  };
}

/**
 * Runs the deterministic offseason: options, early extensions, cap/exceptions,
 * and the 3-wave free-agent market, then writes rosters and contracts back
 * into canonical state. Contracts refreshed here target next season; older
 * contracts keep their original signedSeasonKey so next-season setup ages them
 * exactly once.
 */
export function advanceHotSeatOffseason(state: HotSeatState): {
  optionDecisionCount: number;
  extensionCount: number;
  signingCount: number;
  unsignedCount: number;
} {
  const nextSeasonKey = seasonKeyForYear(state.seasonYear + 1);
  const snapshot = toTradeLeagueSnapshot(state);
  const previousPatienceByPlayerId = Object.fromEntries(
    state.players.map((player) => [player.playerId as string, player.starPatience]),
  );
  const result = runOffseasonFreeAgency(snapshot, {
    seed: hotSeatOffseasonSeed(state.runSeed, state.seasonYear),
    seasonYear: state.seasonYear,
    rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
    expiryProbabilities: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 0 },
    gmAssignments: toTradeGmAssignments(state),
    playoffResultByTeam: playoffResultsByTeam(state),
    previousPatienceByPlayerId,
  });
  const existingById = new Map(state.players.map((player) => [player.playerId, player]));
  const signingById = new Map(result.signings.map((entry) => [entry.playerId, entry]));
  const extensionById = new Map(result.extensions.map((entry) => [entry.playerId, entry]));
  const optionById = new Map(result.optionDecisions.map((entry) => [entry.playerId, entry]));
  const patienceById = new Map(
    result.leagueStarPatience.map((entry) => [entry.playerId, entry.patience]),
  );
  const finalById = new Map(result.finalPlayers.map((entry) => [entry.playerId, entry]));
  const nextPlayers: HotSeatPlayer[] = [];
  for (const finalPlayer of result.finalPlayers) {
    const existing = existingById.get(finalPlayer.playerId);
    if (existing === undefined) continue;
    const signing = signingById.get(finalPlayer.playerId);
    const extension = extensionById.get(finalPlayer.playerId);
    const optionDecision = optionById.get(finalPlayer.playerId);
    const contract = contractForPlayer({
      existing: existing.contract,
      finalSalaryDollars: finalPlayer.contract.salaryDollars,
      finalYearsRemaining: finalPlayer.contract.yearsRemaining,
      nextSeasonKey,
      signing,
      extension: extension?.accepted === true ? extension : undefined,
      optionDecision: optionDecision?.exercised === true ? optionDecision : undefined,
      rookieScale: finalPlayer.contract.rookieScale,
      birdRights: finalPlayer.contract.birdRights,
    });
    const patience = patienceById.get(finalPlayer.playerId);
    nextPlayers.push({
      ...existing,
      teamId: finalPlayer.teamId,
      contract,
      starPatience: patience ?? existing.starPatience,
    });
  }
  const keptIds = new Set(nextPlayers.map((player) => player.playerId as string));
  const removedIds = state.players
    .filter(
      (player) => !keptIds.has(player.playerId) && finalById.get(player.playerId) === undefined,
    )
    .map((player) => player.playerId);
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  state.offseason = {
    optionDecisions: result.optionDecisions.map((entry) => ({ ...entry })),
    extensions: result.extensions.map((entry) => ({ ...entry })),
    signings: result.signings.map((entry) => ({ ...entry })),
    waves: result.waves.map((entry) => ({ ...entry })),
    expiredPlayerIds: result.expiredPlayerIds as PlayerId[],
    unsignedPlayerIds: [
      ...new Set([...(result.unsignedPlayerIds as PlayerId[]), ...removedIds]),
    ].sort(compareIds),
    completed: true,
  };
  syncHotSeatCoachingTiers(state);
  ensureHealthForRoster(state);
  return {
    optionDecisionCount: result.optionDecisions.length,
    extensionCount: result.extensions.length,
    signingCount: result.signings.length,
    unsignedCount: result.unsignedPlayerIds.length,
  };
}
