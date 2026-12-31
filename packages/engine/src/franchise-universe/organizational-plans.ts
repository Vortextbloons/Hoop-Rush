import type {
  FranchiseTimeline,
  UniverseChampionshipWindow,
  UniverseOrgDirection,
  UniverseOrganizationalPlan,
  UniversePlayer,
  UniversePlayerTradeAvailability,
  UniversePreseasonExpectation,
  UniverseState,
  UniverseTradeAvailabilityTier,
} from '@hoop-rush/data-contracts';
import { clamp, compareIds } from './util.ts';

function sortedRoster(state: UniverseState, teamId: string): UniversePlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort(
      (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
    );
}

function teamTalentRating(roster: readonly UniversePlayer[]): number {
  if (roster.length === 0) return 60;
  const top = roster.slice(0, 8);
  const weights = [0.22, 0.18, 0.15, 0.12, 0.1, 0.09, 0.08, 0.06];
  let total = 0;
  let weightSum = 0;
  for (let i = 0; i < top.length; i += 1) {
    const w = weights[i] ?? 0.05;
    total += top[i]!.summaryRatings.overallRating * w;
    weightSum += w;
  }
  return weightSum > 0 ? total / weightSum : 60;
}

function primaryRosterNeed(roster: readonly UniversePlayer[]): string {
  const positions: Array<'PG' | 'SG' | 'SF' | 'PF' | 'C'> = ['PG', 'SG', 'SF', 'PF', 'C'];
  let weakestPos = 'wing';
  let weakestScore = Infinity;
  for (const pos of positions) {
    const bestAtPos = roster
      .filter((player) => player.positions.playable.includes(pos))
      .reduce((best, player) => Math.max(best, player.summaryRatings.overallRating), 0);
    if (bestAtPos < weakestScore) {
      weakestScore = bestAtPos;
      weakestPos =
        pos === 'PG'
          ? 'point guard'
          : pos === 'SG'
            ? 'scoring wing'
            : pos === 'SF'
              ? 'two-way wing'
              : pos === 'PF'
                ? 'power forward'
                : 'defensive center';
    }
  }
  return weakestPos;
}

function protectedCoreIds(roster: readonly UniversePlayer[], direction: UniverseOrgDirection): string[] {
  if (direction === 'build-around-youth' || direction === 'retool') {
    return roster
      .filter((player) => player.age <= 24 && player.potentialOverall >= 76)
      .sort((left, right) => right.potentialOverall - left.potentialOverall || compareIds(left.playerId, right.playerId))
      .slice(0, 3)
      .map((player) => player.playerId);
  }
  return roster.slice(0, 2).map((player) => player.playerId);
}

export function deriveChampionshipWindow(roster: readonly UniversePlayer[], timeline: FranchiseTimeline): UniverseChampionshipWindow {
  const core = roster.slice(0, 5);
  const agingCoreCount = core.filter((player) => player.age >= 31).length;
  const youngCoreCount = core.filter((player) => player.age <= 24 && player.potentialOverall >= 78).length;
  if (timeline === 'full-tank' || timeline === 'soft-retool') return 'rebuilding';
  if (timeline === 'all-in-contender') {
    return agingCoreCount >= 2 ? 'closing' : 'open';
  }
  if (timeline === 'playoff-hopeful') {
    if (youngCoreCount >= 2) return 'emerging';
    if (agingCoreCount >= 3) return 'closing';
    return 'open';
  }
  return youngCoreCount >= 2 ? 'emerging' : 'stalled';
}

function directionForTimeline(
  timeline: FranchiseTimeline,
  window: UniverseChampionshipWindow,
  roster: readonly UniversePlayer[] = [],
): UniverseOrgDirection {
  if (timeline === 'all-in-contender') return 'contend-now';
  const heavyVetContracts = roster.filter((player) => player.age >= 29 && player.contract.salaryDollars >= 20_000_000).length;
  const totalSalary = roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
  if (timeline !== 'playoff-hopeful' && heavyVetContracts >= 2 && totalSalary >= 150_000_000) {
    return 'cap-reset';
  }
  if (timeline === 'full-tank') return 'build-around-youth';
  if (timeline === 'soft-retool') return 'retool';
  if (window === 'closing') return 'contend-now';
  if (window === 'emerging') return 'build-around-youth';
  return 'evaluate';
}

function directionSummaryFor(
  direction: UniverseOrgDirection,
  window: UniverseChampionshipWindow,
  seasonYear: number,
  startedSeasonYear: number,
  primaryNeed: string,
): string {
  const yearNum = Math.max(1, seasonYear - startedSeasonYear + 1);
  if (direction === 'build-around-youth') {
    return `Year ${String(yearNum)} of youth build; targeting ${primaryNeed}.`;
  }
  if (direction === 'contend-now') {
    return window === 'closing'
      ? `Championship window closing; prioritizing win-now ${primaryNeed}.`
      : `Contending core; looking to upgrade ${primaryNeed}.`;
  }
  if (direction === 'retool') {
    return `Retooling around flexible assets; seeking ${primaryNeed}.`;
  }
  if (direction === 'cap-reset') {
    return `Resetting financial sheet before next push.`;
  }
  return `Evaluating roster direction; monitoring ${primaryNeed}.`;
}

function expectationLabelFor(expectedWins: number, window: UniverseChampionshipWindow): string {
  if (expectedWins >= 54) return window === 'closing' ? 'Aging favorite' : 'Championship favorite';
  if (expectedWins >= 47) return window === 'emerging' ? 'Rising contender' : 'Playoff contender';
  if (expectedWins >= 40) return window === 'closing' ? 'Final opportunity' : 'Playoff bubble';
  if (expectedWins >= 31) return window === 'emerging' ? 'Ascending youth' : 'Development year';
  return 'Lottery rebuild';
}

export function buildPreseasonExpectations(
  state: UniverseState,
  timelines: ReadonlyMap<string, FranchiseTimeline>,
): UniversePreseasonExpectation[] {
  const rated = state.teams.map((team) => {
    const roster = sortedRoster(state, team.teamId);
    const rating = teamTalentRating(roster);
    const timeline = timelines.get(team.teamId) ?? 'stuck-in-the-middle';
    const window = deriveChampionshipWindow(roster, timeline);
    return { teamId: team.teamId, rating, window };
  });
  const meanRating = rated.length > 0 ? rated.reduce((sum, entry) => sum + entry.rating, 0) / rated.length : 74;
  return rated
    .map((entry) => {
      const expectedWins = Math.round(clamp(41 + (entry.rating - meanRating) * 2.15, 18, 64));
      return {
        teamId: entry.teamId,
        expectedWins,
        expectedWinPct: Math.round((expectedWins / 82) * 1000) / 1000,
        label: expectationLabelFor(expectedWins, entry.window),
        window: entry.window,
      };
    })
    .sort((left, right) => right.expectedWins - left.expectedWins || compareIds(left.teamId, right.teamId));
}

function lastSeasonWinsForTeam(state: UniverseState, teamId: string): number | null {
  const lastArchive = state.history[state.history.length - 1];
  if (lastArchive === undefined) return null;
  const row = lastArchive.standings.find((entry) => entry.teamId === teamId);
  return row?.wins ?? null;
}

export function buildOrCarryOverOrganizationalPlans(input: {
  readonly state: UniverseState;
  readonly priorPlans: readonly UniverseOrganizationalPlan[];
  readonly timelines: ReadonlyMap<string, FranchiseTimeline>;
  readonly expectations: readonly UniversePreseasonExpectation[];
}): UniverseOrganizationalPlan[] {
  const { state, priorPlans, timelines, expectations } = input;
  const priorByTeam = new Map(priorPlans.map((plan) => [plan.teamId, plan] as const));
  const expectationByTeam = new Map(expectations.map((entry) => [entry.teamId, entry] as const));
  const result: UniverseOrganizationalPlan[] = [];

  for (const team of [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId))) {
    const roster = sortedRoster(state, team.teamId);
    const timeline = timelines.get(team.teamId) ?? 'stuck-in-the-middle';
    const window = deriveChampionshipWindow(roster, timeline);
    const expectedWins = expectationByTeam.get(team.teamId)?.expectedWins ?? 41;
    const primaryNeed = primaryRosterNeed(roster);
    const prior = priorByTeam.get(team.teamId);
    const lastWins = lastSeasonWinsForTeam(state, team.teamId);

    if (prior === undefined) {
      const direction = directionForTimeline(timeline, window, roster);
      const patienceRemaining = direction === 'build-around-youth' ? 3 : direction === 'contend-now' ? 2 : 1;
      result.push({
        teamId: team.teamId,
        direction,
        startedSeasonYear: state.seasonYear,
        evaluationYear: state.seasonYear + patienceRemaining,
        protectedPlayerIds: protectedCoreIds(roster, direction),
        patienceRemaining,
        primaryNeed,
        championshipWindow: window,
        expectedWins,
        lastSeasonWins: lastWins,
        directionSummary: directionSummaryFor(direction, window, state.seasonYear, state.seasonYear, primaryNeed),
      });
      continue;
    }

    const surpriseJump = lastWins !== null && lastWins - prior.expectedWins >= 10;
    const majorDisappointment = lastWins !== null && prior.expectedWins - lastWins >= 10;
    const evaluationReached = state.seasonYear >= prior.evaluationYear;
    const shouldPivot = evaluationReached || surpriseJump || (majorDisappointment && prior.patienceRemaining <= 1);
    const nextDirection = shouldPivot ? directionForTimeline(timeline, window, roster) : prior.direction;
    const changedDirection = nextDirection !== prior.direction;
    const startedSeasonYear = changedDirection ? state.seasonYear : prior.startedSeasonYear;
    const renewalLength = nextDirection === 'build-around-youth' ? 2 : nextDirection === 'contend-now' ? 2 : 1;
    const patienceRemaining = changedDirection
      ? nextDirection === 'build-around-youth'
        ? 3
        : nextDirection === 'contend-now'
          ? 2
          : 1
      : evaluationReached
        ? renewalLength
        : Math.max(0, prior.patienceRemaining - 1);
    const evaluationYear = changedDirection || evaluationReached ? state.seasonYear + patienceRemaining : prior.evaluationYear;

    result.push({
      teamId: team.teamId,
      direction: nextDirection,
      startedSeasonYear,
      evaluationYear,
      protectedPlayerIds: protectedCoreIds(roster, nextDirection),
      patienceRemaining,
      primaryNeed,
      championshipWindow: window,
      expectedWins,
      lastSeasonWins: lastWins,
      directionSummary: directionSummaryFor(nextDirection, window, state.seasonYear, startedSeasonYear, primaryNeed),
    });
  }
  return result;
}

export function classifyPlayerTradeAvailability(
  player: UniversePlayer,
  plan: UniverseOrganizationalPlan,
  isSeller: boolean,
): UniversePlayerTradeAvailability {
  const overall = player.summaryRatings.overallRating;
  const protectedId = plan.protectedPlayerIds.includes(player.playerId);
  let tier: UniverseTradeAvailabilityTier = 'listening';
  let reason = 'Open to value offers.';

  if (player.starPatience < 32) {
    tier = 'must-move';
    reason = 'Star dissatisfaction pushing trade talks.';
  } else if (protectedId && (overall >= 84 || (player.age <= 24 && player.potentialOverall >= 82))) {
    tier = 'cornerstone';
    reason = plan.direction === 'build-around-youth' ? 'Franchise building block.' : 'Protected franchise cornerstone.';
  } else if (overall >= 86) {
    tier = 'transformative-only';
    reason = 'Available only for a transformative package.';
  } else if (player.age >= 29 && player.contract.salaryDollars >= 24_000_000 && overall <= 76) {
    tier = 'salary-dump';
    reason = 'Heavy contract relative to current production.';
  } else if (isSeller && player.age >= 28 && player.contract.yearsRemaining <= 2) {
    tier = 'actively-shopping';
    reason = 'Expiring veteran on a selling timeline.';
  } else if (plan.direction === 'build-around-youth' && player.age >= 29 && overall >= 74) {
    tier = 'actively-shopping';
    reason = 'Veteran outside youth timeline.';
  }

  return { playerId: player.playerId, teamId: player.teamId, tier, reason };
}

export function buildLeagueTradeAvailability(
  state: UniverseState,
  orgPlans: readonly UniverseOrganizationalPlan[],
  sellerTeamIds: ReadonlySet<string>,
): UniversePlayerTradeAvailability[] {
  const byTeam = new Map(orgPlans.map((plan) => [plan.teamId, plan] as const));
  const items: UniversePlayerTradeAvailability[] = [];
  for (const player of [...state.players].sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  )) {
    const plan = byTeam.get(player.teamId);
    if (plan === undefined) continue;
    const isNotable =
      player.summaryRatings.overallRating >= 78 ||
      plan.protectedPlayerIds.includes(player.playerId) ||
      player.starPatience < 35 ||
      (player.contract.salaryDollars >= 22_000_000 && player.age >= 29);
    if (!isNotable) continue;
    items.push(classifyPlayerTradeAvailability(player, plan, sellerTeamIds.has(player.teamId)));
    if (items.length >= 200) break;
  }
  return items;
}
