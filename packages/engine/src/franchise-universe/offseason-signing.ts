import { teamNameOf } from './systems/util.ts';
import { UNIVERSE_MAX_ROSTER_SIZE, offseasonSigningSchema } from '@hoop-rush/data-contracts';
import type {
  FranchiseId,
  UniverseOffseasonFreeAgent,
  UniverseOffseasonState,
  UniversePlayer,
  UniverseState,
  OffseasonContractOffer,
  OffseasonContractType,
  OffseasonSigning,
  OffseasonWave,
  OffseasonWaveSummary,
  PlayerId,
} from '@hoop-rush/data-contracts';
import {
  buildContractOffer,
  contractYearlySalariesFor,
  evaluateFreeAgentOffers,
  maxRaisePercentForContractType,
  offseasonCapRulesFor,
} from '../offseason/index.ts';
import type { FreeAgentOfferCandidate } from '../offseason/index.ts';
import { OFFSEASON_WAVE_ORDER, isRestrictedFreeAgent, rosterNeedFor } from '../offseason/market.ts';
import { staffAggressivenessOf } from './automation-settings.ts';
import { universeHardCapViolationMessage, universeTeamPayrollDollars } from './hard-cap.ts';
import { universePatienceAfterTeamMove } from './patience.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { addPlayerToFreeAgentPool, restorePlayerHealthToTeam } from './roster.ts';
import { syncUniverseCoaching } from './state.ts';
import { compareIds } from './util.ts';
import { _currentWaveOf, _nextSeasonKeyOf } from './offseason-session.ts';
import { offerIdFor } from '../offseason/market.ts';
import {
  UNIVERSE_FREE_AGENCY_DAY_LIMIT,
  _RFA_MIN_MATCH_PATIENCE,
  _freeAgencyDayOf,
  _freeAgentPlayerOf,
  _negotiationOf,
  _payscaleForTeam,
  _persistRolePromise,
  _rosterRolePlayers,
  _standardSlotCountFor,
  _teamOf,
  _upsertNegotiation,
} from './offseason-session-support.ts';
import { _generateOfferForTeam, _offerEvaluationCandidate, _tradePlayerFromEntry } from './offseason-offers.ts';
import { _legalityForUserOffer, _userOfferResult } from './offseason-user-offer.ts';
import { rebuildRushSigningRestrictionRejection } from './variants/rebuild-rush/restrictions.ts';

export function _computeSignedPlayer(
  fa: UniverseOffseasonFreeAgent,
  teamId: FranchiseId,
  contract: OffseasonContractOffer,
  nextSeasonKey: UniverseState['seasonKey'],
): UniversePlayer {
  const base = _freeAgentPlayerOf(fa);
  return {
    ...base,
    teamId,
    starPatience: teamId !== fa.incumbentTeamId ? universePatienceAfterTeamMove(base.starPatience) : base.starPatience,
    contract: {
      salaryDollars: contract.firstYearSalaryDollars,
      yearsRemaining: contract.years,
      optionType: contract.option,
      rookieScale: contract.contractType === 'rookie-scale',
      birdRights: contract.contractType === 'bird-rights',
      contractType: contract.contractType,
      signedSeasonKey: nextSeasonKey,
      salaryScheduleDollars: contractYearlySalariesFor(contract.firstYearSalaryDollars, contract.years, contract.raisePercent ?? 0),
      ...(contract.raisePercent === undefined ? {} : { annualRaisePercent: contract.raisePercent }),
      ...(contract.noTradeClause === true ? { noTradeClause: true } : {}),
    },
  };
}

function resolveFreeAgentSigning(input: {
  state: UniverseState;
  session: UniverseOffseasonState;
  fa: UniverseOffseasonFreeAgent;
  wave: OffseasonWave;
  offers: readonly FreeAgentOfferCandidate[];
  nextSeasonKey: UniverseState['seasonKey'];
}): { signing: OffseasonSigning; offersConsidered: number } | null {
  const { state, session, fa, wave, offers, nextSeasonKey } = input;
  if (offers.length === 0) return null;
  const player = _tradePlayerFromEntry(fa);
  const evaluation = evaluateFreeAgentOffers({
    player: {
      playerId: fa.player.playerId,
      displayName: fa.player.displayName,
      age: player.age,
      overall: player.overall,
      motivation: fa.motivation,
      incumbentTeamId: fa.incumbentTeamId,
      franchisePatience: fa.franchisePatience,
      expectedAnnualSalaryDollars: fa.expectedSalaryDollars,
    },
    offers,
  });
  let winningOffer = evaluation.winningOffer;
  let winningTeamId = evaluation.winningTeamId;
  if (winningOffer === null || winningTeamId === null) return null;
  let runnerUpTeamId = evaluation.runnerUpTeamId;
  let runnerUpTeamName = evaluation.runnerUpTeamName;
  let runnerUpContract = evaluation.runnerUpOffer;
  let signingReason = evaluation.reason;
  const incumbentTeam = _teamOf(state, fa.incumbentTeamId);
  if (
    winningTeamId !== incumbentTeam.teamId &&
    isRestrictedFreeAgent({ player, birdRights: fa.birdRights }) &&
    _standardSlotCountFor(state, incumbentTeam.teamId) < UNIVERSE_MAX_ROSTER_SIZE &&
    fa.franchisePatience >= _RFA_MIN_MATCH_PATIENCE
  ) {
    const poisonPillLimit =
      player.overall >= 82
        ? offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear).maxSalaryDollars
        : Math.round(fa.expectedSalaryDollars * 1.28);
    const incumbentScale = _payscaleForTeam(state, session, incumbentTeam.teamId);
    const canMatchTool =
      player.contract.rookieScale || (fa.birdRights && incumbentScale.capSheet.birdRightsFreeAgentIds.includes(fa.player.playerId));
    const underCapRoom =
      incumbentScale.capSheet.tier === 'under-cap' && winningOffer.firstYearSalaryDollars <= incumbentScale.capSheet.capSpaceDollars;
    const matchTool: OffseasonContractType | null = canMatchTool ? 'bird-rights' : underCapRoom ? 'cap-space' : null;
    const projectedIncumbentPayroll = universeTeamPayrollDollars(state, incumbentTeam.teamId) + winningOffer.firstYearSalaryDollars;
    const matchHardCapViolation = universeHardCapViolationMessage(state, incumbentTeam.teamId, projectedIncumbentPayroll);
    if (matchTool !== null && winningOffer.firstYearSalaryDollars <= poisonPillLimit && matchHardCapViolation === null) {
      const winnerTeamName = teamNameOf(state, winningTeamId);
      const matchRaise =
        winningOffer.raisePercent === undefined
          ? undefined
          : Math.min(winningOffer.raisePercent, maxRaisePercentForContractType(matchTool));
      const matchedOffer = buildContractOffer({
        offerId: offerIdFor(wave, incumbentTeam.teamId, fa.player.playerId, matchTool),
        teamId: incumbentTeam.teamId,
        playerId: fa.player.playerId,
        contractType: matchTool,
        firstYearSalaryDollars: winningOffer.firstYearSalaryDollars,
        years: winningOffer.years,
        option: winningOffer.option,
        ...(matchRaise === undefined ? {} : { raisePercent: matchRaise }),
        ...(winningOffer.noTradeClause === true ? { noTradeClause: true } : {}),
      });
      runnerUpTeamId = winningTeamId;
      runnerUpTeamName = winnerTeamName;
      runnerUpContract = winningOffer;
      winningOffer = matchedOffer;
      winningTeamId = incumbentTeam.teamId;
      signingReason = `Restricted Free Agent: ${incumbentTeam.displayName} matched ${winnerTeamName}'s $${(runnerUpContract.guaranteedDollars / 1_000_000).toFixed(1)}M offer sheet to retain ${fa.player.displayName}.`;
    }
  }
  const winnerTeam = _teamOf(state, winningTeamId);
  const signing = offseasonSigningSchema.parse({
    playerId: fa.player.playerId,
    displayName: fa.player.displayName,
    overall: player.overall,
    age: player.age,
    positions: player.positions,
    motivation: fa.motivation,
    wave,
    incumbentTeamId: fa.incumbentTeamId,
    teamId: winnerTeam.teamId,
    teamName: winnerTeam.displayName,
    contract: winningOffer,
    runnerUpTeamId,
    runnerUpTeamName,
    runnerUpContract,
    playerScore: evaluation.winningScore?.totalScore ?? 0,
    runnerUpScore: evaluation.runnerUpScore?.totalScore ?? null,
    reason: signingReason,
    offersConsidered: offers.length,
  });
  const existingPlayer = state.players.find((entry) => entry.playerId === fa.player.playerId);
  if (existingPlayer === undefined) {
    state.players.push(_computeSignedPlayer(fa, winnerTeam.teamId, winningOffer, nextSeasonKey));
    restorePlayerHealthToTeam(state, winnerTeam.teamId, fa.player.playerId, fa.incumbentTeamId);
  }
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  session.signings.push(signing);
  const matchedIncumbent = signingReason.startsWith('Restricted Free Agent:');
  session.dailySignings = [
    ...(session.dailySignings ?? []),
    {
      playerId: fa.player.playerId,
      day: _freeAgencyDayOf(session),
      teamId: winnerTeam.teamId,
      kind: matchedIncumbent ? 'rfa-match' : 'signing',
    },
  ];
  const negotiation = _negotiationOf(session, fa.player.playerId);
  if (negotiation !== null) {
    const userWon = winnerTeam.teamId === state.userTeamId;
    if (userWon && negotiation.rolePromise !== undefined) {
      _persistRolePromise(state, fa.player.playerId, negotiation.rolePromise);
    }
    _upsertNegotiation(session, {
      ...negotiation,
      status: userWon ? 'won' : matchedIncumbent ? 'matched' : 'lost',
      lastDay: _freeAgencyDayOf(session),
      counterAsk: userWon ? undefined : negotiation.counterAsk,
      agentNote: userWon
        ? `Signed with ${winnerTeam.displayName}: ${signingReason}`
        : matchedIncumbent
          ? `${fa.incumbentTeamName} matched the offer sheet to keep ${fa.player.displayName}.`
          : `Signed with ${winnerTeam.displayName}: ${signingReason}`,
    });
  }
  return { signing, offersConsidered: offers.length };
}

export function _autoUserBidsForWave(state: UniverseState, session: UniverseOffseasonState, wave: OffseasonWave): void {
  const userTeam = _teamOf(state, state.userTeamId);
  // Staff bids like a front office, not a fantasy waiver wire: the best
  // available talent *for the holes this roster actually has*, timed to
  // the club's window. A rebuilding club does not chase a 34-year-old
  // name over a 24-year-old who fills the starting five; a contender
  // does not spend its one star-wave bid on a developmental stash.
  const userRoster = state.players.filter((player) => player.teamId === state.userTeamId);
  const roleRoster = _rosterRolePlayers(userRoster);
  const plan = state.livingAi?.organizationalPlans?.find((entry) => entry.teamId === state.userTeamId) ?? null;
  const topEightAverage =
    userRoster.length === 0
      ? 70
      : [...userRoster]
          .map((player) => player.summaryRatings.overallRating)
          .sort((left, right) => right - left)
          .slice(0, 8)
          .reduce((sum, value) => sum + value, 0) / Math.min(8, userRoster.length);
  const windowMode: 'rebuild' | 'contend' | 'even' =
    plan !== null
      ? plan.direction === 'build-around-youth' || plan.direction === 'cap-reset'
        ? 'rebuild'
        : plan.direction === 'contend-now'
          ? 'contend'
          : 'even'
      : topEightAverage >= 82
        ? 'contend'
        : topEightAverage < 79
          ? 'rebuild'
          : 'even';
  const bidNeedWeight = staffAggressivenessOf(state).bidNeedWeight;
  const bidScoreOf = (fa: UniverseOffseasonFreeAgent): number => {
    const player = fa.player;
    const overall = player.summaryRatings.overallRating;
    const need = rosterNeedFor({ overall: Math.round(overall), positions: [...player.positions.playable] }, roleRoster);
    let score = overall + need * bidNeedWeight;
    if (windowMode === 'rebuild') {
      if (player.age <= 24) score += 3;
      if (player.age >= 32) score -= 4;
      if (player.age <= 23 && player.potentialOverall - overall >= 6) score += 2;
    } else if (windowMode === 'contend') {
      if (overall >= 78) score += 3;
      if (overall < 72) score -= 3;
    }
    return score;
  };
  const candidates = session.freeAgents
    .filter(
      (fa) =>
        !session.signings.some((signing) => signing.playerId === fa.player.playerId) &&
        (wave === 'wave-3-roster-fill' ? true : fa.wave === wave),
    )
    .sort(
      (left, right) =>
        bidScoreOf(right) - bidScoreOf(left) ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        left.player.age - right.player.age ||
        compareIds(left.player.playerId, right.player.playerId),
    );
  const maxBids = wave === 'wave-3-roster-fill' ? 2 : 1;
  let bids = 0;
  for (const fa of candidates) {
    if (bids >= maxBids) break;
    if (session.signings.some((signing) => signing.playerId === fa.player.playerId)) continue;
    const offer = _generateOfferForTeam({ state, session, fa, wave, teamId: state.userTeamId, personality: userTeam.gmPersonality });
    if (offer === null) continue;
    const restrictionRejection = rebuildRushSigningRestrictionRejection(state, fa.player, {
      isExternal: fa.incumbentTeamId !== state.userTeamId,
      salaryDollars: Math.max(...contractYearlySalariesFor(offer.firstYearSalaryDollars, offer.years, offer.raisePercent ?? 0)),
    });
    if (restrictionRejection !== null) continue;
    const interest = _userOfferResult(state, session, fa, offer, []);
    if (interest.interestLabel === 'cold' && bids > 0) continue;
    session.userOffers = session.userOffers.filter(
      (entry) => !(entry.teamId === state.userTeamId && entry.playerId === fa.player.playerId),
    );
    session.userOffers.push(offer);
    bids += 1;
  }
}

export function _waveCandidates(state: UniverseState, session: UniverseOffseasonState, wave: OffseasonWave): UniverseOffseasonFreeAgent[] {
  void state;
  return session.freeAgents
    .filter(
      (fa) =>
        !session.signings.some((signing) => signing.playerId === fa.player.playerId) &&
        (wave === 'wave-3-roster-fill' ? true : fa.wave === wave),
    )
    .sort((left, right) => {
      const leftOverall = left.player.summaryRatings.overallRating;
      const rightOverall = right.player.summaryRatings.overallRating;
      if (rightOverall !== leftOverall) return rightOverall - leftOverall;
      if (left.player.age !== right.player.age) return left.player.age - right.player.age;
      return compareIds(left.player.playerId, right.player.playerId);
    });
}

export function _processedIdsOf(session: UniverseOffseasonState): Set<string> {
  return new Set(session.dayProcessedPlayerIds ?? []);
}

function progressForWave(session: UniverseOffseasonState, wave: OffseasonWave): NonNullable<UniverseOffseasonState['waveProgress']> {
  if (session.waveProgress?.wave === wave) return session.waveProgress;
  const progress = { wave, processedCount: 0, offerCount: 0, signingCount: 0, totalGuaranteedDollars: 0 };
  session.waveProgress = progress;
  return progress;
}

function completeWave(
  state: UniverseState,
  session: UniverseOffseasonState,
  wave: OffseasonWave,
  progress: NonNullable<UniverseOffseasonState['waveProgress']>,
  candidateCount: number,
): void {
  const summary: OffseasonWaveSummary = {
    wave,
    freeAgentCount: candidateCount,
    offerCount: progress.offerCount,
    signingCount: progress.signingCount,
    totalGuaranteedDollars: progress.totalGuaranteedDollars,
  };
  session.waves.push(summary);
  session.waveProgress = undefined;
  const wavePlayerIds = new Set(
    session.freeAgents.filter((fa) => wave === 'wave-3-roster-fill' || fa.wave === wave).map((fa) => fa.player.playerId),
  );
  session.userOffers = session.userOffers.filter((offer) => !wavePlayerIds.has(offer.playerId));
  const signedIds = new Set(session.signings.map((signing) => signing.playerId));
  const unsigned = session.freeAgents
    .filter((fa) => !signedIds.has(fa.player.playerId))
    .sort((left, right) => compareIds(left.player.playerId, right.player.playerId));
  session.unsignedPlayerIds = unsigned.map((fa) => fa.player.playerId);
  if (session.waves.length >= OFFSEASON_WAVE_ORDER.length) {
    session.stage = 'completed';
    session.completed = true;
    session.pendingOptions = [];
    // Flush unsigned players into the persistent free-agent pool immediately
    // so annual progression ages, develops/regresses, and retires them.
    for (const fa of unsigned) {
      addPlayerToFreeAgentPool(state, {
        ...fa.player,
        rosterSlot: 'standard' as const,
        tenDayExpiresAtSlot: null,
        consecutiveTenDayStints: 0,
        tenDayTeamId: null,
      });
    }
  }
}

function resolveFreeAgentsChunk(
  state: UniverseState,
  session: UniverseOffseasonState,
  wave: OffseasonWave,
  candidates: readonly UniverseOffseasonFreeAgent[],
): { offerCount: number; signingCount: number; totalGuaranteedDollars: number } {
  let offerCount = 0;
  let signingCount = 0;
  let totalGuaranteedDollars = 0;
  const nextSeasonKey = _nextSeasonKeyOf(state);
  for (const fa of candidates) {
    if (session.signings.some((signing) => signing.playerId === fa.player.playerId)) continue;
    const offers: FreeAgentOfferCandidate[] = [];
    const aiTeams = state.teams
      .filter((team) => team.teamId !== state.userTeamId)
      .sort((left, right) => compareIds(left.teamId, right.teamId));
    for (const team of aiTeams) {
      const offer = _generateOfferForTeam({ state, session, fa, wave, teamId: team.teamId, personality: team.gmPersonality });
      if (offer === null) continue;
      offers.push(_offerEvaluationCandidate({ state, fa, offer, teamId: team.teamId }));
    }
    const storedUserOffer = [...session.userOffers]
      .reverse()
      .find((offer) => offer.teamId === state.userTeamId && offer.playerId === fa.player.playerId);
    if (storedUserOffer !== undefined) {
      const { offer, legality } = _legalityForUserOffer(state, session, fa, {
        contractType: storedUserOffer.contractType,
        firstYearSalaryDollars: storedUserOffer.firstYearSalaryDollars,
        years: storedUserOffer.years,
        option: storedUserOffer.option,
        ...(storedUserOffer.raisePercent === undefined ? {} : { raisePercent: storedUserOffer.raisePercent }),
        ...(storedUserOffer.noTradeClause === undefined ? {} : { noTradeClause: storedUserOffer.noTradeClause }),
      });
      if (legality.legal) {
        const promise = _negotiationOf(session, fa.player.playerId)?.rolePromise;
        offers.push(
          _offerEvaluationCandidate({ state, fa, offer, teamId: state.userTeamId, ...(promise === undefined ? {} : { promise }) }),
        );
      }
    }
    offerCount += offers.length;
    const resolved = resolveFreeAgentSigning({ state, session, fa, wave, offers, nextSeasonKey });
    if (resolved !== null) {
      signingCount += 1;
      totalGuaranteedDollars += resolved.signing.contract.guaranteedDollars;
    }
  }
  return { offerCount, signingCount, totalGuaranteedDollars };
}

export function _advanceOneFreeAgencyDay(
  state: UniverseState,
  session: UniverseOffseasonState,
): { wave: OffseasonWave; day: number; signingCount: number; processedCount: number; waveCompleted: boolean; completed: boolean } {
  const wave = _currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: no free-agency wave remaining');
  const day = _freeAgencyDayOf(session) + 1;
  session.freeAgencyDay = day;
  const progress = progressForWave(session, wave);
  const processed = _processedIdsOf(session);
  const remaining = _waveCandidates(state, session, wave).filter((fa) => !processed.has(fa.player.playerId));
  const chunk = remaining.slice(0, UNIVERSE_FREE_AGENCY_DAY_LIMIT);
  const counts =
    chunk.length === 0
      ? { offerCount: 0, signingCount: 0, totalGuaranteedDollars: 0 }
      : resolveFreeAgentsChunk(state, session, wave, chunk);
  progress.processedCount += chunk.length;
  progress.offerCount += counts.offerCount;
  progress.signingCount += counts.signingCount;
  progress.totalGuaranteedDollars += counts.totalGuaranteedDollars;
  const nextProcessed = new Set(processed);
  for (const fa of chunk) nextProcessed.add(fa.player.playerId);
  session.dayProcessedPlayerIds = [...nextProcessed].sort(compareIds) as PlayerId[];
  const stillRemaining = _waveCandidates(state, session, wave).filter((fa) => !nextProcessed.has(fa.player.playerId));
  let waveCompleted = false;
  if (stillRemaining.length === 0) {
    completeWave(state, session, wave, progress, progress.processedCount);
    waveCompleted = true;
  }
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return { wave, day, signingCount: counts.signingCount, processedCount: chunk.length, waveCompleted, completed: session.completed };
}
