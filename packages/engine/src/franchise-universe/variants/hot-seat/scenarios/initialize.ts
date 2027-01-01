import { universeStateSchema, type UniverseState } from '@hoop-rush/data-contracts';
import { createUniverseBaseState } from '../../../state.ts';
import { resolveUniverseSettingsForSetup } from '../../../universe-settings.ts';
import { compareIds } from '../../../util.ts';
import { resolveHistoricalSeasonSetup } from '../../../scenarios/initialize.ts';
import { applyPickObligations } from '../../../scenarios/pick-obligations.ts';
import { hotSeatScenarioDefinition } from './definitions.ts';
import { buildScenarioCustomUserRoster, buildScenarioPlayers } from '../../../scenarios/roster-builder.ts';
import { buildCareerArcIndex } from '../../../career-destiny.ts';
import type { CreateHotSeatScenarioStateInput, HotSeatScenarioDefinition } from '../../../scenarios/types.ts';

export function applyScenarioPickObligations(state: UniverseState, definition: HotSeatScenarioDefinition): UniverseState {
  return applyPickObligations(state, definition.pickObligations);
}

/** Attach `header.scenarioId`; the state schema carries the optional field. */
export function withHeaderScenarioId(state: UniverseState, scenarioId: string): UniverseState {
  return { ...state, header: { ...state.header, scenarioId } };
}

export function createHotSeatScenarioState(input: CreateHotSeatScenarioStateInput): UniverseState {
  const definition = hotSeatScenarioDefinition(input.scenarioId);
  const { season, teams } = resolveHistoricalSeasonSetup({
    catalog: input.catalog,
    seasonKey: definition.seasonKey,
    userTeamId: definition.userTeamId,
    label: `hot seat scenario ${definition.id}`,
    requireTwoTeams: true,
  });
  const settings = resolveUniverseSettingsForSetup({
    ...(input.settings === undefined ? {} : { settings: input.settings }),
    ...(input.injuryFrequency === undefined ? {} : { injuryFrequency: input.injuryFrequency }),
    ...(input.destiny === undefined ? {} : { destiny: input.destiny }),
  });
  const leaguePlayers = buildScenarioPlayers(definition, season, input.runSeed, {
    careerArcs: buildCareerArcIndex(input.catalog),
    historyDrift: settings.historyDrift,
  });
  // Custom-roster scenarios (det-2023) discard the user franchise's catalog
  // roster entirely: the rest of the league stays historical, the user team
  // starts from seeded synthetic minimum-contract players.
  const players =
    definition.customUserRoster === undefined
      ? leaguePlayers
      : [
          ...leaguePlayers.filter((player) => player.teamId !== definition.userTeamId),
          ...buildScenarioCustomUserRoster({
            definition,
            runSeed: input.runSeed,
            takenNames: new Set(
              leaguePlayers.filter((player) => player.teamId !== definition.userTeamId).map((player) => player.displayName),
            ),
          }),
        ].sort((left, right) => compareIds(left.teamId, right.teamId) || compareIds(left.playerId, right.playerId));
  const base = createUniverseBaseState({
    runId: input.runId,
    runSeed: input.runSeed,
    nowIso: input.nowIso,
    seasonYear: definition.seasonYear,
    userTeamId: definition.userTeamId,
    clockYears: definition.clockYears,
    teams,
    players,
    ownerMandate: definition.mandate,
    healthSettings: { injuryFrequency: settings.injuryFrequency, trainingStaffQuality: 'standard' },
    universeSettings: settings,
    ...(input.automation === undefined ? {} : { automation: input.automation }),
  });
  const withPicks = applyScenarioPickObligations(base, definition);
  return universeStateSchema.parse(withHeaderScenarioId(withPicks, definition.id));
}
