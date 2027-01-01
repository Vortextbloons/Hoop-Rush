import type { FranchiseId } from '@hoop-rush/data-contracts';
import type { UniverseInitialTeam } from '../state.ts';
import { historicalSeasonKeys, historicalSeasonOf } from './historical-catalog.ts';
import type { UniverseHistoricalCatalog, UniverseHistoricalSeason } from './types.ts';

export interface HistoricalSeasonSetup {
  readonly season: UniverseHistoricalSeason;
  readonly teams: readonly UniverseInitialTeam[];
}

export function universeInitialTeamsOf(season: UniverseHistoricalSeason): UniverseInitialTeam[] {
  return season.teams.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    abbreviation: team.abbreviation,
    conference: team.conference,
  }));
}

/**
 * Shared historical setup validation for every Franchise Universe variant.
 * Keeps catalog lookup, team presence checks, and the initial team mapping in
 * one place while each variant keeps its own roster and rules construction.
 */
export function resolveHistoricalSeasonSetup(input: {
  readonly catalog: UniverseHistoricalCatalog;
  readonly seasonKey: UniverseHistoricalSeason['seasonKey'];
  readonly userTeamId: FranchiseId;
  readonly label: string;
  readonly requireTwoTeams?: boolean;
}): HistoricalSeasonSetup {
  const season = historicalSeasonOf(input.catalog, input.seasonKey);
  if (season === undefined) {
    throw new Error(
      `${input.label}: historical catalog has no ${input.seasonKey} season (available: ${historicalSeasonKeys(input.catalog).join(', ') || 'none'})`,
    );
  }
  if (input.requireTwoTeams === true && season.teams.length < 2) {
    throw new Error(`${input.label}: season ${input.seasonKey} needs at least 2 teams`);
  }
  if (!season.teams.some((team) => team.teamId === input.userTeamId)) {
    throw new Error(`${input.label}: user team ${input.userTeamId} missing from ${input.seasonKey}`);
  }
  return { season, teams: universeInitialTeamsOf(season) };
}
