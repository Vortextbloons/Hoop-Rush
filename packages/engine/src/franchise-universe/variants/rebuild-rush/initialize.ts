import {
  UNIVERSE_MIN_ROSTER_SIZE,
  rebuildRushChallengeStateSchema,
  universeStateSchema,
  type HotSeatMandate,
  type RebuildRushObjectiveProgress,
  type RebuildRushBonusProgress,
  type RebuildRushRestriction,
  type RebuildRushScenarioDefinition,
  type UniverseDraftAsset,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createUniverseBaseState, type UniverseInitialTeam } from '../../state.ts';
import { compareIds } from '../../util.ts';
import { buildHistoricalSeasonPlayers } from '../hot-seat/scenarios/players.ts';
import { historicalSeasonKeys, historicalSeasonOf } from '../hot-seat/scenarios/catalog.ts';
import type { UniverseHistoricalCatalog } from '../hot-seat/scenarios/types.ts';
import { buildRebuildRushSnapshot, rebuildRushConditionTarget } from './evaluation.ts';
import { buildRebuildRushUserRoster, rebuildRushPlayerId } from './players.ts';
import { reconcileRebuildRushState } from './lifecycle.ts';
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

function applyPickObligations(state: UniverseState, definition: RebuildRushScenarioDefinition): UniverseState {
  const teamIds = new Set(state.teams.map((team) => team.teamId));
  const assets: UniverseDraftAsset[] = state.draftAssets.map((asset) =>
    asset.kind === 'pick' ? { ...asset, ownerTeamId: asset.originalTeamId, protection: 'unprotected' as const } : { ...asset },
  );
  const findPickIndex = (originalTeamId: string, draftYear: number, round: 1 | 2): number =>
    assets.findIndex(
      (asset) => asset.kind === 'pick' && asset.originalTeamId === originalTeamId && asset.draftYear === draftYear && asset.round === round,
    );
  for (const obligation of definition.pickObligations) {
    if (obligation.kind === 'remove') {
      if (obligation.originalTeamId === undefined) continue;
      const index = findPickIndex(obligation.originalTeamId, obligation.draftYear, obligation.round);
      if (index >= 0) assets.splice(index, 1);
      continue;
    }
    if (obligation.kind === 'swap') {
      if (
        obligation.ownerTeamId === undefined ||
        obligation.counterpartyTeamId === undefined ||
        !teamIds.has(obligation.ownerTeamId) ||
        !teamIds.has(obligation.counterpartyTeamId)
      ) {
        continue;
      }
      const pickId = `swap-${obligation.ownerTeamId}-${String(obligation.draftYear)}-r${String(obligation.round)}`;
      const swap: UniverseDraftAsset = {
        pickId,
        kind: 'swap',
        counterpartyTeamId: obligation.counterpartyTeamId,
        round: obligation.round,
        draftYear: obligation.draftYear,
        protection: obligation.protection ?? 'unprotected',
        ownerTeamId: obligation.ownerTeamId,
      };
      const existing = assets.findIndex((asset) => asset.pickId === pickId);
      if (existing >= 0) assets[existing] = swap;
      else assets.push(swap);
      continue;
    }
    if (
      obligation.originalTeamId === undefined ||
      obligation.ownerTeamId === undefined ||
      !teamIds.has(obligation.originalTeamId) ||
      !teamIds.has(obligation.ownerTeamId)
    ) {
      continue;
    }
    const index = findPickIndex(obligation.originalTeamId, obligation.draftYear, obligation.round);
    if (index >= 0) {
      const current = assets[index];
      if (current?.kind === 'pick') {
        assets[index] = { ...current, ownerTeamId: obligation.ownerTeamId, protection: obligation.protection ?? current.protection };
      }
    } else {
      assets.push({
        pickId: `pick-${obligation.originalTeamId}-${String(obligation.draftYear)}-r${String(obligation.round)}`,
        kind: 'pick',
        originalTeamId: obligation.originalTeamId,
        ownerTeamId: obligation.ownerTeamId,
        round: obligation.round,
        draftYear: obligation.draftYear,
        protection: obligation.protection ?? 'unprotected',
      });
    }
  }
  return { ...state, draftAssets: assets.sort((left, right) => compareIds(left.pickId, right.pickId)) };
}

export function createRebuildRushScenarioState(input: CreateRebuildRushStateInput): UniverseState {
  const { definition } = input;
  const season = historicalSeasonOf(input.catalog, definition.season.seasonKey);
  if (season === undefined) {
    throw new Error(
      `Rebuild Rush scenario ${definition.id}: historical catalog has no ${definition.season.seasonKey} season (available: ${historicalSeasonKeys(input.catalog).join(', ') || 'none'})`,
    );
  }
  if (!season.teams.some((team) => team.teamId === definition.team.teamId)) {
    throw new Error(
      `Rebuild Rush scenario ${definition.id}: user team ${definition.team.teamId} missing from ${definition.season.seasonKey}`,
    );
  }
  const teams: UniverseInitialTeam[] = season.teams.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    abbreviation: team.abbreviation,
    conference: team.conference,
  }));
  const historical = buildHistoricalSeasonPlayers({
    season,
    runSeed: input.runSeed,
    label: `Rebuild Rush scenario ${definition.id}`,
    seasonYear: definition.season.seasonYear,
    seasonKey: definition.season.seasonKey,
    historyDrift: definition.lockedSettings.historyDrift,
  });
  const customRoster = buildRebuildRushUserRoster(definition);
  const players: UniversePlayer[] = [...historical.filter((player) => player.teamId !== definition.team.teamId), ...customRoster].sort(
    (left, right) => compareIds(left.teamId, right.playerId),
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
  const withPicks = applyPickObligations(base, definition);
  const withHeader: UniverseState = { ...withPicks, header: { ...withPicks.header, scenarioId: definition.id } };
  const originalPlayers = definition.roster.players.map((player) => ({
    playerId: rebuildRushPlayerId(definition.id, player.id),
    contentId: player.id,
    displayName: player.displayName,
    position: player.position,
    playablePositions: [...player.playablePositions].sort(),
    isBadContract: player.isBadContract === true,
  }));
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
  const restrictions: RebuildRushRestriction[] = definition.bonuses
    .filter((bonus) => bonus.condition.type === 'never-trade-first-round-pick')
    .map((bonus) => ({ id: bonus.id, violated: false, detail: 'Not yet evaluated.', seasonKey: null }));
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
  reconcileRebuildRushState(state, definition);
  return universeStateSchema.parse(state);
}

export function validateRebuildRushRosterDefinition(definition: RebuildRushScenarioDefinition): void {
  if (definition.roster.players.length < UNIVERSE_MIN_ROSTER_SIZE) {
    throw new Error(`Rebuild Rush scenario ${definition.id}: roster needs at least ${String(UNIVERSE_MIN_ROSTER_SIZE)} players`);
  }
}
