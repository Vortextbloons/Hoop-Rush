import type {
  FranchiseId,
  UniverseOffseasonFreeAgent,
  UniverseNegotiation,
  UniverseOffseasonState,
  UniversePlayer,
  UniverseRoleExpectation,
  UniverseRolePromise,
  UniverseState,
  OffseasonContractOption,
  OffseasonContractType,
  TradePlayer,
} from '@hoop-rush/data-contracts';
import {
  ROLE_PROMISE_TEMPLATES,
  buildOffseasonCapSheet,
  expectedMarketSalaryDollars,
  isOneTimeOffseasonTool,
  motivationForPlayer,
} from '../offseason/index.ts';
import type { RoleRosterPlayer } from '../offseason/index.ts';
import { birdRightsCapHoldDollarsFor, waveForOverall } from '../offseason/market.ts';
import { computeUniverseStandings } from './projections.ts';
import { universeOffseasonSeed } from './seeds.ts';
import { deadMoneyDueThisSeason, rosterSlotOf } from './roster.ts';
import {
  activeHardCapLockForTeam,
  applyActiveFrozenPickToCapSheet,
  applyHardCapLockToCapSheet,
  contractSalaryForCapSeason,
  universeTargetCapSeasonKey,
} from './hard-cap.ts';
import { clamp, compareIds } from './util.ts';

export function _standardSlotCountFor(state: UniverseState, teamId: string): number {
  return state.players.filter((player) => player.teamId === teamId && rosterSlotOf(player) !== 'two-way').length;
}

export const _RFA_MIN_MATCH_PATIENCE = 35;
/** Free agents processed per market day inside a wave (day-by-day FA). */
export const UNIVERSE_FREE_AGENCY_DAY_LIMIT = 4;

export interface UniverseFreeAgentOfferInput {
  readonly contractType: OffseasonContractType;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOption;
  readonly role?: UniverseRoleExpectation;
  readonly minutes?: number;
  readonly raisePercent?: number;
  readonly noTradeClause?: boolean;
}

export function _promiseFromInput(
  teamId: string,
  input: { readonly role?: UniverseRoleExpectation; readonly minutes?: number },
): UniverseRolePromise | undefined {
  if (input.role === undefined) return undefined;
  const minutes = input.minutes === undefined ? undefined : Math.max(0, Math.min(48, Math.round(input.minutes)));
  return { teamId: teamId as UniverseRolePromise['teamId'], role: input.role, ...(minutes === undefined ? {} : { minutes }) };
}

export function _freeAgencyDayOf(session: UniverseOffseasonState): number {
  return session.freeAgencyDay ?? 0;
}

export function _negotiationOf(session: UniverseOffseasonState, playerId: string): UniverseNegotiation | null {
  return session.negotiations?.find((entry) => entry.playerId === playerId) ?? null;
}

export function _upsertNegotiation(session: UniverseOffseasonState, next: UniverseNegotiation): UniverseNegotiation {
  const list = [...(session.negotiations ?? [])];
  const index = list.findIndex((entry) => entry.playerId === next.playerId);
  if (index >= 0) list[index] = next;
  else list.push(next);
  list.sort((left, right) => compareIds(left.playerId, right.playerId));
  session.negotiations = list;
  return next;
}

/** Seasons a role/minutes commitment stays live, counting the season it was made. */
export const UNIVERSE_ROLE_PROMISE_SEASONS = 3;

export function _persistRolePromise(state: UniverseState, playerId: string, promise: UniverseRolePromise): void {
  // The window counts PLAYABLE seasons: a promise made signing in the
  // offseason (after the 2026 season) covers 2027 onward, not the
  // completed 2026 season — otherwise a three-season promise silently
  // covers only two seasons of games. Capped by the guaranteed deal
  // length when the player's contract is already on file.
  const effectiveSeasonYear = promise.madeSeasonYear ?? (state.phase === 'options-extensions-fa' ? state.seasonYear + 1 : state.seasonYear);
  const windowEnd = effectiveSeasonYear + UNIVERSE_ROLE_PROMISE_SEASONS - 1;
  const contract = state.players.find((entry) => entry.playerId === playerId)?.contract;
  const contractEnd = contract !== undefined && contract.yearsRemaining > 0 ? effectiveSeasonYear + contract.yearsRemaining - 1 : undefined;
  const stamped: UniverseRolePromise = {
    ...promise,
    madeSeasonYear: effectiveSeasonYear,
    expiresSeasonYear: promise.expiresSeasonYear ?? (contractEnd === undefined ? windowEnd : Math.min(windowEnd, contractEnd)),
  };
  state.rolePromises = { ...(state.rolePromises ?? {}), [playerId]: stamped };
  if (promise.teamId === state.userTeamId) {
    const minutes = promise.minutes ?? ROLE_PROMISE_TEMPLATES[promise.role].projectedMinutes;
    state.coaching = { ...state.coaching, minuteTargets: { ...(state.coaching.minuteTargets ?? {}), [playerId]: minutes } };
  }
}

export function _toTradePlayer(player: UniversePlayer): TradePlayer {
  const age = clamp(Math.round(player.age), 18, 45);
  const impact = player.developmentHistory?.at(-1)?.stats?.impact ?? undefined;
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: player.teamId,
    age,
    overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
    positions: [...player.positions.playable],
    yearsOfService: Math.max(0, Math.min(30, age - 19)),
    potentialOverall: clamp(Math.round(player.potentialOverall), 40, 100),
    peakOverall: clamp(Math.round(player.peakOverall), 40, 100),
    durabilityRating: clamp(Math.round(player.durability.rating), 0, 100),
    ...(impact === undefined || impact === null ? {} : { impactIndex: clamp(impact, -25, 25) }),
    ...(player.demandStage === undefined ? {} : { demandStage: player.demandStage }),
    contract: {
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      rookieScale: player.contract.rookieScale,
      option: player.contract.optionType !== 'none',
      optionType: player.contract.optionType,
      birdRights: player.contract.birdRights,
      ...(player.contract.noTradeClause === true ? { noTradeClause: true } : {}),
    },
  };
}

export function _teamOf(state: UniverseState, teamId: string) {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`hot seat offseason: unknown team ${teamId}`);
  return team;
}

export function _playerOf(state: UniverseState, playerId: string): UniversePlayer {
  const player = state.players.find((entry) => entry.playerId === playerId);
  if (player === undefined) throw new Error(`hot seat offseason: unknown player ${playerId}`);
  return player;
}

export function _freeAgentPlayerOf(entry: UniverseOffseasonFreeAgent): UniversePlayer {
  return { ...entry.player, teamId: entry.incumbentTeamId };
}

export function _createFreeAgentEntry(
  state: UniverseState,
  player: UniversePlayer,
  incumbentTeamId: FranchiseId,
  incumbentTeamName: string,
): UniverseOffseasonFreeAgent {
  const tradePlayer = _toTradePlayer(player);
  const seed = universeOffseasonSeed(state.runSeed, state.seasonYear);
  return {
    player: structuredClone(player),
    incumbentTeamId,
    incumbentTeamName,
    birdRights: player.contract.birdRights,
    motivation: motivationForPlayer(
      { playerId: player.playerId, age: tradePlayer.age, overall: tradePlayer.overall, birdRights: player.contract.birdRights },
      seed,
      state.seasonYear,
    ),
    wave: waveForOverall(tradePlayer.overall),
    expectedSalaryDollars: expectedMarketSalaryDollars(tradePlayer, state.seasonYear, state.header.startedSeasonYear),
    franchisePatience: player.starPatience,
  };
}

export function _usedToolsForTeam(session: UniverseOffseasonState, teamId: string): OffseasonContractType[] {
  const tools = new Set<OffseasonContractType>();
  for (const signing of session.signings) {
    if (signing.teamId !== teamId) continue;
    if (isOneTimeOffseasonTool(signing.contract.contractType)) {
      tools.add(signing.contract.contractType);
    }
  }
  return [...tools].sort(compareIds);
}

export function _payscaleForTeam(state: UniverseState, session: UniverseOffseasonState, teamId: string) {
  const roster = state.players.filter((player) => player.teamId === teamId);
  const targetSeasonKey = universeTargetCapSeasonKey(state);
  const deadMoneyDollars = deadMoneyDueThisSeason(state, teamId);
  const payrollDollars =
    roster.reduce((sum, player) => sum + contractSalaryForCapSeason(player, targetSeasonKey, state.seasonKey), 0) + deadMoneyDollars;
  const signedPlayerIds = new Set(session.signings.map((signing) => signing.playerId));
  const unsignedBirdFas = session.freeAgents.filter(
    (fa) => fa.incumbentTeamId === teamId && fa.birdRights && !signedPlayerIds.has(fa.player.playerId),
  );
  const birdRightsFreeAgentIds = unsignedBirdFas.map((fa) => fa.player.playerId);
  let capHoldDollars = 0;
  for (const fa of unsignedBirdFas) {
    capHoldDollars += birdRightsCapHoldDollarsFor(_toTradePlayer(fa.player), state.seasonYear, state.header.startedSeasonYear);
  }
  const usedTools = _usedToolsForTeam(session, teamId);
  const baseCapSheet = buildOffseasonCapSheet({
    teamId,
    payrollDollars,
    capHoldDollars,
    birdRightsFreeAgentIds,
    usedTools,
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    deadMoneyDollars,
  });
  const capSheet = applyActiveFrozenPickToCapSheet(
    applyHardCapLockToCapSheet(baseCapSheet, activeHardCapLockForTeam(state, teamId)),
    state,
    teamId,
  );
  return { roster, payrollDollars, capSheet, usedTools };
}

const standingsRecordCache = new WeakMap<
  UniverseState,
  { readonly gamesLength: number; readonly records: Map<string, { wins: number; losses: number; gamesPlayed: number }> }
>();

function cachedStandingsRecords(state: UniverseState): Map<string, { wins: number; losses: number; gamesPlayed: number }> {
  const cached = standingsRecordCache.get(state);
  if (cached !== undefined && cached.gamesLength === state.season.games.length) {
    return cached.records;
  }
  const standings = computeUniverseStandings(state);
  const records = new Map<string, { wins: number; losses: number; gamesPlayed: number }>();
  for (const row of [...standings.east, ...standings.west]) {
    records.set(row.teamId, { wins: row.wins, losses: row.losses, gamesPlayed: row.gamesPlayed });
  }
  standingsRecordCache.set(state, { gamesLength: state.season.games.length, records });
  return records;
}

export function _standingsRecord(state: UniverseState, teamId: string): { wins: number; losses: number } {
  const row = cachedStandingsRecords(state).get(teamId);
  if (row !== undefined && row.gamesPlayed > 0) {
    return { wins: row.wins, losses: row.losses };
  }
  const archived = state.history[state.history.length - 1]?.standings.find((entry) => entry.teamId === teamId);
  if (archived !== undefined) return { wins: archived.wins, losses: archived.losses };
  return { wins: 41, losses: 41 };
}

export function _rosterRolePlayers(roster: readonly UniversePlayer[]): RoleRosterPlayer[] {
  return roster.map((player) => ({ overall: Math.round(player.summaryRatings.overallRating), positions: [...player.positions.playable] }));
}
