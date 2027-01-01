import {
  UNIVERSE_DEFAULT_HEALTH_SETTINGS,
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
  rebuildRushSeasonIndexOf,
  reconcileRebuildRushProgress,
  syncRebuildRushDevelopmentState,
  syncRebuildRushRivalryState,
  type RebuildRushReconcileResult,
} from './evaluation.ts';
import { applyRebuildRushRotationSafeguards, buildRebuildRushRestrictionStatuses } from './restrictions.ts';
import { buildRebuildRushResult, liveRebuildRushSpeedScore } from './grading.ts';
import { universeRegularStatsRows } from '../../stats-rows.ts';
import { scheduleForState } from '../../phases/game-sim.ts';
import type { RebuildRushCondition } from '@hoop-rush/data-contracts';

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
  const completedTrade =
    command.type === 'execute-hot-seat-trade' ||
    command.type === 'edit-hot-seat-incoming-offer' ||
    command.type === 'execute-hot-seat-draft-trade' ||
    command.type === 'execute-hot-seat-sign-and-trade' ||
    (command.type === 'respond-hot-seat-incoming-offer' && command.action === 'accept');
  // Automated incoming-offer acceptance can execute a trade inside a
  // non-trade command, so count every newly added user trade-ledger row as
  // well. Draft-night and sign-and-trade moves that bypass the ledger still
  // count through their explicit command type.
  const priorLedgerTrades = previous.gmLedger.filter((entry) => entry.kind === 'trade' && entry.seasonKey === state.seasonKey).length;
  const currentLedgerTrades = state.gmLedger.filter((entry) => entry.kind === 'trade' && entry.seasonKey === state.seasonKey).length;
  const ledgerDelta = Math.max(0, currentLedgerTrades - priorLedgerTrades);
  const completedTradeDelta = ledgerDelta > 0 ? ledgerDelta : completedTrade ? 1 : 0;
  if (completedTradeDelta > 0) {
    const stored = challenge.completedTradesBySeason?.[state.seasonKey];
    const trades = (challenge.completedTradesBySeason ??= {});
    trades[state.seasonKey] = (stored ?? priorLedgerTrades) + completedTradeDelta;
  }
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
  syncRebuildRushDevelopmentState(state, definition);
  syncRebuildRushRivalryState(state, definition);
  applyRebuildRushRotationSafeguards(state, definition);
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

export interface RebuildRushHouseRuleStatus {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly satisfied: boolean;
  readonly violated: boolean;
}

export interface RebuildRushSpotlight {
  readonly kind: 'rivalry' | 'group' | 'assets' | 'development' | 'featured';
  readonly title: string;
  readonly subtitle: string;
  readonly stats: readonly { readonly label: string; readonly value: string }[];
  readonly rows: readonly {
    readonly label: string;
    readonly value: string;
    readonly detail?: string;
    readonly tone?: 'good' | 'warn' | 'muted';
  }[];
  readonly note?: string;
}

export interface RebuildRushTrackerSnapshot {
  readonly scenarioId: RebuildRushScenarioDefinition['id'];
  readonly seasonsTaken: number;
  readonly speedPoints: number;
  readonly speedMaxPoints: number;
  readonly objectives: RebuildRushChallengeState['objectives'];
  readonly bonuses: RebuildRushChallengeState['bonuses'];
  readonly restrictions: RebuildRushChallengeState['restrictions'];
  readonly houseRules: readonly RebuildRushHouseRuleStatus[];
  readonly spotlight: RebuildRushSpotlight | null;
  readonly frozenResult: RebuildRushResult | null;
  readonly baseline: RebuildRushSnapshot;
}

function allConditionsOf(definition: RebuildRushScenarioDefinition): RebuildRushCondition[] {
  return [...definition.objectives.map((objective) => objective.condition), ...definition.bonuses.map((bonus) => bonus.condition)];
}

function buildSpotlight(
  state: UniverseState,
  definition: RebuildRushScenarioDefinition,
  challenge: RebuildRushChallengeState,
  currentSnapshot: RebuildRushSnapshot,
): RebuildRushSpotlight | null {
  const conditions = allConditionsOf(definition);
  const rivalryCondition = conditions.find((condition) => 'rivalTeamId' in condition);
  if (rivalryCondition !== undefined && 'rivalTeamId' in rivalryCondition) {
    const rivalTeamId = rivalryCondition.rivalTeamId;
    const rival = state.teams.find((team) => team.teamId === rivalTeamId);
    const seasons = (challenge.rivalrySeasons ?? []).filter((entry) => entry.rivalTeamId === rivalTeamId);
    const currentSeason = seasons.find((entry) => entry.seasonKey === state.seasonKey);
    const allTimeWins = seasons.reduce((sum, entry) => sum + entry.regularWins + entry.playoffWins, 0);
    const allTimeLosses = seasons.reduce((sum, entry) => sum + entry.regularLosses + entry.playoffLosses, 0);
    const largestMargin = Math.max(0, ...seasons.map((entry) => entry.largestVictoryMargin));
    const eliminations = seasons.filter((entry) => entry.eliminatedRival).length;
    let nextMeeting = 'Season series complete';
    if (state.phase === 'regular-season') {
      const next = scheduleForState(state).find(
        (game) =>
          game.slot > state.season.completedRegularSlots &&
          ((game.homeTeamId === state.userTeamId && game.awayTeamId === rivalTeamId) ||
            (game.awayTeamId === state.userTeamId && game.homeTeamId === rivalTeamId)),
      );
      if (next !== undefined) nextMeeting = `Game ${String(next.slot)}`;
    }
    const rivalDefinition = definition.opponents.find((opponent) => opponent.teamId === rivalTeamId);
    const franchisePlayerId = definition.rivalry?.franchisePlayerId;
    const franchisePlayer =
      franchisePlayerId === undefined ? undefined : rivalDefinition?.roster.players.find((player) => player.id === franchisePlayerId);
    return {
      kind: 'rivalry',
      title: 'Your nemesis',
      subtitle: definition.rivalry?.teamName ?? rival?.displayName ?? rivalTeamId,
      stats: [
        { label: 'Franchise player', value: franchisePlayer?.displayName ?? '—' },
        { label: 'Season series', value: `${String(currentSeason?.regularWins ?? 0)}–${String(currentSeason?.regularLosses ?? 0)}` },
        { label: 'All-time record', value: `${String(allTimeWins)}–${String(allTimeLosses)}` },
        { label: 'Largest victory', value: `${String(largestMargin)} pts` },
        { label: 'Playoff eliminations', value: String(eliminations) },
        { label: 'Next meeting', value: nextMeeting },
      ],
      rows: seasons
        .slice()
        .reverse()
        .slice(0, 5)
        .map((entry) => ({
          label: entry.seasonKey,
          value: `${String(entry.regularWins)}–${String(entry.regularLosses)}`,
          detail: `Largest win ${String(entry.largestVictoryMargin)} pts${entry.eliminatedRival ? ' · eliminated rival in playoffs' : ''}`,
        })),
    };
  }
  const groupCondition = conditions.find((condition) => 'group' in condition && condition.group !== undefined);
  if (groupCondition !== undefined && 'group' in groupCondition && groupCondition.group !== undefined) {
    const group = groupCondition.group;
    const groupPlayers = challenge.originalPlayers.filter((player) => player.group === group);
    const statsRows = universeRegularStatsRows(state);
    const rosterIds = new Set(
      state.players.filter((player) => player.teamId === state.userTeamId).map((player) => String(player.playerId)),
    );
    const retained = groupPlayers.filter((player) => rosterIds.has(String(player.playerId)));
    const scorers = retained.filter((player) => {
      const row = statsRows.find((entry) => String(entry.playerId) === String(player.playerId));
      return row !== undefined && row.gamesPlayed > 0 && row.points / row.gamesPlayed >= 25;
    });
    return {
      kind: 'group',
      title: 'The LeBron ledger',
      subtitle: `${String(retained.length)} of ${String(groupPlayers.length)} original versions retained`,
      stats: [
        { label: 'Retained', value: `${String(retained.length)} / ${String(groupPlayers.length)}` },
        { label: '25+ PPG versions', value: String(scorers.length) },
        { label: 'Original group', value: String(groupPlayers.length) },
      ],
      rows: groupPlayers.map((player) => {
        const rosterPlayer = state.players.find((entry) => String(entry.playerId) === String(player.playerId));
        const onRoster = rosterPlayer?.teamId === state.userTeamId;
        const row = statsRows.find((entry) => String(entry.playerId) === String(player.playerId));
        const ppg = row !== undefined && row.gamesPlayed > 0 ? (row.points / row.gamesPlayed).toFixed(1) : '—';
        return {
          label: player.displayName,
          value: `${String(Math.round(rosterPlayer?.summaryRatings.overallRating ?? 0))} OVR · ${ppg} PPG`,
          detail: onRoster
            ? player.sourceSeasonKey !== undefined
              ? `Source season ${player.sourceSeasonKey}`
              : 'On roster'
            : 'No longer on roster',
          tone: onRoster ? 'good' : 'warn',
        };
      }),
      note: 'Each version ages, develops, negotiates and accumulates statistics independently.',
    };
  }
  const assetCondition = conditions.find(
    (condition) =>
      condition.type === 'own-first-round-picks' ||
      condition.type === 'cap-space-at-least' ||
      condition.type === 'own-first-round-picks-single-draft',
  );
  if (assetCondition !== undefined) {
    const draftCounts = new Map<number, number>();
    for (const asset of state.draftAssets) {
      if (asset.kind !== 'pick' || asset.round !== 1 || asset.ownerTeamId !== state.userTeamId || asset.draftYear <= state.seasonYear)
        continue;
      draftCounts.set(asset.draftYear, (draftCounts.get(asset.draftYear) ?? 0) + 1);
    }
    const bestDraft = [...draftCounts.entries()].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0];
    return {
      kind: 'assets',
      title: 'Asset inventory',
      subtitle: `${String(currentSnapshot.firstRoundPickCount)} future first-round picks · $${(currentSnapshot.capSpaceDollars / 1_000_000).toFixed(1)}M cap space`,
      stats: [
        { label: 'Future firsts', value: String(currentSnapshot.firstRoundPickCount) },
        { label: 'Best single draft', value: bestDraft === undefined ? '—' : `${String(bestDraft[1])} in ${String(bestDraft[0])}` },
        { label: 'Cap space', value: `$${(currentSnapshot.capSpaceDollars / 1_000_000).toFixed(1)}M` },
        { label: 'Payroll', value: `$${(currentSnapshot.payrollDollars / 1_000_000).toFixed(1)}M` },
      ],
      rows: (currentSnapshot.firstRoundPicks ?? [])
        .slice(0, 12)
        .map((pick) => ({ label: pick.label, value: String(pick.draftYear), tone: 'muted' as const })),
      note: 'All four current-state requirements must be true at the same time to complete the challenge.',
    };
  }
  const developmentCondition = conditions.find(
    (condition) => condition.type === 'developed-players-overall' || condition.type === 'drafted-players-overall-count',
  );
  if (developmentCondition !== undefined) {
    const records = challenge.developmentPlayers ?? [];
    const developed = records.filter((record) => record.acquiredOverall < 75 && record.peakOverall >= 85);
    const drafted = records.filter((record) => record.acquisition === 'draft');
    const draftedNinety = drafted.filter((record) => record.peakOverall >= 90);
    const top = [...records]
      .filter((record) => record.acquisition !== 'original' || record.peakOverall > record.acquiredOverall)
      .sort(
        (left, right) =>
          right.peakOverall - right.acquiredOverall - (left.peakOverall - left.acquiredOverall) || right.peakOverall - left.peakOverall,
      )
      .slice(0, 6);
    return {
      kind: 'development',
      title: 'Development pipeline',
      subtitle: `${String(developed.length)} developed to 85+ · ${String(draftedNinety.length)} drafted to 90+`,
      stats: [
        { label: 'Developed to 85+', value: String(developed.length) },
        { label: 'Drafted to 90+', value: String(draftedNinety.length) },
        { label: 'Drafted players', value: String(drafted.length) },
        { label: 'Future firsts', value: String(currentSnapshot.firstRoundPickCount) },
      ],
      rows: top.map((record) => ({
        label: record.displayName,
        value: `${String(record.acquiredOverall)} → ${String(record.peakOverall)} OVR`,
        detail: `${record.acquisition === 'draft' ? `Drafted R${String(record.draftRound ?? '?')}` : record.acquisition === 'original' ? 'Original roster' : record.acquisition} · ${record.acquiredSeasonKey} → ${record.peakSeasonKey ?? record.acquiredSeasonKey}`,
        tone: record.peakOverall >= 85 ? 'good' : 'muted',
      })),
      note: 'Development peaks are tracked per player even if they are later traded away.',
    };
  }
  const playerCondition = conditions.find((condition) => condition.type === 'player-ppg' && condition.playerId !== undefined);
  if (playerCondition !== undefined && 'playerId' in playerCondition && playerCondition.playerId !== undefined) {
    const contentPlayer = definition.roster.players.find((player) => player.id === playerCondition.playerId);
    const playerId = `rr-${definition.id.slice(0, 12)}-${playerCondition.playerId}`.slice(0, 64);
    const rosterPlayer = state.players.find((player) => String(player.playerId) === playerId);
    const row = universeRegularStatsRows(state).find((entry) => String(entry.playerId) === playerId);
    const ppg = row !== undefined && row.gamesPlayed > 0 ? (row.points / row.gamesPlayed).toFixed(1) : '—';
    const mpg = row !== undefined && row.gamesPlayed > 0 ? (row.seconds / 60 / row.gamesPlayed).toFixed(1) : '—';
    const scheduled = Math.round(state.coaching.minuteTargets?.[playerId] ?? 0);
    const health = state.season.health[state.userTeamId]?.players[playerId];
    const injured = (health?.injuryGamesRemaining ?? 0) > 0;
    const milestoneRows = definition.bonuses
      .filter((bonus) => 'playerId' in bonus.condition && bonus.condition.playerId === playerCondition.playerId)
      .map((bonus) => {
        const progress = challenge.bonuses.find((entry) => entry.id === bonus.id);
        return {
          label: bonus.label,
          value: progress?.earned
            ? 'Earned'
            : progress?.status === 'permanently-missed'
              ? 'Missed'
              : (progress?.detail ?? bonus.description),
          tone: progress?.earned ? ('good' as const) : progress?.status === 'permanently-missed' ? ('warn' as const) : ('muted' as const),
        };
      });
    return {
      kind: 'featured',
      title: 'Player watch',
      subtitle: contentPlayer?.displayName ?? playerCondition.playerId,
      stats: [
        { label: 'PPG', value: ppg },
        { label: 'MPG', value: mpg },
        { label: 'Scheduled MPG', value: String(scheduled) },
        {
          label: 'Status',
          value: injured
            ? `Injured (${String(health?.injuryGamesRemaining ?? 0)}G)`
            : rosterPlayer?.teamId === state.userTeamId
              ? 'Healthy'
              : 'Off roster',
        },
      ],
      rows: milestoneRows,
      ...(contentPlayer !== undefined && 'bio' in contentPlayer && contentPlayer.bio !== undefined ? { note: contentPlayer.bio } : {}),
    };
  }
  return null;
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
  const currentSnapshot = buildRebuildRushSnapshot(state, challenge);
  const definitionRules = buildRebuildRushRestrictionStatuses(state, definition).map((status) => ({
    id: status.id,
    label: status.label,
    detail: status.detail,
    satisfied: status.satisfied,
    violated: status.violated,
  }));
  const knownRuleIds = new Set(definitionRules.map((rule) => rule.id));
  const extraRules: RebuildRushHouseRuleStatus[] = challenge.restrictions
    .filter((entry) => !knownRuleIds.has(entry.id) && entry.label !== undefined)
    .map((entry) => ({
      id: entry.id,
      label: entry.label ?? entry.id,
      detail: entry.detail,
      satisfied: !entry.violated,
      violated: entry.violated,
    }));
  return {
    scenarioId: definition.id,
    seasonsTaken,
    speedPoints: speed.points,
    speedMaxPoints: speed.maxPoints,
    objectives: challenge.objectives,
    bonuses: challenge.bonuses,
    restrictions: challenge.restrictions,
    houseRules: [...definitionRules, ...extraRules],
    spotlight: buildSpotlight(state, definition, challenge, currentSnapshot),
    frozenResult: challenge.frozenResult,
    baseline: challenge.baseline,
  };
}
