import {
  UNIVERSE_BUYOUT_DISCOUNT_RATE,
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS,
  UNIVERSE_TEN_DAY_SLOTS,
  UNIVERSE_TWO_WAY_MAX,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  type FranchiseId,
  type UniverseBuyout,
  type UniversePlayer,
  type UniverseRosterSlot,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { contractSalaryScheduleDollars, offseasonCapRulesFor } from '../offseason/index.ts';
import {
  deadMoneyDueForSeason,
  universeHardCapViolationMessage,
  universeTargetCapSeasonKey,
  universeTeamPayrollDollars,
} from './hard-cap.ts';
import { universePatienceAfterTeamMove } from './patience.ts';
import { universeLedgerEntryId } from './seeds.ts';
import { compareIds, seasonKeyForYear } from './util.ts';
import { isRebuildRushProtectedPlayer, rebuildRushProtectedPlayerRejection } from './variants/rebuild-rush/protection.ts';
import { rebuildRushSigningRestrictionRejection, rebuildRushWaiverRestrictionRejection } from './variants/rebuild-rush/restrictions.ts';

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
export const UNIVERSE_TWO_WAY_SALARY_DOLLARS = Math.round(OFFSEASON_VETERAN_MINIMUM_DOLLARS / 2);
/** Dynamic veteran minimum for a season, grown from the run's opening season. */
export function universeVeteranMinimumDollarsForSeason(seasonYear: number, baseSeasonYear: number): number {
  return offseasonCapRulesFor(seasonYear, baseSeasonYear).veteranMinimumDollars;
}

export function universeTwoWaySalaryDollarsForSeason(seasonYear: number, baseSeasonYear: number): number {
  return Math.round(universeVeteranMinimumDollarsForSeason(seasonYear, baseSeasonYear) / 2);
}

export function universeTenDaySalaryDollarsForSeason(seasonYear: number, baseSeasonYear: number): number {
  return Math.round((universeVeteranMinimumDollarsForSeason(seasonYear, baseSeasonYear) * UNIVERSE_TEN_DAY_SLOTS) / 180);
}

/** Dynamic veteran minimum for the state's season, grown from its opening season. */
export function universeVeteranMinimumDollarsForState(state: UniverseState): number {
  return universeVeteranMinimumDollarsForSeason(state.seasonYear, state.header.startedSeasonYear);
}

export function universeTwoWaySalaryDollarsForState(state: UniverseState): number {
  return universeTwoWaySalaryDollarsForSeason(state.seasonYear, state.header.startedSeasonYear);
}

export function universeTenDaySalaryDollarsForState(state: UniverseState): number {
  return universeTenDaySalaryDollarsForSeason(state.seasonYear, state.header.startedSeasonYear);
}

interface UniverseRosterCounts {
  readonly standard: number;
  readonly tenDay: number;
  /** Standard slots in use: standard contracts plus active 10-day deals. */
  readonly standardSlotsUsed: number;
  readonly twoWay: number;
  readonly total: number;
}

export function rosterSlotOf(player: UniversePlayer): UniverseRosterSlot {
  return player.rosterSlot ?? 'standard';
}

export function rosterCountsForTeam(state: UniverseState, teamId: string): UniverseRosterCounts {
  let standard = 0;
  let tenDay = 0;
  let twoWay = 0;
  for (let index = 0; index < state.players.length; index += 1) {
    const player = state.players[index]!;
    if (player.teamId !== teamId) continue;
    const slot = rosterSlotOf(player);
    if (slot === 'standard') standard += 1;
    else if (slot === 'ten-day') tenDay += 1;
    else twoWay += 1;
  }
  return { standard, tenDay, standardSlotsUsed: standard + tenDay, twoWay, total: standard + tenDay + twoWay };
}

export const UNIVERSE_FREE_AGENT_HEALTH_KEY = 'free-agent-pool' as FranchiseId;

export function twoWayEligibilityReason(player: UniversePlayer): string | null {
  if (rosterSlotOf(player) === 'two-way') return null;
  if (player.isRookie || player.age <= 27) return null;
  return `${player.displayName} is ${String(player.age)}; two-way slots are for rookies and players aged 27 or younger.`;
}

export function twoWayConversionReason(player: UniversePlayer): string | null {
  const slot = rosterSlotOf(player);
  if (slot === 'standard') {
    return `Guaranteed standard contracts cannot be converted down to a two-way deal; waive ${player.displayName} or wait for expiration.`;
  }
  return twoWayEligibilityReason(player);
}

export interface UniverseBuyoutFutureYear {
  readonly seasonKey: UniverseState['seasonKey'];
  readonly dueDollars: number;
}

export interface UniverseBuyoutTerms {
  readonly remainingGuaranteedDollars: number;
  readonly buyoutDollars: number;
  readonly dueThisSeasonDollars: number;
  readonly firstSeasonKey: UniverseState['seasonKey'];
  readonly futureYears: readonly UniverseBuyoutFutureYear[];
}

function remainingSeasonFraction(state: UniverseState): number {
  if (state.phase === 'regular-season') {
    const fraction = (82 - state.season.completedRegularSlots) / 82;
    return Math.max(0.05, Math.min(1, fraction));
  }
  if (state.phase === 'playoffs') return 0.25;
  return 1;
}

export function buyoutTermsFor(player: UniversePlayer, negotiated: boolean, state: UniverseState): UniverseBuyoutTerms {
  const years = Math.max(1, player.contract.yearsRemaining);
  const schedule = contractSalaryScheduleDollars(player.contract).slice(0, years);
  while (schedule.length < years) {
    schedule.push(schedule[schedule.length - 1] ?? player.contract.salaryDollars);
  }
  const upcomingSeasonKey = seasonKeyForYear(state.seasonYear + 1);
  const startsNextSeason = state.phase === 'options-extensions-fa' && player.contract.signedSeasonKey === upcomingSeasonKey;
  const startingSeasonYear = startsNextSeason ? state.seasonYear + 1 : state.seasonYear;
  const firstSeasonKey = seasonKeyForYear(startingSeasonYear);
  const remainingGuaranteedDollars = schedule.reduce((sum, salary) => sum + salary, 0);
  const discountFactor = negotiated ? 1 - UNIVERSE_BUYOUT_DISCOUNT_RATE : 1;
  const currentYearSalary = schedule[0] ?? player.contract.salaryDollars;
  const firstYearFraction = startsNextSeason ? 1 : remainingSeasonFraction(state);
  const dueThisSeasonDollars = Math.round(currentYearSalary * discountFactor * firstYearFraction);
  const futureYears: UniverseBuyoutFutureYear[] = [];
  for (let offset = 1; offset < schedule.length; offset += 1) {
    const dueDollars = Math.round((schedule[offset] ?? player.contract.salaryDollars) * discountFactor);
    if (dueDollars <= 0) continue;
    futureYears.push({ seasonKey: seasonKeyForYear(startingSeasonYear + offset), dueDollars });
  }
  const buyoutDollars = Math.round(remainingGuaranteedDollars * discountFactor);
  return { remainingGuaranteedDollars, buyoutDollars, dueThisSeasonDollars, firstSeasonKey, futureYears };
}

export function isCareerEndingInPool(state: UniverseState, playerId: string): boolean {
  return state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY]?.players[playerId]?.careerEnding === true;
}

/** Dead money due for the active cap season (upcoming year during offseason free agency). */
export function deadMoneyDueThisSeason(state: UniverseState, teamId: string): number {
  return deadMoneyDueForSeason(state, teamId, universeTargetCapSeasonKey(state));
}

/** Move a player's medical record into the persistent free-agent pool bucket. */
export function preservePlayerHealthForPool(state: UniverseState, fromTeamId: string, playerId: UniversePlayer['playerId']): void {
  const fromHealth = state.season.health[fromTeamId];
  const entry = fromHealth?.players[playerId];
  if (fromHealth !== undefined && entry !== undefined) {
    let poolHealth = state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY];
    if (poolHealth === undefined) {
      poolHealth = { teamId: UNIVERSE_FREE_AGENT_HEALTH_KEY, players: {}, trainingLoad: 0 };
      state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY] = poolHealth;
    }
    poolHealth.players[playerId] = { ...entry, playerId };
    fromHealth.players = Object.fromEntries(Object.entries(fromHealth.players).filter(([entryId]) => entryId !== playerId));
  }
}

/** Restore a player's preserved medical record onto their new team, creating a fresh record only if none exists. */
export function restorePlayerHealthToTeam(
  state: UniverseState,
  teamId: string,
  playerId: UniversePlayer['playerId'],
  previousTeamId?: string,
): void {
  let health = state.season.health[teamId];
  if (health === undefined) {
    health = { teamId: teamId as FranchiseId, players: {}, trainingLoad: 20 };
    state.season.health[teamId] = health;
  }
  const poolHealth = state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY];
  const fromPool = poolHealth?.players[playerId];
  if (fromPool !== undefined && poolHealth !== undefined) {
    health.players[playerId] = { ...fromPool, playerId };
    poolHealth.players = Object.fromEntries(Object.entries(poolHealth.players).filter(([entryId]) => entryId !== playerId));
    return;
  }
  if (previousTeamId !== undefined && previousTeamId !== teamId) {
    const prevHealth = state.season.health[previousTeamId];
    const fromPrev = prevHealth?.players[playerId];
    if (fromPrev !== undefined && prevHealth !== undefined) {
      health.players[playerId] = { ...fromPrev, playerId };
      prevHealth.players = Object.fromEntries(Object.entries(prevHealth.players).filter(([entryId]) => entryId !== playerId));
      return;
    }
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

/** Trim buyout history to 200 entries without ever losing active or future-season dollar obligations. */
function pruneBuyoutLedger(buyouts: UniverseBuyout[], activeSeasonKey: UniverseState['seasonKey']): UniverseBuyout[] {
  if (buyouts.length <= 200) return buyouts;
  let activeOrFuture = buyouts.filter((entry) => entry.seasonKey >= activeSeasonKey);
  const historical = buyouts.filter((entry) => entry.seasonKey < activeSeasonKey);
  if (activeOrFuture.length > 200) {
    // Collapse active/future entries by (teamId, seasonKey) so every dollar
    // obligation stays accounted for even when individual entries exceed 200.
    const collapsed = new Map<string, UniverseBuyout>();
    for (const entry of activeOrFuture) {
      const key = `${entry.teamId}:${entry.seasonKey}`;
      const existing = collapsed.get(key);
      if (existing === undefined) {
        collapsed.set(key, { ...entry });
      } else {
        collapsed.set(key, {
          ...existing,
          displayName: 'Multiple buyouts',
          negotiated: existing.negotiated && entry.negotiated,
          remainingGuaranteedDollars: existing.remainingGuaranteedDollars + entry.remainingGuaranteedDollars,
          buyoutDollars: existing.buyoutDollars + entry.buyoutDollars,
          dueThisSeasonDollars: existing.dueThisSeasonDollars + entry.dueThisSeasonDollars,
        });
      }
    }
    activeOrFuture = [...collapsed.values()];
  }
  const remainingSlots = Math.max(0, 200 - activeOrFuture.length);
  const keptHistorical = remainingSlots > 0 ? historical.slice(-remainingSlots) : [];
  return [...keptHistorical, ...activeOrFuture].slice(0, 200);
}

/** Move a player out of the league roster into the unsigned pool while preserving medical state. */
export function addPlayerToFreeAgentPool(state: UniverseState, player: UniversePlayer): void {
  state.players = state.players.filter((entry) => entry.playerId !== player.playerId);
  preservePlayerHealthForPool(state, player.teamId, player.playerId);
  const poolEntry: UniversePlayer = { ...player, tenDayExpiresAtSlot: null };
  state.freeAgentPlayers = state.freeAgentPlayers.filter((entry) => entry.playerId !== player.playerId);
  state.freeAgentPlayers.push(poolEntry);
  state.freeAgentPlayers.sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  );
  if (state.freeAgentPlayers.length > 400) {
    state.freeAgentPlayers = state.freeAgentPlayers.slice(0, 400);
  }
}

export interface UniverseWaiveOutcome {
  readonly playerName: string;
  readonly buyout: UniverseBuyout;
}

export function waivePlayerFromTeam(input: {
  readonly state: UniverseState;
  readonly teamId: string;
  readonly playerId: string;
  readonly negotiated: boolean;
}): UniverseWaiveOutcome {
  const { state, teamId, playerId, negotiated } = input;
  const player = state.players.find((entry) => entry.playerId === playerId && entry.teamId === teamId);
  if (player === undefined) {
    throw new Error(`hot seat roster: ${playerId} is not on the ${teamId} roster`);
  }
  if (teamId === state.userTeamId) {
    const protectionMessage = rebuildRushProtectedPlayerRejection(state, playerId, 'waive');
    if (protectionMessage !== null) throw new Error(`hot seat roster: ${protectionMessage}`);
    const waiverRejection = rebuildRushWaiverRestrictionRejection(state, playerId);
    if (waiverRejection !== null) throw new Error(`hot seat roster: ${waiverRejection.message}`);
  }
  const terms = buyoutTermsFor(player, negotiated, state);
  const baseKey = `${teamId}:${playerId}:${String(state.buyouts.length)}:${String(state.revision)}`;
  const buyout: UniverseBuyout = {
    buyoutId: universeLedgerEntryId(state.runSeed, 'buyout', state.seasonYear, baseKey),
    teamId: teamId as FranchiseId,
    playerId: player.playerId,
    displayName: player.displayName,
    seasonKey: terms.firstSeasonKey,
    slot: terms.firstSeasonKey === state.seasonKey && state.phase === 'regular-season' ? state.season.completedRegularSlots : null,
    negotiated,
    remainingGuaranteedDollars: terms.remainingGuaranteedDollars,
    buyoutDollars: terms.buyoutDollars,
    dueThisSeasonDollars: terms.dueThisSeasonDollars,
  };
  const futureEntries: UniverseBuyout[] = terms.futureYears.map((future) => ({
    buyoutId: universeLedgerEntryId(state.runSeed, 'buyout', state.seasonYear, `${baseKey}:${future.seasonKey}`),
    teamId: teamId as FranchiseId,
    playerId: player.playerId,
    displayName: player.displayName,
    seasonKey: future.seasonKey,
    slot: null,
    negotiated,
    remainingGuaranteedDollars: terms.remainingGuaranteedDollars,
    buyoutDollars: terms.buyoutDollars,
    dueThisSeasonDollars: future.dueDollars,
  }));
  state.buyouts = pruneBuyoutLedger([...state.buyouts, buyout, ...futureEntries], state.seasonKey);
  addPlayerToFreeAgentPool(state, player);
  return { playerName: player.displayName, buyout };
}

type UniverseSigningKind = 'standard-minimum' | 'ten-day' | 'two-way';

export interface UniverseSigningOutcome {
  readonly playerName: string;
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly expiresAtSlot: number | null;
}

export function rosterMovePhaseError(state: UniverseState): string | null {
  if (state.phase === 'lottery-and-draft' || state.phase === 'progression-and-retirements') {
    return `Roster moves are closed during ${state.phase}; they reopen next phase.`;
  }
  return null;
}

export function unsignedPlayerMarketRejectionReason(
  state: UniverseState,
  teamId: string,
  player: UniversePlayer,
  contractKind: UniverseSigningKind,
): string | null {
  const overall = player.summaryRatings.overallRating;
  // Replacement-level players accept minimum, ten-day, and two-way deals quickly.
  if (overall < 74) return null;
  // High-caliber players do not accept ten-day or two-way deals as a minimum workaround.
  if (contractKind === 'ten-day' || contractKind === 'two-way') {
    if (overall >= 78) {
      return `${player.displayName} (${String(Math.round(overall))} OVR) is unwilling to accept a ${contractKind} deal.`;
    }
    if (state.phase === 'regular-season' && state.season.completedRegularSlots < 55) {
      return `${player.displayName} (${String(Math.round(overall))} OVR) is seeking a standard contract, not a ${contractKind} deal.`;
    }
  }
  // Late-season desperation softens standard minimum demands.
  if (state.phase === 'regular-season' && state.season.completedRegularSlots >= 55) return null;
  const games = state.season.games.filter((game) => game.phase === 'regular' && (game.homeTeamId === teamId || game.awayTeamId === teamId));
  const expectedWinPct = state.livingAi?.preseasonExpectations?.find((entry) => entry.teamId === teamId)?.expectedWinPct ?? null;
  const winPct =
    games.length >= 10
      ? games.filter((game) => (game.homeTeamId === teamId ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints))
          .length / games.length
      : expectedWinPct;
  if (winPct === null) return null;
  if (overall >= 80 && winPct < 0.45) {
    return `${player.displayName} (${String(Math.round(overall))} OVR) is holding out for a contender or above-minimum deal.`;
  }
  if (overall >= 74 && winPct < 0.35 && player.age >= 26) {
    return `${player.displayName} prefers a stronger winning situation before taking a minimum contract.`;
  }
  return null;
}

export function signFreeAgentToTeam(input: {
  readonly state: UniverseState;
  readonly teamId: string;
  readonly playerId: string;
  readonly contractKind: UniverseSigningKind;
  readonly years?: number | undefined;
  readonly bypassMarketPreference?: boolean | undefined;
}): UniverseSigningOutcome {
  const { state, teamId, playerId, contractKind } = input;
  const poolIndex = state.freeAgentPlayers.findIndex((entry) => entry.playerId === playerId);
  const player = state.freeAgentPlayers[poolIndex];
  if (poolIndex < 0 || player === undefined) {
    throw new Error(`hot seat roster: ${playerId} is not an unsigned free agent`);
  }
  if (state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY]?.players[player.playerId]?.careerEnding === true) {
    throw new Error(`hot seat roster: ${player.displayName} suffered a career-ending injury and cannot be signed`);
  }
  if (input.bypassMarketPreference !== true) {
    const marketRejection = unsignedPlayerMarketRejectionReason(state, teamId, player, contractKind);
    if (marketRejection !== null) {
      throw new Error(`hot seat roster: ${marketRejection}`);
    }
  }
  const counts = rosterCountsForTeam(state, teamId);
  const previousTeamId = player.teamId;
  const nextSalaryDollars =
    contractKind === 'standard-minimum'
      ? universeVeteranMinimumDollarsForState(state)
      : contractKind === 'ten-day'
        ? universeTenDaySalaryDollarsForState(state)
        : universeTwoWaySalaryDollarsForState(state);
  if (teamId === state.userTeamId) {
    const userHealth = state.season.health[teamId]?.players ?? {};
    const healthyCount = state.players.filter(
      (entry) =>
        entry.teamId === teamId &&
        (userHealth[entry.playerId]?.injuryGamesRemaining ?? 0) <= 0 &&
        userHealth[entry.playerId]?.careerEnding !== true,
    ).length;
    const emergencyReplacement = counts.standardSlotsUsed < UNIVERSE_MIN_ROSTER_SIZE || healthyCount < 8;
    if (!emergencyReplacement) {
      const signingRejection = rebuildRushSigningRestrictionRejection(state, player, {
        isExternal: true,
        salaryDollars: nextSalaryDollars,
      });
      if (signingRejection !== null) throw new Error(`hot seat roster: ${signingRejection.message}`);
    }
  }
  const hardCapMessage = universeHardCapViolationMessage(state, teamId, universeTeamPayrollDollars(state, teamId) + nextSalaryDollars);
  if (hardCapMessage !== null) throw new Error(`hot seat roster: ${hardCapMessage}`);
  let expiresAtSlot: number | null = null;
  if (contractKind === 'standard-minimum') {
    if (counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
      throw new Error(
        `hot seat roster: standard slots are full (${String(UNIVERSE_MAX_ROSTER_SIZE)}-${String(UNIVERSE_MAX_ROSTER_SIZE)}); waive a player first`,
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
    if (counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
      throw new Error(
        `hot seat roster: standard slots are full (${String(UNIVERSE_MAX_ROSTER_SIZE)}-${String(UNIVERSE_MAX_ROSTER_SIZE)}); waive a player first`,
      );
    }
    const sameTeam = player.tenDayTeamId === teamId;
    const stints = sameTeam ? (player.consecutiveTenDayStints ?? 0) + 1 : 1;
    if (stints > UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS) {
      throw new Error(
        `hot seat roster: ${player.displayName} has already used both consecutive 10-day deals with this team; sign him to a standard deal instead`,
      );
    }
    expiresAtSlot = state.season.completedRegularSlots + UNIVERSE_TEN_DAY_SLOTS;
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
    if (counts.twoWay >= UNIVERSE_TWO_WAY_MAX) {
      throw new Error(`hot seat roster: both two-way slots are taken (${String(UNIVERSE_TWO_WAY_MAX)} max)`);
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
    player.starPatience = universePatienceAfterTeamMove(player.starPatience);
  }
  state.freeAgentPlayers.splice(poolIndex, 1);
  state.players.push(player);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  restorePlayerHealthToTeam(state, teamId, player.playerId, previousTeamId);
  return {
    playerName: player.displayName,
    salaryDollars: player.contract.salaryDollars,
    yearsRemaining: player.contract.yearsRemaining,
    expiresAtSlot,
  };
}

export interface UniverseConversionOutcome {
  readonly playerName: string;
  readonly toSlot: 'standard' | 'two-way';
  readonly salaryDollars: number;
}

export function convertRosterSlot(input: {
  readonly state: UniverseState;
  readonly teamId: string;
  readonly playerId: string;
  readonly toSlot: 'standard' | 'two-way';
}): UniverseConversionOutcome {
  const { state, teamId, playerId, toSlot } = input;
  const player = state.players.find((entry) => entry.playerId === playerId && entry.teamId === teamId);
  if (player === undefined) {
    throw new Error(`hot seat roster: ${playerId} is not on the ${teamId} roster`);
  }
  const current = rosterSlotOf(player);
  if (current === toSlot) {
    throw new Error(`hot seat roster: ${player.displayName} already holds a ${toSlot} slot`);
  }
  const counts = rosterCountsForTeam(state, teamId);
  if (toSlot === 'two-way') {
    if (counts.twoWay >= UNIVERSE_TWO_WAY_MAX) {
      throw new Error(`hot seat roster: both two-way slots are taken (${String(UNIVERSE_TWO_WAY_MAX)} max)`);
    }
    const reason = twoWayConversionReason(player);
    if (reason !== null) throw new Error(`hot seat roster: ${reason}`);
    player.contract = {
      ...player.contract,
      salaryDollars: Math.min(player.contract.salaryDollars, universeTwoWaySalaryDollarsForState(state)),
      yearsRemaining: 1,
      signedSeasonKey: state.seasonKey,
    };
    delete player.contract.contractType;
    player.rosterSlot = 'two-way';
    player.tenDayExpiresAtSlot = null;
  } else {
    if (current === 'two-way' && counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
      throw new Error(
        `hot seat roster: standard slots are full (${String(UNIVERSE_MAX_ROSTER_SIZE)}-${String(UNIVERSE_MAX_ROSTER_SIZE)}); waive a player first`,
      );
    }
    const nextSalaryDollars = universeVeteranMinimumDollarsForState(state);
    const hardCapMessage = universeHardCapViolationMessage(
      state,
      teamId,
      universeTeamPayrollDollars(state, teamId) - player.contract.salaryDollars + nextSalaryDollars,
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

export interface UniverseExpiration {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
}

/**
 * Expire every 10-day contract whose slot has passed at the current
 * `completedRegularSlots` mark. Expired players return to the unsigned
 * pool with their consecutive-stint count intact for a possible re-sign.
 */
export function processRosterExpirations(state: UniverseState): UniverseExpiration[] {
  const completed = state.season.completedRegularSlots;
  const expired = state.players.filter(
    (player) =>
      rosterSlotOf(player) === 'ten-day' &&
      player.tenDayExpiresAtSlot !== null &&
      player.tenDayExpiresAtSlot !== undefined &&
      completed >= player.tenDayExpiresAtSlot &&
      // A mandatory retained player cannot be shed by a lapse-of-time expiry
      // either; his guarantee carries him to the next season roll.
      !isRebuildRushProtectedPlayer(state, player.playerId),
  );
  const expirations: UniverseExpiration[] = [];
  for (const player of [...expired].sort((a, b) => compareIds(a.playerId, b.playerId))) {
    expirations.push({ playerId: player.playerId, displayName: player.displayName, teamId: player.teamId });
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
export function maintainAiRosters(state: UniverseState): { playerName: string; teamId: string }[] {
  const signings: { playerName: string; teamId: string }[] = [];
  if (state.phase !== 'regular-season') return signings;
  const aiTeams = [...state.teams]
    .filter((team) => team.teamId !== state.userTeamId)
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  for (const team of aiTeams) {
    while (rosterCountsForTeam(state, team.teamId).standardSlotsUsed < UNIVERSE_MIN_ROSTER_SIZE) {
      let signedAny = false;
      for (const candidate of [...state.freeAgentPlayers]) {
        if (isCareerEndingInPool(state, candidate.playerId)) continue;
        if (unsignedPlayerMarketRejectionReason(state, team.teamId, candidate, 'standard-minimum') !== null) continue;
        try {
          const outcome = signFreeAgentToTeam({
            state,
            teamId: team.teamId,
            playerId: candidate.playerId,
            contractKind: 'standard-minimum',
            years: 1,
          });
          signings.push({ playerName: outcome.playerName, teamId: team.teamId });
          signedAny = true;
          break;
        } catch {
          continue;
        }
      }
      if (!signedAny) break;
    }
  }
  return signings;
}

/** Regular-season appearances per player for one team, from health logs. */
export function twoWayGamesPlayedForTeam(state: UniverseState, teamId: string): Map<string, number> {
  const games = new Map<string, number>();
  const health = state.season.health[teamId];
  if (health === undefined) return games;
  for (const [playerId, entry] of Object.entries(health.players)) {
    games.set(playerId, entry.gamesPlayed);
  }
  return games;
}

export function rotationOptionsForState(
  state: UniverseState,
  teamId: string,
): { twoWayGamesPlayed: Map<string, number>; phase: UniverseState['phase'] } {
  return { twoWayGamesPlayed: twoWayGamesPlayedForTeam(state, teamId), phase: state.phase };
}
