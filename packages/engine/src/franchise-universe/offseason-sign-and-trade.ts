import { teamNameOf } from './systems/util.ts';
import { UNIVERSE_MAX_ROSTER_SIZE, universeOffseasonOfferResultSchema, offseasonSigningSchema } from '@hoop-rush/data-contracts';
import type {
  FranchiseId,
  UniverseOffseasonOfferResult,
  UniverseRoleExpectation,
  UniverseState,
  OffseasonContractOffer,
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonSigning,
  PlayerId,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  buildContractOffer,
  contractYearlySalariesFor,
  evaluateFreeAgentOffers,
  evaluateOfferLegality,
  formatOffseasonMoneyCompact,
  maxRaisePercentForContractType,
  offseasonCapRulesFor,
  yearsOfServiceForPlayer,
} from '../offseason/index.ts';
import { recordUniverseCareerEvent } from './career-history.ts';
import { universeTradeVerdict } from './trade-tools.ts';
import { universePatienceAfterTeamMove } from './patience.ts';
import { restorePlayerHealthToTeam } from './roster.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { syncUniverseCoaching } from './state.ts';
import { universeTeamPayrollDollars, signAndTradeHardCapLock, upsertHardCapLock } from './hard-cap.ts';
import { compareIds } from './util.ts';
import { _ensureSession, _nextSeasonKeyOf, universeOffseasonBoard } from './offseason-session.ts';
import { offerIdFor } from '../offseason/market.ts';
import {
  _freeAgencyDayOf,
  _negotiationOf,
  _payscaleForTeam,
  _persistRolePromise,
  _promiseFromInput,
  _upsertNegotiation,
} from './offseason-session-support.ts';
import type { UniverseFreeAgentOfferInput } from './offseason-session-support.ts';
import { _offerEvaluationCandidate, _tradePlayerFromEntry } from './offseason-offers.ts';
import { evaluateUniverseFreeAgentOffer } from './offseason-user-offer.ts';
import { _computeSignedPlayer, _processedIdsOf } from './offseason-signing.ts';
import { rebuildRushSigningRestrictionRejection } from './variants/rebuild-rush/restrictions.ts';
import { cloneUniverseState } from './clone-state.ts';

export interface UniverseSignAndTradeInput {
  readonly playerId: string;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOption;
  readonly outgoingPlayerIds: readonly string[];
  readonly outgoingAssetIds: readonly string[];
  readonly role?: UniverseRoleExpectation;
  readonly minutes?: number;
}

export interface UniverseSignAndTradeEvaluation {
  readonly legal: boolean;
  readonly violations: readonly { code: string; message: string }[];
  readonly incumbentTeamId: string;
  readonly incumbentTeamName: string;
  readonly contractType: OffseasonContractType | null;
  readonly consentUserScore: number | null;
  readonly consentIncumbentScore: number | null;
}

/**
 * Sign-and-trade legality: the incumbent signs the free agent (Bird Rights,
 * or cap space when under the cap), the player consents to the destination,
 * and the package clears the shared trade verdict — salary matching, partner
 * acceptance and roster bounds — plus two SNT-only aprons: the acquiring
 * club is hard-capped at the first apron and the incumbent stays under the
 * second. The new deal itself must be option-free.
 */
export function evaluateUniverseSignAndTrade(state: UniverseState, input: UniverseSignAndTradeInput): UniverseSignAndTradeEvaluation {
  const session = state.offseason;
  if (session === null) {
    throw new Error('hot seat offseason: start the offseason session before sign-and-trades');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === input.playerId);
  if (fa === undefined) {
    throw new Error(`hot seat offseason: ${input.playerId} is not a free agent`);
  }
  const incumbentTeamId = fa.incumbentTeamId;
  const incumbentTeamName = fa.incumbentTeamName;
  const violations: { code: string; message: string }[] = [];
  const add = (code: string, message: string): void => {
    if (!violations.some((entry) => entry.code === code && entry.message === message)) {
      violations.push({ code, message });
    }
  };
  if (incumbentTeamId === state.userTeamId) {
    add('snt-incumbent', 'Sign-and-trades move a player from his incumbent club — just bid normally for your own free agent.');
  }
  const signingRejection = rebuildRushSigningRestrictionRejection(state, fa.player, {
    isExternal: true,
    salaryDollars: Math.max(
      ...contractYearlySalariesFor(
        input.firstYearSalaryDollars,
        Math.max(1, Math.min(4, Math.round(input.years))),
        maxRaisePercentForContractType(fa.birdRights ? 'bird-rights' : 'cap-space'),
      ),
    ),
  });
  if (signingRejection !== null) add(signingRejection.code, signingRejection.message);
  const alreadySigned =
    session.signings.some((signing) => signing.playerId === input.playerId) ||
    state.players.some((player) => player.playerId === input.playerId);
  if (alreadySigned) {
    add('snt-signed', `${fa.player.displayName} has already signed.`);
  }
  if (input.option !== 'none') {
    add('snt-option', 'Sign-and-trade contracts must be fully guaranteed (no team/player option).');
  }
  if (!Number.isInteger(input.years) || input.years < 1 || input.years > 4) {
    add('snt-years', 'Sign-and-trade contracts run 1-4 years.');
  }
  const outgoingPlayerIds = [...new Set(input.outgoingPlayerIds)];
  const outgoingAssetIds = [...new Set(input.outgoingAssetIds)];
  if (outgoingPlayerIds.length === 0 && outgoingAssetIds.length === 0) {
    add('snt-consideration', 'The incumbent needs consideration: send at least one player or pick.');
  }
  const userPlayers = state.players.filter((player) => player.teamId === state.userTeamId);
  const userPlayerIds = new Set(userPlayers.map((player) => player.playerId as string));
  for (const playerId of outgoingPlayerIds) {
    if (!userPlayerIds.has(playerId)) {
      add('snt-package', `${playerId} is not on your roster.`);
    }
  }
  const userAssetIds = new Set(state.draftAssets.filter((asset) => asset.ownerTeamId === state.userTeamId).map((asset) => asset.pickId));
  for (const assetId of outgoingAssetIds) {
    if (!userAssetIds.has(assetId)) {
      add('snt-package', `Pick ${assetId} is not in your cupboard.`);
    }
  }

  const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const incumbentScale = _payscaleForTeam(state, session, incumbentTeamId);
  let contractType: OffseasonContractType | null = null;
  if (fa.birdRights) contractType = 'bird-rights';
  else if (incumbentScale.capSheet.tier === 'under-cap' && input.firstYearSalaryDollars <= incumbentScale.capSheet.capSpaceDollars) {
    contractType = 'cap-space';
  }
  let incumbentOffer: OffseasonContractOffer | null = null;
  if (contractType === null) {
    add('snt-tool', `${incumbentTeamName} cannot sign ${fa.player.displayName} first: no Bird Rights and not enough cap space.`);
  } else {
    incumbentOffer = buildContractOffer({
      offerId: offerIdFor(fa.wave, incumbentTeamId, fa.player.playerId, contractType),
      teamId: incumbentTeamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: input.firstYearSalaryDollars,
      years: Math.max(1, Math.min(4, Math.round(input.years))),
      option: 'none',
      raisePercent: maxRaisePercentForContractType(contractType),
    });
    const tradePlayer = _tradePlayerFromEntry(fa);
    const serviceYears = yearsOfServiceForPlayer({ age: tradePlayer.age, yearsOfService: tradePlayer.yearsOfService }, state.seasonYear);
    const legality = evaluateOfferLegality({
      capSheet: incumbentScale.capSheet,
      offer: incumbentOffer,
      player: {
        playerId: fa.player.playerId,
        age: tradePlayer.age,
        overall: tradePlayer.overall,
        incumbentTeamId: fa.incumbentTeamId,
        birdRights: fa.birdRights,
        yearsOfService: serviceYears,
        ...(fa.player.contract.rookieScalePick === undefined ? {} : { rookieScalePick: fa.player.contract.rookieScalePick }),
      },
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
      usedTools: incumbentScale.usedTools,
      rosterSize: incumbentScale.roster.length + 1,
      rosterMaxSize: UNIVERSE_MAX_ROSTER_SIZE,
    });
    for (const violation of legality.violations) add(violation.code, violation.message);
  }

  const outgoingSalary = userPlayers
    .filter((player) => outgoingPlayerIds.includes(player.playerId))
    .reduce((sum, player) => sum + player.contract.salaryDollars, 0);
  const userPayroll = universeTeamPayrollDollars(state, state.userTeamId);
  const incumbentPayroll = incumbentScale.payrollDollars;
  const userPayrollAfter = userPayroll - outgoingSalary + input.firstYearSalaryDollars;
  if (userPayrollAfter > rules.firstApronDollars) {
    add(
      'snt-apron',
      `Acquiring a sign-and-trade hard-caps you at the first apron (${formatOffseasonMoneyCompact(userPayrollAfter)} projected).`,
    );
  }
  const incumbentPayrollAfter = incumbentPayroll + outgoingSalary;
  if (incumbentPayrollAfter > rules.secondApronDollars) {
    add(
      'snt-apron',
      `${incumbentTeamName} would cross the second apron (${formatOffseasonMoneyCompact(incumbentPayrollAfter)} projected).`,
    );
  }
  const incumbentRosterCount = incumbentScale.roster.length;
  const userCountAfter = userPlayers.length - outgoingPlayerIds.length + 1;
  const incumbentCountAfter = incumbentRosterCount + outgoingPlayerIds.length - 1;
  if (userCountAfter < 5 || userCountAfter > UNIVERSE_MAX_ROSTER_SIZE) {
    add('snt-roster', `Your roster would sit at ${String(userCountAfter)} after the deal (needs 5-${String(UNIVERSE_MAX_ROSTER_SIZE)}).`);
  }
  if (incumbentCountAfter < 5 || incumbentCountAfter > UNIVERSE_MAX_ROSTER_SIZE) {
    add(
      'snt-roster',
      `${incumbentTeamName} would sit at ${String(incumbentCountAfter)} after the deal (needs 5-${String(UNIVERSE_MAX_ROSTER_SIZE)}).`,
    );
  }

  let consentUserScore: number | null = null;
  let consentIncumbentScore: number | null = null;
  if (!alreadySigned && contractType !== null && incumbentOffer !== null) {
    const consentOffer = buildContractOffer({
      offerId: offerIdFor(fa.wave, state.userTeamId, fa.player.playerId, contractType),
      teamId: state.userTeamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: input.firstYearSalaryDollars,
      years: incumbentOffer.years,
      option: 'none',
      raisePercent: maxRaisePercentForContractType(contractType),
    });
    const promise = _promiseFromInput(state.userTeamId, input) ?? _negotiationOf(session, fa.player.playerId)?.rolePromise;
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
      offers: [
        _offerEvaluationCandidate({ state, fa, offer: incumbentOffer, teamId: incumbentTeamId }),
        _offerEvaluationCandidate({
          state,
          fa,
          offer: consentOffer,
          teamId: state.userTeamId,
          ...(promise === undefined ? {} : { promise }),
        }),
      ],
    });
    consentUserScore = evaluation.evaluated.find((entry) => entry.team.teamId === state.userTeamId)?.score.totalScore ?? null;
    consentIncumbentScore = evaluation.evaluated.find((entry) => entry.team.teamId === incumbentTeamId)?.score.totalScore ?? null;
    if (consentUserScore === null || consentIncumbentScore === null || consentUserScore < consentIncumbentScore * 0.9) {
      add(
        'snt-consent',
        `${fa.player.displayName} is not sold on ${teamNameOf(state, state.userTeamId)} yet (fit ${consentUserScore?.toFixed(1) ?? '?'} vs ${consentIncumbentScore?.toFixed(1) ?? '?'} staying home) — sweeten the money or the role promise.`,
      );
    }

    const clone = cloneUniverseState(state);
    clone.players.push(_computeSignedPlayer(fa, incumbentTeamId, incumbentOffer, _nextSeasonKeyOf(state)));
    const proposal: TradeProposal = {
      sides: [
        {
          teamId: state.userTeamId,
          playerIds: outgoingPlayerIds as TradeProposal['sides'][number]['playerIds'],
          assetIds: outgoingAssetIds,
        },
        { teamId: incumbentTeamId, playerIds: [fa.player.playerId], assetIds: [] },
      ],
    };
    const verdict = universeTradeVerdict(clone, proposal);
    if (!verdict.legal) {
      for (const violation of verdict.violations) add(violation.code, violation.message);
    } else if (!verdict.executable && verdict.rejection !== null) {
      add(verdict.rejection.code, verdict.rejection.message);
    }
  }

  return {
    legal: violations.length === 0,
    violations,
    incumbentTeamId,
    incumbentTeamName,
    contractType,
    consentUserScore,
    consentIncumbentScore,
  };
}

export function executeUniverseSignAndTrade(
  state: UniverseState,
  input: UniverseSignAndTradeInput,
): { signing: OffseasonSigning; evaluation: UniverseSignAndTradeEvaluation } {
  const session = _ensureSession(state);
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: open free agency before sign-and-trades');
  }
  const evaluation = evaluateUniverseSignAndTrade(state, input);
  if (!evaluation.legal) {
    throw new Error(evaluation.violations[0]?.message ?? 'hot seat offseason: sign-and-trade is not legal');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === input.playerId);
  if (fa === undefined) throw new Error(`hot seat offseason: ${input.playerId} is not a free agent`);
  if (
    session.signings.some((signing) => signing.playerId === fa.player.playerId) ||
    state.players.some((player) => player.playerId === fa.player.playerId)
  ) {
    throw new Error(`hot seat offseason: ${fa.player.displayName} has already signed.`);
  }
  if (evaluation.contractType === null) {
    throw new Error('hot seat offseason: sign-and-trade has no signing tool');
  }
  const incumbentTeamId = evaluation.incumbentTeamId;
  const offer = buildContractOffer({
    offerId: offerIdFor(fa.wave, incumbentTeamId, fa.player.playerId, evaluation.contractType),
    teamId: incumbentTeamId,
    playerId: fa.player.playerId,
    contractType: evaluation.contractType,
    firstYearSalaryDollars: input.firstYearSalaryDollars,
    years: input.years,
    option: 'none',
    raisePercent: maxRaisePercentForContractType(evaluation.contractType),
  });
  const outgoingPlayerIds = [...new Set(input.outgoingPlayerIds)];
  const outgoingAssetIds = [...new Set(input.outgoingAssetIds)];
  for (const playerId of outgoingPlayerIds) {
    const player = state.players.find((entry) => entry.playerId === playerId);
    if (player !== undefined) {
      const fromTeamId = player.teamId;
      recordUniverseCareerEvent(
        state,
        player,
        'traded',
        incumbentTeamId as FranchiseId,
        `Sign-and-trade: ${teamNameOf(state, fromTeamId)} to ${teamNameOf(state, incumbentTeamId)}`,
      );
      player.starPatience = universePatienceAfterTeamMove(player.starPatience);
      player.teamId = incumbentTeamId as FranchiseId;
      restorePlayerHealthToTeam(state, incumbentTeamId, player.playerId, fromTeamId);
    }
  }
  for (const assetId of outgoingAssetIds) {
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    if (asset !== undefined) asset.ownerTeamId = incumbentTeamId as FranchiseId;
  }
  const player = _tradePlayerFromEntry(fa);
  const outgoingNames = outgoingPlayerIds.map((id) => state.players.find((entry) => entry.playerId === id)?.displayName ?? id).join(', ');
  const signing = offseasonSigningSchema.parse({
    playerId: fa.player.playerId,
    displayName: fa.player.displayName,
    overall: player.overall,
    age: player.age,
    positions: player.positions,
    motivation: fa.motivation,
    wave: fa.wave,
    incumbentTeamId: fa.incumbentTeamId,
    teamId: state.userTeamId,
    teamName: teamNameOf(state, state.userTeamId),
    contract: offer,
    runnerUpTeamId: incumbentTeamId,
    runnerUpTeamName: evaluation.incumbentTeamName,
    runnerUpContract: offer,
    playerScore: evaluation.consentUserScore ?? 0,
    runnerUpScore: evaluation.consentIncumbentScore,
    reason: `Sign-and-trade: ${evaluation.incumbentTeamName} signed ${fa.player.displayName} to ${formatOffseasonMoneyCompact(offer.firstYearSalaryDollars)}/yr and traded him to ${teamNameOf(state, state.userTeamId)}${outgoingNames === '' ? '' : ` for ${outgoingNames}`}.`,
    offersConsidered: 2,
  });
  session.signings.push(signing);
  state.players.push(_computeSignedPlayer(fa, state.userTeamId, offer, _nextSeasonKeyOf(state)));
  restorePlayerHealthToTeam(state, state.userTeamId, fa.player.playerId, fa.incumbentTeamId);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  upsertHardCapLock(state, signAndTradeHardCapLock(state));
  session.dailySignings = [
    ...(session.dailySignings ?? []),
    { playerId: fa.player.playerId, day: _freeAgencyDayOf(session), teamId: state.userTeamId, kind: 'sign-and-trade' },
  ];
  const processed = _processedIdsOf(session);
  processed.add(fa.player.playerId);
  session.dayProcessedPlayerIds = [...processed].sort(compareIds) as PlayerId[];
  if (session.waveProgress?.wave === fa.wave || session.waveProgress?.wave === 'wave-3-roster-fill') {
    session.waveProgress.processedCount += 1;
    session.waveProgress.signingCount += 1;
    session.waveProgress.totalGuaranteedDollars += offer.guaranteedDollars;
  }
  session.userOffers = session.userOffers.filter((entry) => entry.playerId !== fa.player.playerId);
  const existing = _negotiationOf(session, fa.player.playerId);
  const promise = _promiseFromInput(state.userTeamId, input) ?? existing?.rolePromise;
  _upsertNegotiation(session, {
    playerId: fa.player.playerId,
    teamId: state.userTeamId,
    status: 'won',
    meetings: existing?.meetings ?? 0,
    revisedBids: existing?.revisedBids ?? 0,
    lastDay: _freeAgencyDayOf(session),
    ...(promise === undefined ? {} : { rolePromise: promise }),
    agentNote: signing.reason.slice(0, 320),
  });
  if (promise !== undefined) {
    _persistRolePromise(state, fa.player.playerId, promise);
  }
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return { signing, evaluation };
}

export function universeOffseasonOfferPreview(
  state: UniverseState,
  playerId: string,
  offerInput: UniverseFreeAgentOfferInput,
): UniverseOffseasonOfferResult {
  const board = universeOffseasonBoard(state);
  if (board === null) throw new Error('hot seat offseason: no active offseason session');
  const evaluated = evaluateUniverseFreeAgentOffer(state, playerId, offerInput);
  return universeOffseasonOfferResultSchema.parse({ board, interest: evaluated.interest });
}
