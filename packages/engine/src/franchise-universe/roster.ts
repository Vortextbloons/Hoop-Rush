import {
  HOT_SEAT_BUYOUT_DISCOUNT_RATE,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  HOT_SEAT_TEN_DAY_MAX_CONSECUTIVE_STINTS,
  HOT_SEAT_TEN_DAY_SLOTS,
  HOT_SEAT_TWO_WAY_MAX,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  type FranchiseId,
  type HotSeatBuyout,
  type HotSeatPlayer,
  type HotSeatRosterSlot,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { offseasonCapRulesFor } from '../../offseason/index.ts';
import { hotSeatHardCapViolationMessage, hotSeatTeamPayrollDollars } from './hard-cap.ts';
import { hotSeatPatienceAfterTeamMove } from './patience.ts';
import { hotSeatLedgerEntryId } from './seeds.ts';
import { compareIds } from './util.ts';

/**
 * Roster-slot rules for Hot Seat: 12-15 standard slots (an active 10-day
 * occupies a standard slot until it expires), up to two two-way slots
 * outside the standard count, waive/buyout dead money, and the unsigned
 * free-agent pool every signing draws from. Cap economics (what a signing
 * does to apron room) stays with the cap sheet; minimum-exception,
 * 10-day, and two-way deals are exception deals by construction.
 */

/**
 * Opening-season (static minimum) reference prices. Live signings price
 * from the dynamic per-season minimum below so later seasons grow with
 * the cap; these constants stay for callers that need the base value.
 */
export const HOT_SEAT_TWO_WAY_SALARY_DOLLARS = Math.round(OFFSEASON_VETERAN_MINIMUM_DOLLARS / 2);
export const HOT_SEAT_TEN_DAY_SALARY_DOLLARS = Math.round(
  (OFFSEASON_VETERAN_MINIMUM_DOLLARS * HOT_SEAT_TEN_DAY_SLOTS) / 180,
);

/** Dynamic veteran minimum for a season, grown from the run's opening season. */
export function hotSeatVeteranMinimumDollarsForSeason(
  seasonYear: number,
  baseSeasonYear: number,
): number {
  return offseasonCapRulesFor(seasonYear, baseSeasonYear).veteranMinimumDollars;
}

export function hotSeatTwoWaySalaryDollarsForSeason(
  seasonYear: number,
  baseSeasonYear: number,
): number {
  return Math.round(hotSeatVeteranMinimumDollarsForSeason(seasonYear, baseSeasonYear) / 2);
}

export function hotSeatTenDaySalaryDollarsForSeason(
  seasonYear: number,
  baseSeasonYear: number,
): number {
  return Math.round(
    (hotSeatVeteranMinimumDollarsForSeason(seasonYear, baseSeasonYear) * HOT_SEAT_TEN_DAY_SLOTS) /
      180,
  );
}

/** Dynamic veteran minimum for the state's season, grown from its opening season. */
export function hotSeatVeteranMinimumDollarsForState(state: HotSeatState): number {
  return hotSeatVeteranMinimumDollarsForSeason(state.seasonYear, state.header.startedSeasonYear);
}

export function hotSeatTwoWaySalaryDollarsForState(state: HotSeatState): number {
  return hotSeatTwoWaySalaryDollarsForSeason(state.seasonYear, state.header.startedSeasonYear);
}

export function hotSeatTenDaySalaryDollarsForState(state: HotSeatState): number {
  return hotSeatTenDaySalaryDollarsForSeason(state.seasonYear, state.header.startedSeasonYear);
}

export interface HotSeatRosterCounts {
  readonly standard: number;
  readonly tenDay: number;
  /** Standard slots in use: standard contracts plus active 10-day deals. */
  readonly standardSlotsUsed: number;
  readonly twoWay: number;
  readonly total: number;
}

export function rosterSlotOf(player: HotSeatPlayer): HotSeatRosterSlot {
  return player.rosterSlot ?? 'standard';
}

export function playersForTeam(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function standardPlayersForTeam(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return playersForTeam(state, teamId).filter((player) => rosterSlotOf(player) === 'standard');
}

export function tenDayPlayersForTeam(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return playersForTeam(state, teamId).filter((player) => rosterSlotOf(player) === 'ten-day');
}

export function twoWayPlayersForTeam(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return playersForTeam(state, teamId).filter((player) => rosterSlotOf(player) === 'two-way');
}

/** Players occupying standard slots (standard + active 10-day contracts). */
export function standardSlotPlayersForTeam(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return playersForTeam(state, teamId).filter((player) => rosterSlotOf(player) !== 'two-way');
}

export function rosterCountsForTeam(state: HotSeatState, teamId: string): HotSeatRosterCounts {
  const roster = playersForTeam(state, teamId);
  let standard = 0;
  let tenDay = 0;
  let twoWay = 0;
  for (const player of roster) {
    const slot = rosterSlotOf(player);
    if (slot === 'standard') standard += 1;
    else if (slot === 'ten-day') tenDay += 1;
    else twoWay += 1;
  }
  return { standard, tenDay, standardSlotsUsed: standard + tenDay, twoWay, total: roster.length };
}

export function twoWayEligibilityReason(player: HotSeatPlayer): string | null {
  if (rosterSlotOf(player) === 'two-way') return null;
  if (player.isRookie || player.age <= 27) return null;
  return `${player.displayName} is ${String(player.age)}; two-way slots are for rookies and players aged 27 or younger.`;
}

export function isTwoWayEligible(player: HotSeatPlayer): boolean {
  return twoWayEligibilityReason(player) === null;
}

export interface HotSeatBuyoutTerms {
  readonly remainingGuaranteedDollars: number;
  readonly buyoutDollars: number;
  readonly dueThisSeasonDollars: number;
}

function remainingSeasonFraction(state: HotSeatState): number {
  if (state.phase === 'regular-season') {
    const fraction = (82 - state.season.completedRegularSlots) / 82;
    return Math.max(0.05, Math.min(1, fraction));
  }
  if (state.phase === 'playoffs') return 0.25;
  return 1;
}

export function buyoutTermsFor(
  player: HotSeatPlayer,
  negotiated: boolean,
  state: HotSeatState,
): HotSeatBuyoutTerms {
  const remainingGuaranteedDollars =
    player.contract.salaryDollars * Math.max(1, player.contract.yearsRemaining);
  const buyoutDollars = Math.round(
    remainingGuaranteedDollars * (negotiated ? 1 - HOT_SEAT_BUYOUT_DISCOUNT_RATE : 1),
  );
  return {
    remainingGuaranteedDollars,
    buyoutDollars,
    dueThisSeasonDollars: Math.round(buyoutDollars * remainingSeasonFraction(state)),
  };
}

/** Dead money due this season for one team (counts toward payroll). */
export function deadMoneyDueThisSeason(state: HotSeatState, teamId: string): number {
  return state.buyouts
    .filter((buyout) => buyout.teamId === teamId && buyout.seasonKey === state.seasonKey)
    .reduce((sum, buyout) => sum + buyout.dueThisSeasonDollars, 0);
}

function removeHealthEntry(state: HotSeatState, teamId: string, playerId: string): void {
  const health = state.season.health[teamId];
  if (health === undefined) return;
  health.players = Object.fromEntries(
    Object.entries(health.players).filter(([entryId]) => entryId !== playerId),
  );
}

function addHealthEntry(
  state: HotSeatState,
  teamId: string,
  playerId: HotSeatPlayer['playerId'],
): void {
  let health = state.season.health[teamId];
  if (health === undefined) {
    health = { teamId: teamId as FranchiseId, players: {}, trainingLoad: 20 };
    state.season.health[teamId] = health;
  }
  if (health.players[playerId] === undefined) {
    health.players[playerId] = {
      playerId,
      fatigue: 0,
      injuryGamesRemaining: 0,
      injuryLabel: null,
      gamesMissed: 0,
      totalMinutes: 0,
      gamesPlayed: 0,
    };
  }
}

/** Move a player out of the league roster into the unsigned pool. */
export function addPlayerToFreeAgentPool(state: HotSeatState, player: HotSeatPlayer): void {
  state.players = state.players.filter((entry) => entry.playerId !== player.playerId);
  removeHealthEntry(state, player.teamId, player.playerId);
  const poolEntry: HotSeatPlayer = { ...player, tenDayExpiresAtSlot: null };
  state.freeAgentPlayers = state.freeAgentPlayers.filter(
    (entry) => entry.playerId !== player.playerId,
  );
  state.freeAgentPlayers.push(poolEntry);
  state.freeAgentPlayers.sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  if (state.freeAgentPlayers.length > 400) {
    state.freeAgentPlayers = state.freeAgentPlayers.slice(0, 400);
  }
}

export interface HotSeatWaiveOutcome {
  readonly playerName: string;
  readonly buyout: HotSeatBuyout;
}

export function waivePlayerFromTeam(input: {
  readonly state: HotSeatState;
  readonly teamId: string;
  readonly playerId: string;
  readonly negotiated: boolean;
}): HotSeatWaiveOutcome {
  const { state, teamId, playerId, negotiated } = input;
  const player = state.players.find(
    (entry) => entry.playerId === playerId && entry.teamId === teamId,
  );
  if (player === undefined) {
    throw new Error(`hot seat roster: ${playerId} is not on the ${teamId} roster`);
  }
  const terms = buyoutTermsFor(player, negotiated, state);
  const buyout: HotSeatBuyout = {
    buyoutId: hotSeatLedgerEntryId(
      state.runSeed,
      'buyout',
      state.seasonYear,
      `${teamId}:${playerId}:${String(state.buyouts.length)}:${String(state.revision)}`,
    ),
    teamId: teamId as FranchiseId,
    playerId: player.playerId,
    displayName: player.displayName,
    seasonKey: state.seasonKey,
    slot: state.phase === 'regular-season' ? state.season.completedRegularSlots : null,
    negotiated,
    remainingGuaranteedDollars: terms.remainingGuaranteedDollars,
    buyoutDollars: terms.buyoutDollars,
    dueThisSeasonDollars: terms.dueThisSeasonDollars,
  };
  state.buyouts = [...state.buyouts, buyout].slice(-200);
  addPlayerToFreeAgentPool(state, player);
  return { playerName: player.displayName, buyout };
}

export type HotSeatSigningKind = 'standard-minimum' | 'ten-day' | 'two-way';

export interface HotSeatSigningOutcome {
  readonly playerName: string;
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly expiresAtSlot: number | null;
}

export function rosterMovePhaseError(state: HotSeatState): string | null {
  if (state.phase === 'lottery-and-draft' || state.phase === 'progression-and-retirements') {
    return `Roster moves are closed during ${state.phase}; they reopen next phase.`;
  }
  return null;
}

export function signFreeAgentToTeam(input: {
  readonly state: HotSeatState;
  readonly teamId: string;
  readonly playerId: string;
  readonly contractKind: HotSeatSigningKind;
  readonly years?: number | undefined;
}): HotSeatSigningOutcome {
  const { state, teamId, playerId, contractKind } = input;
  const poolIndex = state.freeAgentPlayers.findIndex((entry) => entry.playerId === playerId);
  const player = state.freeAgentPlayers[poolIndex];
  if (poolIndex < 0 || player === undefined) {
    throw new Error(`hot seat roster: ${playerId} is not an unsigned free agent`);
  }
  const counts = rosterCountsForTeam(state, teamId);
  const previousTeamId = player.teamId;
  const nextSalaryDollars =
    contractKind === 'standard-minimum'
      ? hotSeatVeteranMinimumDollarsForState(state)
      : contractKind === 'ten-day'
        ? hotSeatTenDaySalaryDollarsForState(state)
        : hotSeatTwoWaySalaryDollarsForState(state);
  const hardCapMessage = hotSeatHardCapViolationMessage(
    state,
    teamId,
    hotSeatTeamPayrollDollars(state, teamId) + nextSalaryDollars,
  );
  if (hardCapMessage !== null) throw new Error(`hot seat roster: ${hardCapMessage}`);
  let expiresAtSlot: number | null = null;
  if (contractKind === 'standard-minimum') {
    if (counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
      throw new Error(
        `hot seat roster: standard slots are full (${String(HOT_SEAT_MAX_ROSTER_SIZE)}-${String(HOT_SEAT_MAX_ROSTER_SIZE)}); waive a player first`,
      );
    }
    const years = Math.max(1, Math.min(2, Math.round(input.years ?? 1)));
    player.contract = {
      salaryDollars: nextSalaryDollars,
      yearsRemaining: years,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      contractType: 'veteran-minimum',
      signedSeasonKey: state.seasonKey,
    };
    player.rosterSlot = 'standard';
    player.tenDayExpiresAtSlot = null;
    player.consecutiveTenDayStints = 0;
    player.tenDayTeamId = null;
  } else if (contractKind === 'ten-day') {
    if (state.phase !== 'regular-season') {
      throw new Error('hot seat roster: 10-day contracts can only be signed in the regular season');
    }
    if (counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
      throw new Error(
        `hot seat roster: standard slots are full (${String(HOT_SEAT_MAX_ROSTER_SIZE)}-${String(HOT_SEAT_MAX_ROSTER_SIZE)}); waive a player first`,
      );
    }
    const sameTeam = player.tenDayTeamId === teamId;
    const stints = sameTeam ? (player.consecutiveTenDayStints ?? 0) + 1 : 1;
    if (stints > HOT_SEAT_TEN_DAY_MAX_CONSECUTIVE_STINTS) {
      throw new Error(
        `hot seat roster: ${player.displayName} has already used both consecutive 10-day deals with this team; sign him to a standard deal instead`,
      );
    }
    expiresAtSlot = state.season.completedRegularSlots + HOT_SEAT_TEN_DAY_SLOTS;
    player.contract = {
      salaryDollars: nextSalaryDollars,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: state.seasonKey,
    };
    player.rosterSlot = 'ten-day';
    player.tenDayExpiresAtSlot = expiresAtSlot;
    player.consecutiveTenDayStints = stints;
    player.tenDayTeamId = teamId as FranchiseId;
  } else {
    if (counts.twoWay >= HOT_SEAT_TWO_WAY_MAX) {
      throw new Error(
        `hot seat roster: both two-way slots are taken (${String(HOT_SEAT_TWO_WAY_MAX)} max)`,
      );
    }
    const reason = twoWayEligibilityReason(player);
    if (reason !== null) throw new Error(`hot seat roster: ${reason}`);
    player.contract = {
      salaryDollars: nextSalaryDollars,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: state.seasonKey,
    };
    player.rosterSlot = 'two-way';
    player.tenDayExpiresAtSlot = null;
  }
  player.teamId = teamId as FranchiseId;
  if (previousTeamId !== teamId) {
    player.starPatience = hotSeatPatienceAfterTeamMove(player.starPatience);
  }
  state.freeAgentPlayers.splice(poolIndex, 1);
  state.players.push(player);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  addHealthEntry(state, teamId, player.playerId);
  return {
    playerName: player.displayName,
    salaryDollars: player.contract.salaryDollars,
    yearsRemaining: player.contract.yearsRemaining,
    expiresAtSlot,
  };
}

export interface HotSeatConversionOutcome {
  readonly playerName: string;
  readonly toSlot: 'standard' | 'two-way';
  readonly salaryDollars: number;
}

export function convertRosterSlot(input: {
  readonly state: HotSeatState;
  readonly teamId: string;
  readonly playerId: string;
  readonly toSlot: 'standard' | 'two-way';
}): HotSeatConversionOutcome {
  const { state, teamId, playerId, toSlot } = input;
  const player = state.players.find(
    (entry) => entry.playerId === playerId && entry.teamId === teamId,
  );
  if (player === undefined) {
    throw new Error(`hot seat roster: ${playerId} is not on the ${teamId} roster`);
  }
  const current = rosterSlotOf(player);
  if (current === toSlot) {
    throw new Error(`hot seat roster: ${player.displayName} already holds a ${toSlot} slot`);
  }
  const counts = rosterCountsForTeam(state, teamId);
  if (toSlot === 'two-way') {
    if (counts.twoWay >= HOT_SEAT_TWO_WAY_MAX) {
      throw new Error(
        `hot seat roster: both two-way slots are taken (${String(HOT_SEAT_TWO_WAY_MAX)} max)`,
      );
    }
    const reason = twoWayEligibilityReason(player);
    if (reason !== null) throw new Error(`hot seat roster: ${reason}`);
    player.contract = {
      ...player.contract,
      salaryDollars: Math.min(
        player.contract.salaryDollars,
        hotSeatTwoWaySalaryDollarsForState(state),
      ),
      yearsRemaining: 1,
      signedSeasonKey: state.seasonKey,
    };
    delete player.contract.contractType;
    player.rosterSlot = 'two-way';
    player.tenDayExpiresAtSlot = null;
  } else {
    if (current === 'two-way' && counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
      throw new Error(
        `hot seat roster: standard slots are full (${String(HOT_SEAT_MAX_ROSTER_SIZE)}-${String(HOT_SEAT_MAX_ROSTER_SIZE)}); waive a player first`,
      );
    }
    const nextSalaryDollars = hotSeatVeteranMinimumDollarsForState(state);
    const hardCapMessage = hotSeatHardCapViolationMessage(
      state,
      teamId,
      hotSeatTeamPayrollDollars(state, teamId) - player.contract.salaryDollars + nextSalaryDollars,
    );
    if (hardCapMessage !== null) throw new Error(`hot seat roster: ${hardCapMessage}`);
    if (current === 'two-way') {
      player.contract = {
        salaryDollars: nextSalaryDollars,
        yearsRemaining: 1,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        contractType: 'veteran-minimum',
        signedSeasonKey: state.seasonKey,
      };
    } else {
      player.contract = {
        ...player.contract,
        salaryDollars: nextSalaryDollars,
        yearsRemaining: Math.max(1, player.contract.yearsRemaining),
        contractType: 'veteran-minimum',
        signedSeasonKey: state.seasonKey,
      };
    }
    player.rosterSlot = 'standard';
    player.tenDayExpiresAtSlot = null;
    player.consecutiveTenDayStints = 0;
    player.tenDayTeamId = null;
  }
  return { playerName: player.displayName, toSlot, salaryDollars: player.contract.salaryDollars };
}

export interface HotSeatExpiration {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
}

/**
 * Expire every 10-day contract whose slot has passed at the current
 * `completedRegularSlots` mark. Expired players return to the unsigned
 * pool with their consecutive-stint count intact for a possible re-sign.
 */
export function processRosterExpirations(state: HotSeatState): HotSeatExpiration[] {
  const completed = state.season.completedRegularSlots;
  const expired = state.players.filter(
    (player) =>
      rosterSlotOf(player) === 'ten-day' &&
      player.tenDayExpiresAtSlot !== null &&
      player.tenDayExpiresAtSlot !== undefined &&
      completed >= player.tenDayExpiresAtSlot,
  );
  const expirations: HotSeatExpiration[] = [];
  for (const player of [...expired].sort((a, b) => compareIds(a.playerId, b.playerId))) {
    expirations.push({
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
    });
    addPlayerToFreeAgentPool(state, player);
  }
  return expirations;
}

/**
 * AI roster maintenance: a short-handed AI team signs the best unsigned
 * player to a one-year veteran-minimum standard deal until it reaches the
 * 12-player standard minimum. Deterministic pool order (overall, then id);
 * no RNG draws, so seeded sim results for compliant rosters are unchanged.
 */
export function maintainAiRosters(state: HotSeatState): { playerName: string; teamId: string }[] {
  const signings: { playerName: string; teamId: string }[] = [];
  if (state.phase !== 'regular-season') return signings;
  const aiTeams = [...state.teams]
    .filter((team) => team.teamId !== state.userTeamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  for (const team of aiTeams) {
    while (rosterCountsForTeam(state, team.teamId).standardSlotsUsed < HOT_SEAT_MIN_ROSTER_SIZE) {
      const candidate = state.freeAgentPlayers[0];
      if (candidate === undefined) break;
      try {
        const outcome = signFreeAgentToTeam({
          state,
          teamId: team.teamId,
          playerId: candidate.playerId,
          contractKind: 'standard-minimum',
          years: 1,
        });
        signings.push({ playerName: outcome.playerName, teamId: team.teamId });
      } catch {
        break;
      }
    }
  }
  return signings;
}

/** Regular-season appearances per player for one team, from health logs. */
export function twoWayGamesPlayedForTeam(state: HotSeatState, teamId: string): Map<string, number> {
  const games = new Map<string, number>();
  const health = state.season.health[teamId];
  if (health === undefined) return games;
  for (const [playerId, entry] of Object.entries(health.players)) {
    games.set(playerId, entry.gamesPlayed);
  }
  return games;
}

export function rotationOptionsForState(
  state: HotSeatState,
  teamId: string,
): { twoWayGamesPlayed: Map<string, number>; phase: HotSeatState['phase'] } {
  return {
    twoWayGamesPlayed: twoWayGamesPlayedForTeam(state, teamId),
    phase: state.phase,
  };
}

export function hotSeatRosterBounds(): { min: number; max: number; twoWayMax: number } {
  return {
    min: HOT_SEAT_MIN_ROSTER_SIZE,
    max: HOT_SEAT_MAX_ROSTER_SIZE,
    twoWayMax: HOT_SEAT_TWO_WAY_MAX,
  };
}
