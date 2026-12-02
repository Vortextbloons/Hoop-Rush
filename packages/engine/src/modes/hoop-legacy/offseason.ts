import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  NBA_TEAM_COUNT,
  canPlay,
  eraIdSchema,
  franchiseIdSchema,
  fullCourtAvailabilitySchema,
  idSchema,
  playerIdSchema,
  playerVersionId as stablePlayerVersionId,
  playerVersionIdSchema,
  seasonDigestHex,
  seasonKeySchema,
  seedSchema,
  type FullCourtAvailabilityEntry,
  type HoopLegacyCareerRole,
  type HoopLegacyDevelopmentFocus,
  type HoopLegacyDevelopmentPlan,
  type HoopLegacyFreeAgentOffer,
  type Id,
  type PlayerId,
  type PlayerVersionId,
  type Position,
  type SeasonKey,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng, shuffle, type Rng } from '../../sim/rng.ts';
import { developHoopLegacyPlayer, type HoopLegacyRatingChange } from './development.ts';
import {
  resolveHoopLegacyOffseasonPlan,
  type HoopLegacyOffseasonPlanEffect,
  type HoopLegacyOffseasonPlanSelection,
} from './offseason-plan.ts';
import { hoopLegacyOverallOf } from './prospect.ts';
import { createHoopLegacyFreeAgentOffers } from './free-agency.ts';
import {
  buildHoopLegacyDraftOrder,
  evaluateHoopLegacyDraftProspect,
  type HoopLegacyDraftTeam,
} from './draft.ts';
import { generateHoopLegacyDraftClass, type HoopLegacyProspect } from './prospect.ts';
import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS,
  HOOP_LEGACY_MIN_ROSTER_PLAYERS,
  applyHoopLegacyTrade,
  applyHoopLegacyWaiver,
  assertHoopLegacyRosterPlayer,
  compareHoopLegacyRosterPlayers,
  emptyHoopLegacyPlayerTotals,
  hoopLegacyPersonId,
  hoopLegacyPlayerOverall,
  hoopLegacyRosterIsLegal,
  hoopLegacyRosterLineupCoverage,
  hoopLegacyRosterMove,
  type HoopLegacyContract,
  type HoopLegacyPlayerEdition,
  type HoopLegacyRosterMove,
  type HoopLegacyRosterPlayer,
  type HoopLegacyRosterTeam,
  type HoopLegacyTradeRequest,
  type HoopLegacyWaiverRequest,
} from './roster-moves.ts';

export const HOOP_LEGACY_OFFSEASON_RULES_VERSION = 'hoop-legacy-offseason-v1';

/** V1 keeps a stable, legal population with a simple fifteen-man target. */
export const HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE = 15;
export const HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY = 1_000_000;
export const HOOP_LEGACY_OFFSEASON_ROOKIE_CONTRACT_YEARS = 3;
export const HOOP_LEGACY_OFFSEASON_DRAFT_ROUNDS = 2;
/** Rookie classes stay larger than the draft so undrafted players exist. */
export const HOOP_LEGACY_OFFSEASON_ROOKIE_BUFFER = 30;

export interface HoopLegacyOffseasonCareer {
  readonly playerId: PlayerId;
  readonly personId: Id;
  /** The app's explicit retirement choice; it overrides the natural roll. */
  readonly voluntaryRetirement?: boolean;
  /** Controlled development plan applied to natural growth. */
  readonly developmentPlan?: HoopLegacyDevelopmentPlan | null;
  /** V1.5 named summer plan; omitted keeps the legacy development behavior. */
  readonly offseasonPlan?: HoopLegacyOffseasonPlanSelection | null;
  /** Banked development points to spend this offseason. */
  readonly manualUpgrade?: {
    readonly focus: HoopLegacyDevelopmentFocus;
    readonly points: number;
  } | null;
  /** Re-sign with the current team when the contract expires. */
  readonly contractChoice?: 're-sign' | 'test-free-agency' | null;
}

export interface HoopLegacyOffseasonInput {
  readonly seed: Seed;
  /** The season that just completed. */
  readonly seasonKey: SeasonKey;
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly career?: HoopLegacyOffseasonCareer | null;
  /** Trades are applied before progression. */
  readonly trades?: readonly HoopLegacyTradeRequest[];
  /** Waivers are applied after progression and release the player to free agency. */
  readonly waivers?: readonly HoopLegacyWaiverRequest[];
  /**
   * Optional source data version. When supplied, generated players receive the
   * same stable player-version id the application uses for league additions.
   */
  readonly dataVersion?: string;
}

export interface HoopLegacyRetirement {
  readonly playerId: PlayerId;
  readonly personId: Id;
  readonly franchiseId: string;
  readonly age: number;
  readonly overall: number;
  readonly reason: 'natural' | 'voluntary';
  readonly contract: HoopLegacyContract;
  readonly editions: readonly HoopLegacyPlayerEdition[];
}

/** The engine-owned facts behind one applied offseason plan. */
export interface HoopLegacyOffseasonTrainingCampFacts {
  readonly plan: HoopLegacyOffseasonPlanSelection;
  readonly targetedSkills: readonly HoopLegacyRatingChange['rating'][];
  readonly ratingChanges: readonly HoopLegacyRatingChange[];
  readonly overallBefore: number;
  readonly overallAfter: number;
  readonly ageBefore: number;
  readonly ageAfter: number;
  readonly developmentPointsEarned: number;
  readonly developmentPointsSpent: number;
  readonly developmentPointsRemaining: number;
}

export interface HoopLegacyOffseasonCareerResult {
  readonly playerId: PlayerId;
  readonly personId: Id;
  readonly playerVersionId?: PlayerVersionId;
  readonly age: number;
  readonly overall: number;
  readonly franchiseId: string | null;
  readonly contract: HoopLegacyContract | null;
  readonly role: HoopLegacyCareerRole | null;
  readonly retirement: HoopLegacyRetirement | null;
  /** Present only when the controlled athlete selected a V1.5 summer plan. */
  readonly trainingCamp?: HoopLegacyOffseasonTrainingCampFacts | null;
  /** Deterministic veteran market while the controlled athlete is unsigned. */
  readonly freeAgentOffers?: readonly HoopLegacyFreeAgentOffer[];
}

export interface HoopLegacyOffseasonResult {
  readonly rulesVersion: typeof HOOP_LEGACY_OFFSEASON_RULES_VERSION;
  readonly seed: Seed;
  readonly seasonKey: SeasonKey;
  readonly nextSeasonKey: SeasonKey;
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly moves: readonly HoopLegacyRosterMove[];
  readonly retirements: readonly HoopLegacyRetirement[];
  /** Unsigned veterans and undrafted rookies after the cycle. */
  readonly freeAgents: readonly HoopLegacyRosterPlayer[];
  readonly rookieClass: readonly HoopLegacyProspect[];
  readonly undraftedRookieIds: readonly PlayerId[];
  /** One completed-season edition per input player, sorted by player id. */
  readonly editions: readonly HoopLegacyPlayerEdition[];
  readonly career: HoopLegacyOffseasonCareerResult | null;
}

export type HoopLegacyOffseasonErrorCode =
  | 'team-count'
  | 'duplicate-franchise'
  | 'roster-size'
  | 'duplicate-player'
  | 'duplicate-person'
  | 'illegal-roster'
  | 'invalid-player'
  | 'unknown-career-player'
  | 'career-person-mismatch'
  | 'roster-fill-failed';

export class HoopLegacyOffseasonError extends Error {
  readonly code: HoopLegacyOffseasonErrorCode;

  constructor(code: HoopLegacyOffseasonErrorCode, message: string) {
    super(message);
    this.name = 'HoopLegacyOffseasonError';
    this.code = code;
  }
}

function fail(code: HoopLegacyOffseasonErrorCode, message: string): never {
  throw new HoopLegacyOffseasonError(code, message);
}

/** Advances `2025-26` to `2026-27` with the same two-year season convention. */
export function nextHoopLegacySeasonKey(seasonKey: SeasonKey): SeasonKey {
  const parsed = seasonKeySchema.parse(seasonKey);
  const startYear = Number(parsed.slice(0, 4)) + 1;
  return seasonKeySchema.parse(
    `${String(startYear)}-${String((startYear + 1) % 100).padStart(2, '0')}`,
  );
}

function eraIdOfSeasonKey(seasonKey: SeasonKey): string {
  const startYear = Number(seasonKey.slice(0, 4));
  return eraIdSchema.parse(`${String(Math.floor(startYear / 10) * 10)}s`);
}

function subSeed(seed: Seed, label: string): Seed {
  return seedSchema.parse(
    seasonDigestHex(`${HOOP_LEGACY_OFFSEASON_RULES_VERSION}:${seed}:${label}`),
  );
}

function newPlayerVersionId(input: {
  readonly seed: Seed;
  readonly dataVersion?: string;
  readonly franchiseId: string;
  readonly playerId: PlayerId;
  readonly nextSeasonKey: SeasonKey;
}): PlayerVersionId {
  if (input.dataVersion !== undefined && input.dataVersion.length > 0) {
    return playerVersionIdSchema.parse(
      `pv-${seasonDigestHex(
        `hoop-legacy-player-version-v1\u0000${input.seed}\u0000${input.dataVersion}\u0000${input.playerId}`,
      )}`,
    );
  }
  return stablePlayerVersionId(
    input.playerId,
    input.franchiseId,
    eraIdOfSeasonKey(input.nextSeasonKey),
    input.nextSeasonKey,
  );
}

function editionOf(input: {
  readonly seasonKey: SeasonKey;
  readonly franchiseId: string;
  readonly player: HoopLegacyRosterPlayer;
  readonly overall: number;
}): HoopLegacyPlayerEdition {
  return {
    seasonKey: input.seasonKey,
    franchiseId: input.franchiseId,
    playerId: input.player.player.playerId,
    personId: input.player.personId,
    ...(input.player.player.playerVersionId === undefined
      ? {}
      : { playerVersionId: input.player.player.playerVersionId }),
    age: input.player.age,
    overall: input.overall,
    ratings: { ...input.player.player.ratings },
    regularSeason: { ...input.player.seasonStats },
    ...(input.player.playoffStats === undefined
      ? {}
      : { playoffs: { ...input.player.playoffStats } }),
  };
}

function mergeEditions(
  prior: readonly HoopLegacyPlayerEdition[] | undefined,
  completed: HoopLegacyPlayerEdition,
): readonly HoopLegacyPlayerEdition[] {
  const kept = (prior ?? []).filter((edition) => edition.seasonKey !== completed.seasonKey);
  return [...kept, completed].sort(
    (left, right) =>
      compareStrings(left.seasonKey, right.seasonKey) ||
      compareStrings(left.playerId, right.playerId),
  );
}

function availabilityOf(player: HoopLegacyRosterPlayer): FullCourtAvailabilityEntry {
  if (player.availability === undefined) {
    return { playerId: player.player.playerId, available: true };
  }
  const parsed = fullCourtAvailabilitySchema.parse(player.availability);
  if (parsed.playerId !== player.player.playerId) {
    throw new HoopLegacyOffseasonError(
      'invalid-player',
      `hoop legacy availability belongs to ${parsed.playerId}, not ${player.player.playerId}`,
    );
  }
  return parsed;
}

function validatePlayer(player: HoopLegacyRosterPlayer, label: string): void {
  try {
    assertHoopLegacyRosterPlayer(player, label);
  } catch (error) {
    throw new HoopLegacyOffseasonError(
      'invalid-player',
      `${label}: ${error instanceof Error ? error.message : 'invalid player state'}`,
    );
  }
}

function validateInput(input: HoopLegacyOffseasonInput): void {
  seedSchema.parse(input.seed);
  seasonKeySchema.parse(input.seasonKey);
  if (input.teams.length !== NBA_TEAM_COUNT) {
    fail(
      'team-count',
      `hoop legacy offseason needs ${String(NBA_TEAM_COUNT)} teams, got ${String(input.teams.length)}`,
    );
  }
  const franchiseIds = new Set<string>();
  const playerIds = new Set<string>();
  const personIds = new Set<string>();
  for (const team of input.teams) {
    franchiseIdSchema.parse(team.franchiseId);
    if (franchiseIds.has(team.franchiseId)) {
      fail('duplicate-franchise', `hoop legacy offseason repeats ${team.franchiseId}`);
    }
    franchiseIds.add(team.franchiseId);
    if (
      team.roster.length < HOOP_LEGACY_MIN_ROSTER_PLAYERS ||
      team.roster.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS
    ) {
      fail(
        'roster-size',
        `${team.franchiseId} has ${String(team.roster.length)} players; expected ${String(HOOP_LEGACY_MIN_ROSTER_PLAYERS)}..${String(HOOP_LEGACY_MAX_ROSTER_PLAYERS)}`,
      );
    }
    for (const player of team.roster) {
      const label = `${team.franchiseId}/${player.player.playerId}`;
      validatePlayer(player, label);
      if (playerIds.has(player.player.playerId)) {
        fail('duplicate-player', `hoop legacy offseason repeats player ${player.player.playerId}`);
      }
      playerIds.add(player.player.playerId);
      if (personIds.has(player.personId)) {
        fail('duplicate-person', `hoop legacy offseason repeats person ${player.personId}`);
      }
      personIds.add(player.personId);
    }
    if (!hoopLegacyRosterIsLegal(team.roster.map((player) => player.player))) {
      fail('illegal-roster', `${team.franchiseId} cannot fill a legal five-position lineup`);
    }
  }

  const career = input.career ?? null;
  if (career !== null) {
    playerIdSchema.parse(career.playerId);
    idSchema.parse(career.personId);
    const owner = input.teams
      .flatMap((team) => team.roster)
      .find((player) => player.player.playerId === career.playerId);
    if (owner === undefined) {
      fail(
        'unknown-career-player',
        `hoop legacy career player ${career.playerId} is not on an active roster`,
      );
    }
    if (owner.personId !== career.personId) {
      fail(
        'career-person-mismatch',
        `hoop legacy career person ${career.personId} does not match ${owner.personId}`,
      );
    }
  }
}

function applyInputTrades(input: HoopLegacyOffseasonInput): {
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly moves: readonly HoopLegacyRosterMove[];
} {
  let teams = input.teams;
  const moves: HoopLegacyRosterMove[] = [];
  for (const request of input.trades ?? []) {
    const outcome = applyHoopLegacyTrade({ teams, request });
    teams = outcome.teams;
    moves.push(...outcome.moves);
  }
  return { teams, moves };
}

/**
 * Waivers are applied after player progression so the released player keeps
 * their completed-season development and edition, then enters free agency.
 */
function applyInputWaivers(input: {
  readonly waivers: readonly HoopLegacyWaiverRequest[];
  readonly processing: readonly TeamProcessing[];
  readonly freeAgentPool: HoopLegacyRosterPlayer[];
  readonly moves: HoopLegacyRosterMove[];
}): void {
  if (input.waivers.length === 0) return;
  let teams: readonly HoopLegacyRosterTeam[] = input.processing.map((team) => ({
    franchiseId: team.franchiseId,
    roster: team.roster,
  }));
  for (const request of input.waivers) {
    const outcome = applyHoopLegacyWaiver({ teams, request });
    teams = outcome.teams;
    input.moves.push(outcome.move);
    input.freeAgentPool.push({
      ...outcome.waived,
      contract: {
        yearsRemaining: 0,
        annualSalary: outcome.waived.contract.annualSalary,
      },
    });
  }
  for (const team of input.processing) {
    const next = teams.find((candidate) => candidate.franchiseId === team.franchiseId);
    if (next === undefined) continue;
    team.roster.splice(0, team.roster.length, ...next.roster);
  }
}

function retirementProbability(age: number, overall: number): number {
  if (age <= 30) return 0;
  if (age >= 48) return 1;
  const baseByAge: Readonly<Record<number, number>> = {
    31: 0.02,
    32: 0.03,
    33: 0.05,
    34: 0.07,
    35: 0.12,
    36: 0.18,
    37: 0.25,
    38: 0.35,
    39: 0.45,
    40: 0.55,
    41: 0.65,
    42: 0.75,
    43: 0.83,
    44: 0.9,
    45: 0.94,
    46: 0.97,
    47: 0.99,
  };
  const base = baseByAge[age] ?? 0.99;
  const declineBonus =
    overall < 55 ? 0.2 : overall < 60 && age >= 34 ? 0.1 : overall < 65 && age >= 38 ? 0.05 : 0;
  return clamp(base + declineBonus, 0, 1);
}

function shouldRetire(age: number, overall: number, rng: Rng): boolean {
  const probability = retirementProbability(age, overall);
  return probability >= 1 || rng.chance(probability);
}

function playerValue(player: HoopLegacyRosterPlayer): number {
  return hoopLegacyPlayerOverall(player.player) - Math.max(0, player.age - 30) * 1.5;
}

function cutToTarget(input: { readonly team: HoopLegacyRosterTeam; readonly target: number }): {
  readonly roster: readonly HoopLegacyRosterPlayer[];
  readonly cut: readonly HoopLegacyRosterPlayer[];
} {
  const roster = [...input.team.roster];
  const cut: HoopLegacyRosterPlayer[] = [];
  while (roster.length > input.target) {
    const candidates = roster
      .map((player, index) => ({ player, index, value: playerValue(player) }))
      .sort(
        (left, right) =>
          left.value - right.value ||
          compareStrings(left.player.player.playerId, right.player.player.playerId),
      );
    let removed = false;
    for (const candidate of candidates) {
      const nextRoster = roster.filter((_, index) => index !== candidate.index);
      if (
        nextRoster.length >= HOOP_LEGACY_MIN_ROSTER_PLAYERS &&
        hoopLegacyRosterIsLegal(nextRoster.map((player) => player.player))
      ) {
        roster.splice(candidate.index, 1);
        cut.push(candidate.player);
        removed = true;
        break;
      }
    }
    if (!removed) break;
  }
  return { roster, cut };
}

function positionNeed(roster: readonly SimulationPlayer[], position: Position): number {
  const atPosition = roster.filter((player) => canPlay(player.positions, position));
  const depth = atPosition.length;
  const best = atPosition.reduce(
    (top, player) => Math.max(top, hoopLegacyPlayerOverall(player)),
    0,
  );
  const depthScore = clamp(100 - depth * 18, 0, 100);
  const qualityScore = clamp(100 - Math.max(0, best - 62) * 2.5, 0, 100);
  return depthScore * 0.6 + qualityScore * 0.4;
}

function teamNeedScore(roster: readonly SimulationPlayer[], player: SimulationPlayer): number {
  if (player.positions.length === 0) return 50;
  const total = player.positions.reduce((sum, position) => sum + positionNeed(roster, position), 0);
  return total / player.positions.length;
}

function rookieState(input: {
  readonly prospect: HoopLegacyProspect;
  readonly franchiseId: string;
  readonly rootSeed: Seed;
  readonly dataVersion?: string;
  readonly nextSeasonKey: SeasonKey;
  readonly contract: HoopLegacyContract;
  readonly assignVersion?: boolean;
}): HoopLegacyRosterPlayer {
  const playerId = input.prospect.player.playerId;
  const versionId =
    input.prospect.player.playerVersionId ??
    (input.assignVersion === false
      ? undefined
      : newPlayerVersionId({
          seed: input.rootSeed,
          ...(input.dataVersion === undefined ? {} : { dataVersion: input.dataVersion }),
          franchiseId: input.franchiseId,
          playerId,
          nextSeasonKey: input.nextSeasonKey,
        }));
  const player =
    versionId === undefined
      ? { ...input.prospect.player }
      : { ...input.prospect.player, playerVersionId: versionId };
  return {
    player,
    personId: hoopLegacyPersonId(input.rootSeed, playerId),
    age: input.prospect.age,
    contract: input.contract,
    seasonStats: emptyHoopLegacyPlayerTotals(),
    role: null,
    potentialOverall: input.prospect.truePotentialOverall,
    editions: [],
    availability: { playerId, available: true },
  };
}

function pickBestRookie(
  team: HoopLegacyDraftTeam,
  available: readonly HoopLegacyProspect[],
): HoopLegacyProspect | undefined {
  let best:
    | {
        readonly prospect: HoopLegacyProspect;
        readonly score: number;
        readonly readiness: number;
        readonly upside: number;
      }
    | undefined;
  for (const prospect of available) {
    const evaluation = evaluateHoopLegacyDraftProspect({ team, prospect });
    if (
      best === undefined ||
      evaluation.score > best.score ||
      (evaluation.score === best.score && evaluation.readiness > best.readiness) ||
      (evaluation.score === best.score &&
        evaluation.readiness === best.readiness &&
        evaluation.upside > best.upside) ||
      (evaluation.score === best.score &&
        evaluation.readiness === best.readiness &&
        evaluation.upside === best.upside &&
        compareStrings(prospect.prospectId, best.prospect.prospectId) < 0)
    ) {
      best = {
        prospect,
        score: evaluation.score,
        readiness: evaluation.readiness,
        upside: evaluation.upside,
      };
    }
  }
  return best?.prospect;
}

function bestFreeAgent(input: {
  readonly roster: readonly HoopLegacyRosterPlayer[];
  readonly pool: readonly HoopLegacyRosterPlayer[];
  readonly coverageBefore: number;
  readonly excludePlayerId?: PlayerId | null;
}): HoopLegacyRosterPlayer | undefined {
  const players = input.roster.map((player) => player.player);
  let best:
    | {
        readonly player: HoopLegacyRosterPlayer;
        readonly score: number;
      }
    | undefined;
  for (const candidate of input.pool) {
    if (candidate.player.playerId === input.excludePlayerId) continue;
    const coverageAfter =
      input.coverageBefore < 5 ? hoopLegacyRosterLineupCoverage([...players, candidate.player]) : 5;
    if (coverageAfter < input.coverageBefore) continue;
    const improvement = coverageAfter - input.coverageBefore;
    const score =
      hoopLegacyPlayerOverall(candidate.player) * 0.7 +
      teamNeedScore(players, candidate.player) * 0.3 +
      improvement * 10_000;
    if (
      best === undefined ||
      score > best.score ||
      (score === best.score &&
        compareStrings(candidate.player.playerId, best.player.player.playerId) < 0)
    ) {
      best = { player: candidate, score };
    }
  }
  return best?.player;
}

function freeAgentContractOf(player: HoopLegacyRosterPlayer): HoopLegacyContract {
  return {
    yearsRemaining: 1,
    annualSalary: Math.max(HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY, player.contract.annualSalary),
  };
}

interface TeamProcessing {
  readonly franchiseId: string;
  readonly roster: HoopLegacyRosterPlayer[];
}

/**
 * Runs one pure offseason: optional roster moves, natural development and
 * aging, retirement, contract turnover, a seeded rookie class, and basic AI
 * free agency. It returns new state and never mutates the input.
 */
export function runHoopLegacyOffseason(input: HoopLegacyOffseasonInput): HoopLegacyOffseasonResult {
  validateInput(input);
  const nextSeasonKey = nextHoopLegacySeasonKey(input.seasonKey);
  const cycleSeed = subSeed(input.seed, `cycle:${input.seasonKey}`);
  const career = input.career ?? null;
  const careerPlan: HoopLegacyOffseasonPlanEffect | null =
    career?.offseasonPlan == null ? null : resolveHoopLegacyOffseasonPlan(career.offseasonPlan);
  let controlledTrainingCamp: HoopLegacyOffseasonTrainingCampFacts | null = null;
  /**
   * The controlled athlete never receives an AI offer. If their contract
   * expires or they are waived they stay unsigned and the application presents
   * the deterministic veteran market instead.
   */
  const protectedPlayerId = career?.playerId ?? null;
  const careerInputPlayer =
    career === null
      ? undefined
      : input.teams
          .flatMap((team) => team.roster)
          .find((player) => player.player.playerId === career.playerId);
  const completedEditions = new Map<string, HoopLegacyPlayerEdition>();

  const teamsWithEditions = input.teams.map((team) => ({
    franchiseId: team.franchiseId,
    roster: team.roster.map((player) => {
      const edition = editionOf({
        seasonKey: input.seasonKey,
        franchiseId: team.franchiseId,
        player,
        overall: hoopLegacyPlayerOverall(player.player),
      });
      completedEditions.set(player.player.playerId, edition);
      return {
        ...player,
        editions: mergeEditions(player.editions, edition),
      };
    }),
  }));

  const applied = applyInputTrades({
    ...input,
    teams: teamsWithEditions,
  });
  const moves: HoopLegacyRosterMove[] = [...applied.moves];
  const retirements: HoopLegacyRetirement[] = [];
  const freeAgentPool: HoopLegacyRosterPlayer[] = [];
  const processing: TeamProcessing[] = applied.teams.map((team) => ({
    franchiseId: team.franchiseId,
    roster: [],
  }));
  const processingByFranchise = new Map(processing.map((team) => [team.franchiseId, team]));

  for (const team of applied.teams) {
    const nextTeam = processingByFranchise.get(team.franchiseId);
    if (nextTeam === undefined) {
      fail('duplicate-franchise', `hoop legacy offseason lost ${team.franchiseId}`);
    }
    for (const player of team.roster) {
      const careerInput =
        career !== null && career.playerId === player.player.playerId ? career : null;
      const development = developHoopLegacyPlayer({
        player: player.player,
        age: player.age,
        role: player.role,
        seasonStats: player.seasonStats,
        seed: subSeed(cycleSeed, `develop:${input.seasonKey}:${player.player.playerId}`),
        ...(player.potentialOverall === undefined
          ? {}
          : { potentialOverall: player.potentialOverall }),
        ...(player.developmentCaps === undefined
          ? {}
          : { developmentCaps: player.developmentCaps }),
        ...(careerInput === null
          ? {}
          : {
              controlledPlayer: true,
              bankedDevelopmentPoints: player.bankedDevelopmentPoints ?? 0,
              developmentPlan: careerInput.developmentPlan ?? null,
              ...(careerPlan === null ? {} : { offseasonPlan: careerPlan }),
              ...(careerInput.manualUpgrade == null
                ? {}
                : { manualUpgrade: careerInput.manualUpgrade }),
            }),
      });
      if (careerInput !== null && careerPlan !== null) {
        controlledTrainingCamp = {
          plan: careerPlan.selection,
          targetedSkills: [...careerPlan.focusSkills],
          ratingChanges: development.ratingChanges,
          overallBefore: hoopLegacyOverallOf(player.player.ratings, player.player.positions),
          overallAfter: hoopLegacyOverallOf(
            development.player.ratings,
            development.player.positions,
          ),
          ageBefore: player.age,
          ageAfter: development.age,
          developmentPointsEarned: development.developmentPointsEarned,
          developmentPointsSpent: development.developmentPointsSpent,
          developmentPointsRemaining: development.developmentPointsRemaining,
        };
      }
      const versionId =
        development.player.playerVersionId ??
        newPlayerVersionId({
          seed: input.seed,
          ...(input.dataVersion === undefined ? {} : { dataVersion: input.dataVersion }),
          franchiseId: team.franchiseId,
          playerId: player.player.playerId,
          nextSeasonKey,
        });
      const nextPlayer: HoopLegacyRosterPlayer = {
        ...player,
        player: { ...development.player, playerVersionId: versionId },
        age: development.age,
        potentialOverall: development.potentialOverall,
        bankedDevelopmentPoints: development.developmentPointsRemaining,
        editions: player.editions ?? [],
        availability: availabilityOf(player),
      };
      const overall = hoopLegacyPlayerOverall(nextPlayer.player);
      const voluntary = careerInput?.voluntaryRetirement === true;
      const natural =
        !voluntary &&
        shouldRetire(
          development.age,
          overall,
          createRng(subSeed(cycleSeed, `retire:${input.seasonKey}:${player.player.playerId}`)),
        );
      if (voluntary || natural) {
        const retirement: HoopLegacyRetirement = {
          playerId: player.player.playerId,
          personId: player.personId,
          franchiseId: team.franchiseId,
          age: development.age,
          overall,
          reason: voluntary ? 'voluntary' : 'natural',
          contract: player.contract,
          editions: nextPlayer.editions ?? [],
        };
        retirements.push(retirement);
        moves.push(
          hoopLegacyRosterMove(
            'retired',
            nextPlayer,
            team.franchiseId,
            null,
            retirement.reason,
            player.contract,
          ),
        );
        continue;
      }

      const remainingYears = Math.max(0, player.contract.yearsRemaining - 1);
      if (remainingYears > 0) {
        nextTeam.roster.push({
          ...nextPlayer,
          contract: {
            ...player.contract,
            yearsRemaining: remainingYears,
          },
        });
      } else if (careerInput?.contractChoice === 're-sign') {
        const contract: HoopLegacyContract = {
          yearsRemaining: 1,
          annualSalary: Math.max(
            HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
            player.contract.annualSalary,
          ),
        };
        const reSigned: HoopLegacyRosterPlayer = { ...nextPlayer, contract };
        nextTeam.roster.push(reSigned);
        moves.push(
          hoopLegacyRosterMove(
            're-signed',
            reSigned,
            team.franchiseId,
            team.franchiseId,
            're-signed',
            contract,
          ),
        );
      } else {
        const expired: HoopLegacyRosterPlayer = {
          ...nextPlayer,
          contract: {
            yearsRemaining: 0,
            annualSalary: player.contract.annualSalary,
          },
        };
        freeAgentPool.push(expired);
        moves.push(
          hoopLegacyRosterMove(
            'contract-expired',
            expired,
            team.franchiseId,
            null,
            'contract-expired',
            player.contract,
          ),
        );
      }
    }
  }

  applyInputWaivers({
    waivers: input.waivers ?? [],
    processing,
    freeAgentPool,
    moves,
  });

  for (const team of processing) {
    const cut = cutToTarget({
      team,
      target: HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE,
    });
    team.roster.splice(0, team.roster.length, ...cut.roster);
    for (const player of cut.cut) {
      const released: HoopLegacyRosterPlayer = {
        ...player,
        contract: {
          yearsRemaining: 0,
          annualSalary: player.contract.annualSalary,
        },
      };
      freeAgentPool.push(released);
      moves.push(
        hoopLegacyRosterMove(
          'roster-cut',
          released,
          team.franchiseId,
          null,
          'roster-limit',
          player.contract,
        ),
      );
    }
  }

  const openings = processing.reduce(
    (total, team) =>
      total + Math.max(0, HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE - team.roster.length),
    0,
  );
  let rookieClass: readonly HoopLegacyProspect[] = [];
  let undrafted: HoopLegacyRosterPlayer[] = [];
  if (openings > 0) {
    const rookieSeed = subSeed(cycleSeed, `rookies:${input.seasonKey}`);
    rookieClass = generateHoopLegacyDraftClass({
      seed: rookieSeed,
      size: Math.max(HOOP_LEGACY_DRAFT_CLASS_SIZE, openings + HOOP_LEGACY_OFFSEASON_ROOKIE_BUFFER),
    });
    const available = [...rookieClass];
    const draftTeams = processing.map((team) => ({
      franchiseId: team.franchiseId,
      roster: team.roster.map((player) => player.player),
    }));
    const order = buildHoopLegacyDraftOrder({
      seed: rookieSeed,
      teams: draftTeams,
      rounds: HOOP_LEGACY_OFFSEASON_DRAFT_ROUNDS,
    });
    for (const entry of order) {
      if (available.length === 0) break;
      const team = processingByFranchise.get(entry.franchiseId);
      if (team === undefined || team.roster.length >= HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE) {
        continue;
      }
      const teamForDraft: HoopLegacyDraftTeam = {
        franchiseId: team.franchiseId,
        roster: team.roster.map((player) => player.player),
      };
      const prospect = pickBestRookie(teamForDraft, available);
      if (prospect === undefined) break;
      const index = available.findIndex(
        (candidate) => candidate.prospectId === prospect.prospectId,
      );
      if (index < 0) continue;
      available.splice(index, 1);
      const signed = rookieState({
        prospect,
        franchiseId: team.franchiseId,
        rootSeed: input.seed,
        ...(input.dataVersion === undefined ? {} : { dataVersion: input.dataVersion }),
        nextSeasonKey,
        contract: {
          yearsRemaining: HOOP_LEGACY_OFFSEASON_ROOKIE_CONTRACT_YEARS,
          annualSalary: HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
        },
      });
      team.roster.push(signed);
      moves.push(
        hoopLegacyRosterMove(
          'rookie-signed',
          signed,
          null,
          team.franchiseId,
          'draft',
          signed.contract,
        ),
      );
    }
    undrafted = available.map((prospect) =>
      rookieState({
        prospect,
        franchiseId: '',
        rootSeed: input.seed,
        ...(input.dataVersion === undefined ? {} : { dataVersion: input.dataVersion }),
        nextSeasonKey,
        contract: { yearsRemaining: 0, annualSalary: HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY },
        assignVersion: false,
      }),
    );
    freeAgentPool.push(...undrafted);
  }

  const freeAgentSeed = subSeed(cycleSeed, `free-agency:${input.seasonKey}`);
  const shuffleRng = createRng(freeAgentSeed);
  const teamRank = new Map(
    shuffle(
      processing.map((team) => team.franchiseId),
      shuffleRng,
    ).map((franchiseId, index) => [franchiseId, index]),
  );
  let pool = [...freeAgentPool];
  let totalOpenings = processing.reduce(
    (total, team) =>
      total + Math.max(0, HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE - team.roster.length),
    0,
  );
  while (totalOpenings > 0 && pool.length > 0) {
    const withOpenings = processing
      .filter((team) => team.roster.length < HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE)
      .sort((left, right) => {
        const leftCoverage = hoopLegacyRosterLineupCoverage(
          left.roster.map((player) => player.player),
        );
        const rightCoverage = hoopLegacyRosterLineupCoverage(
          right.roster.map((player) => player.player),
        );
        if (leftCoverage !== rightCoverage) return leftCoverage - rightCoverage;
        const leftOpenings = HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE - left.roster.length;
        const rightOpenings = HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE - right.roster.length;
        if (leftOpenings !== rightOpenings) return rightOpenings - leftOpenings;
        return (teamRank.get(left.franchiseId) ?? 0) - (teamRank.get(right.franchiseId) ?? 0);
      });
    let signedAny = false;
    for (const team of withOpenings) {
      if (pool.length === 0) break;
      if (team.roster.length >= HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE) continue;
      const coverageBefore = hoopLegacyRosterLineupCoverage(
        team.roster.map((player) => player.player),
      );
      const candidate = bestFreeAgent({
        roster: team.roster,
        pool,
        coverageBefore,
        excludePlayerId: protectedPlayerId,
      });
      if (candidate === undefined) continue;
      const contract = freeAgentContractOf(candidate);
      const versionId =
        candidate.player.playerVersionId ??
        newPlayerVersionId({
          seed: input.seed,
          ...(input.dataVersion === undefined ? {} : { dataVersion: input.dataVersion }),
          franchiseId: team.franchiseId,
          playerId: candidate.player.playerId,
          nextSeasonKey,
        });
      const signed: HoopLegacyRosterPlayer = {
        ...candidate,
        player: { ...candidate.player, playerVersionId: versionId },
        contract,
      };
      team.roster.push(signed);
      pool = pool.filter((player) => player.player.playerId !== candidate.player.playerId);
      moves.push(
        hoopLegacyRosterMove(
          'free-agent-signed',
          signed,
          null,
          team.franchiseId,
          candidate.editions?.length === 0 ? 'undrafted-rookie' : 'veteran',
          contract,
        ),
      );
      totalOpenings -= 1;
      signedAny = true;
    }
    if (!signedAny) break;
  }
  if (totalOpenings > 0) {
    fail(
      'roster-fill-failed',
      `hoop legacy offseason could not fill ${String(totalOpenings)} roster spots`,
    );
  }

  const teams: HoopLegacyRosterTeam[] = processing.map((team) => ({
    franchiseId: team.franchiseId,
    roster: team.roster,
  }));
  validateOutput(teams);
  const outputPlayerIds = new Set<string>();
  for (const team of teams) {
    for (const player of team.roster) outputPlayerIds.add(player.player.playerId);
  }
  const freeAgents = pool
    .filter((player) => !outputPlayerIds.has(player.player.playerId))
    .sort(compareHoopLegacyRosterPlayers);

  let careerResult: HoopLegacyOffseasonCareerResult | null = null;
  if (career !== null) {
    const retirement = retirements.find((candidate) => candidate.playerId === career.playerId);
    if (retirement !== undefined) {
      const finalEdition = retirement.editions[retirement.editions.length - 1];
      const versionId = finalEdition?.playerVersionId ?? careerInputPlayer?.player.playerVersionId;
      careerResult = {
        playerId: career.playerId,
        personId: career.personId,
        ...(versionId === undefined ? {} : { playerVersionId: versionId }),
        age: retirement.age,
        overall: retirement.overall,
        franchiseId: retirement.franchiseId,
        contract: null,
        role: null,
        retirement,
        trainingCamp: controlledTrainingCamp,
      };
    } else {
      let holder: HoopLegacyRosterTeam | undefined;
      let holderPlayer: HoopLegacyRosterPlayer | undefined;
      for (const team of teams) {
        const player = team.roster.find(
          (candidate) => candidate.player.playerId === career.playerId,
        );
        if (player !== undefined) {
          holder = team;
          holderPlayer = player;
          break;
        }
      }
      const unsigned = pool.find((candidate) => candidate.player.playerId === career.playerId);
      const fallback = holderPlayer ?? unsigned ?? careerInputPlayer;
      const versionId = fallback?.player.playerVersionId;
      const freeAgentOffers =
        unsigned === undefined
          ? []
          : createHoopLegacyFreeAgentOffers({
              seed: input.seed,
              seasonKey: nextSeasonKey,
              player: unsigned,
              teams: teams.map((team) => ({
                franchiseId: team.franchiseId,
                roster: team.roster,
              })),
            });
      careerResult = {
        playerId: career.playerId,
        personId: career.personId,
        ...(versionId === undefined ? {} : { playerVersionId: versionId }),
        age: fallback?.age ?? 0,
        overall: fallback === undefined ? 0 : hoopLegacyPlayerOverall(fallback.player),
        franchiseId: holder?.franchiseId ?? null,
        contract: holderPlayer?.contract ?? null,
        role: holderPlayer?.role ?? null,
        retirement: null,
        trainingCamp: controlledTrainingCamp,
        ...(unsigned === undefined ? {} : { freeAgentOffers }),
      };
    }
  }

  const editions = [...completedEditions.values()].sort(
    (left, right) =>
      compareStrings(left.playerId, right.playerId) ||
      compareStrings(left.seasonKey, right.seasonKey),
  );
  return {
    rulesVersion: HOOP_LEGACY_OFFSEASON_RULES_VERSION,
    seed: input.seed,
    seasonKey: input.seasonKey,
    nextSeasonKey,
    teams,
    moves,
    retirements,
    freeAgents,
    rookieClass,
    undraftedRookieIds: undrafted
      .filter((player) => !outputPlayerIds.has(player.player.playerId))
      .map((player) => player.player.playerId)
      .sort(compareStrings),
    editions,
    career: careerResult,
  };
}

function validateOutput(teams: readonly HoopLegacyRosterTeam[]): void {
  if (teams.length !== NBA_TEAM_COUNT) {
    fail('team-count', 'hoop legacy offseason output lost a franchise');
  }
  const playerIds = new Set<string>();
  const personIds = new Set<string>();
  for (const team of teams) {
    if (team.roster.length !== HOOP_LEGACY_OFFSEASON_TARGET_ROSTER_SIZE) {
      fail(
        'roster-size',
        `${team.franchiseId} has ${String(team.roster.length)} players after the offseason`,
      );
    }
    if (!hoopLegacyRosterIsLegal(team.roster.map((player) => player.player))) {
      fail('illegal-roster', `${team.franchiseId} lost its legal five-position lineup`);
    }
    for (const player of team.roster) {
      validatePlayer(player, `${team.franchiseId}/${player.player.playerId}`);
      if (playerIds.has(player.player.playerId)) {
        fail('duplicate-player', `hoop legacy offseason output repeats ${player.player.playerId}`);
      }
      playerIds.add(player.player.playerId);
      if (personIds.has(player.personId)) {
        fail('duplicate-person', `hoop legacy offseason output repeats ${player.personId}`);
      }
      personIds.add(player.personId);
    }
  }
}

/** The contract a generated rookie or minimum free agent receives. */
export function hoopLegacyMinimumContract(years = 1): HoopLegacyContract {
  return {
    yearsRemaining: years,
    annualSalary: HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
  };
}
