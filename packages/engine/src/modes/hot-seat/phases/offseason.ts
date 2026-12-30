import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  type HotSeatContract,
  type HotSeatPlayer,
  type HotSeatState,
  type OffseasonExtension,
  type OffseasonOptionDecision,
  type OffseasonSigning,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  CONTENT_BIRD_INCUMBENT_POLICY,
  contractSalaryScheduleDollars,
  contractYearlySalariesFor,
  isNoTradeClauseEligible,
  runOffseasonFreeAgency,
} from '../../../offseason/index.ts';
import { ensureHotSeatAwardsLocks } from '../awards.ts';
import { toTradeGmAssignments, toTradeLeagueSnapshot } from '../projections.ts';
import { ensureHealthForRoster } from './game-sim.ts';
import {
  applyHotSeatStarPatience,
  hotSeatPatienceAfterTeamMove,
  hotSeatPlayoffResultsByTeam,
} from '../patience.ts';
import { runHotSeatOffseasonAiTrades } from '../ai-gm.ts';
import { syncHotSeatCoaching } from '../state.ts';
import { hotSeatOffseasonSeed } from '../seeds.ts';
import { compareIds, seasonKeyForYear } from '../util.ts';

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
  noTradeClauseEligible?: boolean;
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
      salaryScheduleDollars: contractYearlySalariesFor(
        offer.firstYearSalaryDollars,
        offer.years,
        offer.raisePercent ?? 0,
      ),
      ...(offer.raisePercent === undefined ? {} : { annualRaisePercent: offer.raisePercent }),
      ...(offer.noTradeClause === true ? { noTradeClause: true } : {}),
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
      ...(existing.noTradeClause === true || input.noTradeClauseEligible === true
        ? { noTradeClause: true }
        : {}),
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
      ...(existing.salaryScheduleDollars === undefined
        ? {}
        : { salaryScheduleDollars: [input.finalSalaryDollars] }),
    };
  }
  return {
    ...existing,
    salaryDollars: input.finalSalaryDollars,
    yearsRemaining: input.finalYearsRemaining,
  };
}

export function advanceHotSeatOffseason(state: HotSeatState): {
  optionDecisionCount: number;
  extensionCount: number;
  signingCount: number;
  unsignedCount: number;
} {
  if (state.offseason !== null) {
    throw new Error(
      'hot seat offseason: a session already exists for this cycle; complete it instead of re-running the delegated offseason',
    );
  }
  ensureHotSeatAwardsLocks(state);
  const nextSeasonKey = seasonKeyForYear(state.seasonYear + 1);
  applyHotSeatStarPatience(state);
  const snapshot = toTradeLeagueSnapshot(state);
  const result = runOffseasonFreeAgency(snapshot, {
    seed: hotSeatOffseasonSeed(state.runSeed, state.seasonYear),
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
    expiryProbabilities: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 0 },
    gmAssignments: toTradeGmAssignments(state),
    playoffResultByTeam: hotSeatPlayoffResultsByTeam(state),
    precomputedPatienceByPlayerId: Object.fromEntries(
      state.players.map((player) => [player.playerId as string, player.starPatience]),
    ),
    birdIncumbentPolicy: CONTENT_BIRD_INCUMBENT_POLICY,
  });
  const existingById = new Map(state.players.map((player) => [player.playerId, player]));
  const signingById = new Map(result.signings.map((entry) => [entry.playerId, entry]));
  const extensionById = new Map(result.extensions.map((entry) => [entry.playerId, entry]));
  const optionById = new Map(result.optionDecisions.map((entry) => [entry.playerId, entry]));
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
      noTradeClauseEligible: isNoTradeClauseEligible({
        age: existing.age,
        draftYear: existing.draftYear,
        birdRights: true,
        seasonYear: state.seasonYear,
      }),
    });
    nextPlayers.push({
      ...existing,
      teamId: finalPlayer.teamId,
      contract,
      starPatience:
        finalPlayer.teamId !== existing.teamId
          ? hotSeatPatienceAfterTeamMove(existing.starPatience)
          : existing.starPatience,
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
    stage: 'completed',
    delegated: true,
    pendingOptions: [],
    freeAgents: [],
    userOffers: [],
  };
  syncHotSeatCoaching(state);
  ensureHealthForRoster(state);
  runHotSeatOffseasonAiTrades(state);
  return {
    optionDecisionCount: result.optionDecisions.length,
    extensionCount: result.extensions.length,
    signingCount: result.signings.length,
    unsignedCount: result.unsignedPlayerIds.length,
  };
}
