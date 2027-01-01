import {
  UNIVERSE_MAX_PLAYER_MINUTES,
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  UNIVERSE_MINUTE_TOTAL,
  UNIVERSE_STARTING_FIVE_SIZE,
  UNIVERSE_TWO_WAY_MAX,
  type FranchiseId,
  type RebuildRushRestrictionDefinition,
  type RebuildRushScenarioDefinition,
  type SeasonKey,
  type TradeProposal,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { tradeIncomingRefs } from '../../../trade/legality.ts';
import { rebuildRushDefinitionForState } from './catalog.ts';
import { rebuildRushPlayerId } from './players.ts';
import { rebuildRushProtectedPlayers } from './protection.ts';

export interface RebuildRushRestrictionViolation {
  readonly code: string;
  readonly message: string;
}

export interface RebuildRushRestrictionStatus {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly satisfied: boolean;
  readonly violated: boolean;
  readonly seasonKey: SeasonKey | null;
}

function activeDefinitionForState(state: Pick<UniverseState, 'challenge'>): RebuildRushScenarioDefinition | null {
  const challenge = state.challenge;
  if (challenge === undefined || challenge.frozenResult !== null) return null;
  return rebuildRushDefinitionForState(state);
}

function teamNameOf(state: Pick<UniverseState, 'teams'>, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

function playerNameOf(state: Pick<UniverseState, 'players'>, playerId: string): string {
  return state.players.find((player) => player.playerId === playerId)?.displayName ?? playerId;
}

function seasonYearOfKey(seasonKey: string): number {
  const year = Number.parseInt(seasonKey.slice(0, 4), 10);
  return Number.isFinite(year) ? year : 0;
}

function groupOriginalIds(state: Pick<UniverseState, 'challenge'>, group: string): readonly string[] {
  return (state.challenge?.originalPlayers ?? []).filter((player) => player.group === group).map((player) => player.playerId as string);
}

export function rebuildRushDraftInfoForPlayer(
  state: Pick<UniverseState, 'gmLedger' | 'challenge' | 'userTeamId'>,
  playerId: string,
): { readonly seasonKey: SeasonKey; readonly round: 1 | 2 } | null {
  for (const entry of state.gmLedger) {
    if (entry.kind !== 'draft-pick' || entry.teamId !== state.userTeamId) continue;
    if (entry.pickId.startsWith('udfa-')) continue;
    if (String(entry.prospectId) === playerId || entry.historicalPlayerId === playerId) {
      return { seasonKey: entry.seasonKey, round: entry.round };
    }
  }
  const record = state.challenge?.developmentPlayers.find((player) => String(player.playerId) === playerId);
  if (record?.draftSeasonKey != null && record.draftRound != null) {
    return { seasonKey: record.draftSeasonKey, round: record.draftRound };
  }
  return null;
}

export function rebuildRushTradesUsed(
  state: Pick<UniverseState, 'gmLedger' | 'challenge' | 'seasonKey'>,
  period: 'season' | 'challenge',
): number {
  const challenge = state.challenge;
  const stored = challenge?.completedTradesBySeason ?? {};
  const storedValues = Object.values(stored);
  if (period === 'season') {
    const seasonValue = stored[state.seasonKey];
    if (seasonValue !== undefined) return seasonValue;
    return state.gmLedger.filter((entry) => entry.kind === 'trade' && entry.seasonKey === state.seasonKey).length;
  }
  if (storedValues.length > 0) return storedValues.reduce((sum, value) => sum + value, 0);
  return state.gmLedger.filter((entry) => entry.kind === 'trade').length;
}

function currentVeteranSalary(player: UniversePlayer): number {
  return Math.max(0, Math.round(player.contract.salaryDollars));
}

function formatMillions(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}

function restrictionTitle(definition: RebuildRushScenarioDefinition, restriction: RebuildRushRestrictionDefinition): string {
  return restriction.label ?? definition.title;
}

/** The group retention minimum cannot be broken by a trade or waiver. */
function groupRetentionViolation(
  state: Pick<UniverseState, 'challenge' | 'players' | 'userTeamId'>,
  restriction: Extract<RebuildRushRestrictionDefinition, { type: 'retain-group' }>,
  outgoingPlayerIds: readonly string[],
): string | null {
  const originalIds = new Set(groupOriginalIds(state, restriction.group));
  if (originalIds.size === 0) return null;
  const roster = state.players.filter((player) => player.teamId === state.userTeamId);
  const retained = roster.filter((player) => originalIds.has(String(player.playerId)));
  const removed = new Set(outgoingPlayerIds.map(String));
  const remaining = retained.filter((player) => !removed.has(String(player.playerId))).length;
  if (remaining >= restriction.minCount) return null;
  return `You must keep at least ${String(restriction.minCount)} original ${restriction.group} player${restriction.minCount === 1 ? '' : 's'} on your roster (this would leave ${String(remaining)}).`;
}

function draftPickProtectionViolation(
  state: Pick<UniverseState, 'draftAssets' | 'draft' | 'userTeamId'>,
  restriction: Extract<RebuildRushRestrictionDefinition, { type: 'protect-draft-picks' }>,
  outgoingAssetIds: readonly string[],
): string | null {
  for (const assetId of outgoingAssetIds) {
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    if (asset !== undefined) {
      if (asset.round !== restriction.round) continue;
      const own = asset.kind === 'pick' ? asset.originalTeamId === state.userTeamId : asset.ownerTeamId === state.userTeamId;
      if (restriction.scope === 'all' || own) {
        const roundLabel = restriction.round === 1 ? 'first-round' : 'second-round';
        return restriction.scope === 'own'
          ? `You cannot trade your own ${roundLabel} picks in this challenge.`
          : `You cannot trade future ${roundLabel} picks in this challenge.`;
      }
      continue;
    }
    const slot = state.draft?.order.find((entry) => entry.pickId === assetId);
    if (slot === undefined || slot.round !== restriction.round || slot.teamId !== state.userTeamId) continue;
    if (restriction.scope === 'all' || slot.originalTeamId === state.userTeamId) {
      const roundLabel = restriction.round === 1 ? 'first-round' : 'second-round';
      return restriction.scope === 'own'
        ? `You cannot trade your own ${roundLabel} picks in this challenge.`
        : `You cannot trade future ${roundLabel} picks in this challenge.`;
    }
  }
  return null;
}

export function rebuildRushTradeRestrictionViolations(state: UniverseState, proposal: TradeProposal): RebuildRushRestrictionViolation[] {
  const definition = activeDefinitionForState(state);
  if (definition === null || definition.restrictions.length === 0) return [];
  const userSideIndex = proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
  const userSide = proposal.sides[userSideIndex];
  if (userSide === undefined) return [];
  const partnerSides = proposal.sides.filter((side) => side.teamId !== state.userTeamId);
  const incoming = tradeIncomingRefs(proposal, userSideIndex);
  const violations: RebuildRushRestrictionViolation[] = [];
  const add = (message: string): void => {
    if (!violations.some((violation) => violation.message === message)) {
      violations.push({ code: 'challenge-restriction', message: message.slice(0, 320) });
    }
  };
  for (const restriction of definition.restrictions) {
    switch (restriction.type) {
      case 'disable-transaction-type':
        if (restriction.transactionType === 'trade') {
          add(`${restrictionTitle(definition, restriction)} does not allow trades.`);
        }
        break;
      case 'trade-limit': {
        const used = rebuildRushTradesUsed(state, restriction.period);
        if (used >= restriction.count) {
          add(
            restriction.period === 'season'
              ? `You have completed all ${String(restriction.count)} permitted trades this season.`
              : `You have completed all ${String(restriction.count)} permitted trades in this challenge.`,
          );
        }
        break;
      }
      case 'block-trading-partner':
        if (partnerSides.some((side) => side.teamId === restriction.teamId)) {
          add(restriction.description ?? `Trades with the ${teamNameOf(state, restriction.teamId)} are blocked in ${definition.title}.`);
        }
        break;
      case 'protect-draft-picks': {
        const message = draftPickProtectionViolation(state, restriction, userSide.assetIds);
        if (message !== null) add(restriction.description ?? message);
        break;
      }
      case 'retain-group': {
        const message = groupRetentionViolation(state, restriction, userSide.playerIds);
        if (message !== null) add(message);
        break;
      }
      case 'acquisition-age-limit':
        for (const playerId of incoming.playerIds) {
          const player = state.players.find((entry) => entry.playerId === playerId);
          if (player === undefined) continue;
          if (restriction.maxAge !== undefined && player.age > restriction.maxAge) {
            add(
              `The ${definition.title} only recruits players aged ${String(restriction.maxAge)} or younger (${player.displayName} is ${String(player.age)}).`,
            );
          } else if (restriction.minAge !== undefined && player.age < restriction.minAge) {
            add(
              `The ${definition.title} only recruits players aged ${String(restriction.minAge)} or older (${player.displayName} is ${String(player.age)}).`,
            );
          }
        }
        break;
      case 'acquisition-overall-limit':
        for (const playerId of incoming.playerIds) {
          const player = state.players.find((entry) => entry.playerId === playerId);
          if (player === undefined) continue;
          const overall = Math.round(player.summaryRatings.overallRating);
          if (restriction.maxOverall !== undefined && overall > restriction.maxOverall) {
            add(
              `${definition.title} cannot acquire external players above ${String(restriction.maxOverall)} overall (${player.displayName} is ${String(overall)} OVR).`,
            );
          } else if (restriction.minOverall !== undefined && overall < restriction.minOverall) {
            add(
              `${definition.title} cannot acquire external players below ${String(restriction.minOverall)} overall (${player.displayName} is ${String(overall)} OVR).`,
            );
          }
        }
        break;
      case 'contract-limit':
        if ((restriction.appliesTo ?? 'external-signings') === 'all-acquisitions') {
          for (const playerId of incoming.playerIds) {
            const player = state.players.find((entry) => entry.playerId === playerId);
            if (player !== undefined && currentVeteranSalary(player) > restriction.maxSalaryDollars) {
              add(
                `${definition.title} cannot acquire contracts above ${formatMillions(restriction.maxSalaryDollars)} per year (${player.displayName} earns ${formatMillions(currentVeteranSalary(player))}).`,
              );
            }
          }
        }
        break;
      case 'minimum-tenure': {
        for (const playerId of userSide.playerIds) {
          const info = rebuildRushDraftInfoForPlayer(state, playerId);
          const record = state.challenge?.developmentPlayers.find((entry) => String(entry.playerId) === playerId);
          if (restriction.draftedOnly === true && info === null) continue;
          const acquiredSeasonKey = restriction.draftedOnly === true ? info?.seasonKey : (info?.seasonKey ?? record?.acquiredSeasonKey);
          if (acquiredSeasonKey === undefined) continue;
          const seasonsElapsed = state.seasonYear - seasonYearOfKey(acquiredSeasonKey);
          if (seasonsElapsed < restriction.seasons) {
            add(
              restriction.draftedOnly === true
                ? `Newly drafted players cannot be traded during their first season (${playerNameOf(state, playerId)}).`
                : `${playerNameOf(state, playerId)} cannot be traded until ${String(restriction.seasons)} season${restriction.seasons === 1 ? '' : 's'} after signing.`,
            );
          }
        }
        break;
      }
      case 'protect-player':
        // Owned by protection.ts (shared trade, waiver, draft-trim and
        // retirement/FA lifecycle guarantee).
        break;
      case 'mandatory-starter':
      case 'minimum-minutes':
      case 'waiver-restriction':
        break;
    }
  }
  return violations;
}

export function rebuildRushTradeRestrictionRejection(
  state: UniverseState,
  proposal: TradeProposal,
): RebuildRushRestrictionViolation | null {
  return rebuildRushTradeRestrictionViolations(state, proposal)[0] ?? null;
}

export function rebuildRushSigningRestrictionRejection(
  state: UniverseState,
  player: Pick<UniversePlayer, 'displayName' | 'age' | 'summaryRatings'>,
  input: { readonly isExternal: boolean; readonly salaryDollars?: number; readonly transaction?: 'signing' | 'extension' },
): RebuildRushRestrictionViolation | null {
  const definition = activeDefinitionForState(state);
  if (definition === null) return null;
  const transaction = input.transaction ?? 'signing';
  const overall = Math.round(player.summaryRatings.overallRating);
  for (const restriction of definition.restrictions) {
    if (restriction.type === 'disable-transaction-type' && restriction.transactionType === transaction) {
      return {
        code: 'challenge-restriction',
        message:
          `${restrictionTitle(definition, restriction)} does not allow ${transaction === 'signing' ? 'signings' : 'extensions'}.`.slice(
            0,
            320,
          ),
      };
    }
    if (transaction !== 'signing' || !input.isExternal) continue;
    if (restriction.type === 'acquisition-age-limit') {
      if (restriction.maxAge !== undefined && player.age > restriction.maxAge) {
        return {
          code: 'challenge-restriction',
          message:
            `The ${definition.title} only recruits players aged ${String(restriction.maxAge)} or younger (${player.displayName} is ${String(player.age)}).`.slice(
              0,
              320,
            ),
        };
      }
      if (restriction.minAge !== undefined && player.age < restriction.minAge) {
        return {
          code: 'challenge-restriction',
          message:
            `The ${definition.title} only recruits players aged ${String(restriction.minAge)} or older (${player.displayName} is ${String(player.age)}).`.slice(
              0,
              320,
            ),
        };
      }
    }
    if (restriction.type === 'acquisition-overall-limit') {
      if (restriction.maxOverall !== undefined && overall > restriction.maxOverall) {
        return {
          code: 'challenge-restriction',
          message:
            `${definition.title} cannot acquire external players above ${String(restriction.maxOverall)} overall (${player.displayName} is ${String(overall)} OVR).`.slice(
              0,
              320,
            ),
        };
      }
      if (restriction.minOverall !== undefined && overall < restriction.minOverall) {
        return {
          code: 'challenge-restriction',
          message:
            `${definition.title} cannot acquire external players below ${String(restriction.minOverall)} overall (${player.displayName} is ${String(overall)} OVR).`.slice(
              0,
              320,
            ),
        };
      }
    }
    if (restriction.type === 'contract-limit' && input.salaryDollars !== undefined && input.salaryDollars > restriction.maxSalaryDollars) {
      return {
        code: 'challenge-restriction',
        message:
          `${definition.title} cannot sign external free agents above ${formatMillions(restriction.maxSalaryDollars)} annually (${player.displayName} would earn ${formatMillions(input.salaryDollars)}).`.slice(
            0,
            320,
          ),
      };
    }
  }
  return null;
}

export function rebuildRushWaiverRestrictionRejection(state: UniverseState, playerId: string): RebuildRushRestrictionViolation | null {
  const definition = activeDefinitionForState(state);
  if (definition === null) return null;
  const player = state.players.find((entry) => entry.playerId === playerId && entry.teamId === state.userTeamId);
  if (player === undefined) return null;
  for (const restriction of definition.restrictions) {
    if (restriction.type === 'disable-transaction-type' && restriction.transactionType === 'waiver') {
      return {
        code: 'challenge-restriction',
        message: `${restrictionTitle(definition, restriction)} does not allow waivers.`.slice(0, 320),
      };
    }
    if (restriction.type === 'waiver-restriction' && currentVeteranSalary(player) > restriction.maxSalaryDollars) {
      return {
        code: 'challenge-restriction',
        message:
          `${definition.title} cannot waive players earning above ${formatMillions(restriction.maxSalaryDollars)} (${player.displayName} earns ${formatMillions(currentVeteranSalary(player))}).`.slice(
            0,
            320,
          ),
      };
    }
    if (restriction.type === 'retain-group') {
      const message = groupRetentionViolation(state, restriction, [playerId]);
      if (message !== null) return { code: 'challenge-restriction', message: message.slice(0, 320) };
    }
  }
  return null;
}

function healthOf(state: Pick<UniverseState, 'season' | 'userTeamId'>, playerId: string): { readonly injured: boolean } {
  const entry = state.season.health[state.userTeamId]?.players[playerId];
  return { injured: (entry?.injuryGamesRemaining ?? 0) > 0 || entry?.careerEnding === true };
}

function rosterPlayer(state: Pick<UniverseState, 'players' | 'userTeamId'>, playerId: string): UniversePlayer | undefined {
  return state.players.find((player) => player.teamId === state.userTeamId && String(player.playerId) === playerId);
}

function restrictionPlayerId(definition: RebuildRushScenarioDefinition, playerId: string): string {
  return rebuildRushPlayerId(definition.id, playerId);
}

export interface RebuildRushRotationCandidate {
  readonly startingFive?: readonly string[] | null;
  readonly minuteTargets?: Readonly<Record<string, number>> | null;
}

export function rebuildRushRestRestrictionRejection(state: UniverseState, playerId: string): RebuildRushRestrictionViolation | null {
  const definition = activeDefinitionForState(state);
  if (definition === null) return null;
  const player = rosterPlayer(state, playerId);
  if (player === undefined || healthOf(state, playerId).injured) return null;
  for (const restriction of definition.restrictions) {
    if (restriction.type !== 'mandatory-starter' && restriction.type !== 'minimum-minutes') continue;
    if (restrictionPlayerId(definition, restriction.playerId) !== playerId) continue;
    return {
      code: 'challenge-restriction',
      message: `${player.displayName} is subject to a rotation requirement while healthy and cannot be rested.`.slice(0, 320),
    };
  }
  return null;
}

export function rebuildRushRotationRestrictionRejection(
  state: UniverseState,
  candidate: RebuildRushRotationCandidate,
): RebuildRushRestrictionViolation | null {
  const definition = activeDefinitionForState(state);
  if (definition === null) return null;
  const effectiveStarters =
    candidate.startingFive === undefined
      ? (state.coaching.startingFive ?? []).map(String)
      : candidate.startingFive === null
        ? []
        : candidate.startingFive.map(String);
  const effectiveMinutes =
    candidate.minuteTargets === undefined
      ? (state.coaching.minuteTargets ?? {})
      : candidate.minuteTargets === null
        ? {}
        : candidate.minuteTargets;
  for (const restriction of definition.restrictions) {
    if (restriction.type !== 'mandatory-starter' && restriction.type !== 'minimum-minutes') continue;
    const playerId = restrictionPlayerId(definition, restriction.playerId);
    const player = rosterPlayer(state, playerId);
    if (player === undefined) continue;
    if (healthOf(state, playerId).injured) continue;
    if (restriction.type === 'mandatory-starter') {
      if (!effectiveStarters.includes(playerId)) {
        return {
          code: 'challenge-restriction',
          message: `Rotation requirement: ${player.displayName} must start when healthy.`.slice(0, 320),
        };
      }
    } else {
      const scheduled = Math.max(0, Math.round(effectiveMinutes[playerId] ?? 0));
      if (scheduled < restriction.minutes) {
        return {
          code: 'challenge-restriction',
          message:
            `Rotation requirement: ${player.displayName} must receive at least ${String(restriction.minutes)} scheduled minutes while healthy (currently ${String(scheduled)}).`.slice(
              0,
              320,
            ),
        };
      }
    }
  }
  return null;
}

function sameNumberMap(left: Readonly<Record<string, number>> | undefined, right: Readonly<Record<string, number>> | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length && leftKeys.every((key) => left[key] === right[key]);
}

/**
 * Repairs automated/stale rotations so a mandatory starter or scheduled-minute
 * floor is always honored while the player is healthy. Manual commands are
 * rejected before this runs; this is the automation/injury-recovery safety net.
 */
export function applyRebuildRushRotationSafeguards(state: UniverseState, definitionInput?: RebuildRushScenarioDefinition | null): boolean {
  const definition = definitionInput === undefined ? activeDefinitionForState(state) : definitionInput;
  if (definition === null || definition === undefined || state.challenge?.frozenResult !== null) return false;
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        String(left.playerId).localeCompare(String(right.playerId)),
    );
  if (roster.length === 0) return false;
  const rosterIds = new Set(roster.map((player) => String(player.playerId)));
  const requiredStarters = new Set<string>();
  const requiredMinutes = new Map<string, number>();
  for (const restriction of definition.restrictions) {
    if (restriction.type !== 'mandatory-starter' && restriction.type !== 'minimum-minutes') continue;
    const playerId = restrictionPlayerId(definition, restriction.playerId);
    if (!rosterIds.has(playerId) || healthOf(state, playerId).injured) continue;
    if (restriction.type === 'mandatory-starter') {
      requiredStarters.add(playerId);
      if (!requiredMinutes.has(playerId)) requiredMinutes.set(playerId, 1);
    } else {
      requiredMinutes.set(playerId, Math.max(requiredMinutes.get(playerId) ?? 0, restriction.minutes));
    }
  }
  if (requiredStarters.size === 0 && requiredMinutes.size === 0) return false;
  const previousStarters = (state.coaching.startingFive ?? []).map(String);
  let startingFive = previousStarters.filter((playerId) => rosterIds.has(playerId));
  const ensureStartersFilled = (): void => {
    for (const player of roster) {
      if (startingFive.length >= UNIVERSE_STARTING_FIVE_SIZE) break;
      if (!startingFive.includes(String(player.playerId))) startingFive.push(String(player.playerId));
    }
  };
  if (startingFive.length === 0) ensureStartersFilled();
  for (const requiredId of requiredStarters) {
    if (startingFive.includes(requiredId)) continue;
    ensureStartersFilled();
    if (startingFive.length < UNIVERSE_STARTING_FIVE_SIZE) {
      startingFive.push(requiredId);
      continue;
    }
    let replaceIndex = -1;
    let replaceWeight = Number.POSITIVE_INFINITY;
    for (let index = 0; index < startingFive.length; index += 1) {
      const candidateId = startingFive[index];
      if (candidateId === undefined || requiredStarters.has(candidateId)) continue;
      const weight =
        (state.coaching.minuteTargets?.[candidateId] ?? 0) * 1000 +
        (roster.find((player) => String(player.playerId) === candidateId)?.summaryRatings.overallRating ?? 0);
      if (weight < replaceWeight) {
        replaceWeight = weight;
        replaceIndex = index;
      }
    }
    if (replaceIndex < 0) replaceIndex = startingFive.length - 1;
    startingFive[replaceIndex] = requiredId;
  }
  const targets: Record<string, number> = {};
  for (const player of roster) {
    const playerId = String(player.playerId);
    targets[playerId] = Math.max(0, Math.min(UNIVERSE_MAX_PLAYER_MINUTES, Math.round(state.coaching.minuteTargets?.[playerId] ?? 0)));
  }
  for (const [playerId, minutes] of requiredMinutes) {
    targets[playerId] = Math.max(targets[playerId] ?? 0, Math.min(UNIVERSE_MAX_PLAYER_MINUTES, minutes));
  }
  const nonRequired = roster
    .map((player) => String(player.playerId))
    .filter((playerId) => !requiredMinutes.has(playerId))
    .sort(
      (left, right) =>
        (targets[right] ?? 0) - (targets[left] ?? 0) ||
        (roster.find((player) => String(player.playerId) === right)?.summaryRatings.overallRating ?? 0) -
          (roster.find((player) => String(player.playerId) === left)?.summaryRatings.overallRating ?? 0) ||
        left.localeCompare(right),
    );
  let total = Object.values(targets).reduce((sum, value) => sum + value, 0);
  if (total < UNIVERSE_MINUTE_TOTAL) {
    let remaining = UNIVERSE_MINUTE_TOTAL - total;
    const allIds = roster.map((player) => String(player.playerId));
    for (const candidateIds of [nonRequired, allIds]) {
      let guard = 0;
      while (remaining > 0 && guard < 5000) {
        guard += 1;
        let changed = false;
        for (const playerId of candidateIds) {
          if (remaining === 0) break;
          const current = targets[playerId] ?? 0;
          if (current >= UNIVERSE_MAX_PLAYER_MINUTES) continue;
          targets[playerId] = current + 1;
          remaining -= 1;
          changed = true;
        }
        if (!changed) break;
      }
      if (remaining === 0) break;
    }
    total = Object.values(targets).reduce((sum, value) => sum + value, 0);
  } else if (total > UNIVERSE_MINUTE_TOTAL) {
    let excess = total - UNIVERSE_MINUTE_TOTAL;
    let guard = 0;
    while (excess > 0 && guard < 5000) {
      guard += 1;
      let changed = false;
      for (const playerId of nonRequired) {
        if (excess === 0) break;
        const current = targets[playerId] ?? 0;
        if (current <= 0) continue;
        targets[playerId] = current - 1;
        excess -= 1;
        changed = true;
      }
      if (!changed) {
        for (const [playerId, floor] of requiredMinutes) {
          if (excess === 0) break;
          const current = targets[playerId] ?? 0;
          if (current <= floor) continue;
          targets[playerId] = current - 1;
          excess -= 1;
          changed = true;
        }
      }
      if (!changed) break;
    }
  }
  const startersChanged =
    previousStarters.length !== startingFive.length || previousStarters.some((playerId, index) => playerId !== startingFive[index]);
  const minutesChanged = !sameNumberMap(state.coaching.minuteTargets, targets);
  if (!startersChanged && !minutesChanged) return false;
  state.coaching = { ...state.coaching, startingFive: startingFive as UniverseState['coaching']['startingFive'], minuteTargets: targets };
  return true;
}

export function buildRebuildRushRestrictionStatuses(
  state: UniverseState,
  definition: RebuildRushScenarioDefinition,
): RebuildRushRestrictionStatus[] {
  const statuses: RebuildRushRestrictionStatus[] = [];
  for (const restriction of definition.restrictions) {
    const label = restriction.label ?? defaultRestrictionLabel(restriction);
    const push = (satisfied: boolean, detail: string, seasonKey: SeasonKey | null = null): void => {
      statuses.push({ id: restriction.id, label, detail: detail.slice(0, 320), satisfied, violated: !satisfied, seasonKey });
    };
    switch (restriction.type) {
      case 'protect-player': {
        const playerId = restrictionPlayerId(definition, restriction.playerId);
        const player = rosterPlayer(state, playerId);
        push(
          player !== undefined,
          player !== undefined
            ? `${player.displayName} is on the roster and cannot be traded or waived.`
            : `${restriction.playerId} is no longer on the roster.`,
        );
        break;
      }
      case 'retain-group': {
        const originalIds = new Set(groupOriginalIds(state, restriction.group));
        const retained = state.players.filter((player) => player.teamId === state.userTeamId && originalIds.has(String(player.playerId)));
        const satisfied = retained.length >= restriction.minCount;
        push(
          satisfied,
          `Retained ${String(retained.length)} of ${String(originalIds.size)} original ${restriction.group} player${originalIds.size === 1 ? '' : 's'} (minimum ${String(restriction.minCount)}).`,
        );
        break;
      }
      case 'mandatory-starter': {
        const playerId = restrictionPlayerId(definition, restriction.playerId);
        const player = rosterPlayer(state, playerId);
        if (player === undefined) {
          push(false, `${restriction.playerId} is no longer on the roster.`);
        } else if (healthOf(state, playerId).injured) {
          push(true, `${player.displayName} is injured — starter requirement temporarily suspended.`);
        } else {
          const starts = (state.coaching.startingFive ?? []).map(String).includes(playerId);
          push(starts, starts ? `${player.displayName} is in the starting five.` : `${player.displayName} must start when healthy.`);
        }
        break;
      }
      case 'minimum-minutes': {
        const playerId = restrictionPlayerId(definition, restriction.playerId);
        const player = rosterPlayer(state, playerId);
        if (player === undefined) {
          push(false, `${restriction.playerId} is no longer on the roster.`);
        } else if (healthOf(state, playerId).injured) {
          push(true, `${player.displayName} is injured — minimum-minutes requirement temporarily suspended.`);
        } else {
          const scheduled = Math.round(state.coaching.minuteTargets?.[playerId] ?? 0);
          push(
            scheduled >= restriction.minutes,
            `Scheduled minutes: ${String(scheduled)} / ${String(restriction.minutes)} MPG${scheduled >= restriction.minutes ? '' : ' (below requirement)'}.`,
          );
        }
        break;
      }
      case 'trade-limit': {
        const used = rebuildRushTradesUsed(state, restriction.period);
        const remaining = Math.max(0, restriction.count - used);
        push(
          used <= restriction.count,
          `${String(used)} of ${String(restriction.count)} ${restriction.period === 'season' ? 'trades used this season' : 'trades used in this challenge'} (${String(remaining)} remaining).`,
        );
        break;
      }
      case 'block-trading-partner':
        push(true, `Trades with the ${teamNameOf(state, restriction.teamId)} are blocked.`);
        break;
      case 'protect-draft-picks':
        push(
          true,
          restriction.scope === 'own'
            ? `Own ${restriction.round === 1 ? 'first' : 'second'}-round picks cannot be traded.`
            : `Future ${restriction.round === 1 ? 'first' : 'second'}-round picks cannot be traded.`,
        );
        break;
      case 'acquisition-age-limit':
        push(
          true,
          [
            restriction.minAge !== undefined ? `at least ${String(restriction.minAge)}` : null,
            restriction.maxAge !== undefined ? `aged ${String(restriction.maxAge)} or younger` : null,
          ]
            .filter((value): value is string => value !== null)
            .join(' and ') || 'Acquisition age filter active.',
        );
        break;
      case 'acquisition-overall-limit':
        push(
          true,
          [
            restriction.minOverall !== undefined ? `at least ${String(restriction.minOverall)} OVR` : null,
            restriction.maxOverall !== undefined ? `no higher than ${String(restriction.maxOverall)} OVR` : null,
          ]
            .filter((value): value is string => value !== null)
            .join(' and ') || 'Acquisition overall filter active.',
        );
        break;
      case 'contract-limit':
        push(true, `External signings are capped at ${formatMillions(restriction.maxSalaryDollars)} per year.`);
        break;
      case 'waiver-restriction':
        push(true, `Players earning above ${formatMillions(restriction.maxSalaryDollars)} cannot be waived.`);
        break;
      case 'minimum-tenure':
        push(
          true,
          restriction.draftedOnly === true
            ? 'Newly drafted players cannot be traded during their first season.'
            : `Newly acquired players cannot be traded for ${String(restriction.seasons)} season${restriction.seasons === 1 ? '' : 's'}.`,
        );
        break;
      case 'disable-transaction-type':
        push(true, `${restriction.transactionType} transactions are disabled.`);
        break;
    }
  }
  return statuses;
}

export function defaultRestrictionLabel(restriction: RebuildRushRestrictionDefinition): string {
  switch (restriction.type) {
    case 'protect-player':
      return 'Protected franchise player';
    case 'retain-group':
      return `Retain original group (min ${String(restriction.minCount)})`;
    case 'mandatory-starter':
      return 'Mandatory starter';
    case 'minimum-minutes':
      return `Minimum ${String(restriction.minutes)} scheduled MPG`;
    case 'trade-limit':
      return `Max ${String(restriction.count)} trade${restriction.count === 1 ? '' : 's'} ${restriction.period === 'season' ? 'per season' : 'per challenge'}`;
    case 'block-trading-partner':
      return 'Blocked trading partner';
    case 'protect-draft-picks':
      return `Protect ${restriction.scope === 'own' ? 'own ' : ''}${restriction.round === 1 ? 'first' : 'second'}-round picks`;
    case 'acquisition-age-limit':
      return restriction.maxAge !== undefined
        ? `Acquire players aged ${String(restriction.maxAge)} or younger`
        : `Acquire players aged ${String(restriction.minAge)} or older`;
    case 'acquisition-overall-limit':
      return restriction.maxOverall !== undefined
        ? `Acquire external players ${String(restriction.maxOverall)} OVR or lower`
        : `Acquire external players ${String(restriction.minOverall)} OVR or higher`;
    case 'contract-limit':
      return `Max external salary ${formatMillions(restriction.maxSalaryDollars)}`;
    case 'waiver-restriction':
      return `No waiving salaries above ${formatMillions(restriction.maxSalaryDollars)}`;
    case 'minimum-tenure':
      return restriction.draftedOnly === true
        ? 'No trading newly drafted players for one season'
        : `Minimum tenure ${String(restriction.seasons)} season(s)`;
    case 'disable-transaction-type':
      return `No ${restriction.transactionType} transactions`;
  }
}

/**
 * Lightweight roster legality check used by the immediate-completion
 * requirement and tracker. Mirrors the engine's shared roster bounds.
 */
export function rebuildRushRosterIsLegal(state: Pick<UniverseState, 'players' | 'userTeamId'>): boolean {
  const roster = state.players.filter((player) => player.teamId === state.userTeamId);
  const standard = roster.filter((player) => (player.rosterSlot ?? 'standard') !== 'two-way').length;
  const twoWay = roster.filter((player) => player.rosterSlot === 'two-way').length;
  return standard >= UNIVERSE_MIN_ROSTER_SIZE && standard <= UNIVERSE_MAX_ROSTER_SIZE && twoWay <= UNIVERSE_TWO_WAY_MAX;
}

/** Active-attempt scenario resolver used by restriction callers. */
export function activeRebuildRushDefinitionForState(state: Pick<UniverseState, 'challenge'>): RebuildRushScenarioDefinition | null {
  return activeDefinitionForState(state);
}

/** Resolve a protected restriction (for UI/diagnostics). */
export function rebuildRushRestrictionProtectedPlayers(
  state: Pick<UniverseState, 'challenge'>,
): ReturnType<typeof rebuildRushProtectedPlayers> {
  return rebuildRushProtectedPlayers(state);
}
