import type {
  HotSeatOutcomeView,
  UniverseState,
  FranchiseUniverseTeam,
} from '@hoop-rush/data-contracts';
import { collectPostseasonHonors, teamLookupOf } from './universe-awards.js';
import {
  isGoldGrade,
  scenarioMetaForId,
  teamColorsOf,
  teamIdentityOf,
  titlesWonByUser,
  userTeamOf,
} from './universe-presentation.js';

export interface UniverseReportModelInput {
  readonly run: UniverseState;
  readonly outcome: HotSeatOutcomeView | null;
  readonly outcomeLoading: boolean;
  readonly outcomeError: string | null;
}

export function universeReportAwardTeamMetaOf(
  teamById: ReadonlyMap<string, FranchiseUniverseTeam>,
  teamId: string,
  fallbackName: string,
) {
  const found = teamById.get(teamId);
  if (found) {
    return {
      identity: teamIdentityOf(found),
      colors: teamColorsOf(found.teamId),
      name: found.displayName,
    };
  }
  return {
    identity: {
      teamId: teamId as FranchiseUniverseTeam['teamId'],
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      colors: teamColorsOf(teamId),
    },
    colors: teamColorsOf(teamId),
    name: fallbackName || teamId,
  };
}

export function buildUniverseReportModel(input: UniverseReportModelInput) {
  const { run, outcome } = input;
  const team = userTeamOf(run);
  const scenarioId = run.header.scenarioId;
  const meta = scenarioMetaForId(scenarioId);
  const shortName = meta?.shortName ?? team.abbreviation;
  const startYear = meta?.startYear ?? run.header.startedSeasonYear;
  const teamPalette = teamColorsOf(team.teamId);
  const reportStyle = `--hs-report-accent:${teamPalette.primary};--hs-report-accent-2:${teamPalette.secondary};`;
  const loading = input.outcomeLoading;
  const queryError = input.outcomeError;
  const report = outcome?.reportCard ?? run.frozenOutcome?.reportCard ?? null;
  const frozen = outcome?.frozenOutcome ?? run.frozenOutcome;
  const finalAssessment = outcome?.finalAssessment ?? run.frozenOutcome?.finalAssessment ?? null;
  const isFired = frozen?.fired === true || run.status === 'fired';
  const grade = frozen?.finalGrade ?? report?.grade ?? null;
  const titles = titlesWonByUser(run);
  const goldStamp = !isFired && isGoldGrade(grade);
  const canContinue = outcome?.canContinue === true && run.status !== 'continued';
  const isContinued = run.status === 'continued';
  const finalFinancials = outcome?.finalFinancials ?? frozen?.finalFinancials ?? null;
  const finalRoster = outcome?.finalRoster ?? frozen?.finalRoster ?? [];
  const teamById = teamLookupOf(run);
  const postseasonHonors = collectPostseasonHonors(run);
  const finalsMvpRows = postseasonHonors.filter((row) => row.finalsMvp !== null);
  const badges =
    run.header.stretchBadges.length > 0
      ? run.header.stretchBadges
      : run.header.stretchBadge !== null
        ? [run.header.stretchBadge]
        : [];

  return {
    team,
    scenarioId,
    meta,
    shortName,
    startYear,
    teamPalette,
    reportStyle,
    loading,
    queryError,
    report,
    frozen,
    finalAssessment,
    isFired,
    grade,
    titles,
    goldStamp,
    canContinue,
    isContinued,
    finalFinancials,
    finalRoster,
    teamById,
    postseasonHonors,
    finalsMvpRows,
    badges,
  };
}
