import type {
  HotSeatOffseasonState,
  HotSeatPlayer,
  HotSeatState,
  OffseasonExtension,
  OffseasonOptionDecision,
} from '@hoop-rush/data-contracts';
import {
  buildExtensionRecord,
  contractYearlySalariesFor,
  evaluateEarlyExtensionDecision,
  isEarlyExtensionEligible,
  isNoTradeClauseEligible,
} from '../../offseason/index.ts';
import { hotSeatOffseasonSeed } from './seeds.ts';
import { compareIds } from './util.ts';
import { _createFreeAgentEntry, _teamNameOf, _toTradePlayer } from './offseason-session-support.ts';

export function _expirePlayerToFreeAgency(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  player: HotSeatPlayer,
): void {
  const teamId = player.teamId;
  const teamName = _teamNameOf(state, teamId);
  state.players = state.players.filter((entry) => entry.playerId !== player.playerId);
  const entry = _createFreeAgentEntry(state, player, teamId, teamName);
  session.freeAgents.push(entry);
  if (!session.expiredPlayerIds.includes(player.playerId)) {
    session.expiredPlayerIds.push(player.playerId);
  }
  session.freeAgents.sort((left, right) => compareIds(left.player.playerId, right.player.playerId));
  session.expiredPlayerIds.sort(compareIds);
}

export function _applyOptionDecisionToPlayer(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  player: HotSeatPlayer,
  decision: OffseasonOptionDecision,
  nextSeasonKey: HotSeatState['seasonKey'],
): void {
  session.optionDecisions.push(decision);
  if (decision.exercised) {
    player.contract = {
      ...player.contract,
      yearsRemaining: 1,
      optionType: 'none',
      signedSeasonKey: nextSeasonKey,
      ...(player.contract.salaryScheduleDollars === undefined
        ? {}
        : { salaryScheduleDollars: [player.contract.salaryDollars] }),
    };
    return;
  }
  _expirePlayerToFreeAgency(state, session, player);
}

export function _applyExtensionRecord(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  player: HotSeatPlayer,
  extension: OffseasonExtension,
  nextSeasonKey: HotSeatState['seasonKey'],
): void {
  session.extensions.push(extension);
  if (!extension.accepted) return;
  const contractRest = { ...player.contract };
  delete contractRest.annualRaisePercent;
  delete contractRest.rookieScalePick;
  const noTradeClause =
    player.contract.noTradeClause === true ||
    isNoTradeClauseEligible({
      age: player.age,
      draftYear: player.draftYear,
      birdRights: true,
      seasonYear: state.seasonYear,
    });
  player.contract = {
    ...contractRest,
    salaryDollars: extension.newSalaryDollars,
    yearsRemaining: extension.newYearsRemaining,
    optionType: 'none',
    rookieScale: false,
    birdRights: true,
    contractType: 'bird-rights',
    signedSeasonKey: nextSeasonKey,
    salaryScheduleDollars: contractYearlySalariesFor(
      extension.newSalaryDollars,
      extension.newYearsRemaining,
      0,
    ),
    ...(noTradeClause ? { noTradeClause: true } : {}),
  };
}

export function _resolveAiExtensions(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  nextSeasonKey: HotSeatState['seasonKey'],
): void {
  const seed = hotSeatOffseasonSeed(state.runSeed, state.seasonYear);
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    for (const player of roster) {
      const tradePlayer = _toTradePlayer(player);
      if (!isEarlyExtensionEligible(tradePlayer)) continue;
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
      _applyExtensionRecord(state, session, player, extension, nextSeasonKey);
    }
  }
}
