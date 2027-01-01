import { UNIVERSE_MAX_ROSTER_SIZE, universeOfferInterestSchema } from '@hoop-rush/data-contracts';
import type {
  UniverseOffseasonFreeAgent,
  UniverseOffseasonState,
  UniverseOfferInterest,
  UniverseRolePromise,
  UniverseState,
  OffseasonContractOffer,
} from '@hoop-rush/data-contracts';
import {
  buildContractOffer,
  contractYearlySalariesFor,
  counterOfferForFreeAgent,
  evaluateFreeAgentOffers,
  evaluateOfferLegality,
  projectRoleForPlayer,
  yearsOfServiceForPlayer,
} from '../offseason/index.ts';
import type { FreeAgentOfferCandidate } from '../offseason/index.ts';
import { isRestrictedFreeAgent } from '../offseason/market.ts';
import { universeHardCapViolationMessage } from './hard-cap.ts';
import { compareIds, round1 } from './util.ts';
import { offerIdFor } from '../offseason/market.ts';
import { _payscaleForTeam, _promiseFromInput, _rosterRolePlayers, _standardSlotCountFor } from './offseason-session-support.ts';
import { rebuildRushSigningRestrictionRejection } from './variants/rebuild-rush/restrictions.ts';
import type { UniverseFreeAgentOfferInput } from './offseason-session-support.ts';
import { _generateOfferForTeam, _offerEvaluationCandidate, _tradePlayerFromEntry } from './offseason-offers.ts';

function evaluateUserOfferDetailed(
  state: UniverseState,
  session: UniverseOffseasonState,
  fa: UniverseOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  legalityViolations: readonly { code: string; message: string }[],
  promise?: UniverseRolePromise,
): { interest: UniverseOfferInterest; evaluation: ReturnType<typeof evaluateFreeAgentOffers>; userWins: boolean } {
  const candidates: FreeAgentOfferCandidate[] = [];
  for (const team of [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId))) {
    if (team.teamId === state.userTeamId) continue;
    const aiOffer = _generateOfferForTeam({ state, session, fa, wave: fa.wave, teamId: team.teamId, personality: team.gmPersonality });
    if (aiOffer === null) continue;
    candidates.push(_offerEvaluationCandidate({ state, fa, offer: aiOffer, teamId: team.teamId }));
  }
  const legal = legalityViolations.length === 0;
  let userCandidate: FreeAgentOfferCandidate | null = null;
  if (legal) {
    userCandidate = _offerEvaluationCandidate({
      state,
      fa,
      offer,
      teamId: state.userTeamId,
      ...(promise === undefined ? {} : { promise }),
    });
    candidates.push(userCandidate);
  }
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
    offers: candidates,
  });
  const evaluated = evaluation.evaluated;
  const userEntry = evaluated.find((entry) => entry.team.teamId === state.userTeamId);
  const rank = userEntry === undefined ? evaluated.length + 1 : evaluated.indexOf(userEntry) + 1;
  const winner = evaluated[0];
  const userWins = winner !== undefined && winner.team.teamId === state.userTeamId && userEntry !== undefined;
  const interestScore = round1(userEntry?.score.totalScore ?? 0);
  const winnerScore = round1(winner?.score.totalScore ?? 0);
  const interestLabel: UniverseOfferInterest['interestLabel'] = !legal
    ? 'cold'
    : userWins
      ? 'frontrunner'
      : rank <= 2 && interestScore >= winnerScore * 0.85
        ? 'strong'
        : rank <= Math.max(2, Math.ceil(evaluated.length / 2))
          ? 'warm'
          : 'cold';
  const rival = userWins ? evaluated[1] : evaluated.find((entry) => entry.team.teamId !== state.userTeamId);
  const baseSummary = !legal
    ? (legalityViolations[0]?.message ?? 'Offer is not legal.')
    : userWins
      ? `Frontrunner: ${evaluation.reason}`
      : `Behind ${winner?.team.displayName ?? 'the field'} (${interestScore.toFixed(1)} vs ${winnerScore.toFixed(1)}).`;
  const restricted = isRestrictedFreeAgent({ player: _tradePlayerFromEntry(fa), birdRights: fa.birdRights });
  const summary =
    legal && restricted && fa.incumbentTeamId !== state.userTeamId
      ? `${baseSummary} Restricted free agent: ${fa.incumbentTeamName} can match this sheet.`
      : baseSummary;
  const interest = universeOfferInterestSchema.parse({
    legal,
    violations: legalityViolations.map((violation) => ({ code: violation.code, message: violation.message })),
    interestScore,
    interestLabel,
    summary: summary.slice(0, 320),
    rivalTeamId: rival?.team.teamId ?? null,
    rivalTeamName: rival?.team.displayName ?? null,
  });
  return { interest, evaluation, userWins };
}

export function _userOfferResult(
  state: UniverseState,
  session: UniverseOffseasonState,
  fa: UniverseOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  legalityViolations: readonly { code: string; message: string }[],
  promise?: UniverseRolePromise,
): UniverseOfferInterest {
  return evaluateUserOfferDetailed(state, session, fa, offer, legalityViolations, promise).interest;
}

export function _legalityForUserOffer(
  state: UniverseState,
  session: UniverseOffseasonState,
  fa: UniverseOffseasonFreeAgent,
  offerInput: UniverseFreeAgentOfferInput,
) {
  const offer = buildContractOffer({
    offerId: offerIdFor(fa.wave, state.userTeamId, fa.player.playerId, offerInput.contractType),
    teamId: state.userTeamId,
    playerId: fa.player.playerId,
    contractType: offerInput.contractType,
    firstYearSalaryDollars: offerInput.firstYearSalaryDollars,
    years: offerInput.years,
    option: offerInput.option,
    ...(offerInput.raisePercent === undefined ? {} : { raisePercent: offerInput.raisePercent }),
    ...(offerInput.noTradeClause === undefined ? {} : { noTradeClause: offerInput.noTradeClause }),
  });
  const { payrollDollars, capSheet, usedTools } = _payscaleForTeam(state, session, state.userTeamId);
  const player = _tradePlayerFromEntry(fa);
  const serviceYears = yearsOfServiceForPlayer({ age: player.age, yearsOfService: player.yearsOfService }, state.seasonYear);
  const legality = evaluateOfferLegality({
    capSheet,
    offer,
    player: {
      playerId: fa.player.playerId,
      age: player.age,
      overall: player.overall,
      incumbentTeamId: fa.incumbentTeamId,
      birdRights: fa.birdRights,
      yearsOfService: serviceYears,
      ...(fa.player.contract.rookieScalePick === undefined ? {} : { rookieScalePick: fa.player.contract.rookieScalePick }),
    },
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    usedTools,
    rosterSize: _standardSlotCountFor(state, state.userTeamId),
    rosterMaxSize: UNIVERSE_MAX_ROSTER_SIZE,
  });
  const hardCapMessage = universeHardCapViolationMessage(state, state.userTeamId, payrollDollars + offer.firstYearSalaryDollars);
  const maxAnnualSalaryDollars = Math.max(...contractYearlySalariesFor(offer.firstYearSalaryDollars, offer.years, offer.raisePercent ?? 0));
  const restrictionRejection = rebuildRushSigningRestrictionRejection(state, fa.player, {
    isExternal: fa.incumbentTeamId !== state.userTeamId,
    salaryDollars: maxAnnualSalaryDollars,
  });
  const extraViolations = [
    ...(hardCapMessage === null ? [] : [{ code: 'hard-cap-exceeded', message: hardCapMessage }]),
    ...(restrictionRejection === null ? [] : [{ code: restrictionRejection.code, message: restrictionRejection.message }]),
  ];
  return {
    offer,
    legality: extraViolations.length === 0 ? legality : { legal: false, violations: [...legality.violations, ...extraViolations] },
  };
}

export function evaluateUniverseFreeAgentOffer(
  state: UniverseState,
  playerId: string,
  offerInput: UniverseFreeAgentOfferInput,
): { offer: OffseasonContractOffer; interest: UniverseOfferInterest } {
  const session = state.offseason;
  if (session === null) {
    throw new Error('hot seat offseason: start the offseason session before evaluating offers');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === playerId);
  if (fa === undefined) throw new Error(`hot seat offseason: ${playerId} is not a free agent`);
  const { offer, legality } = _legalityForUserOffer(state, session, fa, offerInput);
  return {
    offer,
    interest: _userOfferResult(state, session, fa, offer, legality.violations, _promiseFromInput(state.userTeamId, offerInput)),
  };
}

export function _counterAskForBid(
  state: UniverseState,
  session: UniverseOffseasonState,
  fa: UniverseOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  promise: UniverseRolePromise | undefined,
): { interest: UniverseOfferInterest; counterAsk: ReturnType<typeof counterOfferForFreeAgent> | null; userWins: boolean } {
  const detailed = evaluateUserOfferDetailed(state, session, fa, offer, [], promise);
  if (detailed.userWins) return { interest: detailed.interest, counterAsk: null, userWins: true };
  const player = _tradePlayerFromEntry(fa);
  const rivalEntry = detailed.evaluation.evaluated.find((entry) => entry.team.teamId !== state.userTeamId);
  const userRole = projectRoleForPlayer(player, _rosterRolePlayers(state.players.filter((entry) => entry.teamId === state.userTeamId)));
  const counterAsk = counterOfferForFreeAgent({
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
    currentOffer: offer,
    rivalOffer: rivalEntry?.offer ?? null,
    projectedRole: userRole,
    ...(promise === undefined
      ? {}
      : { promisedRole: promise.role, ...(promise.minutes === undefined ? {} : { promisedMinutes: promise.minutes }) }),
  });
  return { interest: detailed.interest, counterAsk, userWins: false };
}
