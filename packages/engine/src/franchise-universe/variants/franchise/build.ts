import { universeSetupSchema, type UniverseState, type UniverseFranchiseSetup, type Seed } from '@hoop-rush/data-contracts';
import { compareIds } from '../../util.ts';
import { resolveHistoricalSeasonSetup } from '../../scenarios/initialize.ts';
import type { UniverseHistoricalCatalog, UniverseHistoricalTeam } from '../../scenarios/types.ts';
import { buildHistoricalSeasonPlayers } from '../../scenarios/roster-builder.ts';
import { buildCareerArcIndex } from '../../career-destiny.ts';
import { createUniverseBaseState } from '../../state.ts';
import { resolveUniverseSettingsForSetup } from '../../universe-settings.ts';

/**
 * The header clock is dormant for Franchise (the run is endless and ungraded);
 * the legacy-compatible clock value keeps the shared header shape valid.
 */
export const FRANCHISE_CLOCK_YEARS = 4 as const;

export interface BuildFranchiseStateInput {
  readonly setup: UniverseFranchiseSetup;
  readonly catalog: UniverseHistoricalCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/**
 * Open, ungraded MyNBA Franchise start from any historical catalog season and
 * any team in it. Real rosters and era-scaled contracts come from the shared
 * historical builder with no scenario moves, obligations or mandate clock.
 */
export function buildFranchiseState(input: BuildFranchiseStateInput): UniverseState {
  const setup = universeSetupSchema.parse(input.setup);
  if (setup.kind !== 'franchise') {
    throw new Error(`universe franchise: expected a franchise setup (got ${setup.kind})`);
  }
  const { season, teams } = resolveHistoricalSeasonSetup({
    catalog: input.catalog,
    seasonKey: setup.seasonKey,
    userTeamId: setup.userTeamId,
    label: 'universe franchise',
    requireTwoTeams: true,
  });
  const settings = resolveUniverseSettingsForSetup(setup);
  const players = buildHistoricalSeasonPlayers({
    season,
    runSeed: input.runSeed,
    label: `franchise ${setup.seasonKey}`,
    careerArcs: buildCareerArcIndex(input.catalog),
    historyDrift: settings.historyDrift,
  });
  return createUniverseBaseState({
    runId: input.runId,
    runSeed: input.runSeed,
    nowIso: input.nowIso,
    seasonYear: season.seasonYear,
    userTeamId: setup.userTeamId,
    clockYears: FRANCHISE_CLOCK_YEARS,
    variant: 'franchise',
    teams,
    players,
    healthSettings: { injuryFrequency: settings.injuryFrequency, trainingStaffQuality: 'standard' },
    universeSettings: settings,
    ...(setup.automation === undefined ? {} : { automation: setup.automation }),
  });
}

export interface UniverseStartingTeamSummary {
  readonly teamId: string;
  readonly name: string;
  /** Highest-overall catalog player on the roster (the face of the pick). */
  readonly starPlayerName: string | null;
  readonly topOverall: number | null;
  /** Mean overall of the five highest-rated catalog players (core strength). */
  readonly coreOverall: number | null;
}

export interface UniverseStartingSeasonSummary {
  readonly seasonKey: string;
  readonly teams: readonly UniverseStartingTeamSummary[];
}

/**
 * One-line scouting preview for a picker row so choosing a franchise is an
 * informed decision (who leads this team, how strong is the core) instead of
 * a logo-only guess. Pure function of the catalog roster.
 */
export function startingTeamPreviewOf(team: UniverseHistoricalTeam): {
  readonly starPlayerName: string | null;
  readonly topOverall: number | null;
  readonly coreOverall: number | null;
} {
  const ranked = [...team.roster].sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  );
  const star = ranked[0];
  if (star === undefined) return { starPlayerName: null, topOverall: null, coreOverall: null };
  const core = ranked.slice(0, 5);
  const coreMean = core.reduce((sum, player) => sum + player.summaryRatings.overallRating, 0) / core.length;
  return {
    starPlayerName: star.displayName,
    topOverall: Math.round(star.summaryRatings.overallRating),
    coreOverall: Math.round(coreMean * 10) / 10,
  };
}

/** Season/team rows for the MyNBA setup picker, straight from the catalog. */
export function listUniverseStartingSeasons(catalog: UniverseHistoricalCatalog): UniverseStartingSeasonSummary[] {
  return [...catalog.seasons]
    .sort((left, right) => left.seasonYear - right.seasonYear || compareIds(left.seasonKey, right.seasonKey))
    .map((season) => ({
      seasonKey: season.seasonKey,
      teams: [...season.teams]
        .sort((left, right) => left.displayName.localeCompare(right.displayName) || compareIds(left.teamId, right.teamId))
        .map((team) => ({ teamId: team.teamId, name: team.displayName, ...startingTeamPreviewOf(team) })),
    }));
}
