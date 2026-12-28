import type {
  HoopLegacyCareerContractChoice,
  HoopLegacyDevelopmentFocus,
  HoopLegacyGameFacts,
  HoopLegacyUniverse,
  HoopRushManifest,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyCareerRecap,
  HoopLegacyCareerSnapshot,
  HoopLegacyLeagueHistory,
  HoopLegacySeasonHistory,
  HoopLegacySeasonSnapshot,
} from '@hoop-rush/application/hoop-legacy';
import {
  hoopLegacyControlledPlayerStateOf,
  HOOP_LEGACY_TRAINING_FOCUS_OPTIONS,
} from './hoop-legacy-career-model.js';
import { hoopLegacySplitStatsViewOf } from './hoop-legacy-season-presenter.js';
import {
  hoopLegacyFormattedCount,
  hoopLegacyTeamViewForSeason,
  hoopLegacyTeamViewOf,
} from './hoop-legacy-presenter.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import type { HoopLegacyOffseasonPlansView } from './hoop-legacy-offseason-view.js';

export interface HoopLegacyOffseasonViewInput {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot;
  readonly season: HoopLegacySeasonSnapshot;
  readonly manifest: HoopRushManifest | null;
  readonly selectedFocus: HoopLegacyDevelopmentFocus | null;
  readonly upgradeFocus: HoopLegacyDevelopmentFocus | null;
  readonly upgradePoints: number;
  readonly plans: HoopLegacyOffseasonPlansView | null;
  readonly contractChoice: HoopLegacyCareerContractChoice | null;
  readonly voluntaryRetirement: boolean;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

function completedLabel(iso: string): string {
  return `Completed ${iso.slice(0, 10)}`;
}

export function hoopLegacyOffseasonViewOf(input: HoopLegacyOffseasonViewInput) {
  const career = input.careerSnapshot.career;
  if (career === null || input.season.stage !== 'complete') return null;
  const player = hoopLegacyControlledPlayerStateOf(
    input.universe,
    career,
    input.careerSnapshot.draft,
  );
  const status =
    career.status === 'active'
      ? 'active'
      : career.status === 'free-agent'
        ? 'free-agent'
        : 'retired';
  const active = status === 'active';
  const contractYears = player.contractYearsRemaining;
  const contractApplicable = active && contractYears !== null && contractYears <= 1;
  const maxUpgradePoints = Math.min(12, player.bankedDevelopmentPoints);
  const selectedContract = input.contractChoice ?? (contractApplicable ? 're-sign' : null);
  const team =
    career.placement !== null
      ? hoopLegacyTeamViewOf(input.universe, career.placement.franchiseId, input.manifest)
      : null;
  const statusLabel =
    status === 'active' ? 'Under contract' : status === 'free-agent' ? 'Free agent' : 'Retired';
  const statusDetail =
    status === 'active'
      ? `${player.displayName} is ${String(player.age)} with ${String(player.overall)} OVR. Choose the next season's work before the league turns over.`
      : status === 'free-agent'
        ? 'No team signed the athlete. The saved veteran offers are waiting — choose one to return to the court.'
        : `The playing career ended after ${career.retirement?.seasonKey ?? input.universe.seasonKey}. The league can keep running without a controlled athlete.`;
  const headline =
    status === 'active'
      ? 'Decide the next season'
      : status === 'free-agent'
        ? 'The phone did not ring'
        : 'The playing days are over';
  const description =
    status === 'active'
      ? input.plans === null
        ? 'Training focus shapes natural growth. Banked development points can buy a targeted upgrade now. A contract decision appears when the current deal expires.'
        : 'Compare the plans built for your situation, then confirm one summer. Banked points can still buy a targeted upgrade.'
      : status === 'free-agent'
        ? 'The league continues to remember the career. Pick a team from the saved veteran offers to get back on the floor.'
        : 'Every completed season is kept in the ledger. Continue the league to see how the teams and record book move on.';
  const retirementNote =
    active && input.voluntaryRetirement
      ? 'This ends the playing career after the completed season. The next season starts with no controlled athlete.'
      : null;
  const actionLabel =
    status === 'active'
      ? input.voluntaryRetirement
        ? 'Retire and start next season'
        : 'Start next season'
      : 'Continue league';
  const actionNote =
    status === 'active'
      ? input.plans === null
        ? 'The league turnover, training, contract outcome, and season edition commit together before the new schedule appears.'
        : input.plans.confirmNote
      : 'The next season commits through the shared offseason command. History and the record book are preserved.';
  return {
    seasonLabel: input.universe.seasonKey,
    status,
    statusLabel,
    statusDetail,
    headline,
    description,
    training: active
      ? {
          focusOptions: HOOP_LEGACY_TRAINING_FOCUS_OPTIONS,
          selectedFocus: input.selectedFocus,
          bankedPoints: player.bankedDevelopmentPoints,
          maxUpgradePoints,
          upgradeFocus: input.upgradeFocus,
          upgradePoints: Math.min(input.upgradePoints, maxUpgradePoints),
          upgradeNote:
            player.bankedDevelopmentPoints <= 0
              ? "No banked points yet. This season's minutes add development points when the offseason runs."
              : `${hoopLegacyFormattedCount(player.bankedDevelopmentPoints)} banked points are available. Spend up to ${String(maxUpgradePoints)} now; this season's earned points are added when you advance.`,
        }
      : null,
    plans: active ? input.plans : null,
    contract:
      contractApplicable && team !== null
        ? {
            team,
            yearsRemaining: contractYears,
            selected: selectedContract ?? 're-sign',
          }
        : null,
    canRetire: active,
    retirementRequested: input.voluntaryRetirement,
    retirementNote,
    actionLabel,
    actionNote,
    canAdvance:
      !input.busy &&
      !(input.plans?.selectedPlanId === 'custom' && input.plans.customFocus.length === 0),
    busy: input.busy,
    busyLabel: 'Running the offseason…',
    error: input.error,
  };
}

export type HoopLegacyOffseasonView = NonNullable<ReturnType<typeof hoopLegacyOffseasonViewOf>>;
export type HoopLegacyOffseasonTrainingView = NonNullable<HoopLegacyOffseasonView['training']>;
export type HoopLegacyOffseasonContractView = NonNullable<HoopLegacyOffseasonView['contract']>;

export interface HoopLegacyCareerHistoryViewInput {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot;
  readonly careerRecap: HoopLegacyCareerRecap | null;
  readonly leagueHistory: HoopLegacyLeagueHistory | null;
  readonly seasonHistory: HoopLegacySeasonHistory | null;
  readonly selectedSeasonKey: string | null;
  readonly manifest: HoopRushManifest | null;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

function seasonRowsOf(input: HoopLegacyCareerHistoryViewInput) {
  const recap = input.careerRecap;
  if (recap === null) return [];
  return [...recap.seasons]
    .sort((left, right) => (left.edition.seasonKey < right.edition.seasonKey ? 1 : -1))
    .map((entry) => {
      const { edition, player } = entry;
      const seasonKey: string = edition.seasonKey;
      const team = hoopLegacyTeamViewForSeason(
        input.universe,
        player.franchiseId,
        edition.seasonKey,
        input.manifest,
      );
      const champion = hoopLegacyTeamViewForSeason(
        input.universe,
        edition.championFranchiseId,
        edition.seasonKey,
        input.manifest,
      );
      return {
        seasonKey,
        seasonLabel: seasonKey,
        team,
        age: player.age,
        overall: player.overall,
        regularSeason: hoopLegacySplitStatsViewOf(player.regularSeason),
        playoffs:
          player.playoffs === undefined ? null : hoopLegacySplitStatsViewOf(player.playoffs),
        champion,
        isChampion: edition.championFranchiseId === player.franchiseId,
        completedLabel: completedLabel(edition.completedAtIso),
      };
    });
}

function championsOf(input: HoopLegacyCareerHistoryViewInput) {
  const history = input.leagueHistory;
  if (history === null) return [];
  return [...history.editions]
    .sort((left, right) => (left.seasonKey < right.seasonKey ? 1 : -1))
    .map((edition) => ({
      seasonKey: String(edition.seasonKey),
      champion: hoopLegacyTeamViewForSeason(
        input.universe,
        edition.championFranchiseId,
        edition.seasonKey,
        input.manifest,
      ),
      runnerUp: hoopLegacyTeamViewForSeason(
        input.universe,
        edition.runnerUpFranchiseId,
        edition.seasonKey,
        input.manifest,
      ),
      completedLabel: completedLabel(edition.completedAtIso),
    }));
}

function controlledFranchiseForSeason(
  input: HoopLegacyCareerHistoryViewInput,
  seasonKey: string,
): string | null {
  const entry = input.careerRecap?.seasons.find((season) => season.edition.seasonKey === seasonKey);
  return entry?.player.franchiseId ?? null;
}

function forfeitTeamLabels(
  input: HoopLegacyCareerHistoryViewInput,
  facts: HoopLegacyGameFacts,
): string | null {
  if (facts.outcome !== 'forfeit' || facts.forfeitFranchiseIds.length === 0) return null;
  const labels = facts.forfeitFranchiseIds.map(
    (franchiseId) =>
      hoopLegacyTeamViewForSeason(input.universe, franchiseId, facts.seasonKey, input.manifest)
        .label,
  );
  return `${labels.join(' and ')} forfeited 2–0 with fewer than five available players.`;
}

function gameViewsOf(input: HoopLegacyCareerHistoryViewInput, seasonKey: string) {
  const history = input.seasonHistory;
  if (history === null || history.seasonKey !== seasonKey) return [];
  const userFranchiseId = controlledFranchiseForSeason(input, seasonKey);
  return history.games.map((facts) => {
    const home = hoopLegacyTeamViewForSeason(
      input.universe,
      facts.homeFranchiseId,
      seasonKey,
      input.manifest,
    );
    const away = hoopLegacyTeamViewForSeason(
      input.universe,
      facts.awayFranchiseId,
      seasonKey,
      input.manifest,
    );
    const userSide =
      userFranchiseId === null
        ? null
        : facts.homeFranchiseId === userFranchiseId
          ? 'home'
          : facts.awayFranchiseId === userFranchiseId
            ? 'away'
            : null;
    const winnerSide = facts.winnerFranchiseId === facts.homeFranchiseId ? 'home' : 'away';
    return {
      id: facts.fixtureId,
      label: `Game ${String(facts.scheduleOrder + 1)}`,
      home,
      away,
      homePoints: facts.homePoints,
      awayPoints: facts.awayPoints,
      won: userSide === null ? null : winnerSide === userSide,
      isForfeit: facts.outcome === 'forfeit',
      forfeitLabel: forfeitTeamLabels(input, facts),
    };
  });
}

function selectedSeasonOf(input: HoopLegacyCareerHistoryViewInput) {
  const seasonKey = input.selectedSeasonKey;
  if (seasonKey === null) return null;
  const edition = input.leagueHistory?.editions.find(
    (candidate) => candidate.seasonKey === seasonKey,
  );
  if (edition === undefined) return null;
  const champion = hoopLegacyTeamViewForSeason(
    input.universe,
    edition.championFranchiseId,
    seasonKey,
    input.manifest,
  );
  const runnerUp = hoopLegacyTeamViewForSeason(
    input.universe,
    edition.runnerUpFranchiseId,
    seasonKey,
    input.manifest,
  );
  return {
    seasonKey,
    headline: `${champion.label} win the ${seasonKey} title`,
    description: `${champion.label} beat the ${runnerUp.label} for the championship. The latest saved regular-season games are below.`,
    champion,
    runnerUp,
    completedLabel: completedLabel(edition.completedAtIso),
    games: gameViewsOf(input, seasonKey),
  };
}

function careerTotalsLabel(recap: HoopLegacyCareerRecap | null): string {
  if (recap === null || recap.seasons.length === 0) return 'No completed seasons yet.';
  let points = 0;
  let rebounds = 0;
  let assists = 0;
  let games = 0;
  for (const entry of recap.seasons) {
    const totals = entry.player.regularSeason;
    games += totals.gamesPlayed;
    points += totals.points;
    rebounds += totals.rebounds;
    assists += totals.assists;
  }
  return `${hoopLegacyFormattedCount(points)} pts · ${hoopLegacyFormattedCount(rebounds)} reb · ${hoopLegacyFormattedCount(assists)} ast in ${hoopLegacyFormattedCount(games)} games`;
}

export type HoopLegacyCareerHistorySeasonView = ReturnType<typeof seasonRowsOf>[number];
export type HoopLegacyLeagueChampionView = ReturnType<typeof championsOf>[number];
export type HoopLegacyHistoryGameView = ReturnType<typeof gameViewsOf>[number];
export type HoopLegacyHistorySeasonDetailView = NonNullable<ReturnType<typeof selectedSeasonOf>>;

export function hoopLegacyCareerHistoryViewOf(input: HoopLegacyCareerHistoryViewInput) {
  if (
    (input.careerRecap?.seasons.length ?? 0) === 0 &&
    (input.leagueHistory?.editions.length ?? 0) === 0 &&
    input.seasonHistory === null &&
    input.error === null
  ) {
    return null;
  }
  const seasons = seasonRowsOf(input);
  return {
    headline: 'The career ledger',
    description:
      'Every completed season is kept with its team, role, and production. League champions stay in the record book even after the playing career ends.',
    careerTotalsLabel: careerTotalsLabel(input.careerRecap),
    seasons,
    champions: championsOf(input),
    selectedSeasonKey: input.selectedSeasonKey,
    selectedSeason: selectedSeasonOf(input),
    busy: input.busy,
    error: input.error,
  };
}

export type HoopLegacyCareerHistoryView = NonNullable<
  ReturnType<typeof hoopLegacyCareerHistoryViewOf>
>;
