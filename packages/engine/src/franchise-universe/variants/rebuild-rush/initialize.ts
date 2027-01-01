import {
  rebuildRushChallengeStateSchema,
  universeStateSchema,
  type HotSeatMandate,
  type RebuildRushObjectiveProgress,
  type RebuildRushBonusProgress,
  type RebuildRushRestriction,
  type RebuildRushScenarioDefinition,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createUniverseBaseState } from '../../state.ts';
import { compareIds } from '../../util.ts';
import { applyPickObligations } from '../../scenarios/pick-obligations.ts';
import { buildHistoricalSeasonPlayers } from '../../scenarios/roster-builder.ts';
import { resolveHistoricalSeasonSetup } from '../../scenarios/initialize.ts';
import type { UniverseHistoricalCatalog } from '../../scenarios/types.ts';
import { buildRebuildRushSnapshot, rebuildRushConditionTarget } from './evaluation.ts';
import { buildRebuildRushRoster, rebuildRushPlayerId } from './players.ts';
import { reconcileRebuildRushState } from './lifecycle.ts';
import { applyRebuildRushRotationSafeguards, defaultRestrictionLabel } from './restrictions.ts';
import { clamp } from '../../util.ts';
import type { Seed } from '@hoop-rush/data-contracts';

export interface CreateRebuildRushStateInput {
  readonly scenarioId: RebuildRushScenarioDefinition['id'];
  readonly definition: RebuildRushScenarioDefinition;
  readonly runId: string;
  readonly catalog: UniverseHistoricalCatalog;
  readonly runSeed: Seed;
  readonly nowIso: string;
  readonly automation?: Partial<import('@hoop-rush/data-contracts').UniverseAutomationSettings>;
}

function mandateFor(definition: RebuildRushScenarioDefinition): HotSeatMandate {
  const first = definition.objectives[0];
  if (definition.id === 'generational-debt') {
    return {
      kind: 'win-playoff-series',
      label: 'Clean Up the Books & Win',
      description: 'Get below the tax, recover draft capital and win a playoff series.',
      targetWins: null,
      targetPlayoffs: null,
      targetTitles: null,
      targetSeriesWins: 1,
    };
  }
  if (definition.id === 'five-foot-franchise') {
    return {
      kind: 'reach-conference-finals',
      label: 'Reach the Conference Finals',
      description: 'Win with the smallest roster in basketball and reach the conference finals.',
      targetWins: null,
      targetPlayoffs: null,
      targetTitles: null,
      targetSeriesWins: null,
    };
  }
  return {
    kind: 'win-playoff-series',
    label: first?.label ?? 'Rebuild the Franchise',
    description: 'Turn twelve open-tryout strangers into a playoff series winner.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: 1,
  };
}

export function createRebuildRushScenarioState(input: CreateRebuildRushStateInput): UniverseState {
  const { definition } = input;
  const { season, teams } = resolveHistoricalSeasonSetup({
    catalog: input.catalog,
    seasonKey: definition.season.seasonKey,
    userTeamId: definition.team.teamId,
    label: `Rebuild Rush scenario ${definition.id}`,
  });
  const historical = buildHistoricalSeasonPlayers({
    season,
    runSeed: input.runSeed,
    label: `Rebuild Rush scenario ${definition.id}`,
    seasonYear: definition.season.seasonYear,
    seasonKey: definition.season.seasonKey,
    historyDrift: definition.lockedSettings.historyDrift,
  });
  const customRoster = buildRebuildRushRoster({
    definition,
    entries: definition.roster.players,
    teamId: definition.team.teamId,
    catalog: input.catalog,
    runSeed: input.runSeed,
  });
  const opponents = definition.opponents ?? [];
  const opponentRosters = opponents.flatMap((opponent) =>
    buildRebuildRushRoster({
      definition,
      entries: opponent.roster.players,
      teamId: opponent.teamId,
      catalog: input.catalog,
      runSeed: input.runSeed,
    }),
  );
  const replacedOpponentTeams = new Set(
    opponents.filter((opponent) => opponent.rosterMode === 'replace').map((opponent) => opponent.teamId as string),
  );
  const sourceRemovals = [...definition.roster.players, ...opponents.flatMap((opponent) => opponent.roster.players)]
    .filter(
      (entry): entry is Extract<typeof entry, { source: 'historical' | 'current' | 'modified' }> =>
        'source' in entry && (entry.placement === 'move' || entry.placement === 'replace'),
    )
    .map((entry) => ({ sourcePlayerId: entry.sourcePlayerId, sourceTeamId: entry.sourceTeamId }));
  const leaguePlayers = historical.filter((player) => {
    if (player.teamId === definition.team.teamId) return false;
    if (replacedOpponentTeams.has(player.teamId)) return false;
    return !sourceRemovals.some(
      (removal) =>
        removal.sourcePlayerId === player.playerId && (removal.sourceTeamId === undefined || removal.sourceTeamId === player.teamId),
    );
  });
  const players: UniversePlayer[] = [...leaguePlayers, ...customRoster, ...opponentRosters].sort(
    (left, right) => compareIds(left.teamId, right.teamId) || compareIds(left.playerId, right.playerId),
  );
  const base = createUniverseBaseState({
    runId: input.runId,
    runSeed: input.runSeed,
    nowIso: input.nowIso,
    seasonYear: definition.season.seasonYear,
    userTeamId: definition.team.teamId,
    clockYears: 4,
    variant: 'hot-seat',
    scenarioId: definition.id,
    teams,
    players,
    ownerMandate: mandateFor(definition),
    healthSettings: { injuryFrequency: definition.lockedSettings.injuryFrequency, trainingStaffQuality: 'standard' },
    universeSettings: { ...definition.lockedSettings },
    ...(input.automation === undefined ? {} : { automation: input.automation }),
  });
  const withPicks = applyPickObligations(base, definition.pickObligations);
  const withHeader: UniverseState = { ...withPicks, header: { ...withPicks.header, scenarioId: definition.id } };
  const originalPlayers = definition.roster.players.map((player, index) => {
    const built = customRoster[index];
    const sourceFields = 'source' in player ? { sourcePlayerId: player.sourcePlayerId, sourceSeasonKey: player.sourceSeasonKey } : {};
    return {
      playerId: rebuildRushPlayerId(definition.id, player.id),
      contentId: player.id,
      displayName: player.displayName,
      position: built?.positions.primary ?? player.position,
      playablePositions: [...(built?.positions.playable ?? player.playablePositions)].sort(),
      isBadContract: player.isBadContract === true,
      ...(player.group === undefined ? {} : { group: player.group }),
      ...(player.scenarioIdentity === undefined ? {} : { scenarioIdentity: player.scenarioIdentity }),
      ...sourceFields,
    };
  });
  const objectives: RebuildRushObjectiveProgress[] = definition.objectives.map((objective) => ({
    id: objective.id,
    met: false,
    value: 0,
    target: rebuildRushConditionTarget(objective.condition),
    detail: 'Not yet evaluated.',
    achievedSeasonKey: null,
  }));
  const bonuses: RebuildRushBonusProgress[] = definition.bonuses.map((bonus) => ({
    id: bonus.id,
    earned: false,
    status: 'unmet',
    points: bonus.points,
    value: 0,
    target: rebuildRushConditionTarget(bonus.condition),
    detail: 'Not yet evaluated.',
    earnedSeasonKey: null,
  }));
  const restrictions: RebuildRushRestriction[] = [
    ...definition.restrictions.map((restriction) => ({
      id: restriction.id,
      label: restriction.label ?? defaultRestrictionLabel(restriction),
      violated: false,
      detail: 'Not yet evaluated.',
      seasonKey: null,
    })),
    ...definition.bonuses
      .filter((bonus) => bonus.condition.type === 'never-trade-first-round-pick')
      .map((bonus) => ({ id: bonus.id, label: bonus.label, violated: false, detail: 'Not yet evaluated.', seasonKey: null })),
  ];
  const developmentPlayers = customRoster.map((player) => {
    const overall = clamp(Math.round(player.summaryRatings.overallRating), 0, 100);
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      acquisition: 'original' as const,
      acquiredSeasonKey: definition.season.seasonKey,
      acquiredOverall: overall,
      draftRound: null,
      draftSeasonKey: null,
      peakOverall: overall,
      peakSeasonKey: definition.season.seasonKey,
    };
  });
  const draftChallenge = {
    mode: 'rebuild-rush' as const,
    scenarioId: definition.id,
    contentVersion: definition.contentVersion,
    startedSeasonYear: definition.season.seasonYear,
    originalPlayers,
    objectives,
    bonuses,
    restrictions,
    seasonLog: [],
    completedTradesBySeason: {},
    developmentPlayers,
    rivalrySeasons: [],
    tradeAudit: { firstRoundPickTraded: false, cleanBadContractPlayers: [] },
    frozenResult: null,
  };
  const baseline = buildRebuildRushSnapshot(withHeader, draftChallenge);
  const challenge = rebuildRushChallengeStateSchema.parse({ ...draftChallenge, baseline });
  // Authored scenario contracts are era-true by definition (Generational
  // Debt's payroll is the scenario). Mark the run already repriced so the
  // runtime driver's era-fidelity pass never blends them toward fair value
  // and silently rewrites the challenge's finances on the first command.
  const state: UniverseState = { ...withHeader, challenge, franchiseSystems: { ...withHeader.franchiseSystems, era: { repriced: true } } };
  applyRebuildRushRotationSafeguards(state, definition);
  reconcileRebuildRushState(state, definition);
  return universeStateSchema.parse(state);
}
