import {
  myNbaSetupSchema,
  type HotSeatState,
  type MyNbaFranchiseSetup,
  type Seed,
} from '@hoop-rush/data-contracts';
import { compareIds } from '../../util.ts';
import { historicalSeasonKeys, historicalSeasonOf } from '../../variants/hot-seat/scenarios/catalog.ts';
import type { HotSeatHistoricalCatalog } from '../../variants/hot-seat/scenarios/types.ts';
import { buildHistoricalSeasonPlayers } from '../../variants/hot-seat/scenarios/players.ts';
import {
  createHotSeatState,
  hotSeatHealthSettingsForSetup,
  type HotSeatInitialTeam,
} from '../../state.ts';

/**
 * The header clock is dormant for Franchise (the run is endless and ungraded);
 * the legacy-compatible clock value keeps the shared header shape valid.
 */
export const FRANCHISE_CLOCK_YEARS = 4 as const;

export interface BuildFranchiseStateInput {
  readonly setup: MyNbaFranchiseSetup;
  readonly catalog: HotSeatHistoricalCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/**
 * Open, ungraded MyNBA Franchise start from any historical catalog season and
 * any team in it. Real rosters and era-scaled contracts come from the shared
 * historical builder with no scenario moves, obligations or mandate clock.
 */
export function buildFranchiseState(input: BuildFranchiseStateInput): HotSeatState {
  const setup = myNbaSetupSchema.parse(input.setup);
  if (setup.kind !== 'franchise') {
    throw new Error(`mynba franchise: expected a franchise setup (got ${setup.kind})`);
  }
  const season = historicalSeasonOf(input.catalog, setup.seasonKey);
  if (season === undefined) {
    throw new Error(
      `mynba franchise: historical catalog has no ${setup.seasonKey} season (available: ${historicalSeasonKeys(input.catalog).join(', ') || 'none'})`,
    );
  }
  if (season.teams.length < 2) {
    throw new Error(`mynba franchise: season ${setup.seasonKey} needs at least 2 teams`);
  }
  if (!season.teams.some((team) => team.teamId === setup.userTeamId)) {
    throw new Error(
      `mynba franchise: user team ${setup.userTeamId} missing from ${setup.seasonKey}`,
    );
  }
  const teams: HotSeatInitialTeam[] = season.teams.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    abbreviation: team.abbreviation,
    conference: team.conference,
  }));
  const players = buildHistoricalSeasonPlayers({
    season,
    runSeed: input.runSeed,
    label: `franchise ${setup.seasonKey}`,
  });
  return createHotSeatState({
    runId: input.runId,
    runSeed: input.runSeed,
    nowIso: input.nowIso,
    seasonYear: season.seasonYear,
    userTeamId: setup.userTeamId,
    clockYears: FRANCHISE_CLOCK_YEARS,
    variant: 'franchise',
    teams,
    players,
    healthSettings: hotSeatHealthSettingsForSetup(setup.injuryFrequency),
  });
}

export interface MyNbaStartingSeasonSummary {
  readonly seasonKey: string;
  readonly teams: readonly { readonly teamId: string; readonly name: string }[];
}

/** Season/team rows for the MyNBA setup picker, straight from the catalog. */
export function listMyNbaStartingSeasons(
  catalog: HotSeatHistoricalCatalog,
): MyNbaStartingSeasonSummary[] {
  return [...catalog.seasons]
    .sort(
      (left, right) =>
        left.seasonYear - right.seasonYear || compareIds(left.seasonKey, right.seasonKey),
    )
    .map((season) => ({
      seasonKey: season.seasonKey,
      teams: [...season.teams]
        .sort(
          (left, right) =>
            left.displayName.localeCompare(right.displayName) ||
            compareIds(left.teamId, right.teamId),
        )
        .map((team) => ({ teamId: team.teamId, name: team.displayName })),
    }));
}
