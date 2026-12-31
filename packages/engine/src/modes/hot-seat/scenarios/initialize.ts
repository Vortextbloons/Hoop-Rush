import {
  hotSeatStateSchema,
  type HotSeatDraftAsset,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  createHotSeatState,
  hotSeatHealthSettingsForSetup,
  type HotSeatInitialTeam,
} from '../state.ts';
import { compareIds } from '../util.ts';
import { historicalSeasonOf, historicalSeasonKeys } from './catalog.ts';
import { hotSeatScenarioDefinition } from './definitions.ts';
import { buildScenarioCustomUserRoster, buildScenarioPlayers } from './players.ts';
import type { CreateHotSeatScenarioStateInput, HotSeatScenarioDefinition } from './types.ts';

export function applyScenarioPickObligations(
  state: HotSeatState,
  definition: HotSeatScenarioDefinition,
): HotSeatState {
  const teamIds = new Set<string>(state.teams.map((team) => team.teamId));
  // Historical scenarios carry no randomized debt: every baseline pick is
  // the original team's own unprotected pick, then modeled obligations
  // (and only modeled obligations) move or protect picks below.
  const assets: HotSeatDraftAsset[] = state.draftAssets.map((asset) =>
    asset.kind === 'pick'
      ? { ...asset, ownerTeamId: asset.originalTeamId, protection: 'unprotected' as const }
      : { ...asset },
  );
  const findPickIndex = (originalTeamId: string, draftYear: number, round: 1 | 2): number =>
    assets.findIndex(
      (asset) =>
        asset.kind === 'pick' &&
        asset.originalTeamId === originalTeamId &&
        asset.draftYear === draftYear &&
        asset.round === round,
    );

  for (const obligation of definition.pickObligations) {
    if (obligation.kind === 'remove') {
      if (obligation.originalTeamId === undefined) continue;
      const index = findPickIndex(
        obligation.originalTeamId,
        obligation.draftYear,
        obligation.round,
      );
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
      const existing = assets.findIndex((asset) => asset.pickId === pickId);
      const swap: HotSeatDraftAsset = {
        pickId,
        kind: 'swap',
        counterpartyTeamId: obligation.counterpartyTeamId,
        round: obligation.round,
        draftYear: obligation.draftYear,
        protection: obligation.protection ?? 'unprotected',
        ownerTeamId: obligation.ownerTeamId,
      };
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
        assets[index] = {
          ...current,
          ownerTeamId: obligation.ownerTeamId,
          protection: obligation.protection ?? current.protection,
        };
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

  const next: HotSeatState = {
    ...state,
    draftAssets: assets.sort((left, right) => compareIds(left.pickId, right.pickId)),
  };
  return hotSeatStateSchema.parse(next);
}

/**
 * Attach `header.scenarioId` when the state schema carries it.
 * The schema is owned elsewhere; while it does not, Zod strips the
 * field and this returns an equivalent valid state without it.
 */
export function withHeaderScenarioId(state: HotSeatState, scenarioId: string): HotSeatState {
  const withId = structuredClone(state) as HotSeatState & {
    header: HotSeatState['header'] & { scenarioId?: string };
  };
  withId.header.scenarioId = scenarioId;
  try {
    const parsed = hotSeatStateSchema.parse(withId) as HotSeatState & {
      header: HotSeatState['header'] & { scenarioId?: string };
    };
    if (parsed.header.scenarioId === scenarioId) return parsed;
    const stripped = structuredClone(state);
    delete (stripped.header as { scenarioId?: string }).scenarioId;
    return hotSeatStateSchema.parse(stripped);
  } catch {
    return hotSeatStateSchema.parse(structuredClone(state));
  }
}

export function createHotSeatScenarioState(input: CreateHotSeatScenarioStateInput): HotSeatState {
  const definition = hotSeatScenarioDefinition(input.scenarioId);
  const season = historicalSeasonOf(input.catalog, definition.seasonKey);
  if (season === undefined) {
    throw new Error(
      `hot seat scenario ${definition.id}: historical catalog has no ${definition.seasonKey} season (available: ${historicalSeasonKeys(input.catalog).join(', ') || 'none'})`,
    );
  }
  if (season.teams.length < 2) {
    throw new Error(
      `hot seat scenario ${definition.id}: season ${definition.seasonKey} needs at least 2 teams`,
    );
  }
  if (!season.teams.some((team) => team.teamId === definition.userTeamId)) {
    throw new Error(
      `hot seat scenario ${definition.id}: user team ${definition.userTeamId} missing from ${definition.seasonKey}`,
    );
  }
  const teams: HotSeatInitialTeam[] = season.teams.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    abbreviation: team.abbreviation,
    conference: team.conference,
  }));
  const leaguePlayers = buildScenarioPlayers(definition, season, input.runSeed);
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
              leaguePlayers
                .filter((player) => player.teamId !== definition.userTeamId)
                .map((player) => player.displayName),
            ),
          }),
        ].sort(
          (left, right) =>
            compareIds(left.teamId, right.teamId) || compareIds(left.playerId, right.playerId),
        );
  const base = createHotSeatState({
    runId: input.runId,
    runSeed: input.runSeed,
    nowIso: input.nowIso,
    seasonYear: definition.seasonYear,
    userTeamId: definition.userTeamId,
    clockYears: definition.clockYears,
    teams,
    players,
    ownerMandate: definition.mandate,
    healthSettings: hotSeatHealthSettingsForSetup(input.injuryFrequency),
  });
  const withPicks = applyScenarioPickObligations(base, definition);
  return withHeaderScenarioId(withPicks, definition.id);
}
