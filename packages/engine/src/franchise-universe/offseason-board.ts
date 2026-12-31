import { universeOffseasonBoardSchema } from '@hoop-rush/data-contracts';
import type {
  UniverseOffseasonBoard,
  UniverseOffseasonExtensionCandidate,
  UniverseOffseasonState,
  UniverseState,
} from '@hoop-rush/data-contracts';
import {
  agentFocusForMotivation,
  extensionSalaryDollars,
  extensionYearsRemaining,
  isEarlyExtensionEligible,
  patienceBandFor,
  projectRoleForPlayer,
  roleFromPromise,
  roleUtilityFor,
} from '../offseason/index.ts';
import { OFFSEASON_WAVE_ORDER, isRestrictedFreeAgent } from '../offseason/market.ts';
import { clamp, compareIds } from './util.ts';
import { _currentWaveOf } from './offseason-session.ts';
import {
  _freeAgencyDayOf,
  _payscaleForTeam,
  _rosterRolePlayers,
  _toTradePlayer,
} from './offseason-session-support.ts';
import { _pitchForTeam, _pitchScoresForTeam, _tradePlayerFromEntry } from './offseason-offers.ts';
import { _processedIdsOf, _waveCandidates } from './offseason-signing.ts';

function buildCapSheetForBoard(state: UniverseState, session: UniverseOffseasonState) {
  return _payscaleForTeam(state, session, state.userTeamId).capSheet;
}

export function _boardFromSession(
  state: UniverseState,
  session: UniverseOffseasonState,
): UniverseOffseasonBoard {
  if (state.offseason === null) throw new Error('hot seat offseason: session missing');
  const capSheet = buildCapSheetForBoard(state, session);
  const pendingOptions = session.pendingOptions.map((entry) => ({
    playerId: entry.playerId,
    displayName: entry.displayName,
    optionType: entry.optionType,
    salaryDollars: entry.salaryDollars,
    recommendation: entry.recommendation,
  }));
  const userRoster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  const extensionByPlayer = new Map<string, (typeof session.extensions)[number]>();
  for (const entry of session.extensions) extensionByPlayer.set(entry.playerId, entry);
  const extensionCandidates: UniverseOffseasonExtensionCandidate[] = [];
  for (const player of userRoster) {
    const existing = extensionByPlayer.get(player.playerId);
    const tradePlayer = _toTradePlayer(player);
    const eligible = isEarlyExtensionEligible(tradePlayer);
    if (!eligible && existing === undefined) continue;
    extensionCandidates.push({
      playerId: player.playerId,
      displayName: player.displayName,
      age: player.age,
      overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      expectedSalaryDollars: extensionSalaryDollars(
        tradePlayer,
        state.seasonYear,
        state.header.startedSeasonYear,
      ),
      offeredYearsRemaining: extensionYearsRemaining(tradePlayer),
      patience: player.starPatience,
      band: patienceBandFor(player.starPatience),
      offered: existing !== undefined,
      accepted: existing === undefined ? null : existing.accepted,
      reason:
        existing?.reason ??
        (eligible
          ? 'Eligible for an early extension offer.'
          : 'Not eligible for an early extension.'),
    });
  }
  const signedPlayerIds = new Set(session.signings.map((signing) => signing.playerId));
  const userOfferByPlayer = new Map<string, (typeof session.userOffers)[number]>();
  for (const offer of session.userOffers) {
    if (offer.teamId === state.userTeamId) userOfferByPlayer.set(offer.playerId, offer);
  }
  const negotiationByPlayer = new Map(
    (session.negotiations ?? []).map((entry) => [entry.playerId, entry] as const),
  );
  const userRolePlayers = _rosterRolePlayers(
    state.players.filter((player) => player.teamId === state.userTeamId),
  );
  const freeAgents = [...session.freeAgents]
    .sort(
      (left, right) =>
        OFFSEASON_WAVE_ORDER.indexOf(left.wave) - OFFSEASON_WAVE_ORDER.indexOf(right.wave) ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        compareIds(left.player.playerId, right.player.playerId),
    )
    .map((fa) => {
      const signed = signedPlayerIds.has(fa.player.playerId);
      const userOffer = userOfferByPlayer.get(fa.player.playerId);
      const tradePlayer = _tradePlayerFromEntry(fa);
      const negotiation = negotiationByPlayer.get(fa.player.playerId) ?? null;
      const scores = _pitchScoresForTeam(state, fa, state.userTeamId);
      const userRole = projectRoleForPlayer(tradePlayer, userRolePlayers);
      const userPitch = _pitchForTeam(
        state,
        fa,
        state.userTeamId,
        userRole,
        negotiation?.rolePromise,
        scores,
      );
      const effectiveUserRole =
        userPitch.role !== undefined
          ? roleFromPromise({
              role: userPitch.role,
              ...(userPitch.minutes === undefined ? {} : { minutes: userPitch.minutes }),
            })
          : userRole;
      const focus = agentFocusForMotivation(fa.motivation);
      const focusScore =
        focus === 'money'
          ? userOffer === undefined
            ? 40
            : Math.min(
                100,
                Math.round(
                  (userOffer.firstYearSalaryDollars / Math.max(1, fa.expectedSalaryDollars)) * 100,
                ),
              )
          : focus === 'role'
            ? Math.round(roleUtilityFor(effectiveUserRole))
            : focus === 'contender'
              ? scores.contender
              : scores.loyalty;
      return {
        playerId: fa.player.playerId,
        displayName: fa.player.displayName,
        age: tradePlayer.age,
        overall: tradePlayer.overall,
        positions: tradePlayer.positions,
        motivation: fa.motivation,
        wave: fa.wave,
        incumbentTeamId: fa.incumbentTeamId,
        incumbentTeamName: fa.incumbentTeamName,
        birdRights: fa.birdRights,
        restricted: isRestrictedFreeAgent({ player: tradePlayer, birdRights: fa.birdRights }),
        expectedSalaryDollars: fa.expectedSalaryDollars,
        franchisePatience: fa.franchisePatience,
        signed,
        userOffer:
          userOffer === undefined
            ? null
            : {
                contractType: userOffer.contractType,
                firstYearSalaryDollars: userOffer.firstYearSalaryDollars,
                years: userOffer.years,
                option: userOffer.option,
                ...(userOffer.raisePercent === undefined
                  ? {}
                  : { raisePercent: userOffer.raisePercent }),
                ...(userOffer.noTradeClause === undefined
                  ? {}
                  : { noTradeClause: userOffer.noTradeClause }),
              },
        pitch: {
          money:
            userOffer === undefined
              ? 40
              : Math.min(
                  100,
                  Math.round(
                    (userOffer.firstYearSalaryDollars / Math.max(1, fa.expectedSalaryDollars)) *
                      100,
                  ),
                ),
          role: Math.round(roleUtilityFor(effectiveUserRole)),
          contender: scores.contender,
          loyalty: scores.loyalty,
          development: scores.development,
          city: scores.city,
          headline:
            focus === 'money'
              ? `Guaranteed money leads this camp (${String(focusScore)} pitch).`
              : focus === 'role'
                ? `Minutes and featured role lead this camp (${String(focusScore)} pitch).`
                : focus === 'contender'
                  ? `A real contender leads this camp (${String(focusScore)} pitch).`
                  : `Home loyalty leads this camp (${String(focusScore)} pitch).`,
        },
        negotiation:
          negotiation === null
            ? null
            : {
                status: negotiation.status,
                meetings: negotiation.meetings,
                revisedBids: negotiation.revisedBids,
                lastDay: negotiation.lastDay,
                ...(negotiation.rolePromise === undefined
                  ? {}
                  : {
                      role: negotiation.rolePromise.role,
                      ...(negotiation.rolePromise.minutes === undefined
                        ? {}
                        : { minutes: negotiation.rolePromise.minutes }),
                    }),
                ...(negotiation.counterAsk === undefined
                  ? {}
                  : { counterAsk: negotiation.counterAsk }),
                agentNote: negotiation.agentNote,
              },
        ...(negotiation?.rolePromise === undefined ? {} : { rolePromise: negotiation.rolePromise }),
      };
    });
  return universeOffseasonBoardSchema.parse({
    stage: session.stage,
    currentWave: _currentWaveOf(session),
    wavesCompleted: session.waves.length,
    delegated: session.delegated,
    completed: session.completed,
    capSheet,
    pendingOptions,
    extensionCandidates,
    freeAgents,
    freeAgencyDay: _freeAgencyDayOf(session),
    waveProcessedCount: session.waveProgress?.processedCount ?? 0,
    waveCandidateCount: (() => {
      const wave = _currentWaveOf(session);
      if (wave === null) return 0;
      const processed = _processedIdsOf(session);
      const remaining = _waveCandidates(state, session, wave).filter(
        (fa) => !processed.has(fa.player.playerId),
      ).length;
      return (session.waveProgress?.processedCount ?? 0) + remaining;
    })(),
    recentSignings: [...session.signings]
      .slice(-6)
      .reverse()
      .map((signing) => {
        const daily = [...(session.dailySignings ?? [])]
          .reverse()
          .find((entry) => entry.playerId === signing.playerId);
        return {
          playerId: signing.playerId,
          displayName: signing.displayName,
          overall: signing.overall,
          age: signing.age,
          teamId: signing.teamId,
          teamName: signing.teamName,
          salaryDollars: signing.contract.firstYearSalaryDollars,
          years: signing.contract.years,
          wave: signing.wave,
          ...(daily === undefined ? {} : { day: daily.day }),
          kind: daily?.kind ?? 'signing',
          userTeam: signing.teamId === state.userTeamId,
          reason: signing.reason,
        };
      }),
  });
}
