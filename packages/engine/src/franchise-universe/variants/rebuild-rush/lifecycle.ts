import {
  UNIVERSE_DEFAULT_HEALTH_SETTINGS,
  rebuildRushChallengeStateSchema,
  type RebuildRushChallengeState,
  type RebuildRushResult,
  type RebuildRushScenarioDefinition,
  type RebuildRushSnapshot,
  type RebuildRushTimelineEntry,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import {
  buildRebuildRushSnapshot,
  buildRebuildRushTimelineEntry,
  rebuildRushArchiveSeriesWins,
  rebuildRushCareerSeriesWins,
  rebuildRushPlayoffSeriesWinsFor,
  rebuildRushSeasonIndexOf,
  reconcileRebuildRushProgress,
  type RebuildRushReconcileResult,
} from './evaluation.ts';
import { buildRebuildRushResult, liveRebuildRushSpeedScore } from './grading.ts';

function lockedSettingsSync(state: UniverseState, definition: RebuildRushScenarioDefinition): void {
  const locked = definition.lockedSettings;
  state.universeSettings = { ...locked };
  const health = state.healthSettings ?? { ...UNIVERSE_DEFAULT_HEALTH_SETTINGS };
  state.healthSettings = { ...health, injuryFrequency: locked.injuryFrequency };
}

function archiveToTimelineEntry(archive: UniverseState['history'][number]): RebuildRushTimelineEntry {
  const finish = archive.userPlayoffFinish;
  const champion = archive.championTeamId === archive.userTeamId || finish === 'champion';
  return {
    seasonKey: archive.seasonKey,
    seasonYear: archive.seasonYear,
    wins: archive.userRegularWins,
    losses: archive.userRegularLosses,
    playoffFinish: finish,
    playoffBerth: finish !== 'missed',
    seriesWins: Math.min(16, rebuildRushArchiveSeriesWins(archive)),
    titles: champion ? 1 : 0,
    champion,
    belowTax: false,
    belowCap: false,
    payrollDollars: 0,
    salaryCapDollars: 0,
    taxLineDollars: 0,
    reboundingRank: null,
    reboundingAverage: null,
    headline: `${String(archive.userRegularWins)}-${String(archive.userRegularLosses)}, ${finish.replaceAll('-', ' ')}`,
  };
}

function recordCompletedSeasons(state: UniverseState): void {
  const challenge = state.challenge;
  if (challenge === undefined) return;
  const known = new Set(challenge.seasonLog.map((entry) => entry.seasonKey as string));
  for (const archive of state.history) {
    if (known.has(archive.seasonKey)) continue;
    challenge.seasonLog.push(archiveToTimelineEntry(archive));
    known.add(archive.seasonKey);
  }
  const currentComplete =
    (state.playoffs !== null && state.playoffs.championTeamId !== null) ||
    state.phase === 'lottery-and-draft' ||
    state.phase === 'options-extensions-fa' ||
    state.phase === 'progression-and-retirements' ||
    state.phase === 'next-season-setup';
  if (currentComplete && !known.has(state.seasonKey)) {
    challenge.seasonLog.push(buildRebuildRushTimelineEntry(state));
  }
}

export function enforceRebuildRushLockedSettings(state: UniverseState, definition: RebuildRushScenarioDefinition): void {
  lockedSettingsSync(state, definition);
}

function proposalOutgoingForUser(
  state: UniverseState,
  proposal: UniverseState['incomingTradeOffers'][number]['proposal'],
): { readonly playerIds: readonly string[]; readonly assetIds: readonly string[] } | null {
  const side = proposal.sides.find((entry) => entry.teamId === state.userTeamId);
  return side === undefined ? null : { playerIds: side.playerIds, assetIds: side.assetIds };
}

/**
 * Trade checkpoints also cover commands whose asset movement never reaches
 * the GM trade ledger (draft-night trades and sign-and-trades). Keeps the
 * continuous No Bailout restriction and Return on Investment bonus honest.
 */
export function recordRebuildRushTradeAudit(
  state: UniverseState,
  previous: UniverseState,
  command: import('@hoop-rush/data-contracts').UniverseCommand,
): void {
  const challenge = state.challenge;
  if (challenge === undefined || challenge.frozenResult !== null) return;
  let outgoing: { readonly playerIds: readonly string[]; readonly assetIds: readonly string[] } | null = null;
  if ('proposal' in command) {
    outgoing = proposalOutgoingForUser(state, command.proposal);
  } else if (command.type === 'respond-hot-seat-incoming-offer' && command.action === 'accept') {
    const offer = previous.incomingTradeOffers.find((entry) => entry.offerId === command.offerId);
    if (offer !== undefined) outgoing = proposalOutgoingForUser(state, offer.proposal);
  } else if (command.type === 'execute-hot-seat-sign-and-trade') {
    outgoing = { playerIds: command.outgoingPlayerIds, assetIds: command.outgoingAssetIds };
  }
  if (outgoing === null) return;
  const audit = challenge.tradeAudit ?? { firstRoundPickTraded: false, cleanBadContractPlayers: [] };
  const assets = outgoing.assetIds
    .map((id) => state.draftAssets.find((asset) => asset.pickId === id))
    .filter((asset): asset is NonNullable<typeof asset> => asset !== undefined);
  if (assets.some((asset) => asset.round === 1)) {
    audit.firstRoundPickTraded = true;
  }
  if (assets.length === 0) {
    const badNames = new Set(challenge.originalPlayers.filter((player) => player.isBadContract).map((player) => player.displayName));
    for (const playerId of outgoing.playerIds) {
      const player =
        state.players.find((entry) => entry.playerId === playerId) ?? previous.players.find((entry) => entry.playerId === playerId);
      if (player !== undefined && badNames.has(player.displayName) && !audit.cleanBadContractPlayers.includes(player.displayName)) {
        audit.cleanBadContractPlayers.push(player.displayName);
      }
    }
  }
  challenge.tradeAudit = audit;
}

export function reconcileRebuildRushState(state: UniverseState, definition: RebuildRushScenarioDefinition): RebuildRushReconcileResult {
  const challenge = state.challenge;
  if (challenge === undefined || challenge.scenarioId !== definition.id) {
    return { completed: false, newlyEarnedBonusIds: [], result: null };
  }
  lockedSettingsSync(state, definition);
  if (challenge.frozenResult !== null) {
    return { completed: false, newlyEarnedBonusIds: [], result: challenge.frozenResult };
  }
  recordCompletedSeasons(state);
  return reconcileRebuildRushProgress({ state, definition, persist: true });
}

export function freezeRebuildRushChallenge(state: UniverseState, definition: RebuildRushScenarioDefinition): RebuildRushResult {
  const challenge = state.challenge as RebuildRushChallengeState;
  if (challenge.frozenResult !== null) return challenge.frozenResult;
  const timeline = [...challenge.seasonLog];
  if (!timeline.some((entry) => entry.seasonKey === state.seasonKey)) {
    timeline.push(buildRebuildRushTimelineEntry(state));
  }
  const after = buildRebuildRushSnapshot(state, challenge);
  const result = buildRebuildRushResult({ state, definition, challenge, timeline, seasonsTaken: rebuildRushSeasonIndexOf(state), after });
  challenge.frozenResult = result;
  state.status = 'completed';
  return result;
}

export function continueRebuildRushRun(state: UniverseState, definition: RebuildRushScenarioDefinition): boolean {
  const challenge = state.challenge;
  if (challenge === undefined || challenge.scenarioId !== definition.id) return false;
  if (challenge.frozenResult === null || state.status !== 'completed') return false;
  state.status = 'continued';
  return true;
}

export function isRebuildRushCompleted(state: UniverseState): boolean {
  return state.challenge?.frozenResult != null;
}

export function isRebuildRushContinued(state: UniverseState): boolean {
  return state.status === 'continued' && state.challenge?.frozenResult != null;
}

export interface RebuildRushTrackerSnapshot {
  readonly scenarioId: RebuildRushScenarioDefinition['id'];
  readonly seasonsTaken: number;
  readonly speedPoints: number;
  readonly speedMaxPoints: number;
  readonly objectives: RebuildRushChallengeState['objectives'];
  readonly bonuses: RebuildRushChallengeState['bonuses'];
  readonly restrictions: RebuildRushChallengeState['restrictions'];
  readonly frozenResult: RebuildRushResult | null;
  readonly baseline: RebuildRushSnapshot;
}

/**
 * Pure live tracker projection for the web client and worker queries. Does
 * not persist anything: uses the challenge's reconciled progress plus the
 * current season speed score.
 */
export function buildRebuildRushTracker(
  state: UniverseState,
  definition: RebuildRushScenarioDefinition,
): RebuildRushTrackerSnapshot | null {
  const challenge = state.challenge;
  if (challenge === undefined || challenge.scenarioId !== definition.id) return null;
  const seasonsTaken = rebuildRushSeasonIndexOf(state);
  const speed = liveRebuildRushSpeedScore({ definition, seasonsTaken });
  return {
    scenarioId: definition.id,
    seasonsTaken,
    speedPoints: speed.points,
    speedMaxPoints: speed.maxPoints,
    objectives: challenge.objectives,
    bonuses: challenge.bonuses,
    restrictions: challenge.restrictions,
    frozenResult: challenge.frozenResult,
    baseline: challenge.baseline,
  };
}

export function initialChallengeState(input: {
  readonly scenarioId: RebuildRushScenarioDefinition['id'];
  readonly contentVersion: number;
  readonly startedSeasonYear: number;
  readonly challenge: Omit<RebuildRushChallengeState, 'mode' | 'scenarioId' | 'contentVersion' | 'startedSeasonYear' | 'frozenResult'>;
}): RebuildRushChallengeState {
  return rebuildRushChallengeStateSchema.parse({
    mode: 'rebuild-rush',
    scenarioId: input.scenarioId,
    contentVersion: input.contentVersion,
    startedSeasonYear: input.startedSeasonYear,
    ...input.challenge,
    frozenResult: null,
  });
}

export function rebuildRushCareerSeriesWinTotal(state: UniverseState): number {
  return rebuildRushCareerSeriesWins(state);
}

export function rebuildRushCurrentSeriesWins(state: UniverseState): number {
  return rebuildRushPlayoffSeriesWinsFor(state.playoffs, state.userTeamId);
}
