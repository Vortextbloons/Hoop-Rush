import {
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  type FranchiseTimeline,
  type UniversePlayer,
  type UniverseSeasonArchive,
  type UniverseState,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import { contractSalaryScheduleDollars } from '../../offseason/index.ts';
import { awardUniverseBadge } from '../badges.ts';
import { carryOverUniverseHealthForNewSeason } from '../health.ts';
import { archiveUniverseSeason } from '../history.ts';
import { createUniverseReplacementPlayer } from '../replacement-player.ts';
import { pruneHardCapLocksForSeason, syncSecondApronPickFreezes } from '../hard-cap.ts';
import { freezeCompletedHotSeatOutcome } from '../variants/hot-seat/seat.ts';
import { isUngradedUniverseRun } from '../run-variant.ts';
import { growUniverseSchemeFits, universeCpuTimelineForTeam } from '../game-plan.ts';
import { mergeUniverseStatsRows } from '../stats-rows.ts';
import { buildLeagueTradeAvailability, buildOrCarryOverOrganizationalPlans, buildPreseasonExpectations } from '../organizational-plans.ts';
import { UNIVERSE_FREE_AGENT_HEALTH_KEY, addPlayerToFreeAgentPool, rosterSlotOf, waivePlayerFromTeam } from '../roster.ts';
import { expireUniverseIncomingOffers } from '../trade-tools.ts';
import { concludeLapsedRolePromises, emptySeasonState, ensureFutureDraftAssets, syncUniverseCoaching } from '../state.ts';
import { compareIds, seasonKeyForYear } from '../util.ts';
import { rebuildRushProtectedPlayers, rebuildRushProtectedRenewalContract } from '../variants/rebuild-rush/protection.ts';

function ageContract(player: UniversePlayer, nextSeasonKey: UniverseState['seasonKey']): UniversePlayer | null {
  if (player.contract.signedSeasonKey === nextSeasonKey) {
    return { ...player, isRookie: player.draftYear !== null && seasonKeyForYear(player.draftYear) === nextSeasonKey };
  }
  const yearsRemaining = player.contract.yearsRemaining - 1;
  if (yearsRemaining <= 0) return null;
  const contract = { ...player.contract, yearsRemaining };
  if (player.contract.salaryScheduleDollars !== undefined) {
    const todaySchedule = contractSalaryScheduleDollars(player.contract);
    const nextSchedule = todaySchedule.slice(1, 1 + yearsRemaining);
    while (nextSchedule.length < yearsRemaining) {
      nextSchedule.push(nextSchedule[nextSchedule.length - 1] ?? player.contract.salaryDollars);
    }
    contract.salaryDollars = nextSchedule[0] ?? player.contract.salaryDollars;
    contract.salaryScheduleDollars = nextSchedule;
  }
  return { ...player, isRookie: player.draftYear !== null && seasonKeyForYear(player.draftYear) === nextSeasonKey, contract };
}

/** What the season roll moved under the hood, surfaced in the command receipt. */
interface UniverseRollSummary {
  readonly expiredContractCount: number;
  readonly expiredContractNames: readonly string[];
  readonly unsignedFreeAgentCount: number;
  readonly cutCount: number;
  readonly cutNames: readonly string[];
  readonly replacementCount: number;
}

function retentionScoreForCut(player: UniversePlayer, roster: readonly UniversePlayer[], timeline: FranchiseTimeline): number {
  const overall = player.summaryRatings.overallRating;
  const potentialHeadroom = Math.max(0, player.potentialOverall - overall);
  const rebuilding = timeline === 'full-tank' || timeline === 'soft-retool';
  const contending = timeline === 'all-in-contender';
  const youthBonus = rebuilding
    ? player.age <= 22
      ? 9
      : player.age <= 25
        ? 4.5
        : player.age >= 32
          ? -4
          : 0
    : contending
      ? player.age <= 22
        ? 1
        : player.age >= 27 && player.age <= 32
          ? 2
          : 0
      : player.age <= 22
        ? 4
        : player.age <= 25
          ? 2
          : player.age >= 33
            ? -2
            : 0;
  const potentialWeight = rebuilding ? 0.55 : contending ? 0.12 : 0.3;
  const rookieBonus = player.isRookie || player.contract.rookieScale ? (rebuilding ? 5 : contending ? 1.5 : 3) : 0;
  const samePosCount = roster.filter((other) => other.positions.primary === player.positions.primary).length;
  const scarcityBonus = samePosCount <= 2 ? 2.5 : samePosCount >= 5 ? -1.5 : 0;
  // Multi-year deals are assets only for young players or strong contributors;
  // extra years on a declining low-overall vet are a negative.
  const extraYears = Math.max(0, player.contract.yearsRemaining - 1);
  const contractValueAdjust = player.age <= 25 || overall >= 78 ? extraYears * 0.75 : -extraYears * 0.5;
  const costPenalty = Math.min(4, player.contract.salaryDollars / 15_000_000) * 0.35;
  return overall + potentialHeadroom * potentialWeight + youthBonus + rookieBonus + scarcityBonus + contractValueAdjust - costPenalty;
}

function enforceRosterBounds(
  state: UniverseState,
  nextSeasonKey: UniverseState['seasonKey'],
): { readonly cutPlayers: UniversePlayer[]; readonly replacementCount: number } {
  const nextPlayers: UniversePlayer[] = [];
  const cutPlayers: UniversePlayer[] = [];
  const protectedPlayerIds = new Set(rebuildRushProtectedPlayers(state).map((entry) => entry.playerId));
  let replacementCount = 0;
  // Reserve every name already in the league (rosters + unsigned pool) so
  // refill players get plausible names unique across the league.
  const takenNames = new Set<string>([
    ...state.players.map((player) => player.displayName),
    ...state.freeAgentPlayers.map((player) => player.displayName),
  ]);
  for (const team of state.teams) {
    let roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    let standard = roster.filter((player) => rosterSlotOf(player) === 'standard');
    let counter = 0;
    while (standard.length < UNIVERSE_MIN_ROSTER_SIZE && roster.length < UNIVERSE_MIN_ROSTER_SIZE + 2) {
      counter += 1;
      const candidateId = `hs-rep-${String(state.seasonYear + 1)}-${team.teamId}-${String(counter)}`;
      if (state.players.some((player) => player.playerId === candidateId)) continue;
      const replacement = createUniverseReplacementPlayer({
        runSeed: state.runSeed,
        seasonYear: state.seasonYear + 1,
        seasonKey: nextSeasonKey,
        teamId: team.teamId,
        index: counter,
        playerId: candidateId as PlayerId,
        takenNames,
        // seasonYear above is the historical seed input and stays put;
        // pricing uses the signed (next) season — state.seasonYear has
        // already rolled to it — grown from the run's opening season.
        baseSeasonYear: state.header.startedSeasonYear,
        capSeasonYear: state.seasonYear,
      });
      takenNames.add(replacement.displayName);
      roster.push(replacement);
      standard.push(replacement);
      replacementCount += 1;
    }
    const teamPlanTimeline =
      state.livingAi?.plans.find((entry) => entry.teamId === team.teamId)?.timeline ?? universeCpuTimelineForTeam(state, team.teamId);
    while (standard.length > UNIVERSE_MAX_ROSTER_SIZE) {
      const sorted = [...standard].sort(
        (left, right) =>
          retentionScoreForCut(left, standard, teamPlanTimeline) - retentionScoreForCut(right, standard, teamPlanTimeline) ||
          compareIds(left.playerId, right.playerId),
      );
      const cut = sorted.find((player) => !protectedPlayerIds.has(player.playerId));
      if (cut === undefined) break;
      standard = standard.filter((player) => player.playerId !== cut.playerId);
      roster = roster.filter((player) => player.playerId !== cut.playerId);
      cutPlayers.push(cut);
    }
    let twoWays = roster.filter((player) => rosterSlotOf(player) === 'two-way');
    while (twoWays.length > 2) {
      const sorted = [...twoWays].sort(
        (left, right) =>
          retentionScoreForCut(left, roster, teamPlanTimeline) - retentionScoreForCut(right, roster, teamPlanTimeline) ||
          compareIds(left.playerId, right.playerId),
      );
      const cut = sorted.find((player) => !protectedPlayerIds.has(player.playerId));
      if (cut === undefined) break;
      twoWays = twoWays.filter((player) => player.playerId !== cut.playerId);
      roster = roster.filter((player) => player.playerId !== cut.playerId);
      cutPlayers.push(cut);
    }
    nextPlayers.push(...roster);
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  for (const cut of cutPlayers.sort((a, b) => compareIds(a.playerId, b.playerId))) {
    const cleaned: UniversePlayer = { ...cut, consecutiveTenDayStints: 0, tenDayTeamId: null };
    if (rosterSlotOf(cut) === 'standard' && cut.contract.salaryDollars > 0 && cut.contract.yearsRemaining > 0) {
      // Temporarily ensure the cut player is present so waivePlayerFromTeam records
      // the full guaranteed obligation (no negotiated discount) and moves him to FA.
      state.players.push(cleaned);
      waivePlayerFromTeam({ state, teamId: cleaned.teamId, playerId: cleaned.playerId, negotiated: false });
    } else {
      addPlayerToFreeAgentPool(state, cleaned);
    }
  }
  return { cutPlayers, replacementCount };
}

function rollUniverseToNextSeason(state: UniverseState): UniverseRollSummary {
  // The old season's inbox dies with the old season: expire while the
  // season key still names the offers, before the slot counter resets.
  expireUniverseIncomingOffers(state);
  const priorRegularStats = state.season.regularPlayerStats ?? state.season.priorRegularStats;
  const nextSeasonYear = state.seasonYear + 1;
  const nextSeasonKey = seasonKeyForYear(nextSeasonYear);
  state.seasonYear = nextSeasonYear;
  state.seasonKey = nextSeasonKey;
  pruneHardCapLocksForSeason(state, nextSeasonKey);
  const agedPlayers: UniversePlayer[] = [];
  const expiredPlayers: UniversePlayer[] = [];
  const protectedPlayerIds = new Set(rebuildRushProtectedPlayers(state).map((entry) => entry.playerId));
  for (const player of state.players) {
    const aged = ageContract(player, nextSeasonKey);
    if (aged !== null) agedPlayers.push(aged);
    else if (protectedPlayerIds.has(player.playerId)) {
      // A mandatory retained player's expiring deal rolls over as a one-year
      // guarantee instead of silently leaving the roster and softlocking the challenge.
      agedPlayers.push({ ...player, contract: rebuildRushProtectedRenewalContract(player, nextSeasonKey) });
    } else expiredPlayers.push(player);
  }
  state.players = agedPlayers;
  // Grow scheme fit from the season just played (actual MPG reps) so cores
  // improve in their system over time instead of recomputing a static read.
  growUniverseSchemeFits({
    state,
    seasonYear: nextSeasonYear,
    minutesByPlayer: Object.fromEntries(
      mergeUniverseStatsRows(priorRegularStats ?? []).map((row) => [
        row.playerId as string,
        row.gamesPlayed > 0 ? row.seconds / 60 / row.gamesPlayed : 0,
      ]),
    ),
  });
  // Expired contracts (including finished 10-day and two-way deals) and
  // unsigned offseason free agents become signable from the pool.
  for (const player of expiredPlayers.sort((a, b) => compareIds(a.playerId, b.playerId))) {
    addPlayerToFreeAgentPool(state, { ...player, consecutiveTenDayStints: 0, tenDayTeamId: null });
  }
  let unsignedFreeAgentCount = 0;
  if (state.offseason !== null) {
    const signedIds = new Set(state.offseason.signings.map((signing) => signing.playerId));
    const retiredIds = new Set((state.progression?.retirements ?? []).map((entry) => entry.playerId as string));
    const existingPoolIds = new Set(state.freeAgentPlayers.map((entry) => entry.playerId as string));
    const existingRosterIds = new Set(state.players.map((entry) => entry.playerId as string));
    const allUnsigned = state.offseason.freeAgents
      .filter((fa) => !signedIds.has(fa.player.playerId))
      .sort((a, b) => compareIds(a.player.playerId, b.player.playerId));
    unsignedFreeAgentCount = allUnsigned.length;
    // Only transfer unsigned players who have not already been flushed into
    // freeAgentPlayers, signed, or retired during progression. Overwriting
    // already-progressed players here would revert their age/ratings and
    // resurrect retired veterans.
    for (const fa of allUnsigned) {
      const pid = fa.player.playerId as string;
      if (retiredIds.has(pid) || existingPoolIds.has(pid) || existingRosterIds.has(pid)) continue;
      addPlayerToFreeAgentPool(state, {
        ...fa.player,
        rosterSlot: 'standard' as const,
        tenDayExpiresAtSlot: null,
        consecutiveTenDayStints: 0,
        tenDayTeamId: null,
      });
    }
  }
  state.draftAssets = ensureFutureDraftAssets(state.teams, state.draftAssets, nextSeasonYear, state.runSeed);
  const bounds = enforceRosterBounds(state, nextSeasonKey);
  // Carry assessed freezes into the new season (last draft's freeze is
  // now in the past and drops) and assess the new season's payroll
  // picture against the regenerated pick horizon.
  syncSecondApronPickFreezes(state);
  // Judge expiring role promises on the completed season's facts before
  // the reset below clears them (syncUniverseCoaching would otherwise
  // conclude them against an empty scoring line).
  concludeLapsedRolePromises(state);
  const previousHealth = state.season.health;
  state.season = emptySeasonState(state.teams, state.players);
  for (const team of state.teams) {
    const teamPrev = previousHealth[team.teamId]?.players;
    const teamNext = state.season.health[team.teamId]?.players;
    if (teamPrev === undefined || teamNext === undefined) continue;
    for (const playerId of Object.keys(teamNext)) {
      const prior = teamPrev[playerId];
      if (prior === undefined) continue;
      teamNext[playerId] = carryOverUniverseHealthForNewSeason(prior, playerId as PlayerId);
    }
  }
  const prevPoolHealth = previousHealth[UNIVERSE_FREE_AGENT_HEALTH_KEY];
  if (prevPoolHealth !== undefined && Object.keys(prevPoolHealth.players).length > 0) {
    const nextPoolPlayers: Record<string, (typeof prevPoolHealth.players)[string]> = {};
    for (const [playerId, prior] of Object.entries(prevPoolHealth.players)) {
      if (!state.freeAgentPlayers.some((player) => player.playerId === playerId)) continue;
      nextPoolPlayers[playerId] = carryOverUniverseHealthForNewSeason(prior, playerId as PlayerId);
    }
    if (Object.keys(nextPoolPlayers).length > 0) {
      state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY] = {
        teamId: UNIVERSE_FREE_AGENT_HEALTH_KEY,
        players: nextPoolPlayers,
        trainingLoad: 0,
      };
    }
  }
  if (priorRegularStats !== undefined) {
    state.season.priorRegularStats = structuredClone(priorRegularStats);
  }
  state.playoffs = null;
  state.draft = null;
  state.offseason = null;
  state.progression = null;
  state.phase = 'regular-season';
  syncUniverseCoaching(state);
  if (state.livingAi !== undefined) {
    const priorOrgPlans = state.livingAi.organizationalPlans ?? [];
    const nextTimelines = new Map(state.teams.map((team) => [team.teamId, universeCpuTimelineForTeam(state, team.teamId)] as const));
    const nextExpectations = buildPreseasonExpectations(state, nextTimelines);
    const nextOrgPlans = buildOrCarryOverOrganizationalPlans({
      state,
      priorPlans: priorOrgPlans,
      timelines: nextTimelines,
      expectations: nextExpectations,
    });
    const sellerTeamIds = new Set(
      nextOrgPlans
        .filter((plan) => plan.direction === 'build-around-youth' || plan.direction === 'retool' || plan.direction === 'cap-reset')
        .map((plan) => plan.teamId),
    );
    state.livingAi = {
      ...state.livingAi,
      seasonYear: nextSeasonYear,
      seasonTradeCount: 0,
      teamTradeCounts: [],
      tradePairs: [],
      proposalKeys: [],
      acquiredPlayerIds: [],
      lastTimelineChangeSlots: [],
      lastRestSlots: [],
      coveredInjuries: [],
      replacementForInjury: [],
      organizationalPlans: nextOrgPlans,
      preseasonExpectations: nextExpectations,
      tradeAvailability: buildLeagueTradeAvailability(state, nextOrgPlans, sellerTeamIds),
    };
  }
  return {
    expiredContractCount: expiredPlayers.length,
    expiredContractNames: expiredPlayers.map((player) => player.displayName),
    unsignedFreeAgentCount,
    cutCount: bounds.cutPlayers.length,
    cutNames: bounds.cutPlayers.map((player) => player.displayName),
    replacementCount: bounds.replacementCount,
  };
}

export function advanceUniverseNextSeason(state: UniverseState): {
  completed: boolean;
  archive: UniverseSeasonArchive;
  /** Present when the calendar actually rolled (absent on the freeze/completion path). */
  roll?: UniverseRollSummary;
} {
  const existingArchive = state.history.find((entry) => entry.seasonKey === state.seasonKey);
  const archive = existingArchive ?? archiveUniverseSeason(state);
  // The archive captured this season's league-wide highs; the next season
  // starts its own book.
  state.leagueGameHighs = [];
  if (archive.championTeamId === state.userTeamId) {
    awardUniverseBadge(state, {
      id: 'champion',
      label: 'Champions',
      detail: `${archive.seasonKey} title`,
      earnedSeasonKey: archive.seasonKey,
    });
    const titleCount =
      (state.careerTotals?.titles ?? 0) + state.history.filter((entry) => entry.championTeamId === state.userTeamId).length;
    if (titleCount >= 2) {
      awardUniverseBadge(state, {
        id: 'dynasty-builder',
        label: 'Dynasty Builder',
        detail: `${String(titleCount)} championships in the window`,
        earnedSeasonKey: archive.seasonKey,
      });
    }
  }
  if (
    state.challenge === undefined &&
    state.frozenOutcome === null &&
    state.status !== 'continued' &&
    !isUngradedUniverseRun(state) &&
    state.history.length >= state.header.clockYears
  ) {
    const finalAssessment =
      state.seatAssessments.find((assessment) => assessment.seasonKey === state.seasonKey) ??
      state.seatAssessments[state.seatAssessments.length - 1] ??
      null;
    freezeCompletedHotSeatOutcome(state, finalAssessment);
    const priorRegularStats = state.season.regularPlayerStats ?? state.season.priorRegularStats;
    expireUniverseIncomingOffers(state);
    state.phase = 'next-season-setup';
    state.season = emptySeasonState([], []);
    if (priorRegularStats !== undefined) {
      state.season.priorRegularStats = structuredClone(priorRegularStats);
    }
    state.playoffs = null;
    state.draft = null;
    state.offseason = null;
    state.progression = null;
    return { completed: true, archive };
  }
  const roll = rollUniverseToNextSeason(state);
  if (state.frozenOutcome !== null) state.status = 'continued';
  return { completed: false, archive, roll };
}

export function continueUniverseRunState(state: UniverseState): { rolledSeason: boolean; status: UniverseState['status'] } {
  if (state.frozenOutcome === null) {
    if (state.status === 'completed') {
      freezeCompletedHotSeatOutcome(state);
    } else {
      throw new Error('hot seat: only completed or fired runs can continue ungraded');
    }
  }
  if (state.status === 'completed') {
    const stayInSummer =
      state.header.scenarioId !== undefined && state.frozenOutcome?.kind === 'completed' && state.phase !== 'next-season-setup';
    if (!stayInSummer) {
      rollUniverseToNextSeason(state);
      state.status = 'continued';
      return { rolledSeason: true, status: state.status };
    }
    state.status = 'continued';
    return { rolledSeason: false, status: state.status };
  }
  if (state.status === 'fired') {
    state.status = 'continued';
    return { rolledSeason: false, status: state.status };
  }
  throw new Error(`hot seat: cannot continue a ${state.status} run`);
}
