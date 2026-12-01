import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION,
  HOOP_LEGACY_OFFSEASON_RULES_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  canonicalJson,
  hoopLegacyOffseasonCommandSchema,
  hoopLegacyOffseasonCommitInputSchema,
  hoopLegacySeasonEditionSchema,
  franchiseIdSchema,
  idSchema,
  seasonDigestHex,
  seasonKeySchema,
  type HoopLegacyCareer,
  type HoopLegacyCareerRole,
  type HoopLegacyGameFacts,
  type HoopLegacyLeagueAddition,
  type HoopLegacyOffseasonCommand,
  type HoopLegacyOffseasonReceipt,
  type HoopLegacyPlayerEdition,
  type HoopLegacyPlayerState,
  type HoopLegacyPlayerTotals,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyRosterMoveRecord,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyTeamState,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  assertHoopLegacyGameFactsAccounted,
  carryHoopLegacyTeamHealth,
  emptyHoopLegacyPlayerTotals,
  hoopLegacyPersonId,
  hoopLegacySeasonDayBase,
  nextHoopLegacySeasonKey,
  runHoopLegacyOffseason,
  type HoopLegacyOffseasonCareer,
  type HoopLegacyOffseasonResult,
  type HoopLegacyRosterPlayer,
  type HoopLegacyRosterTeam,
} from '@hoop-rush/engine';
import { z } from 'zod';
import { hoopLegacyPinnedPlayerVersionId, toHoopLegacySimulationPlayer } from './game.ts';
import { hoopLegacyInitialSeasonCheckpoint } from './season-game.ts';
import { hoopLegacyUniverseFixtures } from './universe.ts';
import type { HoopLegacySeasonDependencies } from './ports.ts';

const HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY = 1_000_000;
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

function initialLeagueTeams(input: {
  readonly universe: HoopLegacyUniverse;
  readonly draftProspects: ReadonlyMap<
    string,
    { readonly age: number; readonly truePotentialOverall: number }
  >;
}): HoopLegacyTeamState[] {
  const additionsByTeam = new Map<string, HoopLegacyLeagueAddition[]>();
  for (const addition of input.universe.league?.version === 1
    ? input.universe.league.additions
    : []) {
    const list = additionsByTeam.get(addition.franchiseId) ?? [];
    list.push(addition);
    additionsByTeam.set(addition.franchiseId, list);
  }
  return input.universe.pinnedRoster.franchises.map((franchise) => {
    const roster: HoopLegacyPlayerState[] = franchise.players.map((player) => {
      const simulation = toHoopLegacySimulationPlayer(
        player,
        hoopLegacyPinnedPlayerVersionId(input.universe, franchise.franchiseId, player.playerId),
      );
      return {
        player: simulation,
        personId: hoopLegacyPersonId(input.universe.seed, player.playerId),
        age: player.age,
        contract: contractForSourcePlayer(player),
        potentialOverall: null,
        availability: { playerId: player.playerId, available: true },
        development: { bankedPoints: 0, plan: null },
      };
    });
    for (const addition of additionsByTeam.get(franchise.franchiseId) ?? []) {
      const prospect = input.draftProspects.get(addition.player.playerId);
      roster.push({
        player: addition.player,
        personId: addition.personId,
        age: prospect?.age ?? 19,
        contract: {
          yearsRemaining:
            addition.source === 'draft' ? HOOP_LEGACY_OFFSEASON_ROOKIE_CONTRACT_YEARS : 1,
          annualSalary: HOOP_LEGACY_OFFSEASON_MINIMUM_SALARY,
        },
        potentialOverall: prospect?.truePotentialOverall ?? null,
        ...(addition.developmentCaps === undefined
          ? {}
          : { developmentCaps: addition.developmentCaps }),
        availability: { playerId: addition.player.playerId, available: true },
        development: { bankedPoints: 0, plan: null },
      });
    }
    if (roster.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
      throw seasonConflict(
        `hoop legacy: ${franchise.franchiseId} has ${String(roster.length)} players before the offseason`,
      );
    }
    return { franchiseId: franchise.franchiseId, roster };
  });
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

function snapshotOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly edition: HoopLegacySeasonEdition | null;
  readonly summary: HoopLegacySeasonSummary | null;
}): HoopLegacyOffseasonSnapshot {
  return {
    universe: input.universe,
    checkpoint: input.checkpoint,
    seasonKey: input.universe.seasonKey,
    seasonNumber: input.universe.seasonNumber ?? 1,
    edition: input.edition,
    career: input.universe.career ?? null,
    summary: input.summary,
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: HoopLegacySeasonDependencies,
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
  return snapshotOf({ universe, checkpoint, edition, summary: null });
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
      ...(await reloadSnapshot(command.universeId, dependencies)),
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
  const nextCareer =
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
  if (
    nextCareer !== null &&
    nextCareer.status === 'free-agent' &&
    !result.freeAgents.some((player) => player.player.playerId === nextCareer.controlledPlayerId)
  ) {
    throw new Error('hoop legacy: the free-agent athlete is missing from the market');
  }

  const nextTeams: HoopLegacyTeamState[] = result.teams.map((team) => ({
    franchiseId: franchiseIdSchema.parse(team.franchiseId),
    roster: team.roster.map((player) =>
      playerStateOf({ player, plan: command.career?.developmentPlan ?? null }),
    ),
  }));
  const nextLeague = {
    version: 2 as const,
    teams: nextTeams,
    freeAgents: result.freeAgents.map((player) => playerStateOf({ player, plan: null })),
  };
  const seasonNumber = universe.seasonNumber ?? 1;
  const nextSeasonNumber = seasonNumber + 1;
  const carriedHealth = carryHoopLegacyTeamHealth({
    previous: checkpoint.health ?? {},
    teams: nextTeams.map((team) => ({
      franchiseId: team.franchiseId,
      playerIds: team.roster.map((player) => player.player.playerId),
    })),
    nextDayOffset: hoopLegacySeasonDayBase(nextSeasonNumber),
  });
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
  const edition = editionOf({
    universe,
    seasonNumber,
    summary,
    result,
    committedAtIso: command.committedAtIso,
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
      ...(await reloadSnapshot(command.universeId, dependencies)),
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

export const HOOP_LEGACY_OFFSEASON_COMMAND_VERSION = HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION;
export const HOOP_LEGACY_OFFSEASON_VERSION = HOOP_LEGACY_OFFSEASON_RULES_VERSION;
