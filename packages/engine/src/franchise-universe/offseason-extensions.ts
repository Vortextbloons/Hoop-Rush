import { teamNameOf } from './systems/util.ts';
import type {
  UniverseOffseasonState,
  UniversePlayer,
  UniverseState,
  OffseasonExtension,
  OffseasonOptionDecision,
} from '@hoop-rush/data-contracts';
import {
  buildExtensionRecord,
  contractYearlySalariesFor,
  evaluateEarlyExtensionDecision,
  isEarlyExtensionEligible,
  isNoTradeClauseEligible,
  offseasonCapRulesFor,
} from '../offseason/index.ts';
import { universeTeamPayrollDollars } from './hard-cap.ts';
import { UNIVERSE_FREE_AGENT_HEALTH_KEY, preservePlayerHealthForPool, restorePlayerHealthToTeam } from './roster.ts';
import { universeOffseasonSeed } from './seeds.ts';
import { compareIds, seasonKeyForYear } from './util.ts';
import { _createFreeAgentEntry, _toTradePlayer } from './offseason-session-support.ts';
import {
  rebuildRushProtectedPlayer,
  rebuildRushProtectedPlayers,
  rebuildRushProtectedRenewalContract,
  rebuildRushProtectedRenewalReason,
  type RebuildRushProtectedPlayer,
} from './variants/rebuild-rush/protection.ts';

function _pushProtectedRenewalRecord(
  state: UniverseState,
  session: UniverseOffseasonState,
  player: UniversePlayer,
  entry: RebuildRushProtectedPlayer,
): void {
  const existing = session.protectedRenewals ?? [];
  if (existing.some((renewal) => renewal.playerId === player.playerId)) return;
  const teamName = teamNameOf(state, player.teamId);
  session.protectedRenewals = [
    ...existing,
    {
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      teamName,
      salaryDollars: player.contract.salaryDollars,
      reason: rebuildRushProtectedRenewalReason(entry, teamName, player.contract.salaryDollars),
    },
  ];
}

/** Roll a protected player's deal into its one-year guarantee for the upcoming season. */
function _applyProtectedRenewal(
  state: UniverseState,
  session: UniverseOffseasonState,
  player: UniversePlayer,
  entry: RebuildRushProtectedPlayer,
): void {
  player.contract = rebuildRushProtectedRenewalContract(player, seasonKeyForYear(state.seasonYear + 1));
  _pushProtectedRenewalRecord(state, session, player, entry);
}

export function _expirePlayerToFreeAgency(state: UniverseState, session: UniverseOffseasonState, player: UniversePlayer): void {
  const teamId = player.teamId;
  const healthEntry = state.season.health[teamId]?.players[player.playerId];
  if (healthEntry?.careerEnding === true) {
    // Players with career-ending injuries cannot enter free agency; leave them
    // rostered with their medical flag intact so progression formally retires them.
    return;
  }
  const protectedEntry = rebuildRushProtectedPlayer(state, player.playerId);
  if (protectedEntry !== null) {
    // Mandatory retained players never reach free agency: an expiring deal
    // rolls into its one-year guarantee on the incumbent roster instead.
    // This is the single chokepoint for plain expirations and declined
    // options across interactive and delegated sessions.
    _applyProtectedRenewal(state, session, player, protectedEntry);
    return;
  }
  const teamName = teamNameOf(state, teamId);
  preservePlayerHealthForPool(state, teamId, player.playerId);
  state.players = state.players.filter((entry) => entry.playerId !== player.playerId);
  const entry = _createFreeAgentEntry(state, player, teamId, teamName);
  session.freeAgents.push(entry);
  if (!session.expiredPlayerIds.includes(player.playerId)) {
    session.expiredPlayerIds.push(player.playerId);
  }
  session.freeAgents.sort((left, right) => compareIds(left.player.playerId, right.player.playerId));
  session.expiredPlayerIds.sort(compareIds);
}

/**
 * Rescue protected players a session created before the retention guarantee
 * reached this path may already have moved: restore anyone sitting in the
 * session free-agent list, the unsigned pool, or signed away to another club
 * back onto the user's roster under the one-year guarantee. Runs whenever an
 * existing session is re-entered and before a fresh session is returned, so
 * in-flight saves self-heal on their next offseason command.
 */
export function _restoreProtectedOffseasonPlayers(state: UniverseState, session: UniverseOffseasonState): void {
  const protectedPlayers = rebuildRushProtectedPlayers(state);
  if (protectedPlayers.length === 0) return;
  for (const entry of protectedPlayers) {
    const playerId = entry.playerId;
    const rostered = state.players.find((player) => player.playerId === playerId);
    const signingIndex = session.signings.findIndex((signing) => signing.playerId === playerId);
    if (signingIndex >= 0 && rostered !== undefined && rostered.teamId !== state.userTeamId) {
      session.signings.splice(signingIndex, 1);
      if (session.dailySignings !== undefined) {
        session.dailySignings = session.dailySignings.filter((daily) => daily.playerId !== playerId);
      }
      rostered.teamId = state.userTeamId;
      restorePlayerHealthToTeam(state, state.userTeamId, rostered.playerId, UNIVERSE_FREE_AGENT_HEALTH_KEY);
      _applyProtectedRenewal(state, session, rostered, entry);
      continue;
    }
    const freeAgentIndex = session.freeAgents.findIndex((freeAgent) => freeAgent.player.playerId === playerId);
    if (freeAgentIndex >= 0) {
      const [freeAgent] = session.freeAgents.splice(freeAgentIndex, 1);
      session.expiredPlayerIds = session.expiredPlayerIds.filter((id) => id !== playerId);
      session.unsignedPlayerIds = session.unsignedPlayerIds.filter((id) => id !== playerId);
      session.userOffers = session.userOffers.filter((offer) => offer.playerId !== playerId);
      if (session.negotiations !== undefined) {
        session.negotiations = session.negotiations.filter((note) => note.playerId !== playerId);
      }
      if (session.dayProcessedPlayerIds !== undefined) {
        session.dayProcessedPlayerIds = session.dayProcessedPlayerIds.filter((id) => id !== playerId);
      }
      const pooled = state.freeAgentPlayers.find((player) => player.playerId === playerId);
      let restored = rostered ?? pooled ?? freeAgent?.player;
      if (restored === undefined) continue;
      if (rostered === undefined) {
        restored = { ...restored, teamId: state.userTeamId };
        state.players.push(restored);
      }
      state.freeAgentPlayers = state.freeAgentPlayers.filter((player) => player.playerId !== playerId);
      restorePlayerHealthToTeam(state, state.userTeamId, restored.playerId, UNIVERSE_FREE_AGENT_HEALTH_KEY);
      _applyProtectedRenewal(state, session, restored, entry);
      continue;
    }
    if (rostered === undefined) {
      const pooled = state.freeAgentPlayers.find((player) => player.playerId === playerId);
      if (pooled !== undefined) {
        state.freeAgentPlayers = state.freeAgentPlayers.filter((player) => player.playerId !== playerId);
        const restored: UniversePlayer = { ...pooled, teamId: state.userTeamId };
        state.players.push(restored);
        restorePlayerHealthToTeam(state, state.userTeamId, restored.playerId, UNIVERSE_FREE_AGENT_HEALTH_KEY);
        _applyProtectedRenewal(state, session, restored, entry);
      }
    }
  }
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function _applyOptionDecisionToPlayer(
  state: UniverseState,
  session: UniverseOffseasonState,
  player: UniversePlayer,
  decision: OffseasonOptionDecision,
  nextSeasonKey: UniverseState['seasonKey'],
): void {
  const protectedEntry = rebuildRushProtectedPlayer(state, player.playerId);
  const guaranteed = !decision.exercised && protectedEntry !== null;
  if (guaranteed && protectedEntry !== null) {
    // Declining a protected player's option cannot shed him: the decision is
    // recorded as the guaranteed renewal it effectively is, with the reason
    // the player-facing timeline and receipts will show.
    decision.exercised = true;
    decision.reason = rebuildRushProtectedRenewalReason(protectedEntry, decision.teamName, decision.salaryDollars);
  }
  session.optionDecisions.push(decision);
  if (decision.exercised) {
    player.contract = guaranteed
      ? rebuildRushProtectedRenewalContract(player, nextSeasonKey)
      : {
          ...player.contract,
          yearsRemaining: 1,
          optionType: 'none',
          signedSeasonKey: nextSeasonKey,
          ...(player.contract.salaryScheduleDollars === undefined ? {} : { salaryScheduleDollars: [player.contract.salaryDollars] }),
        };
    if (guaranteed && protectedEntry !== null) {
      _pushProtectedRenewalRecord(state, session, player, protectedEntry);
    }
    return;
  }
  _expirePlayerToFreeAgency(state, session, player);
}

export function _applyExtensionRecord(
  state: UniverseState,
  session: UniverseOffseasonState,
  player: UniversePlayer,
  extension: OffseasonExtension,
  nextSeasonKey: UniverseState['seasonKey'],
): void {
  session.extensions.push(extension);
  if (!extension.accepted) return;
  const contractRest = { ...player.contract };
  delete contractRest.annualRaisePercent;
  delete contractRest.rookieScalePick;
  const noTradeClause =
    player.contract.noTradeClause === true ||
    isNoTradeClauseEligible({ age: player.age, draftYear: player.draftYear, birdRights: true, seasonYear: state.seasonYear });
  player.contract = {
    ...contractRest,
    salaryDollars: extension.newSalaryDollars,
    yearsRemaining: extension.newYearsRemaining,
    optionType: 'none',
    rookieScale: false,
    birdRights: true,
    contractType: 'bird-rights',
    signedSeasonKey: nextSeasonKey,
    salaryScheduleDollars: contractYearlySalariesFor(extension.newSalaryDollars, extension.newYearsRemaining, 0),
    ...(noTradeClause ? { noTradeClause: true } : {}),
  };
}

export function _resolveAiExtensions(
  state: UniverseState,
  session: UniverseOffseasonState,
  nextSeasonKey: UniverseState['seasonKey'],
): void {
  const seed = universeOffseasonSeed(state.runSeed, state.seasonYear);
  const nextSeasonRules = offseasonCapRulesFor(state.seasonYear + 1, state.header.startedSeasonYear);
  for (const team of [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId))) {
    if (team.teamId === state.userTeamId) continue;
    // Apron escape valve: a team projected over next season's 2nd apron
    // lets non-core aging veterans walk rather than extending into a freeze.
    const apronPressured = universeTeamPayrollDollars(state, team.teamId) > nextSeasonRules.secondApronDollars;
    const roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    for (const player of roster) {
      if (
        apronPressured &&
        player.summaryRatings.overallRating < 84 &&
        (player.age >= 29 || player.summaryRatings.overallRating < 78)
      ) {
        continue;
      }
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
