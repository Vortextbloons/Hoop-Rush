import type {
  EraSimulationProfile,
  FranchiseId,
  GameResult,
  GameSimulationInput,
  Seed,
  SimulationPlayer,
  SimulationTeam,
  UniverseCpuPrecompute,
  UniverseGamePlayerBox,
  UniverseGameResult,
  UniverseGameTeamBox,
  UniverseLeagueLock,
  UniverseLeagueTeam,
  UniverseParticipant,
  UniverseRegularGamePlan,
  UniverseRuleSnapshot,
} from '@hoop-rush/data-contracts';
import {
  UNIVERSE_CPU_PRECOMPUTE_VERSION,
  UNIVERSE_GAME_RESULT_VERSION,
  canonicalJson,
  universeCpuPrecomputeSchema,
  universeGameResultSchema,
  universeLeagueTeamSchema,
} from '@hoop-rush/data-contracts';
import { checkGameResult } from '../sim/invariants.ts';
import { createGameBatchSimulator, type GameObservers } from '../sim/game.ts';
import type { EngineContext } from '../sim/kernel.ts';
import { universeScheduleDigest } from './schedule.ts';
import { universeDigest } from './digest.ts';

export type UniverseGameSimulator = (input: GameSimulationInput, observers?: GameObservers) => GameResult;

export function createUniverseGameSimulator(context: EngineContext): UniverseGameSimulator {
  return createGameBatchSimulator(context, { interactionPass: false });
}

export interface UniverseGamePlanDescriptor {
  readonly phase: 'regular' | 'playoff';
  readonly gameId: string;
  readonly round: number;
  readonly slot: number;
  readonly seriesId?: string;
  readonly seriesSlot?: number;
  readonly gameOrdinal?: number;
  readonly homeTeamId: FranchiseId;
  readonly awayTeamId: FranchiseId;
  readonly isUserGame: boolean;
  readonly seed: Seed;
}

export function universeRegularPlanDescriptor(plan: UniverseRegularGamePlan): UniverseGamePlanDescriptor {
  return {
    phase: 'regular',
    gameId: plan.gameId,
    round: plan.round,
    slot: plan.slot,
    homeTeamId: plan.homeTeamId,
    awayTeamId: plan.awayTeamId,
    isUserGame: plan.isUserGame,
    seed: plan.seed,
  };
}

function orderedParticipants(team: UniverseLeagueTeam): UniverseParticipant[] {
  const byId = new Map(team.participants.map((participant) => [participant.participantId, participant]));
  return [...team.lineup.assignments]
    .sort((left, right) => left.slotIndex - right.slotIndex)
    .map((assignment) => {
      const participant = byId.get(assignment.playerId);
      if (participant === undefined) throw new Error(`universe game: lineup references missing participant ${assignment.playerId}`);
      return participant;
    });
}

interface UniverseWorldTeam {
  readonly team: UniverseLeagueTeam;
  readonly participants: readonly UniverseParticipant[];
  readonly simulationTeam: SimulationTeam;
  readonly byParticipantId: ReadonlyMap<string, UniverseParticipant>;
}

interface UniverseGameWorld {
  readonly profile: EraSimulationProfile;
  readonly dataVersion: string;
  readonly engineVersion: string;
  readonly rules: UniverseRuleSnapshot;
  readonly teams: ReadonlyMap<string, UniverseWorldTeam>;
  readonly simulator: UniverseGameSimulator;
}

function worldTeamOf(team: UniverseLeagueTeam): UniverseWorldTeam {
  const participants = orderedParticipants(team);
  if (participants.length !== 5) {
    throw new Error(`universe game: team ${team.teamId} must field five players in five-player mode`);
  }
  const simulationTeam: SimulationTeam = {
    teamId: team.teamId,
    displayName: team.displayName,
    players: participants.map((participant) => participant.player),
  };
  return {
    team,
    participants,
    simulationTeam,
    byParticipantId: new Map(team.participants.map((participant) => [participant.participantId, participant])),
  };
}

function createWorld(input: {
  readonly profile: EraSimulationProfile;
  readonly dataVersion: string;
  readonly engineVersion: string;
  readonly rules: UniverseRuleSnapshot;
  readonly teams: readonly UniverseLeagueTeam[];
  readonly simulator?: UniverseGameSimulator;
  readonly context?: EngineContext;
}): UniverseGameWorld {
  const simulator = input.simulator ?? createUniverseGameSimulator(input.context ?? raiseNoContext());
  const teams = new Map<string, UniverseWorldTeam>();
  for (const team of input.teams) {
    const parsed = universeLeagueTeamSchema.parse(team);
    if (teams.has(parsed.teamId)) throw new Error(`universe game: duplicate team ${parsed.teamId}`);
    teams.set(parsed.teamId, worldTeamOf(parsed));
  }
  return {
    profile: input.profile,
    dataVersion: input.dataVersion,
    engineVersion: input.engineVersion,
    rules: input.rules,
    teams,
    simulator,
  };
}

function raiseNoContext(): EngineContext {
  throw new Error('universe game: an engine context or simulator is required');
}

function boxOfTeamSide(side: GameResult['home'], worldTeam: UniverseWorldTeam): UniverseGameTeamBox {
  const players: UniverseGamePlayerBox[] = side.players.map((line, index) => {
    const participant = worldTeam.participants[index];
    if (participant === undefined || participant.participantId !== line.playerId) {
      throw new Error(
        `universe game: box player ${line.playerId} at slot ${String(index)} does not match scheduled participant ${participant?.participantId ?? 'missing'}`,
      );
    }
    return {
      participantId: participant.participantId,
      displayName: participant.displayName,
      slotIndex: index as 0 | 1 | 2 | 3 | 4,
      minutes: line.minutes,
      points: line.points,
      fieldGoals: { ...line.fieldGoals },
      threes: { ...line.threes },
      freeThrows: { ...line.freeThrows },
      rebounds: { ...line.rebounds },
      assists: line.assists,
      steals: line.steals,
      blocks: line.blocks,
      turnovers: line.turnovers,
      fouls: line.fouls,
    };
  });
  const box = side.box;
  return {
    teamId: worldTeam.team.teamId,
    displayName: worldTeam.team.displayName,
    points: box.points,
    fieldGoals: { ...box.fieldGoals },
    threes: { ...box.threes },
    freeThrows: { ...box.freeThrows },
    rebounds: { ...box.rebounds },
    assists: box.assists,
    steals: box.steals,
    blocks: box.blocks,
    turnovers: box.turnovers,
    fouls: box.fouls,
    possessions: box.possessions,
    players,
  };
}

export function universeGameResultDigest(result: Omit<UniverseGameResult, 'resultDigest' | 'playback'>): string {
  const material = {
    version: result.version,
    phase: result.phase,
    gameId: result.gameId,
    round: result.round,
    slot: result.slot,
    ...(result.seriesId === undefined ? {} : { seriesId: result.seriesId }),
    ...(result.seriesSlot === undefined ? {} : { seriesSlot: result.seriesSlot }),
    ...(result.gameOrdinal === undefined ? {} : { gameOrdinal: result.gameOrdinal }),
    isUserGame: result.isUserGame,
    seed: result.seed,
    engineVersion: result.engineVersion,
    dataVersion: result.dataVersion,
    profileVersion: result.profileVersion,
    rulesVersion: result.rulesVersion,
    rulesDigest: result.rulesDigest,
    homeTeamId: result.homeTeamId,
    awayTeamId: result.awayTeamId,
    homeScore: result.homeScore,
    awayScore: result.awayScore,
    winnerTeamId: result.winnerTeamId,
    overtimePeriods: result.overtimePeriods,
    home: result.home,
    away: result.away,
    ...(result.havoc === undefined ? {} : { havoc: result.havoc }),
  };
  return universeDigest(canonicalJson(material));
}

export interface UniverseSimulateGameOptions {
  readonly includePlayback?: boolean;
  readonly simulator?: UniverseGameSimulator;
  readonly context?: EngineContext;
}

export interface UniverseGameRunner {
  simulate(plan: UniverseGamePlanDescriptor, options?: Pick<UniverseSimulateGameOptions, 'includePlayback'>): UniverseGameResult;
}

export function createUniverseGameRunner(lock: UniverseLeagueLock, context: EngineContext): UniverseGameRunner {
  const world = createWorld({
    profile: lock.profile,
    dataVersion: lock.dataVersion,
    engineVersion: lock.engineVersion,
    rules: lock.rules,
    teams: lock.teams,
    simulator: createUniverseGameSimulator(context),
  });
  return {
    simulate(plan, options) {
      return simulateWithWorld(world, plan, options ?? {});
    },
  };
}

function simulateWithWorld(
  world: UniverseGameWorld,
  plan: UniverseGamePlanDescriptor,
  options: UniverseSimulateGameOptions = {},
): UniverseGameResult {
  const home = world.teams.get(plan.homeTeamId);
  const away = world.teams.get(plan.awayTeamId);
  if (home === undefined || away === undefined) {
    throw new Error(`universe game: unknown team in ${plan.gameId} (${plan.homeTeamId} vs ${plan.awayTeamId})`);
  }
  if (plan.homeTeamId === plan.awayTeamId) throw new Error(`universe game: ${plan.gameId} pairs a team with itself`);
  if (options.includePlayback === true && plan.phase === 'regular' && !plan.isUserGame) {
    throw new Error('universe game: only user or playoff games may embed playback');
  }
  const gameNumber = plan.phase === 'regular' ? plan.slot : (plan.gameOrdinal ?? 1);
  if (!Number.isInteger(gameNumber) || gameNumber < 1 || gameNumber > 82) {
    throw new Error(`universe game: ${plan.gameId} has invalid simulation game number ${String(gameNumber)}`);
  }
  const input: GameSimulationInput = {
    schemaVersion: 2,
    seed: plan.seed,
    gameNumber,
    dataVersion: world.dataVersion,
    profile: world.profile,
    home: home.simulationTeam,
    away: away.simulationTeam,
  };
  const raw = world.simulator(input);
  const failures = checkGameResult(raw);
  if (failures.length > 0) throw new Error(`universe game ${plan.gameId} failed invariants: ${failures.join('; ')}`);
  if (raw.home.teamId !== plan.homeTeamId || raw.away.teamId !== plan.awayTeamId) {
    throw new Error(`universe game ${plan.gameId} result teams do not match the plan`);
  }
  const homeBox = boxOfTeamSide(raw.home, home);
  const awayBox = boxOfTeamSide(raw.away, away);
  const homeScore = homeBox.points;
  const awayScore = awayBox.points;
  if (homeScore === awayScore) throw new Error(`universe game ${plan.gameId} ended tied`);
  const winnerTeamId = homeScore > awayScore ? plan.homeTeamId : plan.awayTeamId;
  const base: Omit<UniverseGameResult, 'resultDigest'> = {
    version: UNIVERSE_GAME_RESULT_VERSION,
    phase: plan.phase,
    gameId: plan.gameId,
    round: plan.round,
    slot: plan.slot,
    ...(plan.seriesId === undefined ? {} : { seriesId: plan.seriesId }),
    ...(plan.seriesSlot === undefined ? {} : { seriesSlot: plan.seriesSlot }),
    ...(plan.gameOrdinal === undefined ? {} : { gameOrdinal: plan.gameOrdinal }),
    isUserGame: plan.isUserGame,
    seed: plan.seed,
    engineVersion: world.engineVersion,
    dataVersion: world.dataVersion,
    profileVersion: raw.profileVersion,
    rulesVersion: world.rules.version,
    rulesDigest: world.rules.digest,
    homeTeamId: plan.homeTeamId,
    awayTeamId: plan.awayTeamId,
    homeScore,
    awayScore,
    winnerTeamId,
    overtimePeriods: raw.overtimePeriods,
    home: homeBox,
    away: awayBox,
    ...(options.includePlayback === true ? { playback: raw } : {}),
  };
  return universeGameResultSchema.parse({ ...base, resultDigest: universeGameResultDigest(base) });
}

export function simulateUniverseGame(
  input: { readonly lock: UniverseLeagueLock; readonly plan: UniverseGamePlanDescriptor; readonly options?: UniverseSimulateGameOptions },
  context?: EngineContext,
): UniverseGameResult {
  const resolvedContext = context ?? input.options?.context;
  const world = createWorld({
    profile: input.lock.profile,
    dataVersion: input.lock.dataVersion,
    engineVersion: input.lock.engineVersion,
    rules: input.lock.rules,
    teams: input.lock.teams,
    simulator: input.options?.simulator ?? (resolvedContext === undefined ? undefined : createUniverseGameSimulator(resolvedContext)),
    ...(resolvedContext === undefined ? {} : { context: resolvedContext }),
  });
  return simulateWithWorld(world, input.plan, input.options);
}

export interface UniverseCpuPrecomputeInput {
  readonly rules: UniverseRuleSnapshot;
  readonly profile: EraSimulationProfile;
  readonly dataVersion: string;
  readonly schedule: readonly UniverseRegularGamePlan[];
  readonly cpuTeams: readonly UniverseLeagueTeam[];
}

export function precomputeUniverseCpuGames(input: UniverseCpuPrecomputeInput, context: EngineContext): UniverseCpuPrecompute {
  const schedule = input.schedule;
  const scheduleDigest = universeScheduleDigest(schedule);
  const cpuTeams = input.cpuTeams.map((team) => universeLeagueTeamSchema.parse(team));
  if (cpuTeams.length !== 29) throw new Error(`universe precompute: expected 29 CPU teams, got ${String(cpuTeams.length)}`);
  if (cpuTeams.some((team) => team.isUserTeam)) {
    throw new Error('universe precompute: CPU precompute input must exclude the user team');
  }
  const cpuTeamIds = new Set(cpuTeams.map((team) => team.teamId));
  const cpuPlans = schedule.filter((game) => !game.isUserGame);
  if (cpuPlans.length !== 1148) {
    throw new Error(`universe precompute: expected 1148 CPU games, got ${String(cpuPlans.length)}`);
  }
  for (const game of cpuPlans) {
    if (!cpuTeamIds.has(game.homeTeamId) || !cpuTeamIds.has(game.awayTeamId)) {
      throw new Error(`universe precompute: CPU game ${game.gameId} references a non-CPU team`);
    }
  }
  const world = createWorld({
    profile: input.profile,
    dataVersion: input.dataVersion,
    engineVersion: context.engineVersion,
    rules: input.rules,
    teams: cpuTeams,
    simulator: createUniverseGameSimulator(context),
  });
  const ordered = [...cpuPlans].sort(
    (left, right) => left.slot - right.slot || (left.gameId < right.gameId ? -1 : left.gameId > right.gameId ? 1 : 0),
  );
  const games = ordered.map((plan) => simulateWithWorld(world, universeRegularPlanDescriptor(plan)));
  const digest = universeDigest(
    canonicalJson({
      version: UNIVERSE_CPU_PRECOMPUTE_VERSION,
      rulesVersion: input.rules.version,
      rulesDigest: input.rules.digest,
      scheduleDigest,
      engineVersion: context.engineVersion,
      dataVersion: input.dataVersion,
      profileVersion: input.profile.profileVersion,
      games: games.map((game) => ({ gameId: game.gameId, resultDigest: game.resultDigest })),
    }),
  );
  return universeCpuPrecomputeSchema.parse({
    version: UNIVERSE_CPU_PRECOMPUTE_VERSION,
    rulesVersion: input.rules.version,
    rulesDigest: input.rules.digest,
    scheduleDigest,
    engineVersion: context.engineVersion,
    dataVersion: input.dataVersion,
    profileVersion: input.profile.profileVersion,
    games,
    digest,
  });
}

export function precomputeUniverseCpuGamesForLock(lock: UniverseLeagueLock, context: EngineContext): UniverseCpuPrecompute {
  return precomputeUniverseCpuGames(
    {
      rules: lock.rules,
      profile: lock.profile,
      dataVersion: lock.dataVersion,
      schedule: lock.schedule,
      cpuTeams: lock.teams.filter((team) => !team.isUserTeam),
    },
    context,
  );
}

export function simulateUniverseRegularGameSequential(
  lock: UniverseLeagueLock,
  plan: UniverseRegularGamePlan,
  context: EngineContext,
  simulator?: UniverseGameSimulator,
): UniverseGameResult {
  return simulateUniverseGame(
    { lock, plan: universeRegularPlanDescriptor(plan), options: { simulator: simulator ?? createUniverseGameSimulator(context) } },
    context,
  );
}

export function simulateUniverseLeagueSequential(
  lock: UniverseLeagueLock,
  context: EngineContext,
  options: { readonly includeUserPlayback?: boolean } = {},
): UniverseGameResult[] {
  const simulator = createUniverseGameSimulator(context);
  const world = createWorld({
    profile: lock.profile,
    dataVersion: lock.dataVersion,
    engineVersion: lock.engineVersion,
    rules: lock.rules,
    teams: lock.teams,
    simulator,
  });
  const ordered = [...lock.schedule].sort(
    (left, right) => left.slot - right.slot || (left.gameId < right.gameId ? -1 : left.gameId > right.gameId ? 1 : 0),
  );
  return ordered.map((plan) =>
    simulateWithWorld(world, universeRegularPlanDescriptor(plan), {
      includePlayback: options.includeUserPlayback === true && plan.isUserGame,
    }),
  );
}

export function simulateUniverseUserGame(
  lock: UniverseLeagueLock,
  plan: UniverseRegularGamePlan,
  context: EngineContext,
  options: { readonly includePlayback?: boolean } = {},
): UniverseGameResult {
  if (!plan.isUserGame) throw new Error(`universe game: ${plan.gameId} is not a user game`);
  return simulateUniverseGame({ lock, plan: universeRegularPlanDescriptor(plan), options }, context);
}

export function simulateUniversePlayoffGame(
  lock: UniverseLeagueLock,
  plan: Omit<UniverseGamePlanDescriptor, 'phase'>,
  context: EngineContext,
  options: UniverseSimulateGameOptions = {},
): UniverseGameResult {
  return simulateUniverseGame(
    { lock, plan: { ...plan, phase: 'playoff' }, options: { ...options, includePlayback: options.includePlayback === true } },
    context,
  );
}

export function universeSimulationPlayerOf(participant: UniverseParticipant): SimulationPlayer {
  return participant.player;
}
