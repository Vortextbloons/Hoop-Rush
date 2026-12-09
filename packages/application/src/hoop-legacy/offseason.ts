import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION,
  HOOP_LEGACY_OFFSEASON_RULES_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION,
  canPlay,
  canonicalJson,
  hoopLegacyOffseasonCommandSchema,
  hoopLegacyOffseasonCommitInputSchema,
  hoopLegacySeasonEditionSchema,
  franchiseIdSchema,
  idSchema,
  seasonDigestHex,
  seasonKeySchema,
  type FullCourtAvailabilityEntry,
  type FullCourtTeamHealth,
  type HoopLegacyCareer,
  type HoopLegacyCareerRole,
  type HoopLegacyGameFacts,
  type HoopLegacyLeagueAddition,
  type HoopLegacyOffseasonCommand,
  type HoopLegacyOffseasonPlanId,
  type HoopLegacyOffseasonReceipt,
  type HoopLegacyPlayerEdition,
  type HoopLegacyPlayerState,
  type HoopLegacyPlayerTotals,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyRosterLeague,
  type HoopLegacyRosterMoveRecord,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyTeamHealthMap,
  type HoopLegacyTeamState,
  type HoopLegacyTrainingCampOutcome,
  type HoopLegacyTrainingCampSkill,
  type HoopLegacyUniverse,
  type ModernRosterPlayer,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  assertHoopLegacyGameFactsAccounted,
  carryHoopLegacyTeamHealth,
  createHoopLegacyFreeAgentOffers,
  emptyHoopLegacyPlayerTotals,
  hoopLegacyOverallOf,
  hoopLegacyPersonId,
  hoopLegacySeasonDayBase,
  nextHoopLegacySeasonKey,
  projectHoopLegacyOffseasonPlans,
  recoverHoopLegacyTeamHealth,
  resolveHoopLegacyPrimaryPosition,
  resolveHoopLegacyOffseasonPlan,
  runHoopLegacyOffseason,
  type HoopLegacyOffseasonCareer,
  type HoopLegacyOffseasonPlanContext,
  type HoopLegacyOffseasonPlanProjection,
  type HoopLegacyOffseasonResult,
  hoopLegacyPlayerOverall,
  hoopLegacyRosterIsLegal,
  type HoopLegacyOffseasonTrainingCampFacts,
  type HoopLegacyRosterPlayer,
  type HoopLegacyRosterTeam,
} from '@hoop-rush/engine';
import { z } from 'zod';
import { hoopLegacyPinnedPlayerVersionId, toHoopLegacySimulationPlayer } from './game.ts';
import { hoopLegacyInitialSeasonCheckpoint } from './season-game.ts';
import { buildHoopLegacySeasonStatLine } from './season-summary.ts';
import { hoopLegacyUniverseFixtures } from './universe.ts';
import type { HoopLegacySeasonDependencies } from './ports.ts';

export const HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY = 1_000_000;
const HOOP_LEGACY_OFFSEASON_ROOKIE_CONTRACT_YEARS = 3;

const openOffseasonSchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacyOffseasonInput = z.input<typeof openOffseasonSchema>;

export type AdvanceHoopLegacyOffseasonInput = Omit<
  z.input<typeof hoopLegacyOffseasonCommandSchema>,
  'schemaVersion'
>;

export interface HoopLegacyOffseasonSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly seasonKey: string;
  readonly seasonNumber: number;
  readonly edition: HoopLegacySeasonEdition | null;
  readonly career: HoopLegacyCareer | null;
  readonly summary: HoopLegacySeasonSummary | null;
  /** The completed season's saved plan reveal, when one was recorded. */
  readonly trainingCamp: HoopLegacyTrainingCampOutcome | null;
}

export interface HoopLegacyOffseasonPlanOption {
  readonly planId: HoopLegacyOffseasonPlanId;
  readonly label: string;
  readonly summary: string;
  readonly targetedSkills: HoopLegacyOffseasonPlanProjection['targetedSkills'];
  readonly roleRationale: string;
  readonly tradeoff: string;
  readonly recoveryDays: number;
  readonly projectedGrowth: number;
  readonly recommended: boolean;
}

export interface HoopLegacyOffseasonPlansSnapshot {
  readonly universeId: string;
  readonly seasonKey: string;
  readonly playerId: string;
  readonly age: number;
  readonly role: HoopLegacyCareerRole | null;
  readonly health: FullCourtAvailabilityEntry;
  readonly bankedDevelopmentPoints: number;
  readonly options: readonly HoopLegacyOffseasonPlanOption[];
}

export type HoopLegacyOffseasonOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyOffseasonReceipt;
    } & HoopLegacyOffseasonSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
      readonly expectedSeasonKey: string;
      readonly actualSeasonKey: string;
    };

export interface HoopLegacyLeagueHistory {
  readonly universe: HoopLegacyUniverse;
  readonly editions: readonly HoopLegacySeasonEdition[];
}

export interface HoopLegacySeasonHistory {
  readonly seasonKey: string;
  readonly edition: HoopLegacySeasonEdition | null;
  readonly summary: HoopLegacySeasonSummary | null;
  readonly games: readonly HoopLegacyGameFacts[];
}

const openSeasonHistorySchema = z
  .object({
    universeId: idSchema,
    seasonKey: z.string().min(1).max(16),
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();
export type OpenHoopLegacySeasonHistoryInput = z.input<typeof openSeasonHistorySchema>;

export interface HoopLegacyCareerRecapSeason {
  readonly edition: HoopLegacySeasonEdition;
  readonly player: HoopLegacyPlayerEdition;
}

export interface HoopLegacyCareerRecap {
  readonly career: HoopLegacyCareer;
  readonly seasons: readonly HoopLegacyCareerRecapSeason[];
}

function seasonConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}

function zeroTotals(): HoopLegacyPlayerTotals {
  return emptyHoopLegacyPlayerTotals();
}

function addStats(
  totals: HoopLegacyPlayerTotals,
  line: HoopLegacyGameFacts['playerStats']['home'][number],
): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: totals.gamesPlayed + (line.seconds > 0 ? 1 : 0),
    gamesStarted: totals.gamesStarted + (line.started ? 1 : 0),
    seconds: totals.seconds + line.seconds,
    points: totals.points + line.points,
    rebounds: totals.rebounds + line.rebounds,
    offRebounds: totals.offRebounds + line.offRebounds,
    defRebounds: totals.defRebounds + line.defRebounds,
    assists: totals.assists + line.assists,
    steals: totals.steals + line.steals,
    blocks: totals.blocks + line.blocks,
    turnovers: totals.turnovers + line.turnovers,
    fouls: totals.fouls + line.fouls,
    fgm: totals.fgm + line.fgm,
    fga: totals.fga + line.fga,
    tpm: totals.tpm + line.tpm,
    tpa: totals.tpa + line.tpa,
    ftm: totals.ftm + line.ftm,
    fta: totals.fta + line.fta,
  };
}

interface SeasonTotals {
  readonly regular: ReadonlyMap<string, HoopLegacyPlayerTotals>;
  readonly playoffs: ReadonlyMap<string, HoopLegacyPlayerTotals>;
}

/**
 * Recomputes every player's counting totals from the committed compact boxes.
 * The season edition and progression both consume this single derivation.
 */
export function hoopLegacySeasonPlayerTotals(input: {
  readonly universeId: string;
  readonly seasonKey: string;
  readonly regularSeasonGames: readonly HoopLegacyGameFacts[];
  readonly playoffGames: readonly HoopLegacyPlayoffGameFacts[];
}): SeasonTotals {
  if (input.regularSeasonGames.length !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw new Error(
      `hoop legacy: the ${input.seasonKey} regular season has ${String(input.regularSeasonGames.length)} games`,
    );
  }
  const regular = new Map<string, HoopLegacyPlayerTotals>();
  const playoffs = new Map<string, HoopLegacyPlayerTotals>();
  const fixtureIds = new Set<string>();
  for (const raw of input.regularSeasonGames) {
    const facts = assertHoopLegacyGameFactsAccounted(raw);
    if (facts.seasonKey !== input.seasonKey) {
      throw new Error(`hoop legacy: ${facts.fixtureId} belongs to another season`);
    }
    if (fixtureIds.has(facts.fixtureId)) {
      throw new Error(`hoop legacy: regular season repeats ${facts.fixtureId}`);
    }
    fixtureIds.add(facts.fixtureId);
    for (const side of ['home', 'away'] as const) {
      for (const line of facts.playerStats[side]) {
        regular.set(line.playerId, addStats(regular.get(line.playerId) ?? zeroTotals(), line));
      }
    }
  }
  const playoffIds = new Set<string>();
  for (const facts of input.playoffGames) {
    if (facts.seasonKey !== input.seasonKey) {
      throw new Error(`hoop legacy: ${facts.gameId} belongs to another season`);
    }
    if (playoffIds.has(facts.gameId)) {
      throw new Error(`hoop legacy: playoffs repeat ${facts.gameId}`);
    }
    playoffIds.add(facts.gameId);
    for (const side of ['home', 'away'] as const) {
      for (const line of facts.playerStats[side]) {
        playoffs.set(line.playerId, addStats(playoffs.get(line.playerId) ?? zeroTotals(), line));
      }
    }
  }
  return { regular, playoffs };
}

function contractForSourcePlayer(player: {
  readonly contract: {
    readonly value: {
      readonly yearsRemaining: number;
      readonly salaryByYear: readonly number[];
    } | null;
  };
}): { yearsRemaining: number; annualSalary: number } {
  const value = player.contract.value;
  return {
    yearsRemaining: Math.max(1, Math.min(10, value?.yearsRemaining ?? 1)),
    annualSalary: Math.max(
      HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
      value?.salaryByYear[0] ?? HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
    ),
  };
}

function playerStateOf(input: {
  readonly player: HoopLegacyRosterPlayer;
  readonly plan: HoopLegacyPlayerState['development']['plan'];
}): HoopLegacyPlayerState {
  return {
    player: input.player.player,
    personId: input.player.personId,
    age: input.player.age,
    contract: input.player.contract,
    potentialOverall: input.player.potentialOverall ?? null,
    ...(input.player.developmentCaps === undefined
      ? {}
      : { developmentCaps: input.player.developmentCaps }),
    availability: input.player.availability ?? {
      playerId: input.player.player.playerId,
      available: true,
    },
    development: {
      bankedPoints: input.player.bankedDevelopmentPoints ?? 0,
      plan: input.plan,
    },
  };
}

function pinnedPlayerStateOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly franchiseId: string;
  readonly player: ModernRosterPlayer;
}): HoopLegacyPlayerState {
  const simulation = toHoopLegacySimulationPlayer(
    input.player,
    hoopLegacyPinnedPlayerVersionId(input.universe, input.franchiseId, input.player.playerId),
  );
  return {
    player: simulation,
    personId: hoopLegacyPersonId(input.universe.seed, input.player.playerId),
    age: input.player.age,
    contract: contractForSourcePlayer(input.player),
    potentialOverall: null,
    availability: { playerId: input.player.playerId, available: true },
    development: { bankedPoints: 0, plan: null },
  };
}

/** The canonical live row for one overlay addition, as at the first turnover. */
export function hoopLegacyAdditionPlayerStateOf(input: {
  readonly addition: HoopLegacyLeagueAddition;
  readonly age: number;
  readonly potentialOverall: number | null;
}): HoopLegacyPlayerState {
  return {
    player: input.addition.player,
    personId: input.addition.personId,
    age: input.age,
    contract: {
      yearsRemaining:
        input.addition.source === 'draft' ? HOOP_LEGACY_OFFSEASON_ROOKIE_CONTRACT_YEARS : 1,
      annualSalary: HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
    },
    potentialOverall: input.potentialOverall,
    ...(input.addition.developmentCaps === undefined
      ? {}
      : { developmentCaps: input.addition.developmentCaps }),
    availability: { playerId: input.addition.player.playerId, available: true },
    development: { bankedPoints: 0, plan: null },
  };
}

type DraftProspectFacts = ReadonlyMap<
  string,
  { readonly age: number; readonly truePotentialOverall: number }
>;

function overlayTeamStatesOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly additions: readonly HoopLegacyLeagueAddition[];
  readonly draftProspects: DraftProspectFacts;
}): HoopLegacyTeamState[] {
  const additionsByTeam = new Map<string, HoopLegacyLeagueAddition[]>();
  for (const addition of input.additions) {
    const list = additionsByTeam.get(addition.franchiseId) ?? [];
    list.push(addition);
    additionsByTeam.set(addition.franchiseId, list);
  }
  return input.universe.pinnedRoster.franchises.map((franchise) => {
    const roster: HoopLegacyPlayerState[] = franchise.players.map((player) =>
      pinnedPlayerStateOf({ universe: input.universe, franchiseId: franchise.franchiseId, player }),
    );
    for (const addition of additionsByTeam.get(franchise.franchiseId) ?? []) {
      const prospect = input.draftProspects.get(addition.player.playerId);
      roster.push(
        hoopLegacyAdditionPlayerStateOf({
          addition,
          age: prospect?.age ?? 19,
          potentialOverall: prospect?.truePotentialOverall ?? null,
        }),
      );
    }
    return { franchiseId: franchise.franchiseId, roster };
  });
}

function initialLeagueTeams(input: {
  readonly universe: HoopLegacyUniverse;
  readonly draftProspects: DraftProspectFacts;
}): HoopLegacyTeamState[] {
  const teams = overlayTeamStatesOf({
    universe: input.universe,
    additions: input.universe.league?.version === 1 ? input.universe.league.additions : [],
    draftProspects: input.draftProspects,
  });
  for (const team of teams) {
    if (team.roster.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
      throw seasonConflict(
        `hoop legacy: ${team.franchiseId} has ${String(team.roster.length)} players before the offseason`,
      );
    }
  }
  return teams;
}

/**
 * The value the engine offseason uses to choose who gives up a roster spot:
 * overall discounted for age past thirty. A draft-night release must leave a
 * legal five-position lineup, exactly like an offseason cut.
 */
function draftNightReleaseValue(state: HoopLegacyPlayerState): number {
  return hoopLegacyPlayerOverall(state.player) - Math.max(0, state.age - 30) * 1.5;
}

function cutTeamToRosterLimit(input: {
  readonly team: HoopLegacyTeamState;
  readonly additionPlayerIds: ReadonlySet<string>;
  readonly protectedPlayerId: string | null;
  readonly released: HoopLegacyPlayerState[];
}): HoopLegacyTeamState {
  const roster = [...input.team.roster];
  while (roster.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
    const candidates = roster
      .map((state, index) => ({ state, index }))
      .filter((candidate) => candidate.state.player.playerId !== input.protectedPlayerId)
      .sort((left, right) => {
        const leftTier = input.additionPlayerIds.has(left.state.player.playerId) ? 1 : 0;
        const rightTier = input.additionPlayerIds.has(right.state.player.playerId) ? 1 : 0;
        if (leftTier !== rightTier) return leftTier - rightTier;
        const valueDelta = draftNightReleaseValue(left.state) - draftNightReleaseValue(right.state);
        if (valueDelta !== 0) return valueDelta;
        return left.state.player.playerId < right.state.player.playerId ? -1 : 1;
      });
    let removed = false;
    for (const candidate of candidates) {
      const remaining = roster.filter((_, index) => index !== candidate.index);
      if (
        remaining.length >= 5 &&
        hoopLegacyRosterIsLegal(remaining.map((state) => state.player))
      ) {
        roster.splice(candidate.index, 1);
        input.released.push({
          ...candidate.state,
          contract: {
            yearsRemaining: 0,
            annualSalary: candidate.state.contract.annualSalary,
          },
        });
        removed = true;
        break;
      }
    }
    if (!removed) {
      throw seasonConflict(
        `hoop legacy: ${input.team.franchiseId} cannot make room for its draft picks without breaking lineup legality`,
      );
    }
  }
  return { franchiseId: input.team.franchiseId, roster };
}

/**
 * Materializes the canonical league from the pinned roster plus overlay
 * additions, releasing the lowest-value fringe player (never the protected
 * athlete) to draft-night additions whenever a team would pass the roster
 * cap. Released players stay in the free-agent pool; no pinned fact changes.
 */
export function hoopLegacyCanonicalLeagueOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly additions: readonly HoopLegacyLeagueAddition[];
  readonly draftProspects: DraftProspectFacts;
  readonly protectedPlayerId?: string | null;
  readonly extraFreeAgents?: readonly HoopLegacyPlayerState[];
}): HoopLegacyRosterLeague {
  const teams = overlayTeamStatesOf(input);
  const additionPlayerIds = new Set(input.additions.map((addition) => addition.player.playerId));
  const released: HoopLegacyPlayerState[] = [];
  const nextTeams = teams.map((team) =>
    cutTeamToRosterLimit({
      team,
      additionPlayerIds,
      protectedPlayerId: input.protectedPlayerId ?? null,
      released,
    }),
  );
  return {
    version: 2,
    teams: nextTeams,
    freeAgents: [...released, ...(input.extraFreeAgents ?? [])],
  };
}

function canonicalTeamsOf(universe: HoopLegacyUniverse): HoopLegacyTeamState[] {
  if (universe.league?.version === 2) return [...universe.league.teams];
  return [];
}

function roleOfControlled(
  universe: HoopLegacyUniverse,
  playerId: string,
): HoopLegacyCareerRole | null {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'active') return null;
  return career.controlledPlayerId === playerId ? career.role : null;
}

function engineTeamsOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly teams: readonly HoopLegacyTeamState[];
  readonly totals: SeasonTotals;
}): HoopLegacyRosterTeam[] {
  return input.teams.map((team) => ({
    franchiseId: team.franchiseId,
    roster: team.roster.map((state) => {
      const regularSeason = input.totals.regular.get(state.player.playerId) ?? zeroTotals();
      const playoffs = input.totals.playoffs.get(state.player.playerId);
      return {
        player: state.player,
        personId: state.personId,
        age: state.age,
        contract: state.contract,
        seasonStats: regularSeason,
        ...(playoffs === undefined ? {} : { playoffStats: playoffs }),
        role: roleOfControlled(input.universe, state.player.playerId),
        ...(state.potentialOverall === null ? {} : { potentialOverall: state.potentialOverall }),
        ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
        bankedDevelopmentPoints: state.development.bankedPoints,
        availability: state.availability ?? {
          playerId: state.player.playerId,
          available: true,
        },
      };
    }),
  }));
}

function careerInputOf(
  universe: HoopLegacyUniverse,
  command: HoopLegacyOffseasonCommand,
): HoopLegacyOffseasonCareer | null {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'active') return null;
  if (command.career === null) {
    return { playerId: career.controlledPlayerId, personId: career.controlledPersonId };
  }
  return {
    playerId: career.controlledPlayerId,
    personId: career.controlledPersonId,
    voluntaryRetirement: command.career.voluntaryRetirement,
    developmentPlan: command.career.developmentPlan,
    offseasonPlan: command.career.plan ?? null,
    manualUpgrade: command.career.manualUpgrade,
    contractChoice: command.career.contractChoice,
  };
}

function placementAfterOffseason(input: {
  readonly career: HoopLegacyCareer;
  readonly franchiseId: string;
}): HoopLegacyCareer['placement'] {
  const franchiseId = franchiseIdSchema.parse(input.franchiseId);
  const previous = input.career.placement;
  if (previous?.kind === 'drafted') {
    return {
      kind: 'drafted',
      pick: previous.pick,
      round: previous.round,
      franchiseId,
    };
  }
  if (previous?.kind === 'free-agent') {
    return { kind: 'free-agent', franchiseId };
  }
  return {
    kind: 'signed',
    franchiseId,
    contractKind: previous?.kind === 'signed' ? previous.contractKind : ('two-way' as const),
  };
}

function careerAfterOffseason(input: {
  readonly career: HoopLegacyCareer;
  readonly result: HoopLegacyOffseasonResult;
  readonly completedSeasonKey: string;
  readonly committedAtIso: string;
}): HoopLegacyCareer {
  const result = input.result.career;
  if (result === null) {
    /**
     * Retired and unsigned careers do not participate in the engine turnover.
     * Keep their saved identity so the league can continue without a controlled
     * athlete instead of failing the offseason.
     */
    if (input.career.status !== 'active') return input.career;
    throw new Error('hoop legacy: the offseason lost the controlled career');
  }
  if (result.retirement !== null) {
    return {
      ...input.career,
      status: 'retired',
      placement: null,
      role: null,
      pendingOffers: [],
      freeAgentOffers: [],
      retirement: {
        seasonKey: seasonKeySchema.parse(input.completedSeasonKey),
        reason: result.retirement.reason,
        age: result.retirement.age,
        overall: result.retirement.overall,
        franchiseId: franchiseIdSchema.parse(result.retirement.franchiseId),
        retiredAtIso: input.committedAtIso,
      },
    };
  }
  if (result.franchiseId === null) {
    return {
      ...input.career,
      status: 'free-agent',
      placement: null,
      role: null,
      pendingOffers: [],
      freeAgentOffers: [...(result.freeAgentOffers ?? [])],
      retirement: null,
    };
  }
  return {
    ...input.career,
    status: 'active',
    placement: placementAfterOffseason({
      career: input.career,
      franchiseId: result.franchiseId,
    }),
    role: result.role,
    pendingOffers: [],
    freeAgentOffers: [],
    retirement: null,
    ...(result.playerVersionId === undefined
      ? {}
      : { controlledPlayerVersionId: result.playerVersionId }),
  };
}

function editionIdOf(universeId: string, seasonKey: string): string {
  return idSchema.parse(
    `hl-season-edition-${seasonDigestHex(
      `hoop-legacy-season-edition-v1\u0000${universeId}\u0000${seasonKey}`,
    )}`,
  );
}

function movesOf(
  seasonKey: string,
  moves: HoopLegacyOffseasonResult['moves'],
): HoopLegacyRosterMoveRecord[] {
  return moves.map((move) => ({
    seasonKey: seasonKey as HoopLegacyRosterMoveRecord['seasonKey'],
    kind: move.kind,
    playerId: move.playerId,
    personId: move.personId,
    fromFranchiseId: move.fromFranchiseId as HoopLegacyRosterMoveRecord['fromFranchiseId'],
    toFranchiseId: move.toFranchiseId as HoopLegacyRosterMoveRecord['toFranchiseId'],
    contract: move.contract,
    reason: move.reason,
  }));
}

function editionOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly seasonNumber: number;
  readonly summary: HoopLegacySeasonSummary;
  readonly result: HoopLegacyOffseasonResult;
  readonly committedAtIso: string;
  readonly trainingCamp: HoopLegacyTrainingCampOutcome | null;
}): HoopLegacySeasonEdition {
  const parsed = {
    schemaVersion: 1,
    editionId: editionIdOf(input.universe.universeId, input.universe.seasonKey),
    universeId: input.universe.universeId,
    seasonKey: input.universe.seasonKey,
    seasonNumber: input.seasonNumber,
    nextSeasonKey: input.result.nextSeasonKey,
    completedAtIso: input.committedAtIso,
    summaryId: input.summary.summaryId,
    championFranchiseId: input.summary.championFranchiseId,
    runnerUpFranchiseId: input.summary.runnerUpFranchiseId,
    editions: input.result.editions,
    moves: movesOf(input.universe.seasonKey, input.result.moves),
    rookies: input.result.rookieClass.map((prospect) => ({
      playerId: prospect.player.playerId,
      displayName: prospect.player.displayName,
      overall: prospect.overall,
      potentialOverall: prospect.truePotentialOverall,
      age: prospect.age,
      ...(prospect.developmentCaps === undefined
        ? {}
        : { developmentCaps: prospect.developmentCaps }),
    })),
    retirements: input.result.retirements.map((retirement) => ({
      playerId: retirement.playerId,
      personId: retirement.personId,
      franchiseId:
        retirement.franchiseId as HoopLegacySeasonEdition['retirements'][number]['franchiseId'],
      age: retirement.age,
      overall: retirement.overall,
      reason: retirement.reason,
      seasonKey: input.universe.seasonKey,
      contract: retirement.contract,
    })),
    freeAgentIds: input.result.freeAgents.map((player) => player.player.playerId),
    ...(input.trainingCamp === null ? {} : { trainingCamp: input.trainingCamp }),
  };
  return hoopLegacySeasonEditionSchema.parse(parsed);
}

async function allSeasonFacts(
  universeId: string,
  seasonKey: string,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyGameFacts[]> {
  const facts: HoopLegacyGameFacts[] = [];
  for (let offset = 0; offset < HOOP_LEGACY_SEASON_FIXTURE_COUNT; offset += 100) {
    const page = await dependencies.repository.listGameFacts(
      universeId,
      offset,
      Math.min(100, HOOP_LEGACY_SEASON_FIXTURE_COUNT - offset),
      seasonKey,
    );
    facts.push(...page);
    if (page.length === 0) break;
  }
  if (facts.length !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw seasonConflict(
      `hoop legacy: the ${seasonKey} regular season has ${String(facts.length)} stored games`,
    );
  }
  return facts;
}

type HealthRows = Readonly<Record<string, FullCourtTeamHealth>>;

function healthMapOf(health: HoopLegacyTeamHealthMap | undefined): HealthRows | undefined {
  return health;
}

function availableFromDayOf(
  health: HealthRows | undefined,
  franchiseId: string | null,
  playerId: string,
): number | null {
  if (franchiseId === null) return null;
  const row = health?.[franchiseId];
  if (row === undefined) return null;
  const entry = Object.entries(row.players).find(([id]) => id === playerId);
  return entry?.[1].availableFromDay ?? null;
}

function availabilityFromHealth(input: {
  readonly health: HealthRows | undefined;
  readonly franchiseId: string | null;
  readonly playerId: string;
  readonly day: number;
}): FullCourtAvailabilityEntry {
  if (input.franchiseId === null) {
    return { playerId: input.playerId, available: true };
  }
  const availableFromDay = availableFromDayOf(input.health, input.franchiseId, input.playerId);
  if (availableFromDay !== null && availableFromDay > input.day) {
    return { playerId: input.playerId, available: false, reason: 'injury' };
  }
  return { playerId: input.playerId, available: true };
}

function depthContextOf(input: {
  readonly teams: readonly HoopLegacyRosterTeam[];
  readonly franchiseId: string | null;
  readonly player: SimulationPlayer;
  /** The athlete's explicit saved primary; validated against the playable set. */
  readonly primaryPosition?: SimulationPlayer['positions'][number];
}): {
  readonly depthRank: number | null;
  readonly playersAheadAtPosition: number;
} {
  if (input.franchiseId === null) return { depthRank: null, playersAheadAtPosition: 0 };
  const team = input.teams.find((candidate) => candidate.franchiseId === input.franchiseId);
  if (team === undefined) return { depthRank: null, playersAheadAtPosition: 0 };
  const primary =
    resolveHoopLegacyPrimaryPosition(input.player.positions, input.primaryPosition) ?? 'SF';
  const overall = hoopLegacyOverallOf(input.player.ratings, input.player.positions);
  const playersAheadAtPosition = team.roster.filter(
    (candidate) =>
      candidate.player.playerId !== input.player.playerId &&
      canPlay(candidate.player.positions, primary) &&
      hoopLegacyOverallOf(candidate.player.ratings, candidate.player.positions) > overall,
  ).length;
  return { depthRank: playersAheadAtPosition + 1, playersAheadAtPosition };
}

function trainingCampOutcomeOf(input: {
  readonly facts: HoopLegacyOffseasonTrainingCampFacts;
  readonly definition: ReturnType<typeof resolveHoopLegacyOffseasonPlan>['definition'];
  readonly playerBefore: HoopLegacyRosterPlayer;
  readonly healthBefore: FullCourtAvailabilityEntry;
  readonly healthAfter: FullCourtAvailabilityEntry;
  readonly recoveryDays: number;
  readonly roleBefore: HoopLegacyCareerRole | null;
  readonly roleAfter: HoopLegacyCareerRole | null;
  readonly team: ReturnType<typeof depthContextOf> & { readonly franchiseId: string | null };
}): HoopLegacyTrainingCampOutcome {
  const changes = new Map(input.facts.ratingChanges.map((change) => [change.rating, change]));
  const targetedSkills: HoopLegacyTrainingCampSkill[] = input.facts.targetedSkills.map((rating) => {
    const before = input.playerBefore.player.ratings[rating];
    const cap = input.playerBefore.developmentCaps?.[rating] ?? 100;
    return {
      rating,
      before,
      after: changes.get(rating)?.after ?? before,
      cap,
      headroomBefore: Math.max(0, cap - before),
    };
  });
  return {
    catalogVersion: HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION,
    plan: input.facts.plan,
    targetedSkills,
    ratingChanges: input.facts.ratingChanges.map((change) => ({ ...change })),
    overallBefore: input.facts.overallBefore,
    overallAfter: input.facts.overallAfter,
    ageBefore: input.facts.ageBefore,
    ageAfter: input.facts.ageAfter,
    development: {
      pointsEarned: input.facts.developmentPointsEarned,
      pointsSpent: input.facts.developmentPointsSpent,
      pointsRemaining: input.facts.developmentPointsRemaining,
    },
    healthBefore: input.healthBefore,
    healthAfter: input.healthAfter,
    recoveryDays: input.recoveryDays,
    roleBefore: input.roleBefore,
    roleAfter: input.roleAfter,
    team: {
      franchiseId:
        input.team.franchiseId === null ? null : franchiseIdSchema.parse(input.team.franchiseId),
      depthRank: input.team.depthRank,
      playersAheadAtPosition: input.team.playersAheadAtPosition,
    },
    rationale: input.definition.roleRationale,
    tradeoff: input.definition.tradeoff,
  };
}

function snapshotOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly edition: HoopLegacySeasonEdition | null;
  readonly summary: HoopLegacySeasonSummary | null;
  readonly trainingCamp: HoopLegacyTrainingCampOutcome | null;
}): HoopLegacyOffseasonSnapshot {
  return {
    universe: input.universe,
    checkpoint: input.checkpoint,
    seasonKey: input.universe.seasonKey,
    seasonNumber: input.universe.seasonNumber ?? 1,
    edition: input.edition,
    career: input.universe.career ?? null,
    summary: input.summary,
    trainingCamp: input.trainingCamp,
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: HoopLegacySeasonDependencies,
  completedSeasonKey?: string,
): Promise<HoopLegacyOffseasonSnapshot> {
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  const checkpoint = await dependencies.repository.openSeason(universeId);
  if (checkpoint === null) {
    throw new Error(`hoop legacy: universe ${universeId} lost its season checkpoint`);
  }
  const edition = await dependencies.repository.getSeasonEdition(universeId, universe.seasonKey);
  const completedEdition =
    completedSeasonKey === undefined
      ? null
      : await dependencies.repository.getSeasonEdition(universeId, completedSeasonKey);
  return snapshotOf({
    universe,
    checkpoint,
    edition,
    summary: null,
    trainingCamp: completedEdition?.trainingCamp ?? null,
  });
}

/**
 * Commits one season turnover atomically: derives every player's real totals
 * from the saved boxes, runs the engine offseason against the canonical live
 * league, stores the immutable completed-season edition, and starts the next
 * season at fixture zero.
 */
export async function advanceHoopLegacyOffseason(
  input: AdvanceHoopLegacyOffseasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyOffseasonOutcome> {
  const command = hoopLegacyOffseasonCommandSchema.parse({
    schemaVersion: HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION,
    ...input,
  });
  const stored = await dependencies.repository.getOffseasonCommand(command.commandId);
  if (stored !== null) {
    if (canonicalJson(stored.command) !== canonicalJson(command)) {
      throw seasonConflict(
        `hoop legacy: command ${command.commandId} was reused with a different offseason request`,
      );
    }
    return {
      kind: 'replayed',
      receipt: stored.receipt,
      ...(await reloadSnapshot(command.universeId, dependencies, command.expectedSeasonKey)),
    };
  }

  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
      expectedSeasonKey: command.expectedSeasonKey,
      actualSeasonKey: universe.seasonKey,
    };
  }
  if (universe.seasonKey !== command.expectedSeasonKey) {
    throw seasonConflict('hoop legacy: the offseason command names a different season');
  }
  const checkpoint = await dependencies.repository.openSeason(command.universeId);
  if (checkpoint === null || checkpoint.stage !== 'complete') {
    throw seasonConflict('hoop legacy: the season must be complete before the offseason');
  }
  const checkpointHealth = healthMapOf(checkpoint.health);
  const summary = await dependencies.repository.getSeasonSummary(
    command.universeId,
    universe.seasonKey,
  );
  if (summary === null) {
    throw seasonConflict('hoop legacy: the completed season has no recap');
  }
  const career = universe.career ?? null;
  if (command.career !== null && (career === null || career.status !== 'active')) {
    throw seasonConflict('hoop legacy: this career cannot make offseason choices');
  }
  if (command.career?.voluntaryRetirement === true && career === null) {
    throw seasonConflict('hoop legacy: this universe has no controlled athlete to retire');
  }

  const regularSeasonGames = await allSeasonFacts(
    command.universeId,
    universe.seasonKey,
    dependencies,
  );
  const playoffGames = await dependencies.repository.listPlayoffGames(
    command.universeId,
    universe.seasonKey,
  );
  const totals = hoopLegacySeasonPlayerTotals({
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    regularSeasonGames,
    playoffGames,
  });

  let teams = canonicalTeamsOf(universe);
  if (teams.length === 0) {
    const draft =
      career === null
        ? null
        : await dependencies.repository.getDraft(universe.universeId, career.draftId);
    const prospects = new Map(
      (draft?.prospects ?? []).map((prospect) => [
        prospect.prospectId,
        { age: prospect.age, truePotentialOverall: prospect.truePotentialOverall },
      ]),
    );
    teams = initialLeagueTeams({ universe, draftProspects: prospects });
  }
  if (teams.length !== universe.pinnedRoster.franchises.length) {
    throw seasonConflict('hoop legacy: canonical league does not match the pinned field');
  }

  const engineTeams = engineTeamsOf({ universe, teams, totals });
  const nextSeasonKey = nextHoopLegacySeasonKey(universe.seasonKey);
  const planEffect =
    command.career?.plan == null ? null : resolveHoopLegacyOffseasonPlan(command.career.plan);
  const controlledInputTeam =
    career === null
      ? undefined
      : engineTeams.find((team) =>
          team.roster.some((player) => player.player.playerId === career.controlledPlayerId),
        );
  const controlledInputPlayer =
    career === null
      ? undefined
      : controlledInputTeam?.roster.find(
          (player) => player.player.playerId === career.controlledPlayerId,
        );
  const controlledFranchiseId = controlledInputTeam?.franchiseId ?? null;
  const healthBeforeDay =
    controlledFranchiseId === null
      ? 0
      : (checkpointHealth?.[controlledFranchiseId]?.throughDay ?? 0);
  const healthBefore =
    career === null
      ? null
      : availabilityFromHealth({
          health: checkpointHealth,
          franchiseId: controlledFranchiseId,
          playerId: career.controlledPlayerId,
          day: healthBeforeDay,
        });
  const recoveredHealth =
    career !== null && planEffect !== null && planEffect.recoveryDays > 0
      ? recoverHoopLegacyTeamHealth({
          previous: checkpointHealth ?? {},
          playerId: career.controlledPlayerId,
          recoveryDays: planEffect.recoveryDays,
        })
      : (checkpointHealth ?? {});
  const result = runHoopLegacyOffseason({
    seed: universe.seed,
    seasonKey: universe.seasonKey,
    teams: engineTeams,
    career: careerInputOf(universe, command),
    trades: command.trades,
    waivers: command.waivers,
    dataVersion: universe.source.dataVersion,
  });
  if (result.nextSeasonKey !== nextSeasonKey) {
    throw new Error('hoop legacy: the engine offseason produced an unexpected season');
  }

  const owners = new Map<string, string>();
  for (const team of result.teams) {
    for (const player of team.roster) {
      owners.set(player.player.playerId, team.franchiseId);
    }
  }
  let nextCareer =
    career === null
      ? null
      : careerAfterOffseason({
          career,
          result,
          completedSeasonKey: universe.seasonKey,
          committedAtIso: command.committedAtIso,
        });
  if (nextCareer !== null && nextCareer.status === 'active') {
    const owner = nextCareer.placement?.franchiseId ?? null;
    if (owner === null || owners.get(nextCareer.controlledPlayerId) !== owner) {
      throw new Error('hoop legacy: the controlled athlete is missing from the next roster');
    }
  }
  const previousFreeAgent =
    career?.status === 'free-agent' && universe.league?.version === 2
      ? (universe.league.freeAgents.find(
          (candidate) => candidate.player.playerId === career.controlledPlayerId,
        ) ?? null)
      : null;
  const controlledInEngineResult =
    career !== null &&
    (result.teams.some((team) =>
      team.roster.some((player) => player.player.playerId === career.controlledPlayerId),
    ) ||
      result.freeAgents.some((player) => player.player.playerId === career.controlledPlayerId));
  if (
    nextCareer !== null &&
    nextCareer.status === 'free-agent' &&
    !controlledInEngineResult &&
    previousFreeAgent === null
  ) {
    throw new Error('hoop legacy: the free-agent athlete is missing from the market');
  }

  const seasonNumber = universe.seasonNumber ?? 1;
  const nextSeasonNumber = seasonNumber + 1;
  const nextDayBase = hoopLegacySeasonDayBase(nextSeasonNumber);
  const carriedHealth = carryHoopLegacyTeamHealth({
    previous: recoveredHealth,
    teams: result.teams.map((team) => ({
      franchiseId: team.franchiseId,
      playerIds: team.roster.map((player) => player.player.playerId),
    })),
    nextDayOffset: nextDayBase,
  });
  const healthAfter =
    career === null
      ? null
      : availabilityFromHealth({
          health: carriedHealth,
          franchiseId: controlledFranchiseId,
          playerId: career.controlledPlayerId,
          day: nextDayBase,
        });
  const nextTeams: HoopLegacyTeamState[] = result.teams.map((team) => ({
    franchiseId: franchiseIdSchema.parse(team.franchiseId),
    roster: team.roster.map((player) => {
      const state = playerStateOf({ player, plan: command.career?.developmentPlan ?? null });
      if (career !== null && player.player.playerId === career.controlledPlayerId) {
        return { ...state, availability: healthAfter ?? state.availability };
      }
      return state;
    }),
  }));
  /**
   * An unsigned athlete spends the season outside the league: the engine pool
   * never saw them, so preserve their saved identity one year older with a
   * fresh deterministic market instead of dropping them from free agency.
   */
  const preservedFreeAgent =
    nextCareer?.status === 'free-agent' && !controlledInEngineResult && previousFreeAgent !== null
      ? {
          ...previousFreeAgent,
          age: previousFreeAgent.age + 1,
          contract: {
            yearsRemaining: 0,
            annualSalary: previousFreeAgent.contract.annualSalary,
          },
          availability: healthAfter ?? previousFreeAgent.availability,
        }
      : null;
  if (nextCareer !== null && preservedFreeAgent !== null) {
    nextCareer = {
      ...nextCareer,
      freeAgentOffers: createHoopLegacyFreeAgentOffers({
        seed: universe.seed,
        seasonKey: nextSeasonKey,
        player: { player: preservedFreeAgent.player, age: preservedFreeAgent.age },
        teams: result.teams.map((team) => ({
          franchiseId: team.franchiseId,
          roster: team.roster.map((player) => ({ player: player.player, age: player.age })),
        })),
      }).map((offer) => ({ ...offer, role: { ...offer.role } })),
    };
  }
  const nextLeague = {
    version: 2 as const,
    teams: nextTeams,
    freeAgents: [
      ...result.freeAgents.map((player) => {
        const state = playerStateOf({ player, plan: null });
        if (career !== null && player.player.playerId === career.controlledPlayerId) {
          return { ...state, availability: healthAfter ?? state.availability };
        }
        return state;
      }),
      ...(preservedFreeAgent === null ? [] : [preservedFreeAgent]),
    ],
  };
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + 1,
    seasonKey: nextSeasonKey,
    seasonNumber: nextSeasonNumber,
    nextFixtureIndex: 0,
    league: nextLeague,
    ...(career === null ? {} : { career: nextCareer }),
    fixtures: hoopLegacyUniverseFixtures({
      seed: universe.seed,
      pinnedRoster: universe.pinnedRoster,
      seasonKey: nextSeasonKey,
    }),
  };
  const nextCheckpoint = hoopLegacyInitialSeasonCheckpoint(
    { universeId: universe.universeId, seasonKey: nextSeasonKey },
    command.committedAtIso,
    carriedHealth,
  );
  const campFacts = result.career?.trainingCamp ?? null;
  const controlledResultPlayer =
    career === null
      ? undefined
      : (result.teams
          .flatMap((team) => team.roster)
          .find((player) => player.player.playerId === career.controlledPlayerId) ??
        result.freeAgents.find((player) => player.player.playerId === career.controlledPlayerId));
  const outcomeFranchiseId =
    nextCareer?.placement?.franchiseId ?? result.career?.franchiseId ?? null;
  const depthContext =
    nextCareer?.status === 'active' && controlledResultPlayer !== undefined
      ? depthContextOf({
          teams: result.teams,
          franchiseId: outcomeFranchiseId,
          player: controlledResultPlayer.player,
          ...(career?.primaryPosition === undefined
            ? {}
            : { primaryPosition: career.primaryPosition }),
        })
      : { depthRank: null, playersAheadAtPosition: 0 };
  const beforeReturn =
    career === null
      ? null
      : availableFromDayOf(checkpointHealth, controlledFranchiseId, career.controlledPlayerId);
  const afterReturn =
    career === null
      ? null
      : availableFromDayOf(carriedHealth, controlledFranchiseId, career.controlledPlayerId);
  const recoveryDays =
    beforeReturn !== null && beforeReturn > nextDayBase
      ? Math.max(0, beforeReturn - (afterReturn ?? nextDayBase))
      : 0;
  const trainingCamp =
    campFacts === null ||
    planEffect === null ||
    career === null ||
    controlledInputPlayer === undefined ||
    healthBefore === null ||
    healthAfter === null
      ? null
      : trainingCampOutcomeOf({
          facts: campFacts,
          definition: planEffect.definition,
          playerBefore: controlledInputPlayer,
          healthBefore,
          healthAfter,
          recoveryDays,
          roleBefore: career.role,
          roleAfter: nextCareer?.role ?? null,
          team: { franchiseId: outcomeFranchiseId, ...depthContext },
        });
  const edition = editionOf({
    universe,
    seasonNumber,
    summary,
    result,
    committedAtIso: command.committedAtIso,
    trainingCamp,
  });
  const commit = hoopLegacyOffseasonCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    checkpoint: nextCheckpoint,
    edition,
  });
  try {
    const commitResult = await dependencies.repository.commitOffseason(commit);
    return {
      kind: commitResult.status,
      receipt: commitResult.receipt,
      ...(await reloadSnapshot(command.universeId, dependencies, command.expectedSeasonKey)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await dependencies.repository.open(command.universeId);
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
      expectedSeasonKey: command.expectedSeasonKey,
      actualSeasonKey: latest?.seasonKey ?? universe.seasonKey,
    };
  }
}

/** Reopens the active league and its completed-season editions. */
export async function openHoopLegacyLeagueHistory(
  input: OpenHoopLegacyOffseasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyLeagueHistory | null> {
  const parsed = openOffseasonSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const editions = await dependencies.repository.listSeasonEditions(parsed.universeId, 0, 50);
  return { universe, editions };
}

/** Reopens one historical season with bounded game and recap reads. */
export async function openHoopLegacySeasonHistory(
  input: OpenHoopLegacySeasonHistoryInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonHistory | null> {
  const parsed = openSeasonHistorySchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const [edition, summary, games] = await Promise.all([
    dependencies.repository.getSeasonEdition(parsed.universeId, parsed.seasonKey),
    dependencies.repository.getSeasonSummary(parsed.universeId, parsed.seasonKey),
    dependencies.repository.listGameFacts(
      parsed.universeId,
      parsed.offset ?? 0,
      parsed.limit ?? 50,
      parsed.seasonKey,
    ),
  ]);
  return { seasonKey: parsed.seasonKey, edition, summary, games };
}

/** Reopens the controlled career and the persisted per-season editions. */
export async function openHoopLegacyCareerRecap(
  input: OpenHoopLegacyOffseasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyCareerRecap | null> {
  const parsed = openOffseasonSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const career = universe.career ?? null;
  if (career === null) return null;
  const editions = await dependencies.repository.listSeasonEditions(parsed.universeId, 0, 50);
  return {
    career,
    seasons: editions.flatMap((edition) => {
      const player = edition.editions.find(
        (candidate) => candidate.playerId === career.controlledPlayerId,
      );
      return player === undefined ? [] : [{ edition, player }];
    }),
  };
}

/** Reopens one immutable season edition. */
export async function openHoopLegacySeasonEdition(
  input: { readonly universeId: string; readonly seasonKey: string },
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonEdition | null> {
  return dependencies.repository.getSeasonEdition(input.universeId, input.seasonKey);
}

/**
 * Reads the saved offseason review and projects the context-driven plan
 * options. It uses the completed season's real role, box totals, health, caps,
 * banked points, and current roster depth; it never mutates or simulates.
 */
export async function openHoopLegacyOffseasonPlans(
  input: OpenHoopLegacyOffseasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyOffseasonPlansSnapshot | null> {
  const parsed = openOffseasonSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const career = universe.career ?? null;
  if (career === null || career.status === 'retired' || career.status === 'awaiting-signing') {
    return null;
  }
  const checkpoint = await dependencies.repository.openSeason(parsed.universeId);
  if (
    checkpoint === null ||
    checkpoint.stage !== 'complete' ||
    checkpoint.seasonKey !== universe.seasonKey
  ) {
    return null;
  }
  const checkpointHealth = healthMapOf(checkpoint.health);
  const seasonRead = await dependencies.repository.readPlayerSeasonFacts(
    parsed.universeId,
    career.controlledPlayerId,
  );
  const statLine =
    seasonRead === null || seasonRead.universe.seasonKey !== universe.seasonKey
      ? null
      : buildHoopLegacySeasonStatLine({
          universe: seasonRead.universe,
          regularSeasonGames: seasonRead.regularSeasonGames,
          playoffGames: seasonRead.playoffGames,
        });

  let teams = canonicalTeamsOf(universe);
  if (teams.length === 0) {
    const draft = await dependencies.repository.getDraft(universe.universeId, career.draftId);
    const prospects = new Map(
      (draft?.prospects ?? []).map((prospect) => [
        prospect.prospectId,
        { age: prospect.age, truePotentialOverall: prospect.truePotentialOverall },
      ]),
    );
    teams = initialLeagueTeams({ universe, draftProspects: prospects });
  }
  const teamState = teams.find((team) =>
    team.roster.some((player) => player.player.playerId === career.controlledPlayerId),
  );
  const state =
    teamState?.roster.find((player) => player.player.playerId === career.controlledPlayerId) ??
    (universe.league?.version === 2
      ? universe.league.freeAgents.find(
          (player) => player.player.playerId === career.controlledPlayerId,
        )
      : undefined);
  if (state === undefined) return null;

  const franchiseId = teamState?.franchiseId ?? null;
  const healthDay = franchiseId === null ? 0 : (checkpointHealth?.[franchiseId]?.throughDay ?? 0);
  const health = availabilityFromHealth({
    health: checkpointHealth,
    franchiseId,
    playerId: career.controlledPlayerId,
    day: healthDay,
  });
  const openerDay = hoopLegacySeasonDayBase((universe.seasonNumber ?? 1) + 1);
  const availableFromDay = availableFromDayOf(
    checkpointHealth,
    franchiseId,
    career.controlledPlayerId,
  );
  const injuryDaysRemaining =
    availableFromDay === null ? 0 : Math.max(0, availableFromDay - openerDay);
  const context: HoopLegacyOffseasonPlanContext = {
    player: state.player,
    ...(career.primaryPosition === undefined ? {} : { primaryPosition: career.primaryPosition }),
    age: state.age,
    role: career.role,
    availability: health,
    injuryDaysRemaining,
    ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
    bankedDevelopmentPoints: state.development.bankedPoints,
    ...(statLine === null ? {} : { seasonStats: statLine.regularSeason }),
    teamRoster:
      teamState?.roster
        .map((player) => player.player)
        .filter((player) => player.playerId !== career.controlledPlayerId) ?? [],
  };
  return {
    universeId: parsed.universeId,
    seasonKey: universe.seasonKey,
    playerId: career.controlledPlayerId,
    age: state.age,
    role: career.role,
    health,
    bankedDevelopmentPoints: state.development.bankedPoints,
    options: projectHoopLegacyOffseasonPlans(context).map((option) => ({ ...option })),
  };
}

export const HOOP_LEGACY_OFFSEASON_COMMAND_VERSION = HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION;
export const HOOP_LEGACY_OFFSEASON_VERSION = HOOP_LEGACY_OFFSEASON_RULES_VERSION;
