import type {
  UniverseOffseasonBoard,
  UniverseNegotiation,
  UniverseOffseasonOptionPrompt,
  UniverseOffseasonState,
  UniverseOfferInterest,
  UniversePlayer,
  UniverseState,
  OffseasonExtension,
  OffseasonOptionDecision,
  OffseasonWave,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import {
  agentFocusForMotivation,
  buildExtensionRecord,
  decideOption,
  evaluateEarlyExtensionDecision,
  extensionSalaryDollars,
  extensionYearsRemaining,
  formatOffseasonMoneyCompact,
  isEarlyExtensionEligible,
  isExtensionRefused,
  offseasonCapRulesFor,
  patienceBandFor,
  roundToHundredThousands,
} from '../offseason/index.ts';
import { minutesBaselineOf } from '../league/rotation.ts';
import { OFFSEASON_WAVE_ORDER, isRestrictedFreeAgent } from '../offseason/market.ts';
import { ensureUniverseAwardsLocks } from './awards.ts';
import { runUniverseOffseasonAiTrades } from './ai-gm.ts';
import { applyUniverseStarPatience } from './patience.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { universeOffseasonSeed, universeOffseasonSessionSeed } from './seeds.ts';
import { syncUniverseCoaching } from './state.ts';
import { pruneHardCapLocksForOffseason, universeTeamPayrollDollars } from './hard-cap.ts';
import { clamp, compareIds, seasonKeyForYear } from './util.ts';
import {
  _freeAgencyDayOf,
  _negotiationOf,
  _playerOf,
  _promiseFromInput,
  _teamOf,
  _toTradePlayer,
  _upsertNegotiation,
} from './offseason-session-support.ts';
import type { UniverseFreeAgentOfferInput } from './offseason-session-support.ts';
import { _pitchScoresForTeam, _tradePlayerFromEntry } from './offseason-offers.ts';
import {
  _applyExtensionRecord,
  _applyOptionDecisionToPlayer,
  _expirePlayerToFreeAgency,
  _resolveAiExtensions,
  _restoreProtectedOffseasonPlayers,
} from './offseason-extensions.ts';
import { _boardFromSession } from './offseason-board.ts';
import { _counterAskForBid, _legalityForUserOffer } from './offseason-user-offer.ts';
import { _advanceOneFreeAgencyDay, _autoUserBidsForWave } from './offseason-signing.ts';
import { universeAutomationSettingsOf } from './automation-settings.ts';

/**
 * Apron escape valve (CPU team options): a team projected over next
 * season's 2nd apron declines team options on non-core veterans instead
 * of exercising into a freeze. Core players (84+ OVR or under 25) are
 * exempt. Returns the replacement decision, or null to keep `decideOption`.
 */
function _apronValveDecision(
  state: UniverseState,
  player: UniversePlayer,
  decision: OffseasonOptionDecision,
): OffseasonOptionDecision | null {
  if (decision.optionType !== 'team' || decision.exercised !== true) return null;
  const overall = player.summaryRatings.overallRating;
  if (overall >= 84 || player.age < 25) return null;
  const rules = offseasonCapRulesFor(state.seasonYear + 1, state.header.startedSeasonYear);
  if (universeTeamPayrollDollars(state, player.teamId) <= rules.secondApronDollars) return null;
  return {
    ...decision,
    exercised: false,
    reason: `${decision.teamName} declined ${player.displayName}'s team option for second-apron relief.`,
  };
}

export function startUniverseOffseason(state: UniverseState): UniverseOffseasonState {
  const existing = state.offseason;
  if (existing !== null) {
    if (existing.completed || existing.stage === 'completed') {
      throw new Error('hot seat offseason: this offseason is already complete');
    }
    _restoreProtectedOffseasonPlayers(state, existing);
    ensureHealthForRoster(state);
    return existing;
  }
  pruneHardCapLocksForOffseason(state);
  ensureUniverseAwardsLocks(state);
  applyUniverseStarPatience(state);
  const nextSeasonKey = seasonKeyForYear(state.seasonYear + 1);
  const session: UniverseOffseasonState = {
    optionDecisions: [],
    extensions: [],
    signings: [],
    waves: [],
    expiredPlayerIds: [],
    unsignedPlayerIds: [],
    completed: false,
    stage: 'options-and-extensions',
    delegated: false,
    pendingOptions: [],
    freeAgents: [],
    userOffers: [],
    freeAgencyDay: 0,
    negotiations: [],
    dailySignings: [],
    dayProcessedPlayerIds: [],
  };
  const seed = universeOffseasonSeed(state.runSeed, state.seasonYear);
  const playersSorted = [...state.players].sort((left, right) => compareIds(left.playerId, right.playerId));
  for (const player of playersSorted) {
    const contract = player.contract;
    // Options belong to the final year of a multi-year deal, so they are
    // resolved one summer early: with two years left on the books (the season
    // just played plus the upcoming option year). Legacy saves created before
    // that fix can still carry a one-year deal with an option; keep resolving
    // those the old way so they stay playable.
    const isOptionWindow = contract.yearsRemaining === 2 && contract.optionType !== 'none';
    const isLegacyOneYearOption = contract.yearsRemaining === 1 && contract.optionType !== 'none';
    const isExpiring = contract.yearsRemaining === 1 && contract.optionType === 'none';
    if (!isOptionWindow && !isLegacyOneYearOption && !isExpiring) continue;
    if (state.season.health[player.teamId]?.players[player.playerId]?.careerEnding === true) {
      // Medical retirements resolve before options and free agency.
      continue;
    }
    const team = _teamOf(state, player.teamId);
    if (isExpiring) {
      _expirePlayerToFreeAgency(state, session, player);
      continue;
    }
    const tradePlayer = _toTradePlayer(player);
    if (contract.optionType === 'team' && player.teamId === state.userTeamId) {
      const recommendation = decideOption({
        player: tradePlayer,
        team: { teamId: team.teamId, displayName: team.displayName },
        personality: team.gmPersonality,
        seasonYear: state.seasonYear,
        baseSeasonYear: state.header.startedSeasonYear,
        seed,
      });
      session.pendingOptions.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: team.teamId,
        optionType: 'team',
        salaryDollars: player.contract.salaryDollars,
        recommendation: recommendation.reason,
      });
      continue;
    }
    const decision = decideOption({
      player: tradePlayer,
      team: { teamId: team.teamId, displayName: team.displayName },
      personality: team.gmPersonality,
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
      seed,
    });
    _applyOptionDecisionToPlayer(state, session, player, _apronValveDecision(state, player, decision) ?? decision, nextSeasonKey);
  }
  _resolveAiExtensions(state, session, nextSeasonKey);
  session.expiredPlayerIds = [...new Set(session.expiredPlayerIds)].sort(compareIds);
  session.pendingOptions.sort((left, right) => compareIds(left.playerId, right.playerId));
  state.offseason = session;
  _restoreProtectedOffseasonPlayers(state, session);
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return session;
}

export function _ensureSession(state: UniverseState): UniverseOffseasonState {
  return startUniverseOffseason(state);
}

export function _nextSeasonKeyOf(state: UniverseState): UniverseState['seasonKey'] {
  return seasonKeyForYear(state.seasonYear + 1);
}

export function decideUniverseOption(
  state: UniverseState,
  playerId: string,
  exercise: boolean,
): { playerName: string; exercised: boolean; remainingOptions: number } {
  const session = _ensureSession(state);
  if (session.stage !== 'options-and-extensions') {
    throw new Error('hot seat offseason: option decisions are closed');
  }
  const promptIndex = session.pendingOptions.findIndex((entry) => entry.playerId === playerId);
  const prompt = session.pendingOptions[promptIndex];
  if (promptIndex < 0 || prompt === undefined) {
    throw new Error(`hot seat offseason: no pending option for ${playerId}`);
  }
  const player = _playerOf(state, playerId);
  const team = _teamOf(state, prompt.teamId);
  const decision: OffseasonOptionDecision = {
    playerId: prompt.playerId,
    displayName: prompt.displayName,
    teamId: prompt.teamId,
    teamName: team.displayName,
    optionType: prompt.optionType,
    salaryDollars: prompt.salaryDollars,
    exercised: exercise,
    reason: exercise
      ? `${team.displayName} exercised the ${formatOffseasonMoneyCompact(prompt.salaryDollars)} team option.`
      : `${team.displayName} declined the ${formatOffseasonMoneyCompact(prompt.salaryDollars)} team option.`,
  };
  session.pendingOptions.splice(promptIndex, 1);
  _applyOptionDecisionToPlayer(state, session, player, decision, _nextSeasonKeyOf(state));
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return { playerName: prompt.displayName, exercised: decision.exercised, remainingOptions: session.pendingOptions.length };
}

export function offerUniverseExtension(
  state: UniverseState,
  playerId: string,
  salaryOverride?: number,
  yearsOverride?: number,
): { extension: OffseasonExtension; playerName: string } {
  const session = _ensureSession(state);
  if (session.completed || session.stage === 'completed') {
    throw new Error('hot seat offseason: the offseason is already complete');
  }
  if (session.extensions.some((entry) => entry.playerId === playerId)) {
    throw new Error(`hot seat offseason: an extension decision already exists for ${playerId}`);
  }
  const player = _playerOf(state, playerId);
  if (player.teamId !== state.userTeamId) {
    throw new Error('hot seat offseason: extensions can only be offered to your own players');
  }
  const team = _teamOf(state, player.teamId);
  const tradePlayer = _toTradePlayer(player);
  if (!isEarlyExtensionEligible(tradePlayer)) {
    throw new Error(`hot seat offseason: ${player.displayName} is not eligible for an early extension`);
  }
  const defaultSalary = extensionSalaryDollars(tradePlayer, state.seasonYear, state.header.startedSeasonYear);
  const defaultYears = extensionYearsRemaining(tradePlayer);
  const salaryDollars = roundToHundredThousands(Math.max(1, Math.round(salaryOverride ?? defaultSalary)));
  const yearsRemaining = clamp(Math.round(yearsOverride ?? defaultYears), 1, 5);
  const patience = player.starPatience;
  const band = patienceBandFor(patience);
  let accepted = false;
  let reason: string;
  if (isExtensionRefused(patience)) {
    accepted = false;
    reason = `Refused early extension at patience ${String(patience)} (${band}).`;
  } else {
    const baseChance = patience < 65 ? 0.42 : patience < 80 ? 0.28 : patience < 95 ? 0.2 : 0.14;
    const ratio = salaryDollars / Math.max(1, defaultSalary);
    const adjustedChance = clamp(
      baseChance * (ratio < 0.85 ? 1.55 : ratio < 1 ? 1.15 : ratio >= 1.15 ? 0.35 : ratio >= 1.05 ? 0.6 : 1),
      0.04,
      0.85,
    );
    const rng = createRng(universeOffseasonSessionSeed(state.runSeed, state.seasonYear, `extension:${playerId}`));
    const refusedForMarket = rng.chance(adjustedChance);
    accepted = !refusedForMarket;
    reason = refusedForMarket
      ? `Declined early extension to test the open market (patience ${String(patience)}, ${band}).`
      : `Accepted early extension: ${formatOffseasonMoneyCompact(salaryDollars)}/yr, ${String(yearsRemaining)} total years (patience ${String(patience)}).`;
  }
  const extension = buildExtensionRecord({
    player: tradePlayer,
    team: { teamId: team.teamId, displayName: team.displayName },
    decision: { eligible: true, offered: true, accepted, newSalaryDollars: salaryDollars, newYearsRemaining: yearsRemaining, reason },
    patience,
  });
  _applyExtensionRecord(state, session, player, extension, _nextSeasonKeyOf(state));
  return { extension, playerName: player.displayName };
}

export function setUniverseOffseasonDelegation(state: UniverseState, delegated: boolean): UniverseState {
  _ensureSession(state).delegated = delegated;
  return state;
}

export function _currentWaveOf(session: UniverseOffseasonState): OffseasonWave | null {
  if (session.stage !== 'free-agency') return null;
  return OFFSEASON_WAVE_ORDER[session.waves.length] ?? null;
}

export function universeOffseasonBoard(state: UniverseState): UniverseOffseasonBoard | null {
  const session = state.offseason;
  if (session === null) return null;
  return _boardFromSession(state, session);
}

export function submitUniverseFreeAgentBid(
  state: UniverseState,
  playerId: string,
  offerInput: UniverseFreeAgentOfferInput,
): { interest: UniverseOfferInterest; wave: OffseasonWave } {
  const session = _ensureSession(state);
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: resolve options and open free agency before bidding');
  }
  const currentWave = _currentWaveOf(session);
  if (currentWave === null) {
    throw new Error('hot seat offseason: free agency is complete');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === playerId);
  if (fa === undefined) throw new Error(`hot seat offseason: ${playerId} is not a free agent`);
  if (session.signings.some((signing) => signing.playerId === playerId)) {
    throw new Error(`hot seat offseason: ${playerId} has already signed`);
  }
  if (fa.wave !== currentWave) {
    throw new Error(`hot seat offseason: ${fa.player.displayName} belongs to ${fa.wave} (open wave is ${currentWave})`);
  }
  const { offer, legality } = _legalityForUserOffer(state, session, fa, offerInput);
  if (!legality.legal) {
    throw new Error(legality.violations[0]?.message ?? 'hot seat offseason: free-agent offer is not legal');
  }
  const promise = _promiseFromInput(state.userTeamId, offerInput);
  const { interest, counterAsk, userWins } = _counterAskForBid(state, session, fa, offer, promise);
  const existing = _negotiationOf(session, playerId);
  const hadBid =
    existing !== null &&
    (existing.status === 'bid-live' ||
      existing.status === 'countered' ||
      existing.status === 'offer-sheet' ||
      existing.status === 'sign-and-trade');
  session.userOffers = session.userOffers.filter((entry) => !(entry.teamId === state.userTeamId && entry.playerId === playerId));
  session.userOffers.push(offer);
  const restricted = isRestrictedFreeAgent({ player: _tradePlayerFromEntry(fa), birdRights: fa.birdRights });
  const status: UniverseNegotiation['status'] =
    restricted && fa.incumbentTeamId !== state.userTeamId ? 'offer-sheet' : userWins ? 'bid-live' : 'countered';
  _upsertNegotiation(session, {
    playerId: playerId as UniverseNegotiation['playerId'],
    teamId: state.userTeamId,
    status,
    meetings: existing?.meetings ?? 0,
    revisedBids: (existing?.revisedBids ?? 0) + (hadBid ? 1 : 0),
    lastDay: _freeAgencyDayOf(session),
    ...(promise === undefined ? {} : { rolePromise: promise }),
    ...(counterAsk === null ? {} : { counterAsk }),
    agentNote:
      counterAsk?.note ??
      (restricted && fa.incumbentTeamId !== state.userTeamId
        ? `Offer sheet lodged: ${fa.incumbentTeamName} has the right to match before this wave closes.`
        : `Camp is listening — your ${interest.interestLabel} standing leads the room.`),
  });
  return { interest, wave: currentWave };
}

export function meetUniverseFreeAgent(
  state: UniverseState,
  playerId: string,
): { playerName: string; meetings: number; agentNote: string; focus: string } {
  const session = _ensureSession(state);
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: open free agency before meeting agents');
  }
  const currentWave = _currentWaveOf(session);
  if (currentWave === null) {
    throw new Error('hot seat offseason: free agency is complete');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === playerId);
  if (fa === undefined) throw new Error(`hot seat offseason: ${playerId} is not a free agent`);
  if (session.signings.some((signing) => signing.playerId === playerId)) {
    throw new Error(`hot seat offseason: ${playerId} has already signed`);
  }
  if (fa.wave !== currentWave) {
    throw new Error(`hot seat offseason: ${fa.player.displayName} belongs to ${fa.wave} (open wave is ${currentWave})`);
  }
  const existing = _negotiationOf(session, playerId);
  const focus = agentFocusForMotivation(fa.motivation);
  const scores = _pitchScoresForTeam(state, fa, state.userTeamId);
  const lever =
    focus === 'money'
      ? 'guaranteed money'
      : focus === 'role'
        ? 'a featured role and real minutes'
        : focus === 'contender'
          ? `a contender (${String(scores.contender)} pitch)`
          : `home loyalty (${String(scores.loyalty)} pitch)`;
  let agentNote = `Agent meeting: camp leads with ${lever}. Development pitch ${String(scores.development)}, city ${String(scores.city)}.`;
  let counterAsk = existing?.counterAsk;
  const storedOffer = [...session.userOffers].reverse().find((offer) => offer.teamId === state.userTeamId && offer.playerId === playerId);
  if (storedOffer !== undefined) {
    const refreshed = _counterAskForBid(state, session, fa, storedOffer, existing?.rolePromise);
    if (refreshed.counterAsk !== null) {
      counterAsk = refreshed.counterAsk;
      agentNote = refreshed.counterAsk.note;
    }
  }
  const meetings = (existing?.meetings ?? 0) + 1;
  _upsertNegotiation(session, {
    playerId: playerId as UniverseNegotiation['playerId'],
    teamId: state.userTeamId,
    status: existing !== null && existing.status !== 'meeting' ? existing.status : 'meeting',
    meetings,
    revisedBids: existing?.revisedBids ?? 0,
    lastDay: _freeAgencyDayOf(session),
    ...(existing?.rolePromise === undefined ? {} : { rolePromise: existing.rolePromise }),
    ...(counterAsk === undefined ? {} : { counterAsk }),
    agentNote,
  });
  return { playerName: fa.player.displayName, meetings, agentNote, focus };
}

export function withdrawUniverseFreeAgentBid(state: UniverseState, playerId: string): { withdrawn: boolean } {
  const session = _ensureSession(state);
  const before = session.userOffers.length;
  session.userOffers = session.userOffers.filter((entry) => !(entry.teamId === state.userTeamId && entry.playerId === playerId));
  const withdrawn = session.userOffers.length !== before;
  if (withdrawn) {
    const existing = _negotiationOf(session, playerId);
    if (existing !== null) {
      _upsertNegotiation(session, {
        ...existing,
        status: 'closed',
        lastDay: _freeAgencyDayOf(session),
        agentNote: 'Your bid is withdrawn; the camp keeps your number on file.',
      });
    }
  }
  return { withdrawn };
}

function applyUserOptionAuto(state: UniverseState, session: UniverseOffseasonState, prompt: UniverseOffseasonOptionPrompt): boolean {
  const player = _playerOf(state, prompt.playerId);
  const team = _teamOf(state, prompt.teamId);
  const decision = decideOption({
    player: _toTradePlayer(player),
    team: { teamId: team.teamId, displayName: team.displayName },
    personality: team.gmPersonality,
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    seed: universeOffseasonSeed(state.runSeed, state.seasonYear),
  });
  session.pendingOptions = session.pendingOptions.filter((entry) => entry.playerId !== prompt.playerId);
  _applyOptionDecisionToPlayer(state, session, player, decision, _nextSeasonKeyOf(state));
  return decision.exercised;
}

function autoUserExtensions(state: UniverseState, session: UniverseOffseasonState): number {
  const team = _teamOf(state, state.userTeamId);
  const seed = universeOffseasonSeed(state.runSeed, state.seasonYear);
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  const before = session.extensions.length;
  for (const player of roster) {
    if (session.extensions.some((entry) => entry.playerId === player.playerId)) continue;
    const tradePlayer = _toTradePlayer(player);
    if (!isEarlyExtensionEligible(tradePlayer)) continue;
    // Staff does not lock money into dead depth: fading veterans and
    // end-of-bench bodies hit free agency like everyone else.
    const overall = player.summaryRatings.overallRating;
    if (player.age >= 34 && overall <= 74) continue;
    if (player.age >= 30 && minutesBaselineOf(player) < 10) continue;
    const decision = evaluateEarlyExtensionDecision({
      player: tradePlayer,
      team: { teamId: team.teamId, displayName: team.displayName },
      personality: team.gmPersonality,
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
      patience: player.starPatience,
      seed,
    });
    if (!decision.offered) continue;
    const extension = buildExtensionRecord({
      player: tradePlayer,
      team: { teamId: team.teamId, displayName: team.displayName },
      decision,
      patience: player.starPatience,
    });
    _applyExtensionRecord(state, session, player, extension, _nextSeasonKeyOf(state));
  }
  return session.extensions.length - before;
}

/** Staff-driven team option decisions (kept separate from the manual command). */
export function autoResolveUniverseTeamOptions(state: UniverseState): { readonly decided: number; readonly exercised: number } {
  const session = _ensureSession(state);
  const pending = [...session.pendingOptions];
  let exercised = 0;
  for (const prompt of pending) {
    if (applyUserOptionAuto(state, session, prompt)) exercised += 1;
  }
  return { decided: pending.length, exercised };
}

/** Staff-driven early extensions for eligible user-roster players. */
export function autoHandleUniverseExtensions(state: UniverseState): { readonly extensions: number } {
  const session = _ensureSession(state);
  return { extensions: autoUserExtensions(state, session) };
}

export function advanceUniverseFreeAgencyDay(state: UniverseState): {
  day: number;
  wave: OffseasonWave;
  signingCount: number;
  processedCount: number;
  waveCompleted: boolean;
  completed: boolean;
} {
  const session = _ensureSession(state);
  if (session.completed || session.stage === 'completed') {
    throw new Error('hot seat offseason: the offseason is already complete');
  }
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: open free agency before advancing a market day');
  }
  const wave = _currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: free agency is complete');
  const freeAgencyDelegated = session.delegated || universeAutomationSettingsOf(state).offseasonFreeAgency;
  if (freeAgencyDelegated && session.waveProgress?.wave !== wave) {
    _autoUserBidsForWave(state, session, wave);
  }
  const advanced = _advanceOneFreeAgencyDay(state, session);
  if (advanced.completed) {
    runUniverseOffseasonAiTrades(state);
  }
  return advanced;
}

function resolveWave(
  state: UniverseState,
  session: UniverseOffseasonState,
): { wave: OffseasonWave; signingCount: number; completed: boolean } {
  const wave = _currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: no free-agency wave remaining');
  let signingCount = 0;
  let guard = 0;
  while (!session.waves.some((entry) => entry.wave === wave) && guard < 64) {
    guard += 1;
    const day = _advanceOneFreeAgencyDay(state, session);
    signingCount += day.signingCount;
    if (session.completed) break;
  }
  return { wave, signingCount, completed: session.completed };
}

export function advanceUniverseOffseasonStep(state: UniverseState): {
  step: 'free-agency-opened' | 'wave-resolved';
  wave?: OffseasonWave;
  signingCount?: number;
  completed: boolean;
  delegated: boolean;
} {
  const session = _ensureSession(state);
  if (session.completed || session.stage === 'completed') {
    throw new Error('hot seat offseason: the offseason is already complete');
  }
  const settings = universeAutomationSettingsOf(state);
  const optionsDelegated = session.delegated || settings.offseasonOptions;
  const extensionsDelegated = session.delegated || settings.offseasonExtensions;
  if (session.stage === 'options-and-extensions') {
    if (optionsDelegated) {
      const pending = [...session.pendingOptions];
      for (const prompt of pending) {
        applyUserOptionAuto(state, session, prompt);
      }
    } else if (session.pendingOptions.length > 0) {
      throw new Error('hot seat offseason: decide pending team options before opening free agency');
    }
    if (extensionsDelegated) {
      autoUserExtensions(state, session);
    }
    session.stage = 'free-agency';
    session.userOffers = [];
    return { step: 'free-agency-opened', completed: false, delegated: session.delegated };
  }
  if (session.delegated || settings.offseasonFreeAgency) {
    _autoUserBidsForWave(state, session, _currentWaveOf(session) ?? 'wave-1-star');
  }
  const resolved = resolveWave(state, session);
  if (resolved.completed) {
    runUniverseOffseasonAiTrades(state);
  }
  return {
    step: 'wave-resolved',
    wave: resolved.wave,
    signingCount: resolved.signingCount,
    completed: resolved.completed,
    delegated: session.delegated,
  };
}

export function autoCompleteUniverseOffseason(state: UniverseState): {
  optionDecisionCount: number;
  extensionCount: number;
  signingCount: number;
  unsignedCount: number;
} {
  const session = _ensureSession(state);
  session.delegated = true;
  let guard = 0;
  while (!session.completed && guard < 16) {
    guard += 1;
    advanceUniverseOffseasonStep(state);
  }
  if (!session.completed) {
    throw new Error('hot seat offseason: delegated session did not complete');
  }
  session.unsignedPlayerIds = session.freeAgents
    .filter((fa) => !session.signings.some((signing) => signing.playerId === fa.player.playerId))
    .map((fa) => fa.player.playerId)
    .sort(compareIds);
  return {
    optionDecisionCount: session.optionDecisions.length,
    extensionCount: session.extensions.length,
    signingCount: session.signings.length,
    unsignedCount: session.unsignedPlayerIds.length,
  };
}

export { UNIVERSE_FREE_AGENCY_DAY_LIMIT } from './offseason-session-support.ts';
export type { UniverseFreeAgentOfferInput } from './offseason-session-support.ts';
export { evaluateUniverseFreeAgentOffer } from './offseason-user-offer.ts';
export { evaluateUniverseSignAndTrade, executeUniverseSignAndTrade, universeOffseasonOfferPreview } from './offseason-sign-and-trade.ts';
export type { UniverseSignAndTradeEvaluation, UniverseSignAndTradeInput } from './offseason-sign-and-trade.ts';
