import {
  UNIVERSE_MAX_ROSTER_SIZE,
  type UniverseContract,
  type UniversePlayer,
  type UniverseState,
  type OffseasonExtension,
  type OffseasonOptionDecision,
  type OffseasonSigning,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  CONTENT_BIRD_INCUMBENT_POLICY,
  contractYearlySalariesFor,
  isNoTradeClauseEligible,
  runOffseasonFreeAgency,
} from '../../offseason/index.ts';
import { ensureUniverseAwardsLocks } from '../awards.ts';
import { toTradeGmAssignments, toTradeLeagueSnapshot } from '../projections.ts';
import { ensureHealthForRoster } from './game-sim.ts';
import { applyUniverseStarPatience, universePatienceAfterTeamMove, universePlayoffResultsByTeam } from '../patience.ts';
import { addPlayerToFreeAgentPool, restorePlayerHealthToTeam } from '../roster.ts';
import { universeHardCapViolationMessage, universeTeamPayrollDollars } from '../hard-cap.ts';
import { runUniverseOffseasonAiTrades } from '../ai-gm.ts';
import { syncUniverseCoaching } from '../state.ts';
import { universeOffseasonSeed } from '../seeds.ts';
import { compareIds, seasonKeyForYear } from '../util.ts';
import {
  rebuildRushProtectedPlayers,
  rebuildRushProtectedRenewalContract,
  rebuildRushProtectedRenewalReason,
  type RebuildRushProtectedPlayer,
} from '../variants/rebuild-rush/protection.ts';

function contractForPlayer(input: {
  existing: UniverseContract;
  finalSalaryDollars: number;
  finalYearsRemaining: number;
  nextSeasonKey: UniverseState['seasonKey'];
  signing?: OffseasonSigning | undefined;
  extension?: OffseasonExtension | undefined;
  optionDecision?: OffseasonOptionDecision | undefined;
  rookieScale: boolean;
  birdRights: boolean;
  noTradeClauseEligible?: boolean;
}): UniverseContract {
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
      salaryScheduleDollars: contractYearlySalariesFor(offer.firstYearSalaryDollars, offer.years, offer.raisePercent ?? 0),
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
      ...(existing.noTradeClause === true || input.noTradeClauseEligible === true ? { noTradeClause: true } : {}),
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
      ...(existing.salaryScheduleDollars === undefined ? {} : { salaryScheduleDollars: [input.finalSalaryDollars] }),
    };
  }
  return { ...existing, salaryDollars: input.finalSalaryDollars, yearsRemaining: input.finalYearsRemaining };
}

export function advanceUniverseOffseason(state: UniverseState): {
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
  ensureUniverseAwardsLocks(state);
  const nextSeasonKey = seasonKeyForYear(state.seasonYear + 1);
  applyUniverseStarPatience(state);
  const careerEndingPlayers = state.players.filter(
    (player) => state.season.health[player.teamId]?.players[player.playerId]?.careerEnding === true,
  );
  const careerEndingIds = new Set(careerEndingPlayers.map((player) => player.playerId as string));
  const snapshot = toTradeLeagueSnapshot({
    ...state,
    players: careerEndingIds.size === 0 ? state.players : state.players.filter((player) => !careerEndingIds.has(player.playerId)),
  });
  const result = runOffseasonFreeAgency(snapshot, {
    seed: universeOffseasonSeed(state.runSeed, state.seasonYear),
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    rosterMaxSize: UNIVERSE_MAX_ROSTER_SIZE,
    expiryProbabilities: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 0 },
    gmAssignments: toTradeGmAssignments(state),
    playoffResultByTeam: universePlayoffResultsByTeam(state),
    precomputedPatienceByPlayerId: Object.fromEntries(state.players.map((player) => [player.playerId as string, player.starPatience])),
    birdIncumbentPolicy: CONTENT_BIRD_INCUMBENT_POLICY,
  });
  const existingById = new Map(state.players.map((player) => [player.playerId, player]));
  const signingById = new Map(result.signings.map((entry) => [entry.playerId, entry]));
  const extensionById = new Map(result.extensions.map((entry) => [entry.playerId, entry]));
  const optionById = new Map(result.optionDecisions.map((entry) => [entry.playerId, entry]));
  // The direct simulator knows nothing about Rebuild Rush retention mandates,
  // so protected players are guaranteed back onto their incumbent roster here:
  // signed away, option-declined, or simply unsigned by the generic sim all
  // roll into the one-year renewal instead of leaving.
  const protectedById = new Map<string, RebuildRushProtectedPlayer>(
    rebuildRushProtectedPlayers(state).map((entry) => [entry.playerId, entry] as const),
  );
  const guaranteedIds = new Set<string>();
  const protectedRenewals: NonNullable<UniverseState['offseason']>['protectedRenewals'] = [];
  const recordGuarantee = (entry: RebuildRushProtectedPlayer, player: UniversePlayer): void => {
    guaranteedIds.add(player.playerId as string);
    const teamName = state.teams.find((team) => team.teamId === player.teamId)?.displayName ?? player.teamId;
    protectedRenewals?.push({
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      teamName,
      salaryDollars: player.contract.salaryDollars,
      reason: rebuildRushProtectedRenewalReason(entry, teamName, player.contract.salaryDollars),
    });
  };
  const nextPlayers: UniversePlayer[] = [];
  for (const finalPlayer of result.finalPlayers) {
    const existing = existingById.get(finalPlayer.playerId);
    if (existing === undefined) continue;
    const signing = signingById.get(finalPlayer.playerId);
    const extension = extensionById.get(finalPlayer.playerId);
    const optionDecision = optionById.get(finalPlayer.playerId);
    const protectedEntry = protectedById.get(finalPlayer.playerId as string);
    const signedAway = signing !== undefined && signing.teamId !== existing.teamId;
    const optionDeclined = optionDecision !== undefined && !optionDecision.exercised;
    const mustGuarantee = protectedEntry !== undefined && (finalPlayer.teamId !== existing.teamId || signedAway || optionDeclined);
    const contract = mustGuarantee
      ? rebuildRushProtectedRenewalContract(existing, nextSeasonKey)
      : contractForPlayer({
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
      teamId: mustGuarantee ? existing.teamId : finalPlayer.teamId,
      contract,
      starPatience:
        !mustGuarantee && finalPlayer.teamId !== existing.teamId
          ? universePatienceAfterTeamMove(existing.starPatience)
          : existing.starPatience,
    });
    if (mustGuarantee && protectedEntry !== undefined) {
      recordGuarantee(protectedEntry, existing);
    }
    if (!mustGuarantee && finalPlayer.teamId !== existing.teamId) {
      restorePlayerHealthToTeam(state, finalPlayer.teamId, existing.playerId, existing.teamId);
    }
  }
  for (const protectedEntry of protectedById.values()) {
    const existing = existingById.get(protectedEntry.playerId as PlayerId);
    if (existing === undefined) continue;
    if (nextPlayers.some((entry) => entry.playerId === existing.playerId)) continue;
    if (careerEndingIds.has(existing.playerId as string)) continue;
    nextPlayers.push({ ...existing, contract: rebuildRushProtectedRenewalContract(existing, nextSeasonKey) });
    recordGuarantee(protectedEntry, existing);
  }
  for (const injuredPlayer of careerEndingPlayers) {
    if (!nextPlayers.some((entry) => entry.playerId === injuredPlayer.playerId)) {
      nextPlayers.push(injuredPlayer);
    }
  }
  const priorPlayers = [...state.players];
  const keptIds = new Set(nextPlayers.map((player) => player.playerId as string));
  const unsignedPlayers = priorPlayers
    .filter((player) => !keptIds.has(player.playerId) && !careerEndingIds.has(player.playerId))
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  const removedIds = unsignedPlayers.map((player) => player.playerId);
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  // Enforce hard-cap parity on any RFA match returned by the direct simulation
  // path: if matching violates the incumbent's upcoming-season lock, honor
  // the runner-up offer when present.
  const validatedSignings = result.signings.map((entry) => {
    if (guaranteedIds.has(entry.playerId as string)) return entry;
    if (!entry.reason.startsWith('Restricted Free Agent:')) return entry;
    const incumbentRosterPlayer = state.players.find((p) => p.playerId === entry.playerId);
    if (incumbentRosterPlayer === undefined || incumbentRosterPlayer.teamId !== entry.incumbentTeamId) return entry;
    const projectedPayroll = universeTeamPayrollDollars(state, entry.incumbentTeamId);
    if (universeHardCapViolationMessage(state, entry.incumbentTeamId, projectedPayroll) === null) return entry;
    if (entry.runnerUpTeamId !== null && entry.runnerUpContract !== null) {
      const fromTeamId = incumbentRosterPlayer.teamId;
      incumbentRosterPlayer.teamId = entry.runnerUpTeamId;
      incumbentRosterPlayer.contract = contractForPlayer({
        existing: incumbentRosterPlayer.contract,
        finalSalaryDollars: entry.runnerUpContract.firstYearSalaryDollars,
        finalYearsRemaining: entry.runnerUpContract.years,
        nextSeasonKey,
        signing: { ...entry, teamId: entry.runnerUpTeamId, contract: entry.runnerUpContract },
        rookieScale: entry.runnerUpContract.contractType === 'rookie-scale',
        birdRights: entry.runnerUpContract.contractType === 'bird-rights',
      });
      restorePlayerHealthToTeam(state, entry.runnerUpTeamId, incumbentRosterPlayer.playerId, fromTeamId);
      return {
        ...entry,
        teamId: entry.runnerUpTeamId,
        teamName: entry.runnerUpTeamName ?? entry.runnerUpTeamId,
        contract: entry.runnerUpContract,
        reason: `Signed with ${entry.runnerUpTeamName ?? entry.runnerUpTeamId} (incumbent could not match under hard cap).`,
      };
    }
    return entry;
  });
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  // Move every unsigned player into the persistent free-agent pool right away
  // so annual progression ages them and none disappear at rollover.
  for (const player of unsignedPlayers) {
    addPlayerToFreeAgentPool(state, {
      ...player,
      rosterSlot: 'standard' as const,
      tenDayExpiresAtSlot: null,
      consecutiveTenDayStints: 0,
      tenDayTeamId: null,
    });
  }
  const guaranteedSignings = validatedSignings.filter((entry) => !guaranteedIds.has(entry.playerId as string));
  const guaranteedOptionDecisions = result.optionDecisions.map((entry) => {
    const protectedEntry = protectedById.get(entry.playerId as string);
    if (protectedEntry !== undefined && guaranteedIds.has(entry.playerId as string) && !entry.exercised) {
      return { ...entry, exercised: true, reason: rebuildRushProtectedRenewalReason(protectedEntry, entry.teamName, entry.salaryDollars) };
    }
    return { ...entry };
  });
  const guaranteedUnsignedIds = [...new Set([...(result.unsignedPlayerIds as PlayerId[]), ...removedIds])]
    .filter((id) => !guaranteedIds.has(id as string))
    .sort(compareIds);
  const guaranteedExpiredIds = (result.expiredPlayerIds as PlayerId[]).filter((id) => !protectedById.has(id as string));
  state.offseason = {
    optionDecisions: guaranteedOptionDecisions,
    extensions: result.extensions.map((entry) => ({ ...entry })),
    signings: guaranteedSignings.map((entry) => ({ ...entry })),
    waves: result.waves.map((entry) => ({ ...entry })),
    expiredPlayerIds: guaranteedExpiredIds,
    unsignedPlayerIds: guaranteedUnsignedIds,
    ...(protectedRenewals !== undefined && protectedRenewals.length > 0 ? { protectedRenewals } : {}),
    completed: true,
    stage: 'completed',
    delegated: true,
    pendingOptions: [],
    freeAgents: [],
    userOffers: [],
  };
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  runUniverseOffseasonAiTrades(state);
  return {
    optionDecisionCount: result.optionDecisions.length,
    extensionCount: result.extensions.length,
    signingCount: guaranteedSignings.length,
    unsignedCount: guaranteedUnsignedIds.length,
  };
}
