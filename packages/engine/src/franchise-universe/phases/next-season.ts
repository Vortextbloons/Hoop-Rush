import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  type HotSeatPlayer,
  type HotSeatSeasonArchive,
  type HotSeatState,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import { contractSalaryScheduleDollars } from '../../offseason/index.ts';
import { awardHotSeatBadge } from '../badges.ts';
import { carryOverHotSeatHealthForNewSeason } from '../health.ts';
import { archiveHotSeatSeason } from '../history.ts';
import { createHotSeatReplacementPlayer } from '../replacement-player.ts';
import { pruneHardCapLocksForSeason, syncSecondApronPickFreezes } from '../hard-cap.ts';
import { freezeCompletedHotSeatOutcome } from '../variants/hot-seat/seat.ts';
import { isUngradedMyNbaRun } from '../run-variant.ts';
import { addPlayerToFreeAgentPool, rosterSlotOf } from '../roster.ts';
import { expireHotSeatIncomingOffers } from '../trade-tools.ts';
import { emptySeasonState, ensureFutureDraftAssets, syncHotSeatCoaching } from '../state.ts';
import { compareIds, seasonKeyForYear } from '../util.ts';

function ageContract(
  player: HotSeatPlayer,
  nextSeasonKey: HotSeatState['seasonKey'],
): HotSeatPlayer | null {
  if (player.contract.signedSeasonKey === nextSeasonKey) {
    return {
      ...player,
      isRookie: player.draftYear !== null && seasonKeyForYear(player.draftYear) === nextSeasonKey,
    };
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
  return {
    ...player,
    isRookie: player.draftYear !== null && seasonKeyForYear(player.draftYear) === nextSeasonKey,
    contract,
  };
}

/** What the season roll moved under the hood, surfaced in the command receipt. */
export interface HotSeatRollSummary {
  readonly expiredContractCount: number;
  readonly expiredContractNames: readonly string[];
  readonly unsignedFreeAgentCount: number;
  readonly cutCount: number;
  readonly cutNames: readonly string[];
  readonly replacementCount: number;
}

function enforceRosterBounds(
  state: HotSeatState,
  nextSeasonKey: HotSeatState['seasonKey'],
): { readonly cutPlayers: HotSeatPlayer[]; readonly replacementCount: number } {
  const nextPlayers: HotSeatPlayer[] = [];
  const cutPlayers: HotSeatPlayer[] = [];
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
    while (
      standard.length < HOT_SEAT_MIN_ROSTER_SIZE &&
      roster.length < HOT_SEAT_MIN_ROSTER_SIZE + 2
    ) {
      counter += 1;
      const candidateId = `hs-rep-${String(state.seasonYear + 1)}-${team.teamId}-${String(counter)}`;
      if (state.players.some((player) => player.playerId === candidateId)) continue;
      const replacement = createHotSeatReplacementPlayer({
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
    while (standard.length > HOT_SEAT_MAX_ROSTER_SIZE) {
      const sorted = [...standard].sort(
        (left, right) =>
          left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
      const cut = sorted[0];
      if (cut === undefined) break;
      standard = standard.filter((player) => player.playerId !== cut.playerId);
      roster = roster.filter((player) => player.playerId !== cut.playerId);
      cutPlayers.push(cut);
    }
    let twoWays = roster.filter((player) => rosterSlotOf(player) === 'two-way');
    while (twoWays.length > 2) {
      const sorted = [...twoWays].sort(
        (left, right) =>
          left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
      const cut = sorted[0];
      if (cut === undefined) break;
      twoWays = twoWays.filter((player) => player.playerId !== cut.playerId);
      roster = roster.filter((player) => player.playerId !== cut.playerId);
      cutPlayers.push(cut);
    }
    nextPlayers.push(...roster);
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  for (const cut of cutPlayers.sort((a, b) => compareIds(a.playerId, b.playerId))) {
    addPlayerToFreeAgentPool(state, {
      ...cut,
      consecutiveTenDayStints: 0,
      tenDayTeamId: null,
    });
  }
  return { cutPlayers, replacementCount };
}

function rollHotSeatToNextSeason(state: HotSeatState): HotSeatRollSummary {
  // The old season's inbox dies with the old season: expire while the
  // season key still names the offers, before the slot counter resets.
  expireHotSeatIncomingOffers(state);
  const priorRegularStats = state.season.regularPlayerStats ?? state.season.priorRegularStats;
  const nextSeasonYear = state.seasonYear + 1;
  const nextSeasonKey = seasonKeyForYear(nextSeasonYear);
  state.seasonYear = nextSeasonYear;
  state.seasonKey = nextSeasonKey;
  pruneHardCapLocksForSeason(state, nextSeasonKey);
  const agedPlayers: HotSeatPlayer[] = [];
  const expiredPlayers: HotSeatPlayer[] = [];
  for (const player of state.players) {
    const aged = ageContract(player, nextSeasonKey);
    if (aged !== null) agedPlayers.push(aged);
    else expiredPlayers.push(player);
  }
  state.players = agedPlayers;
  // Expired contracts (including finished 10-day and two-way deals) and
  // unsigned offseason free agents become signable from the pool.
  for (const player of expiredPlayers.sort((a, b) => compareIds(a.playerId, b.playerId))) {
    addPlayerToFreeAgentPool(state, {
      ...player,
      consecutiveTenDayStints: 0,
      tenDayTeamId: null,
    });
  }
  let unsignedFreeAgentCount = 0;
  if (state.offseason !== null) {
    const signedIds = new Set(state.offseason.signings.map((signing) => signing.playerId));
    const unsigned = state.offseason.freeAgents
      .filter((fa) => !signedIds.has(fa.player.playerId))
      .sort((a, b) => compareIds(a.player.playerId, b.player.playerId));
    unsignedFreeAgentCount = unsigned.length;
    for (const fa of unsigned) {
      addPlayerToFreeAgentPool(state, {
        ...fa.player,
        rosterSlot: 'standard' as const,
        tenDayExpiresAtSlot: null,
        consecutiveTenDayStints: 0,
        tenDayTeamId: null,
      });
    }
  }
  state.draftAssets = ensureFutureDraftAssets(
    state.teams,
    state.draftAssets,
    nextSeasonYear,
    state.runSeed,
  );
  const bounds = enforceRosterBounds(state, nextSeasonKey);
  // Carry assessed freezes into the new season (last draft's freeze is
  // now in the past and drops) and assess the new season's payroll
  // picture against the regenerated pick horizon.
  syncSecondApronPickFreezes(state);
  const previousHealth = state.season.health;
  state.season = emptySeasonState(state.teams, state.players);
  for (const team of state.teams) {
    const teamPrev = previousHealth[team.teamId]?.players;
    const teamNext = state.season.health[team.teamId]?.players;
    if (teamPrev === undefined || teamNext === undefined) continue;
    for (const playerId of Object.keys(teamNext)) {
      const prior = teamPrev[playerId];
      if (prior === undefined) continue;
      teamNext[playerId] = carryOverHotSeatHealthForNewSeason(prior, playerId as PlayerId);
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
  syncHotSeatCoaching(state);
  return {
    expiredContractCount: expiredPlayers.length,
    expiredContractNames: expiredPlayers.map((player) => player.displayName),
    unsignedFreeAgentCount,
    cutCount: bounds.cutPlayers.length,
    cutNames: bounds.cutPlayers.map((player) => player.displayName),
    replacementCount: bounds.replacementCount,
  };
}

export function advanceHotSeatNextSeason(state: HotSeatState): {
  completed: boolean;
  archive: HotSeatSeasonArchive;
  /** Present when the calendar actually rolled (absent on the freeze/completion path). */
  roll?: HotSeatRollSummary;
} {
  const existingArchive = state.history.find((entry) => entry.seasonKey === state.seasonKey);
  const archive = existingArchive ?? archiveHotSeatSeason(state);
  if (archive.championTeamId === state.userTeamId) {
    awardHotSeatBadge(state, {
      id: 'champion',
      label: 'Champions',
      detail: `${archive.seasonKey} title`,
      earnedSeasonKey: archive.seasonKey,
    });
    const titleCount =
      (state.careerTotals?.titles ?? 0) +
      state.history.filter((entry) => entry.championTeamId === state.userTeamId).length;
    if (titleCount >= 2) {
      awardHotSeatBadge(state, {
        id: 'dynasty-builder',
        label: 'Dynasty Builder',
        detail: `${String(titleCount)} championships in the window`,
        earnedSeasonKey: archive.seasonKey,
      });
    }
  }
  if (
    state.frozenOutcome === null &&
    state.status !== 'continued' &&
    !isUngradedMyNbaRun(state) &&
    state.history.length >= state.header.clockYears
  ) {
    const finalAssessment =
      state.seatAssessments.find((assessment) => assessment.seasonKey === state.seasonKey) ??
      state.seatAssessments[state.seatAssessments.length - 1] ??
      null;
    freezeCompletedHotSeatOutcome(state, finalAssessment);
    const priorRegularStats = state.season.regularPlayerStats ?? state.season.priorRegularStats;
    expireHotSeatIncomingOffers(state);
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
  const roll = rollHotSeatToNextSeason(state);
  if (state.frozenOutcome !== null) state.status = 'continued';
  return { completed: false, archive, roll };
}

export function continueHotSeatRunState(state: HotSeatState): {
  rolledSeason: boolean;
  status: HotSeatState['status'];
} {
  if (state.frozenOutcome === null) {
    if (state.status === 'completed') {
      freezeCompletedHotSeatOutcome(state);
    } else {
      throw new Error('hot seat: only completed or fired runs can continue ungraded');
    }
  }
  if (state.status === 'completed') {
    const stayInSummer =
      state.header.scenarioId !== undefined &&
      state.frozenOutcome?.kind === 'completed' &&
      state.phase !== 'next-season-setup';
    if (!stayInSummer) {
      rollHotSeatToNextSeason(state);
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
