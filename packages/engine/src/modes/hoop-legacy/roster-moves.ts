import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  LINEUP_STRUCTURE,
  canPlay,
  fullCourtAvailabilitySchema,
  idSchema,
  playerIdSchema,
  playerVersionIdSchema,
  seasonDigestHex,
  seasonKeySchema,
  type FullCourtAvailabilityEntry,
  type HoopLegacyCareerRole,
  type HoopLegacyPlayerTotals,
  type Id,
  type PlayerId,
  type PlayerVersionId,
  type SeasonKey,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { compareStrings } from '../../domain/math.ts';
import { hoopLegacyOverallOf, type HoopLegacyRatingKey } from './prospect.ts';

/** A V1 roster can dress a game-day group from at least five players. */
export const HOOP_LEGACY_MIN_ROSTER_PLAYERS = 5;
export const HOOP_LEGACY_MAX_ROSTER_PLAYERS = HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM;
export const HOOP_LEGACY_CONTRACT_MAX_YEARS = 10;

export interface HoopLegacyContract {
  /** Whole seasons remaining, including the next season. Zero means expired. */
  readonly yearsRemaining: number;
  /** Basic annual salary in whole dollars. V1 does not enforce a salary cap. */
  readonly annualSalary: number;
}

/** One immutable record of a player's completed season. */
export interface HoopLegacyPlayerEdition {
  readonly seasonKey: SeasonKey;
  readonly franchiseId: string;
  readonly playerId: PlayerId;
  readonly personId: Id;
  readonly playerVersionId?: PlayerVersionId;
  readonly age: number;
  readonly overall: number;
  readonly ratings: SimulationRatings;
  readonly regularSeason: HoopLegacyPlayerTotals;
  readonly playoffs?: HoopLegacyPlayerTotals;
}

/**
 * The engine-owned roster input for an offseason. `seasonStats` and `role`
 * describe the completed season. `editions` holds earlier completed seasons so
 * the caller can carry history without rewriting it.
 */
export interface HoopLegacyRosterPlayer {
  readonly player: SimulationPlayer;
  readonly personId: Id;
  readonly age: number;
  readonly contract: HoopLegacyContract;
  readonly seasonStats: HoopLegacyPlayerTotals;
  readonly playoffStats?: HoopLegacyPlayerTotals;
  readonly role: HoopLegacyCareerRole | null;
  readonly potentialOverall?: number;
  /**
   * V1.5 per-attribute development caps from a recorded Rise build. Absent for
   * legacy players, who keep the overall ceiling as their only growth limit.
   */
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
  /** Controlled-athlete development points banked for the next offseason. */
  readonly bankedDevelopmentPoints?: number;
  readonly editions?: readonly HoopLegacyPlayerEdition[];
  /**
   * Health-owned availability. The offseason carries this row unchanged; it
   * never simulates recovery or invents a new injury.
   */
  readonly availability?: FullCourtAvailabilityEntry;
}

export interface HoopLegacyRosterTeam {
  readonly franchiseId: string;
  readonly roster: readonly HoopLegacyRosterPlayer[];
}

export type HoopLegacyRosterMoveKind =
  | 'trade'
  | 'waiver'
  | 'roster-cut'
  | 'contract-expired'
  | 'retired'
  | 'rookie-signed'
  | 'free-agent-signed'
  | 're-signed';

/** Auditable roster consequence. The caller decides how to present it. */
export interface HoopLegacyRosterMove {
  readonly kind: HoopLegacyRosterMoveKind;
  readonly playerId: PlayerId;
  readonly personId: Id;
  readonly fromFranchiseId: string | null;
  readonly toFranchiseId: string | null;
  readonly contract: HoopLegacyContract | null;
  readonly reason: string | null;
}

export interface HoopLegacyTradeRequest {
  readonly firstFranchiseId: string;
  readonly secondFranchiseId: string;
  readonly firstPlayerIds: readonly PlayerId[];
  readonly secondPlayerIds: readonly PlayerId[];
}

export interface HoopLegacyTradeOutcome {
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly moves: readonly HoopLegacyRosterMove[];
}

export interface HoopLegacyWaiverRequest {
  readonly franchiseId: string;
  readonly playerId: PlayerId;
}

export interface HoopLegacyWaiverOutcome {
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly waived: HoopLegacyRosterPlayer;
  readonly move: HoopLegacyRosterMove;
}

export type HoopLegacyRosterMoveErrorCode =
  | 'unknown-franchise'
  | 'duplicate-franchise'
  | 'unknown-player'
  | 'duplicate-player'
  | 'same-franchise'
  | 'empty-trade'
  | 'roster-size'
  | 'illegal-roster';

export class HoopLegacyRosterMoveError extends Error {
  readonly code: HoopLegacyRosterMoveErrorCode;

  constructor(code: HoopLegacyRosterMoveErrorCode, message: string) {
    super(message);
    this.name = 'HoopLegacyRosterMoveError';
    this.code = code;
  }
}

export const HOOP_LEGACY_PLAYER_TOTAL_FIELDS = [
  'gamesPlayed',
  'gamesStarted',
  'seconds',
  'points',
  'rebounds',
  'offRebounds',
  'defRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const satisfies readonly (keyof HoopLegacyPlayerTotals)[];

export function emptyHoopLegacyPlayerTotals(): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 0,
    gamesStarted: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    defRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

/** Position-weighted overall, using recorded snapshots when present. */
export function hoopLegacyPlayerOverall(player: SimulationPlayer): number {
  return (
    player.overall ??
    player.ratingProfile?.canonicalOverall ??
    hoopLegacyOverallOf(player.ratings, player.positions)
  );
}

/**
 * Maximum number of distinct lineup slots this group can fill. The bipartite
 * matching mirrors the league's five-slot legality rule without choosing a
 * starting five.
 */
export function hoopLegacyRosterLineupCoverage(roster: readonly SimulationPlayer[]): number {
  const slotAssignments: number[] = new Array<number>(roster.length).fill(-1);

  function assign(slot: number, seen: boolean[]): boolean {
    const position = LINEUP_STRUCTURE[slot];
    if (position === undefined) return false;
    for (const [playerIndex, player] of roster.entries()) {
      if (seen[playerIndex] === true || !canPlay(player.positions, position)) continue;
      seen[playerIndex] = true;
      const assignedSlot = slotAssignments[playerIndex] ?? -1;
      if (assignedSlot === -1 || assign(assignedSlot, seen)) {
        slotAssignments[playerIndex] = slot;
        return true;
      }
    }
    return false;
  }

  let coverage = 0;
  for (let slot = 0; slot < LINEUP_STRUCTURE.length; slot += 1) {
    if (assign(slot, new Array<boolean>(roster.length).fill(false))) coverage += 1;
  }
  return coverage;
}

export function hoopLegacyRosterIsLegal(roster: readonly SimulationPlayer[]): boolean {
  return (
    roster.length >= HOOP_LEGACY_MIN_ROSTER_PLAYERS &&
    hoopLegacyRosterLineupCoverage(roster) === LINEUP_STRUCTURE.length
  );
}

function teamById(
  teams: readonly HoopLegacyRosterTeam[],
  franchiseId: string,
  errorCode: HoopLegacyRosterMoveErrorCode = 'unknown-franchise',
): HoopLegacyRosterTeam {
  const matches = teams.filter((candidate) => candidate.franchiseId === franchiseId);
  if (matches.length > 1) {
    throw new HoopLegacyRosterMoveError(
      'duplicate-franchise',
      `hoop legacy roster state repeats franchise ${franchiseId}`,
    );
  }
  const team = matches[0];
  if (team === undefined) {
    throw new HoopLegacyRosterMoveError(
      errorCode,
      `hoop legacy roster move names unknown franchise ${franchiseId}`,
    );
  }
  return team;
}

function playerById(team: HoopLegacyRosterTeam, playerId: PlayerId): HoopLegacyRosterPlayer {
  const player = team.roster.find((candidate) => candidate.player.playerId === playerId);
  if (player === undefined) {
    throw new HoopLegacyRosterMoveError(
      'unknown-player',
      `hoop legacy roster move names ${playerId}, which is not on ${team.franchiseId}`,
    );
  }
  return player;
}

function validateRosterAfterMove(team: HoopLegacyRosterTeam): void {
  if (
    team.roster.length < HOOP_LEGACY_MIN_ROSTER_PLAYERS ||
    team.roster.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS
  ) {
    throw new HoopLegacyRosterMoveError(
      'roster-size',
      `hoop legacy roster move leaves ${team.franchiseId} with ${String(team.roster.length)} players`,
    );
  }
  const ids = new Set<string>();
  for (const player of team.roster) {
    if (ids.has(player.player.playerId)) {
      throw new HoopLegacyRosterMoveError(
        'duplicate-player',
        `hoop legacy roster move repeats ${player.player.playerId} on ${team.franchiseId}`,
      );
    }
    ids.add(player.player.playerId);
  }
  if (!hoopLegacyRosterIsLegal(team.roster.map((player) => player.player))) {
    throw new HoopLegacyRosterMoveError(
      'illegal-roster',
      `hoop legacy roster move leaves ${team.franchiseId} without a legal five-position lineup`,
    );
  }
}

function replaceTeam(
  teams: readonly HoopLegacyRosterTeam[],
  replacement: HoopLegacyRosterTeam,
): readonly HoopLegacyRosterTeam[] {
  return teams.map((team) => (team.franchiseId === replacement.franchiseId ? replacement : team));
}

export function hoopLegacyRosterMove(
  kind: HoopLegacyRosterMoveKind,
  player: HoopLegacyRosterPlayer,
  fromFranchiseId: string | null,
  toFranchiseId: string | null,
  reason: string | null,
  contract: HoopLegacyContract | null = player.contract,
): HoopLegacyRosterMove {
  return {
    kind,
    playerId: player.player.playerId,
    personId: player.personId,
    fromFranchiseId,
    toFranchiseId,
    contract,
    reason,
  };
}

function uniquePlayerIds(ids: readonly PlayerId[], label: string): void {
  const seen = new Set<string>();
  for (const playerId of ids) {
    if (seen.has(playerId)) {
      throw new HoopLegacyRosterMoveError(
        'duplicate-player',
        `hoop legacy ${label} repeats player ${playerId}`,
      );
    }
    seen.add(playerId);
  }
}

/**
 * Swaps players between two franchises. Both resulting rosters must stay within
 * the league size limits and keep a legal five-position lineup. Contracts and
 * editions travel with the player unchanged.
 */
export function applyHoopLegacyTrade(input: {
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly request: HoopLegacyTradeRequest;
}): HoopLegacyTradeOutcome {
  const { request } = input;
  if (request.firstFranchiseId === request.secondFranchiseId) {
    throw new HoopLegacyRosterMoveError(
      'same-franchise',
      'hoop legacy trade needs two different franchises',
    );
  }
  const first = teamById(input.teams, request.firstFranchiseId);
  const second = teamById(input.teams, request.secondFranchiseId);
  if (request.firstPlayerIds.length + request.secondPlayerIds.length === 0) {
    throw new HoopLegacyRosterMoveError('empty-trade', 'hoop legacy trade has no players');
  }
  uniquePlayerIds(request.firstPlayerIds, 'trade');
  uniquePlayerIds(request.secondPlayerIds, 'trade');
  const firstSet = new Set<string>(request.firstPlayerIds);
  for (const playerId of request.secondPlayerIds) {
    if (firstSet.has(playerId)) {
      throw new HoopLegacyRosterMoveError(
        'duplicate-player',
        `hoop legacy trade moves ${playerId} in both directions`,
      );
    }
  }

  const firstPlayers = request.firstPlayerIds.map((playerId) => playerById(first, playerId));
  const secondPlayers = request.secondPlayerIds.map((playerId) => playerById(second, playerId));
  const firstIds = new Set<string>(request.firstPlayerIds);
  const secondIds = new Set<string>(request.secondPlayerIds);
  const nextFirst: HoopLegacyRosterTeam = {
    franchiseId: first.franchiseId,
    roster: [
      ...first.roster.filter((player) => !firstIds.has(player.player.playerId)),
      ...secondPlayers,
    ],
  };
  const nextSecond: HoopLegacyRosterTeam = {
    franchiseId: second.franchiseId,
    roster: [
      ...second.roster.filter((player) => !secondIds.has(player.player.playerId)),
      ...firstPlayers,
    ],
  };
  validateRosterAfterMove(nextFirst);
  validateRosterAfterMove(nextSecond);

  return {
    teams: replaceTeam(replaceTeam(input.teams, nextFirst), nextSecond),
    moves: [
      ...firstPlayers.map((player) =>
        hoopLegacyRosterMove('trade', player, first.franchiseId, second.franchiseId, null),
      ),
      ...secondPlayers.map((player) =>
        hoopLegacyRosterMove('trade', player, second.franchiseId, first.franchiseId, null),
      ),
    ],
  };
}

/** Releases one player. The caller decides whether to add them to free agency. */
export function applyHoopLegacyWaiver(input: {
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly request: HoopLegacyWaiverRequest;
}): HoopLegacyWaiverOutcome {
  const team = teamById(input.teams, input.request.franchiseId);
  const waived = playerById(team, input.request.playerId);
  const nextTeam: HoopLegacyRosterTeam = {
    franchiseId: team.franchiseId,
    roster: team.roster.filter((player) => player.player.playerId !== input.request.playerId),
  };
  validateRosterAfterMove(nextTeam);
  return {
    teams: replaceTeam(input.teams, nextTeam),
    waived,
    move: hoopLegacyRosterMove('waiver', waived, team.franchiseId, null, 'waived'),
  };
}

export function assertHoopLegacyPlayerTotals(totals: HoopLegacyPlayerTotals, label: string): void {
  for (const field of HOOP_LEGACY_PLAYER_TOTAL_FIELDS) {
    const value = totals[field];
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`hoop legacy: ${label} has an invalid ${field} total`);
    }
  }
}

export function assertHoopLegacyContract(contract: HoopLegacyContract, label: string): void {
  if (
    !Number.isSafeInteger(contract.yearsRemaining) ||
    contract.yearsRemaining < 0 ||
    contract.yearsRemaining > HOOP_LEGACY_CONTRACT_MAX_YEARS
  ) {
    throw new Error(`hoop legacy: ${label} has invalid contract years`);
  }
  if (!Number.isSafeInteger(contract.annualSalary) || contract.annualSalary < 0) {
    throw new Error(`hoop legacy: ${label} has an invalid salary`);
  }
}

/** Shared validation for data read from a save or caller. */
export function assertHoopLegacyRosterPlayer(player: HoopLegacyRosterPlayer, label: string): void {
  playerIdSchema.parse(player.player.playerId);
  idSchema.parse(player.personId);
  if (!Number.isSafeInteger(player.age) || player.age < 18 || player.age > 60) {
    throw new Error(`hoop legacy: ${label} has an invalid age`);
  }
  assertHoopLegacyContract(player.contract, label);
  assertHoopLegacyPlayerTotals(player.seasonStats, `${label} regular season`);
  if (player.playoffStats !== undefined) {
    assertHoopLegacyPlayerTotals(player.playoffStats, `${label} playoffs`);
  }
  if (player.player.playerVersionId !== undefined) {
    playerVersionIdSchema.parse(player.player.playerVersionId);
  }
  if (player.availability !== undefined) {
    const availability = fullCourtAvailabilitySchema.parse(player.availability);
    if (availability.playerId !== player.player.playerId) {
      throw new Error(`hoop legacy: ${label} availability belongs to another player`);
    }
  }
  if (
    player.bankedDevelopmentPoints !== undefined &&
    (!Number.isSafeInteger(player.bankedDevelopmentPoints) || player.bankedDevelopmentPoints < 0)
  ) {
    throw new Error(`hoop legacy: ${label} has invalid banked development points`);
  }
  for (const edition of player.editions ?? []) {
    if (edition.playerId !== player.player.playerId || edition.personId !== player.personId) {
      throw new Error(`hoop legacy: ${label} carries an edition for another player`);
    }
    seasonKeySchema.parse(edition.seasonKey);
  }
}

/** Stable person id, matching the application career convention. */
export function hoopLegacyPersonId(seed: string, playerId: PlayerId): Id {
  return idSchema.parse(
    `person-${seasonDigestHex(`hoop-legacy-person-v1\u0000${seed}\u0000${playerId}`)}`,
  );
}

/** Stable ordering helper for moves and free-agent pools. */
export function compareHoopLegacyRosterPlayers(
  left: HoopLegacyRosterPlayer,
  right: HoopLegacyRosterPlayer,
): number {
  return compareStrings(left.player.playerId, right.player.playerId);
}
