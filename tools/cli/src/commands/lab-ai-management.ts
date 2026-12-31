import { z } from 'zod';
import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  hotSeatLivingAiSnapshotSchema,
  hotSeatStateSchema,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId as makePlayerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatLivingAiSnapshot,
  type HotSeatPlayer,
  type HotSeatState,
  type HotSeatTeam,
  type HotSeatTrainingFocus,
  type Position,
  type ProgressionSkillFamily,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  DEFAULT_HOT_SEAT_LIVING_AI_FLAGS,
  HOT_SEAT_LIVING_AI_FLAG_IDS,
  HOT_SEAT_PLAYER_ROLES,
  HOT_SEAT_PLAYER_ROLE_LABELS,
  HOT_SEAT_TEAM_TIMELINE_LABELS,
  SKILL_FAMILY_RATINGS,
  advanceHotSeatProgression,
  applyHotSeatCommand,
  assignProgressionTrajectory,
  buildTradeLeagueSnapshot,
  classifyHotSeatPlayerRole,
  computeHotSeatStandings,
  createEngineContext,
  createHotSeatAiExperiment,
  createHotSeatState,
  createRng,
  createSyntheticHotSeatPlayer,
  offseasonCapRulesFor,
  progressionSummaryOf,
  seasonKeyForYear,
  syntheticNameForSeed,
  tradeProspectsFromDraftCatalog,
  type HotSeatAiExperimentRuntime,
  type HotSeatCommandEnvironment,
  type HotSeatInitialTeam,
  type HotSeatLivingAiFlags,
  type HotSeatPlayerRole,
  type HotSeatTeamTimeline,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile } from './data-loader.ts';

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const DEFAULT_TEAMS = 30;
const DEFAULT_ROSTER_SIZE = 13;
const SEASON_GAMES = 82;
const STAR_OVERALL_MIN = 84;

// ---------------------------------------------------------------------------
// League setup (lab-only roster + free-agent pool; shipped defaults untouched)
// ---------------------------------------------------------------------------

function latestCatalogSeasonYear(candidates: readonly { seasonKey: string }[]): number {
  let latest = 2002;
  for (const candidate of candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}

function candidatePositions(candidate: {
  positions: { primary: Position; secondary: readonly Position[]; playable: readonly Position[] };
}): { primary: Position; secondary: Position[]; playable: Position[] } {
  const playable = [
    ...new Set([candidate.positions.primary, ...candidate.positions.playable]),
  ].sort();
  const secondary = [...new Set(candidate.positions.secondary)].filter(
    (position) => position !== candidate.positions.primary,
  );
  return { primary: candidate.positions.primary, secondary: secondary.slice(0, 4), playable };
}

const ROLE_POSITION_PAIRS: Readonly<Record<HotSeatPlayerRole, readonly [Position, Position]>> = {
  ballhandler: ['PG', 'SG'],
  'wing-shooter': ['SG', 'SF'],
  'wing-defender': ['SF', 'SG'],
  'rim-protector': ['C', 'PF'],
  'glass-cleaner': ['PF', 'C'],
  'stretch-big': ['PF', 'C'],
};

const ROLE_RATING_DELTAS: Readonly<Record<HotSeatPlayerRole, Readonly<Record<string, number>>>> = {
  ballhandler: {
    ballHandling: 16,
    passing: 15,
    offensiveIq: 12,
    speed: 12,
    threePoint: 4,
    perimeterDefense: 2,
    block: -12,
    interiorDefense: -8,
    defensiveRebound: -8,
    offensiveRebound: -8,
    strength: -6,
    midrange: -4,
  },
  'wing-shooter': {
    threePoint: 18,
    midrange: 14,
    freeThrow: 12,
    perimeterDefense: 5,
    speed: 4,
    ballHandling: 2,
    block: -10,
    interiorDefense: -8,
    defensiveRebound: -8,
    offensiveRebound: -8,
    strength: -8,
    passing: -4,
  },
  'wing-defender': {
    perimeterDefense: 17,
    steal: 16,
    defensiveIq: 14,
    speed: 12,
    threePoint: 2,
    ballHandling: 2,
    midrange: -6,
    interiorDefense: -4,
    offensiveRebound: -8,
    defensiveRebound: -6,
  },
  'rim-protector': {
    block: 18,
    interiorDefense: 17,
    defensiveRebound: 12,
    strength: 12,
    defensiveIq: 8,
    threePoint: -12,
    midrange: -10,
    freeThrow: -8,
    ballHandling: -10,
    speed: -4,
  },
  'glass-cleaner': {
    offensiveRebound: 18,
    defensiveRebound: 18,
    strength: 14,
    interiorDefense: 10,
    vertical: 6,
    threePoint: -12,
    midrange: -10,
    ballHandling: -10,
    freeThrow: -8,
  },
  'stretch-big': {
    threePoint: 16,
    midrange: 12,
    freeThrow: 10,
    defensiveRebound: 8,
    interiorDefense: 6,
    offensiveIq: 4,
    block: -8,
    strength: -4,
    ballHandling: -4,
  },
};

function shapeFreeAgentForRole(
  player: HotSeatPlayer,
  role: HotSeatPlayerRole,
  rng: ReturnType<typeof createRng>,
): HotSeatPlayer {
  const ratings: Record<string, number> = { ...player.detailedRatings } as unknown as Record<
    string,
    number
  >;
  const deltas = ROLE_RATING_DELTAS[role];
  for (const [key, delta] of Object.entries(deltas)) {
    const current = ratings[key] ?? 60;
    ratings[key] = Math.max(30, Math.min(95, Math.round(current + delta + (rng.next() * 4 - 2))));
  }
  const nextRatings = ratings as unknown as HotSeatPlayer['detailedRatings'];
  const summary = progressionSummaryOf(nextRatings, player.tendencies, player.positions.playable);
  return {
    ...player,
    detailedRatings: nextRatings,
    summaryRatings: {
      overallRating: summary.overall,
      offenseRating: summary.offense,
      defenseRating: summary.defense,
    },
    peakOverall: summary.overall,
    potentialOverall:
      player.age <= 23
        ? Math.min(
            99,
            summary.overall + player.potentialOverall - player.summaryRatings.overallRating,
          )
        : summary.overall,
  };
}

function buildFreeAgentPool(input: {
  readonly state: HotSeatState;
  readonly seed: Seed;
  readonly teams: readonly HotSeatTeam[];
  readonly seasonYear: number;
  readonly seasonKey: string;
  readonly takenNames: Set<string>;
}): HotSeatPlayer[] {
  const count = Math.max(30, Math.round(input.teams.length * 2));
  const minSalary = offseasonCapRulesFor(input.seasonYear, input.seasonYear).veteranMinimumDollars;
  const pool: HotSeatPlayer[] = [];
  for (let index = 0; index < count; index += 1) {
    const role = HOT_SEAT_PLAYER_ROLES[index % HOT_SEAT_PLAYER_ROLES.length] ?? 'wing-shooter';
    const pair = ROLE_POSITION_PAIRS[role];
    const rng = createRng(`${input.seed}:ai-lab-fa:${String(index)}`);
    const primary = pair[rng.nextInt(0, 1)] ?? pair[0] ?? 'SF';
    const secondary = [pair[0] === primary ? pair[1] : pair[0]];
    const playerId = playerIdSchema.parse(`hs-lab-fa-${String(index + 1).padStart(3, '0')}`);
    const displayName = syntheticNameForSeed({
      seed: seedSchema.parse(seedFromString(`${input.seed}:ai-lab-fa-name:${String(index)}`)),
      takenNames: input.takenNames,
    });
    input.takenNames.add(displayName);
    const team = input.teams[index % input.teams.length];
    if (team === undefined) break;
    const big = role === 'rim-protector' || role === 'glass-cleaner' || role === 'stretch-big';
    const age = big ? 22 + rng.nextInt(0, 11) : 21 + rng.nextInt(0, 11);
    const overall = 63 + rng.nextInt(0, 8);
    const profileSeed = seedSchema.parse(
      seedFromString(`${input.seed}:ai-lab-fa-profile:${String(index)}`),
    );
    const careerSeed = seedSchema.parse(
      seedFromString(`${input.seed}:ai-lab-fa-career:${String(index)}`),
    );
    const raw = createSyntheticHotSeatPlayer({
      playerId,
      playerVersionId: makePlayerVersionId(
        playerId,
        team.teamId,
        'hot-seat',
        input.seasonKey as HotSeatState['seasonKey'],
      ),
      displayName,
      teamId: team.teamId,
      age,
      primaryPosition: primary,
      playablePositions: [primary, ...secondary],
      overall,
      seed: profileSeed,
      trajectorySeed: careerSeed,
      contract: {
        salaryDollars: minSalary,
        yearsRemaining: 1,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        contractType: 'veteran-minimum',
        signedSeasonKey: input.seasonKey as HotSeatState['seasonKey'],
      },
      isRookie: false,
      draftYear: null,
    });
    const shaped = shapeFreeAgentForRole(raw, role, rng);
    pool.push(shaped);
  }
  return pool.sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      (left.playerId < right.playerId ? -1 : left.playerId > right.playerId ? 1 : 0),
  );
}

export interface BuildAiManagementLabLeagueResult {
  readonly state: HotSeatState;
  readonly packaged: ReturnType<typeof createPackagedData>;
  readonly seasonYear: number;
  readonly eraId: string;
}

export function buildAiManagementLabLeague(args: {
  manifest?: string;
  seed: Seed;
  teamCount: number;
  seasonYear?: number;
}): BuildAiManagementLabLeagueResult {
  const packaged = createPackagedData(args.manifest);
  const catalog = packaged.draftCatalog();
  const latestYear = latestCatalogSeasonYear(catalog.candidates);
  const seasonYear = args.seasonYear ?? latestYear;
  if (!Number.isInteger(seasonYear) || seasonYear < 2002 || seasonYear > latestYear) {
    throw new UsageError(
      `--season must be between 2002 and ${String(latestYear)} (got ${String(args.seasonYear ?? '')})`,
    );
  }
  const slots = packaged.manifest.modernFranchiseSlots.slice(0, args.teamCount);
  if (slots.length !== args.teamCount) {
    throw new UsageError(
      `manifest has only ${String(packaged.manifest.modernFranchiseSlots.length)} franchise slots; cannot build ${String(args.teamCount)} teams`,
    );
  }
  const half = args.teamCount / 2;
  const selectedTeams: HotSeatInitialTeam[] = slots.map((slot, index) => ({
    teamId: franchiseIdSchema.parse(slot.franchiseId),
    displayName: slot.displayName,
    abbreviation: slot.franchiseId.slice(0, 3).toUpperCase(),
    conference: index < half ? 'east' : 'west',
  }));
  const userTeamId = selectedTeams[0]?.teamId ?? franchiseIdSchema.parse('hawks');
  const snapshot = buildTradeLeagueSnapshot({
    seasonYear,
    seed: args.seed,
    teams: selectedTeams.map((team) => ({ teamId: team.teamId, displayName: team.displayName })),
    prospects: tradeProspectsFromDraftCatalog(catalog),
    rosterSize: DEFAULT_ROSTER_SIZE,
  });
  const candidateByPlayer = new Map<string, (typeof catalog.candidates)[number]>();
  for (const candidate of catalog.candidates) {
    const candidateYear = Number(candidate.seasonKey.slice(0, 4));
    if (!Number.isInteger(candidateYear) || candidateYear > seasonYear) continue;
    const existing = candidateByPlayer.get(candidate.playerId);
    if (
      existing === undefined ||
      candidate.seasonKey > existing.seasonKey ||
      (candidate.seasonKey === existing.seasonKey &&
        candidate.summaryRatings.overallRating > existing.summaryRatings.overallRating)
    ) {
      candidateByPlayer.set(candidate.playerId, candidate);
    }
  }
  const initialSeasonKey = seasonKeyForYear(seasonYear);
  const takenNames = new Set<string>();
  const players: HotSeatPlayer[] = snapshot.players.map((tradePlayer) => {
    const candidate = candidateByPlayer.get(tradePlayer.playerId);
    const careerSeed = seedSchema.parse(
      seedFromString(`hoop-rush-hot-seat:career:${args.seed}:${tradePlayer.playerId}`),
    );
    const contract = {
      salaryDollars: tradePlayer.contract.salaryDollars,
      yearsRemaining: Math.max(1, Math.min(5, tradePlayer.contract.yearsRemaining)),
      optionType: tradePlayer.contract.option
        ? tradePlayer.contract.rookieScale
          ? ('team' as const)
          : ('player' as const)
        : ('none' as const),
      rookieScale: tradePlayer.contract.rookieScale,
      birdRights: tradePlayer.contract.birdRights,
      signedSeasonKey: initialSeasonKey,
    };
    const age = Math.max(19, Math.min(40, tradePlayer.age));
    takenNames.add(tradePlayer.displayName);
    if (candidate !== undefined) {
      const positions = candidatePositions(candidate);
      const overall = Math.max(40, Math.min(100, tradePlayer.overall));
      const trajectory = assignProgressionTrajectory(careerSeed, tradePlayer.playerId);
      const headroom = age <= 21 ? 12 : age <= 24 ? 7 : age <= 27 ? 3 : 0;
      return {
        playerId: tradePlayer.playerId,
        playerVersionId: candidate.playerVersionId,
        displayName: tradePlayer.displayName,
        teamId: tradePlayer.teamId,
        age,
        positions,
        heightInches: candidate.heightInches,
        weightLbs: candidate.weightLbs,
        summaryRatings: candidate.summaryRatings,
        detailedRatings: candidate.detailedRatings,
        tendencies: candidate.tendencies,
        stamina: candidate.stamina,
        durability: candidate.durability,
        ...(candidate.anchors === undefined ? {} : { anchors: candidate.anchors }),
        ...(candidate.reconstructedThreePoint === undefined
          ? {}
          : { reconstructedThreePoint: candidate.reconstructedThreePoint }),
        isRookie: age <= 20,
        draftYear: age <= 26 ? Math.max(1960, seasonYear - (age - 19)) : null,
        trajectory,
        peakOverall: Math.max(overall, candidate.summaryRatings.overallRating),
        potentialOverall: Math.min(99, overall + headroom),
        starPatience: 70,
        contract,
      };
    }
    const profileSeed = seedSchema.parse(
      seedFromString(`hoop-rush-hot-seat:profile:${args.seed}:${tradePlayer.playerId}`),
    );
    return createSyntheticHotSeatPlayer({
      playerId: tradePlayer.playerId,
      playerVersionId: makePlayerVersionId(
        tradePlayer.playerId,
        tradePlayer.teamId,
        'hot-seat',
        initialSeasonKey,
      ),
      displayName: tradePlayer.displayName,
      teamId: tradePlayer.teamId,
      age,
      primaryPosition: tradePlayer.positions[0] ?? 'SF',
      playablePositions: tradePlayer.positions,
      overall: Math.max(40, Math.min(100, tradePlayer.overall)),
      seed: profileSeed,
      trajectorySeed: careerSeed,
      contract,
      isRookie: false,
      draftYear: null,
    });
  });
  const baseState = createHotSeatState({
    runId: `ai-mgmt-${args.seed.slice(0, 12)}`,
    runSeed: args.seed,
    nowIso: LAB_NOW_ISO,
    seasonYear,
    userTeamId,
    clockYears: 4,
    teams: selectedTeams,
    players,
  });
  const freeAgents = buildFreeAgentPool({
    state: baseState,
    seed: args.seed,
    teams: baseState.teams,
    seasonYear,
    seasonKey: initialSeasonKey,
    takenNames,
  });
  const state = hotSeatStateSchema.parse({ ...baseState, freeAgentPlayers: freeAgents });
  const eraId = eraIdForSeasonYear(packaged, seasonYear);
  return { state, packaged, seasonYear, eraId };
}

// ---------------------------------------------------------------------------
// Arm runner
// ---------------------------------------------------------------------------

interface AdvanceCommandDraft {
  readonly type: 'advance-hot-seat-regular';
  readonly slots: number;
}

interface SnapshotContractCheck {
  readonly version: number;
  readonly seasonYear: number;
  readonly plans: number;
  readonly signedPlayers: number;
  readonly callupPlayers: number;
  readonly coveredInjuryTeams: number;
  readonly proposalKeys: number;
  readonly tradePairs: number;
  readonly seasonTrades: number;
  readonly resumeOk: boolean;
}

interface ArmRunResult {
  readonly mode: 'baseline' | 'living';
  readonly state: HotSeatState;
  readonly runtime: HotSeatAiExperimentRuntime;
  readonly deadlineRows: readonly StandingRow[];
  readonly deadlineSlot: number;
  readonly seasonYear: number;
  readonly snapshot: HotSeatLivingAiSnapshot;
  readonly snapshotResumeOk: boolean;
}

function snapshotContractCheck(input: {
  snapshot: HotSeatLivingAiSnapshot;
  resumeOk: boolean;
}): SnapshotContractCheck {
  const snapshot = input.snapshot;
  return {
    version: snapshot.version,
    seasonYear: snapshot.seasonYear,
    plans: snapshot.plans.length,
    signedPlayers: snapshot.signedPlayerIds.length,
    callupPlayers: snapshot.callupCounts.length,
    coveredInjuryTeams: snapshot.coveredInjuries.length,
    proposalKeys: snapshot.proposalKeys.length,
    tradePairs: snapshot.tradePairs.length,
    seasonTrades: snapshot.seasonTradeCount,
    resumeOk: input.resumeOk,
  };
}

function resolveSeed(raw: string | undefined): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString('hoop-rush-ai-management:1'));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  return seedSchema.parse(seedFromString(`hoop-rush-ai-management:${trimmed}`));
}

function runArm(input: {
  readonly initialState: HotSeatState;
  readonly packaged: ReturnType<typeof createPackagedData>;
  readonly eraId: string;
  readonly mode: 'baseline' | 'living';
  readonly flags: HotSeatLivingAiFlags;
}): ArmRunResult {
  let state = structuredClone(input.initialState);
  const runtime = createHotSeatAiExperiment({
    initialState: structuredClone(input.initialState),
    mode: input.mode,
    flags: input.flags,
  });
  const profile = resolveEraProfile(input.packaged, undefined, input.eraId);
  const context = createEngineContext();
  const env: HotSeatCommandEnvironment = {
    nowIso: LAB_NOW_ISO,
    profile,
    context,
    experiment: runtime,
  };
  let commandCounter = 0;
  const advanceTo = (target: number): void => {
    while (state.season.completedRegularSlots < target) {
      const slots = Math.min(10, target - state.season.completedRegularSlots);
      commandCounter += 1;
      const draft: AdvanceCommandDraft = { type: 'advance-hot-seat-regular', slots };
      const fullCommand = {
        ...draft,
        commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
        runId: state.runId,
        expectedRevision: state.revision,
      } as HotSeatCommand;
      const outcome = applyHotSeatCommand(state, fullCommand, env);
      if (outcome.result.status !== 'accepted') {
        throw new Error(
          `lab ai-management (${input.mode}): advance rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
        );
      }
      state = outcome.state;
    }
  };
  const deadlineSlot = state.header.tradeDeadlineSlot;
  advanceTo(deadlineSlot);
  const deadlineRows = collectStandingRows(state);
  const seasonYear = state.seasonYear;
  advanceTo(SEASON_GAMES);
  const snapshot = hotSeatLivingAiSnapshotSchema.parse(runtime.snapshot());
  const resumed = createHotSeatAiExperiment({
    initialState: structuredClone(input.initialState),
    mode: input.mode,
    flags: input.flags,
    snapshot,
  });
  const resumedSnapshot = hotSeatLivingAiSnapshotSchema.parse(resumed.snapshot());
  const snapshotResumeOk = JSON.stringify(resumedSnapshot) === JSON.stringify(snapshot);
  return {
    mode: input.mode,
    state,
    runtime,
    deadlineRows,
    deadlineSlot,
    seasonYear,
    snapshot,
    snapshotResumeOk,
  };
}

// ---------------------------------------------------------------------------
// Standings, health, rotations, transactions, storylines, sanity
// ---------------------------------------------------------------------------

export interface StandingRow {
  readonly teamId: string;
  readonly teamName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
  readonly wins: number;
  readonly losses: number;
  readonly pointDifferential: number;
  readonly seed: number;
  readonly qualified: boolean;
  readonly gmPersonality: string;
}

function collectStandingRows(state: HotSeatState): StandingRow[] {
  const standings = computeHotSeatStandings(state);
  const rows = [...standings.east, ...standings.west].map((row) => {
    const team = state.teams.find((entry) => entry.teamId === row.teamId);
    return {
      teamId: row.teamId,
      teamName: row.displayName,
      abbreviation: row.abbreviation,
      conference: row.conference,
      wins: row.wins,
      losses: row.losses,
      pointDifferential: row.pointDifferential,
      seed: row.seed,
      qualified: row.qualified,
      gmPersonality: team?.gmPersonality ?? 'balanced',
    };
  });
  return rows.sort(
    (left, right) =>
      right.wins - left.wins ||
      right.pointDifferential - left.pointDifferential ||
      (left.teamId < right.teamId ? -1 : left.teamId > right.teamId ? 1 : 0),
  );
}

export interface ParityMetrics {
  readonly topTeamId: string;
  readonly topTeamName: string;
  readonly topWins: number;
  readonly topLosses: number;
  readonly topPointDifferential: number;
  readonly winSpread: number;
  readonly worstTeamId: string;
  readonly worstTeamName: string;
  readonly worstWins: number;
  readonly worstLosses: number;
  readonly bottomFiveAvgWins: number;
  readonly bubbleTeams: number;
  readonly cutoffGap: number;
}

function summarizeParity(rows: readonly StandingRow[]): ParityMetrics {
  const sorted = [...rows].sort(
    (left, right) =>
      right.wins - left.wins ||
      right.pointDifferential - left.pointDifferential ||
      (left.teamId < right.teamId ? -1 : 1),
  );
  const top = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (top === undefined || worst === undefined) {
    throw new Error('ai-management: no standings rows');
  }
  const bottom = sorted.slice(-Math.min(5, sorted.length));
  const bottomFiveAvgWins =
    bottom.reduce((sum, row) => sum + row.wins, 0) / Math.max(1, bottom.length);
  let bubbleTeams = 0;
  let gapTotal = 0;
  let gapCount = 0;
  for (const conference of ['east', 'west'] as const) {
    const confRows = rows
      .filter((row) => row.conference === conference)
      .sort((left, right) => left.seed - right.seed);
    const qualifiedCount = confRows.filter((row) => row.qualified).length;
    const cutoff = confRows[qualifiedCount - 1];
    const firstOut = confRows[qualifiedCount];
    if (cutoff === undefined) continue;
    bubbleTeams += confRows.filter((row) => Math.abs(row.wins - cutoff.wins) <= 3).length;
    if (firstOut !== undefined) {
      gapTotal += Math.max(0, cutoff.wins - firstOut.wins);
      gapCount += 1;
    }
  }
  return {
    topTeamId: top.teamId,
    topTeamName: top.teamName,
    topWins: top.wins,
    topLosses: top.losses,
    topPointDifferential: top.pointDifferential,
    winSpread: top.wins - worst.wins,
    worstTeamId: worst.teamId,
    worstTeamName: worst.teamName,
    worstWins: worst.wins,
    worstLosses: worst.losses,
    bottomFiveAvgWins: Math.round(bottomFiveAvgWins * 10) / 10,
    bubbleTeams,
    cutoffGap: gapCount === 0 ? 0 : Math.round((gapTotal / gapCount) * 10) / 10,
  };
}

export interface HealthMetrics {
  readonly starCount: number;
  readonly starGamesPlayed: number;
  readonly starInjuryGamesMissed: number;
  readonly starHealthyGamesOff: number;
  readonly starInjuryEvents: number;
  readonly starInjuryGamesOut: number;
  readonly starRestGames: number;
  readonly starShutdowns: number;
  readonly contenderStarCount: number;
  readonly contenderStarGamesPlayed: number;
  readonly contenderStarInjuryGamesMissed: number;
  readonly contenderStarRestGames: number;
}

function sumBy<T>(items: readonly T[], fn: (item: T) => number): number {
  return items.reduce((sum, item) => sum + fn(item), 0);
}

function analyzeHealth(
  state: HotSeatState,
  runtime: HotSeatAiExperimentRuntime,
  initialState: HotSeatState,
): HealthMetrics {
  const starIds = new Set<string>();
  for (const team of initialState.teams) {
    const roster = initialState.players
      .filter((player) => player.teamId === team.teamId)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          (left.playerId < right.playerId ? -1 : left.playerId > right.playerId ? 1 : 0),
      );
    for (const player of roster.slice(0, 2)) {
      if (player.summaryRatings.overallRating >= 78) starIds.add(player.playerId);
    }
    for (const player of roster) {
      if (
        player.summaryRatings.overallRating >= STAR_OVERALL_MIN ||
        (player.summaryRatings.overallRating >= 80 && player.age >= 27)
      ) {
        starIds.add(player.playerId);
      }
    }
  }
  const initialStars = initialState.players.filter((player) => starIds.has(player.playerId));
  const contenderStarIds = new Set(
    initialStars
      .filter((star) => {
        const timeline = runtime.baseTimelines.get(star.teamId);
        return timeline === 'all-in-contender' || timeline === 'playoff-hopeful';
      })
      .map((star) => star.playerId as string),
  );
  const statsById = new Map(state.season.playerStats.map((row) => [row.playerId as string, row]));
  let starGamesPlayed = 0;
  let starInjuryGamesMissed = 0;
  let starHealthyGamesOff = 0;
  let contenderStarGamesPlayed = 0;
  let contenderStarInjuryGamesMissed = 0;
  for (const star of initialStars) {
    const row = statsById.get(star.playerId as string);
    const gamesPlayed = row?.gamesPlayed ?? 0;
    let gamesMissed = 0;
    for (const health of Object.values(state.season.health)) {
      const entry = health.players[star.playerId];
      if (entry !== undefined) {
        gamesMissed = entry.gamesMissed;
        break;
      }
    }
    starGamesPlayed += gamesPlayed;
    starInjuryGamesMissed += gamesMissed;
    starHealthyGamesOff += Math.max(0, SEASON_GAMES - gamesPlayed - gamesMissed);
    if (contenderStarIds.has(star.playerId as string)) {
      contenderStarGamesPlayed += gamesPlayed;
      contenderStarInjuryGamesMissed += gamesMissed;
    }
  }
  const starInjuryEvents = state.injuryEvents.filter((event) =>
    starIds.has(event.playerId as string),
  );
  const starRestEvents = runtime.log.rests.filter((event) => event.star && event.kind === 'rest');
  const starShutdowns = runtime.log.rests.filter(
    (event) => event.star && event.kind === 'shutdown',
  );
  const contenderStarRestGames = starRestEvents.filter((event) =>
    contenderStarIds.has(event.playerId),
  ).length;
  return {
    starCount: initialStars.length,
    starGamesPlayed,
    starInjuryGamesMissed,
    starHealthyGamesOff,
    starInjuryEvents: starInjuryEvents.length,
    starInjuryGamesOut: sumBy(starInjuryEvents, (event) => event.gamesOut),
    starRestGames: starRestEvents.length,
    starShutdowns: starShutdowns.length,
    contenderStarCount: contenderStarIds.size,
    contenderStarGamesPlayed,
    contenderStarInjuryGamesMissed,
    contenderStarRestGames,
  };
}

export interface YoungGroupMetrics {
  readonly teams: number;
  readonly youngPlayers: number;
  readonly youngMpg: number | null;
  readonly rookiePlayers: number;
  readonly rookieMpg: number | null;
  readonly youngMinuteSharePct: number;
}

function youngMinutesForGroups(
  state: HotSeatState,
  groups: { readonly tanking: readonly string[]; readonly contenders: readonly string[] },
): { readonly tanking: YoungGroupMetrics; readonly contenders: YoungGroupMetrics } {
  const statsById = new Map(state.season.playerStats.map((row) => [row.playerId as string, row]));
  const measure = (teamIds: readonly string[]): YoungGroupMetrics => {
    const teamSet = new Set(teamIds);
    const players = state.players.filter((player) => teamSet.has(player.teamId));
    let youngSeconds = 0;
    let totalSeconds = 0;
    const youngMpgs: number[] = [];
    const rookieMpgs: number[] = [];
    let youngCount = 0;
    let rookieCount = 0;
    for (const player of players) {
      const row = statsById.get(player.playerId as string);
      if (row === undefined) continue;
      totalSeconds += row.seconds;
      if (row.gamesPlayed <= 0) continue;
      const mpg = row.seconds / 60 / row.gamesPlayed;
      if (player.age <= 22) {
        youngCount += 1;
        youngSeconds += row.seconds;
        youngMpgs.push(mpg);
      }
      if (player.age <= 20) {
        rookieCount += 1;
        rookieMpgs.push(mpg);
      }
    }
    const avg = (values: readonly number[]): number | null =>
      values.length === 0
        ? null
        : Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
    return {
      teams: teamIds.length,
      youngPlayers: youngCount,
      youngMpg: avg(youngMpgs),
      rookiePlayers: rookieCount,
      rookieMpg: avg(rookieMpgs),
      youngMinuteSharePct:
        totalSeconds === 0 ? 0 : Math.round((youngSeconds / totalSeconds) * 1000) / 10,
    };
  };
  return { tanking: measure(groups.tanking), contenders: measure(groups.contenders) };
}

export interface BenchDiversityMetrics {
  readonly avgRotationPositions: number;
  readonly avgBenchRoles: number;
  readonly teamsWithFourPlusBenchRoles: number;
}

function benchDiversity(state: HotSeatState): BenchDiversityMetrics {
  const statsById = new Map(state.season.playerStats.map((row) => [row.playerId as string, row]));
  let positionTotal = 0;
  let benchRoleTotal = 0;
  let teamsWithFourPlus = 0;
  let teamCount = 0;
  for (const team of state.teams) {
    const roster = state.players.filter((player) => player.teamId === team.teamId);
    const withStats = roster
      .map((player) => {
        const row = statsById.get(player.playerId as string);
        const games = row?.gamesPlayed ?? 0;
        return {
          player,
          games,
          mpg: games > 0 && row !== undefined ? row.seconds / 60 / games : 0,
        };
      })
      .filter((entry) => entry.games >= 5);
    const byMinutes = [...withStats].sort(
      (left, right) =>
        right.mpg - left.mpg ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        (left.player.playerId < right.player.playerId ? -1 : 1),
    );
    const topNine = byMinutes.slice(0, 9);
    const positions = new Set(topNine.map((entry) => entry.player.positions.primary));
    const bench = byMinutes.slice(5, 10);
    const roles = new Set(bench.map((entry) => classifyHotSeatPlayerRole(entry.player)));
    positionTotal += positions.size;
    benchRoleTotal += roles.size;
    if (roles.size >= 4) teamsWithFourPlus += 1;
    teamCount += 1;
  }
  return {
    avgRotationPositions: teamCount === 0 ? 0 : Math.round((positionTotal / teamCount) * 10) / 10,
    avgBenchRoles: teamCount === 0 ? 0 : Math.round((benchRoleTotal / teamCount) * 10) / 10,
    teamsWithFourPlusBenchRoles: teamsWithFourPlus,
  };
}

export interface TrainingSummaryMetrics {
  readonly teamSlotsByIntensity: Record<'light' | 'standard' | 'heavy', number>;
  readonly teamSlotsByFocus: Record<string, number>;
  readonly finals: Array<{
    readonly teamId: string;
    readonly teamName: string;
    readonly timeline: string | null;
    readonly intensity: string;
    readonly focus: string | null;
    readonly developmentPlayerName: string | null;
  }>;
}

function trainingSummary(
  state: HotSeatState,
  runtime: HotSeatAiExperimentRuntime,
): TrainingSummaryMetrics {
  const finals = [...state.teams]
    .sort((left, right) => (left.teamId < right.teamId ? -1 : 1))
    .map((team) => {
      const plan = runtime.teamPlanFor(team.teamId);
      return {
        teamId: team.teamId,
        teamName: team.displayName,
        timeline: plan === null ? null : HOT_SEAT_TEAM_TIMELINE_LABELS[plan.timeline],
        intensity: plan?.trainingIntensity ?? 'standard',
        focus: plan?.trainingFocus ?? null,
        developmentPlayerName:
          plan?.developmentPlayerId === null || plan?.developmentPlayerId === undefined
            ? null
            : (state.players.find((player) => player.playerId === plan.developmentPlayerId)
                ?.displayName ?? plan.developmentPlayerId),
      };
    });
  return {
    teamSlotsByIntensity: runtime.log.trainingCounters.teamSlotsByIntensity,
    teamSlotsByFocus: runtime.log.trainingCounters.teamSlotsByFocus,
    finals,
  };
}

const TRAINING_FOCUS_ORDER: readonly HotSeatTrainingFocus[] = [
  'shooting',
  'defense',
  'playmaking',
  'rebounding',
  'athleticism',
  'iq',
];

const PROGRESSION_FAMILIES: readonly ProgressionSkillFamily[] = [
  'athleticism',
  'shooting',
  'iq',
  'defense',
  'rebounding',
];

const TRAINING_FOCUS_TO_FAMILY: Readonly<Record<HotSeatTrainingFocus, ProgressionSkillFamily>> = {
  shooting: 'shooting',
  defense: 'defense',
  playmaking: 'iq',
  rebounding: 'rebounding',
  athleticism: 'athleticism',
  iq: 'iq',
};

export interface TrainingGrowthFocusRow {
  readonly focus: string;
  readonly family: ProgressionSkillFamily;
  readonly teams: number;
  readonly players: number;
  readonly livingFamilyDelta: number;
  readonly baselineFamilyDelta: number;
  readonly livingOverallDelta: number;
  readonly baselineOverallDelta: number;
}

export interface TrainingGrowthDevelopmentRow {
  readonly playerName: string;
  readonly teamName: string;
  readonly age: number;
  readonly focus: string | null;
  readonly focusFamily: ProgressionSkillFamily | null;
  readonly livingOverallDelta: number;
  readonly baselineOverallDelta: number;
  readonly livingFamilyDelta: number | null;
  readonly baselineFamilyDelta: number | null;
}

export interface TrainingGrowthMetrics {
  readonly livingRetirements: number;
  readonly baselineRetirements: number;
  readonly playerCount: number;
  readonly youngPlayerCount: number;
  readonly livingOverallDelta: number;
  readonly baselineOverallDelta: number;
  readonly livingYoungOverallDelta: number;
  readonly baselineYoungOverallDelta: number;
  readonly livingFamilyDeltas: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly baselineFamilyDeltas: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly focusRows: readonly TrainingGrowthFocusRow[];
  readonly developmentPlayers: readonly TrainingGrowthDevelopmentRow[];
}

interface ProgressionPlayerSnapshot {
  readonly overall: number;
  readonly age: number;
  readonly name: string;
  readonly teamId: string;
  readonly families: Readonly<Record<ProgressionSkillFamily, number>>;
}

interface ProgressionPassResult {
  readonly before: ReadonlyMap<string, ProgressionPlayerSnapshot>;
  readonly after: ReadonlyMap<string, ProgressionPlayerSnapshot>;
  readonly retirements: number;
}

function progressionSnapshotOf(state: HotSeatState): Map<string, ProgressionPlayerSnapshot> {
  const snapshot = new Map<string, ProgressionPlayerSnapshot>();
  for (const player of state.players) {
    const ratings = player.detailedRatings as unknown as Record<string, number>;
    const families = {} as Record<ProgressionSkillFamily, number>;
    for (const family of PROGRESSION_FAMILIES) {
      const keys = SKILL_FAMILY_RATINGS[family];
      let total = 0;
      for (const key of keys) total += ratings[key] ?? 0;
      families[family] = total / keys.length;
    }
    snapshot.set(player.playerId as string, {
      overall: player.summaryRatings.overallRating,
      age: player.age,
      name: player.displayName,
      teamId: player.teamId as string,
      families,
    });
  }
  return snapshot;
}

function runProgressionPass(
  state: HotSeatState,
  runtime: HotSeatAiExperimentRuntime,
): ProgressionPassResult {
  const before = progressionSnapshotOf(state);
  const clone = structuredClone(state);
  const result = advanceHotSeatProgression(clone, { experiment: runtime });
  return {
    before,
    after: progressionSnapshotOf(clone),
    retirements: result.retirements.length,
  };
}

interface PlayerGrowthDelta {
  readonly overall: number;
  readonly families: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly age: number;
  readonly name: string;
}

function growthDeltasOf(pass: ProgressionPassResult): Map<string, PlayerGrowthDelta> {
  const deltas = new Map<string, PlayerGrowthDelta>();
  for (const [playerId, before] of pass.before) {
    const after = pass.after.get(playerId);
    if (after === undefined) continue;
    const families = {} as Record<ProgressionSkillFamily, number>;
    for (const family of PROGRESSION_FAMILIES) {
      families[family] = after.families[family] - before.families[family];
    }
    deltas.set(playerId, {
      overall: after.overall - before.overall,
      families,
      age: before.age,
      name: before.name,
    });
  }
  return deltas;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function meanOfNumbers(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function analyzeTrainingGrowth(input: {
  readonly livingState: HotSeatState;
  readonly livingRuntime: HotSeatAiExperimentRuntime;
  readonly baselineState: HotSeatState;
  readonly baselineRuntime: HotSeatAiExperimentRuntime;
}): TrainingGrowthMetrics {
  const livingPass = runProgressionPass(input.livingState, input.livingRuntime);
  const baselinePass = runProgressionPass(input.baselineState, input.baselineRuntime);
  const livingDeltas = growthDeltasOf(livingPass);
  const baselineDeltas = growthDeltasOf(baselinePass);
  const livingRosterByTeam = new Map<string, string[]>();
  const commonIds: string[] = [];
  for (const player of input.livingState.players) {
    const id = player.playerId as string;
    const roster = livingRosterByTeam.get(player.teamId) ?? [];
    roster.push(id);
    livingRosterByTeam.set(player.teamId, roster);
    if (livingDeltas.has(id) && baselineDeltas.has(id)) commonIds.push(id);
  }
  const overallAvg = (deltas: ReadonlyMap<string, PlayerGrowthDelta>, ids: readonly string[]) =>
    meanOfNumbers(ids.map((id) => deltas.get(id)?.overall ?? 0));
  const familyAvg = (
    deltas: ReadonlyMap<string, PlayerGrowthDelta>,
    ids: readonly string[],
    family: ProgressionSkillFamily,
  ) => meanOfNumbers(ids.map((id) => deltas.get(id)?.families[family] ?? 0));
  const youngIds = commonIds.filter((id) => (livingDeltas.get(id)?.age ?? 99) <= 25);
  const livingFamilyDeltas = {} as Record<ProgressionSkillFamily, number>;
  const baselineFamilyDeltas = {} as Record<ProgressionSkillFamily, number>;
  for (const family of PROGRESSION_FAMILIES) {
    livingFamilyDeltas[family] = round2(familyAvg(livingDeltas, commonIds, family));
    baselineFamilyDeltas[family] = round2(familyAvg(baselineDeltas, commonIds, family));
  }
  const focusTeams = new Map<HotSeatTrainingFocus, string[]>();
  for (const team of input.livingState.teams) {
    const plan = input.livingRuntime.teamPlanFor(team.teamId);
    const focus = plan?.trainingFocus ?? null;
    if (focus === null) continue;
    const teams = focusTeams.get(focus) ?? [];
    teams.push(team.teamId as string);
    focusTeams.set(focus, teams);
  }
  const focusRows: TrainingGrowthFocusRow[] = [];
  for (const focus of TRAINING_FOCUS_ORDER) {
    const teamIds = focusTeams.get(focus) ?? [];
    if (teamIds.length === 0) continue;
    const family = TRAINING_FOCUS_TO_FAMILY[focus];
    const cohort = teamIds.flatMap((teamId) =>
      (livingRosterByTeam.get(teamId) ?? []).filter(
        (id) => livingDeltas.has(id) && baselineDeltas.has(id),
      ),
    );
    focusRows.push({
      focus,
      family,
      teams: teamIds.length,
      players: cohort.length,
      livingFamilyDelta: round2(familyAvg(livingDeltas, cohort, family)),
      baselineFamilyDelta: round2(familyAvg(baselineDeltas, cohort, family)),
      livingOverallDelta: round2(overallAvg(livingDeltas, cohort)),
      baselineOverallDelta: round2(overallAvg(baselineDeltas, cohort)),
    });
  }
  const livingPlayersById = new Map(
    input.livingState.players.map((player) => [player.playerId as string, player] as const),
  );
  const developmentPlayers: TrainingGrowthDevelopmentRow[] = [];
  for (const team of [...input.livingState.teams].sort((left, right) =>
    left.teamId < right.teamId ? -1 : 1,
  )) {
    const plan = input.livingRuntime.teamPlanFor(team.teamId);
    if (plan === undefined || plan === null || plan.developmentPlayerId === null) continue;
    const player = livingPlayersById.get(plan.developmentPlayerId);
    if (player === undefined) continue;
    const id = player.playerId as string;
    const livingDelta = livingDeltas.get(id);
    const baselineDelta = baselineDeltas.get(id);
    if (livingDelta === undefined || baselineDelta === undefined) continue;
    const family =
      plan.trainingFocus === null ? null : TRAINING_FOCUS_TO_FAMILY[plan.trainingFocus];
    const currentTeam = input.livingState.teams.find((entry) => entry.teamId === player.teamId);
    developmentPlayers.push({
      playerName: player.displayName,
      teamName: currentTeam?.displayName ?? player.teamId,
      age: player.age,
      focus: plan.trainingFocus,
      focusFamily: family,
      livingOverallDelta: round2(livingDelta.overall),
      baselineOverallDelta: round2(baselineDelta.overall),
      livingFamilyDelta: family === null ? null : round2(livingDelta.families[family]),
      baselineFamilyDelta: family === null ? null : round2(baselineDelta.families[family]),
    });
  }
  developmentPlayers.sort(
    (left, right) =>
      right.livingOverallDelta - left.livingOverallDelta ||
      (left.playerName < right.playerName ? -1 : 1),
  );
  return {
    livingRetirements: livingPass.retirements,
    baselineRetirements: baselinePass.retirements,
    playerCount: commonIds.length,
    youngPlayerCount: youngIds.length,
    livingOverallDelta: round2(overallAvg(livingDeltas, commonIds)),
    baselineOverallDelta: round2(overallAvg(baselineDeltas, commonIds)),
    livingYoungOverallDelta: round2(overallAvg(livingDeltas, youngIds)),
    baselineYoungOverallDelta: round2(overallAvg(baselineDeltas, youngIds)),
    livingFamilyDeltas,
    baselineFamilyDeltas,
    focusRows,
    developmentPlayers,
  };
}

interface DigestEntry {
  readonly slot: number;
  readonly kind: 'signing' | 'callup' | 'trade';
  readonly teamId: string;
  readonly teamName: string;
  readonly headline: string;
  readonly why: string;
}

function buildDigest(runtime: HotSeatAiExperimentRuntime): {
  readonly signings: readonly DigestEntry[];
  readonly callups: readonly DigestEntry[];
  readonly trades: readonly DigestEntry[];
} {
  const signings = runtime.log.signings.map((event) => ({
    slot: event.slot,
    kind: 'signing' as const,
    teamId: event.teamId,
    teamName: event.teamName,
    headline: `${event.teamName} sign ${event.playerName} (${String(event.age)}, ${String(event.overall)} OVR, ${event.position}; ${event.fillKind === 'injury-cover' ? 'injury cover' : 'roster minimum'}; ${HOT_SEAT_PLAYER_ROLE_LABELS[event.role]})`,
    why: event.why,
  }));
  const callups = runtime.log.callups.map((event) => ({
    slot: event.slot,
    kind: 'callup' as const,
    teamId: event.teamId,
    teamName: event.teamName,
    headline: `${event.isRepeat ? '[repeat promotion] ' : ''}${event.teamName} promote ${event.playerName} (${String(event.age)}, ${String(event.overall)} OVR; ${HOT_SEAT_PLAYER_ROLE_LABELS[event.role]})`,
    why: event.why,
  }));
  const trades = runtime.log.trades.map((event) => {
    const firstSide = event.sides[0];
    const secondSide = event.sides[1];
    const teamId = secondSide?.teamId ?? firstSide?.teamId ?? 'unknown';
    const teamName = secondSide?.teamName ?? firstSide?.teamName ?? teamId;
    return {
      slot: event.slot,
      kind: 'trade' as const,
      teamId,
      teamName,
      headline:
        event.arm === 'living'
          ? `[${event.window}] ${event.summary}`
          : `[${event.window}] ${event.sides.map((side) => side.teamName).join(' <-> ')} trade`,
      why: event.why,
    };
  });
  return { signings, callups, trades };
}

interface StorylineCounts {
  readonly surpriseSellers: number;
  readonly desperateDeadlineBuyers: number;
  readonly nextManUpBreakouts: number;
  readonly restControversies: number;
  readonly total: number;
  readonly examples: Readonly<Record<string, readonly string[]>>;
  readonly extras: {
    readonly timelinePivots: number;
    readonly panicUpgrades: number;
    readonly veteranShutdowns: number;
    readonly roleCoverCallups: number;
    readonly firstTimeCallups: number;
    readonly repeatCallups: number;
    readonly distinctCallupPlayers: number;
    readonly bossFightGames: number;
    readonly bossUpsets: number;
    readonly restPrimeTime: number;
    readonly restNotable: number;
    readonly restQuiet: number;
    readonly otherRestEvents: number;
    readonly demandTrades: number;
    readonly injuryCoverTrades: number;
    readonly formalDemandPlayers: number;
    readonly pressLeakPlayers: number;
  };
}

function isSellerSide(side: HotSeatAiRuntimeTradeSide): boolean {
  if (side.role === 'seller') return true;
  if (side.role === 'buyer') return false;
  return (
    side.outgoingPlayers.length > 0 &&
    side.outgoingAssets.length === 0 &&
    (side.incomingAssets.length > 0 || side.incomingPlayers.length >= side.outgoingPlayers.length)
  );
}

function isBuyerSide(side: HotSeatAiRuntimeTradeSide): boolean {
  if (side.role === 'buyer') return true;
  if (side.role === 'seller') return false;
  return (
    side.incomingPlayers.length > 0 &&
    (side.outgoingAssets.length > 0 || side.incomingPlayers.length > side.outgoingPlayers.length)
  );
}

type HotSeatAiRuntimeTradeSide =
  HotSeatAiExperimentRuntime['log']['trades'][number]['sides'][number];

function analyzeStorylines(input: {
  readonly state: HotSeatState;
  readonly runtime: HotSeatAiExperimentRuntime;
  readonly initialState: HotSeatState;
  readonly deadlineSlot: number;
}): StorylineCounts {
  const { state, runtime, initialState, deadlineSlot } = input;
  const initialRank = runtime.initialTalentRanks;
  const teamCount = state.teams.length;
  const topThirdCutoff = Math.max(1, Math.ceil(teamCount / 3));
  const finalRows = new Map<string, { wins: number; losses: number }>();
  for (const row of collectStandingRows(state)) {
    finalRows.set(row.teamId, { wins: row.wins, losses: row.losses });
  }
  const teamName = (teamId: string): string =>
    state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;

  const surpriseSellerTeams = new Map<string, string>();
  const deadlineBuyers = new Map<string, string>();
  const deadlineBuyCountByTeam = new Map<string, number>();
  for (const trade of runtime.log.trades) {
    if (trade.slot > deadlineSlot) continue;
    for (const side of trade.sides) {
      const rank = initialRank.get(side.teamId) ?? teamCount;
      const record = finalRows.get(side.teamId);
      if (
        rank <= topThirdCutoff &&
        record !== undefined &&
        record.wins < record.losses &&
        isSellerSide(side) &&
        !surpriseSellerTeams.has(side.teamId)
      ) {
        surpriseSellerTeams.set(
          side.teamId,
          `${teamName(side.teamId)} (preseason #${String(rank)}, finished ${String(record.wins)}-${String(record.losses)}) sold talent before the deadline`,
        );
      }
      if (trade.slot >= deadlineSlot - 6 && trade.slot <= deadlineSlot && isBuyerSide(side)) {
        deadlineBuyCountByTeam.set(side.teamId, (deadlineBuyCountByTeam.get(side.teamId) ?? 0) + 1);
        const sentFirst = side.outgoingAssets.some((asset) => asset.toLowerCase().includes('1st'));
        const acquiredVet = side.incomingPlayers.find(
          (player) => (player.age ?? 0) >= 27 && (player.overall ?? 0) >= 74,
        );
        const record = side.wins + side.losses > 0 ? side : { wins: 0, losses: 0 };
        const under500 = record.wins <= record.losses;
        const winPct =
          record.wins + record.losses > 0 ? record.wins / (record.wins + record.losses) : 0.5;
        const timeline =
          side.timeline ??
          runtime.teamPlanFor(side.teamId)?.timeline ??
          runtime.baseTimelines.get(side.teamId);
        const isRebuilder = timeline === 'full-tank' || timeline === 'soft-retool' || winPct < 0.4;
        if (acquiredVet !== undefined && !isRebuilder && (sentFirst || under500)) {
          const existing = deadlineBuyers.get(side.teamId);
          if (existing === undefined) {
            deadlineBuyers.set(
              side.teamId,
              `${teamName(side.teamId)} (${String(record.wins)}-${String(record.losses)}) bought ${acquiredVet.displayName}${sentFirst ? ' for a 1st-round pick' : ' in a deadline push'}`,
            );
          }
        }
      }
    }
  }
  for (const [teamId, count] of deadlineBuyCountByTeam) {
    if (count >= 2 && !deadlineBuyers.has(teamId)) {
      deadlineBuyers.set(
        teamId,
        `${teamName(teamId)} made ${String(count)} deadline-week purchases`,
      );
    }
  }
  const timelineIndex = (timeline: string): number =>
    [
      'all-in-contender',
      'playoff-hopeful',
      'stuck-in-the-middle',
      'soft-retool',
      'full-tank',
    ].indexOf(timeline);
  for (const pivot of runtime.log.timelinePivots) {
    if (pivot.slot > deadlineSlot || surpriseSellerTeams.has(pivot.teamId)) continue;
    const rank = initialRank.get(pivot.teamId) ?? teamCount;
    const record = finalRows.get(pivot.teamId);
    if (
      rank <= topThirdCutoff &&
      record !== undefined &&
      record.wins < record.losses &&
      timelineIndex(pivot.from) <= 1 &&
      (timelineIndex(pivot.to) >= 3 ||
        (pivot.to === 'stuck-in-the-middle' && record.wins < record.losses))
    ) {
      surpriseSellerTeams.set(
        pivot.teamId,
        `${teamName(pivot.teamId)} (preseason #${String(rank)}) pivoted ${HOT_SEAT_TEAM_TIMELINE_LABELS[pivot.from]} -> ${HOT_SEAT_TEAM_TIMELINE_LABELS[pivot.to]} and finished ${String(record.wins)}-${String(record.losses)}`,
      );
    }
  }
  for (const [teamId, rank] of initialRank) {
    if (surpriseSellerTeams.has(teamId)) continue;
    const record = finalRows.get(teamId);
    if (rank > topThirdCutoff || record === undefined || record.wins >= record.losses) continue;
    const plan = runtime.teamPlanFor(teamId);
    if (plan === null) continue;
    const sellerMode =
      plan.timeline === 'soft-retool' ||
      plan.timeline === 'full-tank' ||
      (plan.timeline === 'stuck-in-the-middle' && plan.seller);
    if (sellerMode) {
      surpriseSellerTeams.set(
        teamId,
        `${teamName(teamId)} (preseason #${String(rank)}, finished ${String(record.wins)}-${String(record.losses)}) ended the season as a ${HOT_SEAT_TEAM_TIMELINE_LABELS[plan.timeline]} seller`,
      );
    }
  }

  const initialRosterByTeam = new Map<string, HotSeatPlayer[]>();
  for (const team of initialState.teams) {
    initialRosterByTeam.set(
      team.teamId,
      initialState.players
        .filter((player) => player.teamId === team.teamId)
        .sort(
          (left, right) =>
            right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
            (left.playerId < right.playerId ? -1 : 1),
        ),
    );
  }
  const topFiveInjuredByTeam = new Map<string, { name: string; gamesOut: number }>();
  for (const team of state.teams) {
    const initialRoster = initialRosterByTeam.get(team.teamId) ?? [];
    const topFiveIds = new Set(
      initialRoster.slice(0, 5).map((player) => player.playerId as string),
    );
    const injury = state.injuryEvents.find(
      (event) =>
        event.phase === 'regular' &&
        topFiveIds.has(event.playerId as string) &&
        event.teamId === team.teamId &&
        event.gamesOut >= 5,
    );
    if (injury !== undefined) {
      topFiveInjuredByTeam.set(team.teamId, {
        name: injury.displayName,
        gamesOut: injury.gamesOut,
      });
    }
  }
  const statsById = new Map(state.season.playerStats.map((row) => [row.playerId as string, row]));
  const nextManUp: string[] = [];
  for (const [teamId, initialRoster] of initialRosterByTeam) {
    const injury = topFiveInjuredByTeam.get(teamId);
    if (injury === undefined) continue;
    initialRoster.slice(5).forEach((player, index) => {
      if (player.summaryRatings.overallRating > 80) return;
      const row = statsById.get(player.playerId as string);
      if (row === undefined || row.gamesPlayed < 12) return;
      const mpg = row.seconds / 60 / row.gamesPlayed;
      const ppg = row.points / row.gamesPlayed;
      const baselineMpg = player.anchors?.minutesPerGame ?? player.stamina.historicalMpg;
      if (mpg < 16) return;
      if (ppg < 10 && mpg - baselineMpg < 6) return;
      nextManUp.push(
        `${player.displayName} (${teamName(teamId)}, preseason bench #${String(index + 6)}) averaged ${mpg.toFixed(1)} MPG after ${injury.name} went down for ${String(injury.gamesOut)}G`,
      );
    });
  }
  const restEvents = runtime.log.rests.filter((event) => event.star && event.controversy);
  const restNotableEvents = runtime.log.rests.filter(
    (event) => event.star && event.heat === 'notable',
  );
  const restExample = (event: (typeof runtime.log.rests)[number]): string => {
    const seedTag =
      event.opponentSeed !== null && event.opponentSeed <= 4
        ? ` (#${String(event.opponentSeed)} seed)`
        : '';
    const heatTag =
      event.heat === 'prime-time'
        ? ' [National TV Heat]'
        : event.heat === 'notable'
          ? ' [Notable]'
          : '';
    const opponentPct =
      event.opponentWinPct === null ? '' : ` (${(event.opponentWinPct * 100).toFixed(0)}%)`;
    return `${event.teamName} rest ${event.playerName} vs ${event.opponentName}${seedTag}${opponentPct} at slot ${String(event.slot)} (${event.reason})${heatTag}`;
  };
  const examples = {
    surpriseSellers: [...surpriseSellerTeams.values()].slice(0, 5),
    desperateDeadlineBuyers: [...deadlineBuyers.values()].slice(0, 5),
    nextManUpBreakouts: nextManUp.slice(0, 5),
    restControversies: restEvents.slice(0, 5).map(restExample),
    restNotable: restNotableEvents.slice(0, 4).map(restExample),
  };
  const surpriseSellers = surpriseSellerTeams.size;
  const desperateDeadlineBuyers = deadlineBuyers.size;
  const nextManUpBreakouts = nextManUp.length;
  const restControversies = restEvents.length;
  const callups = runtime.log.callups;
  const repeatCallups = callups.filter((event) => event.isRepeat).length;
  const rests = runtime.log.rests;
  const starRestLogs = rests.filter((event) => event.star && event.kind === 'rest');
  const otherRestLogs = rests.filter((event) => !(event.star && event.kind === 'rest'));
  return {
    surpriseSellers,
    desperateDeadlineBuyers,
    nextManUpBreakouts,
    restControversies,
    total: surpriseSellers + desperateDeadlineBuyers + nextManUpBreakouts + restControversies,
    examples,
    extras: {
      timelinePivots: runtime.log.timelinePivots.length,
      panicUpgrades: runtime.log.trades.filter((trade) => trade.panicUpgrade).length,
      veteranShutdowns: rests.filter((event) => event.kind === 'shutdown').length,
      roleCoverCallups: callups.length,
      firstTimeCallups: callups.length - repeatCallups,
      repeatCallups,
      distinctCallupPlayers: new Set(callups.map((event) => event.playerId)).size,
      bossFightGames: runtime.log.bossFightGames,
      bossUpsets: runtime.log.bossUpsets,
      restPrimeTime: starRestLogs.filter((event) => event.heat === 'prime-time').length,
      restNotable: starRestLogs.filter((event) => event.heat === 'notable').length,
      restQuiet: starRestLogs.filter((event) => event.heat === 'quiet').length,
      otherRestEvents: otherRestLogs.length,
      demandTrades: runtime.log.trades.filter((trade) => trade.demandDriven === true).length,
      injuryCoverTrades: runtime.log.trades.filter((trade) => trade.injuryCover === true).length,
      formalDemandPlayers: state.players.filter((player) => player.demandStage === 'formal-demand')
        .length,
      pressLeakPlayers: state.players.filter((player) => player.demandStage === 'press-leak')
        .length,
    },
  };
}

interface TradeVerification {
  readonly okay: boolean;
  readonly checkedTrades: number;
  readonly violations: readonly string[];
}

function verifyTrades(state: HotSeatState, runtime: HotSeatAiExperimentRuntime): TradeVerification {
  const violations: string[] = [];
  const teamName = (teamId: string): string =>
    state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const last10PctAtSlot = (teamId: string, slot: number): number => {
    const priorGames = state.season.games
      .filter(
        (game) =>
          game.phase === 'regular' &&
          game.slot <= slot &&
          (game.homeTeamId === teamId || game.awayTeamId === teamId),
      )
      .sort((left, right) => right.slot - left.slot || right.dayOffset - left.dayOffset)
      .slice(0, 10);
    if (priorGames.length === 0) return 0.5;
    const wins = priorGames.filter((game) => {
      const home = game.homeTeamId === teamId;
      return home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    }).length;
    return wins / priorGames.length;
  };
  for (const trade of runtime.log.trades) {
    for (const side of trade.sides) {
      const timeline =
        side.timeline ??
        runtime.teamPlanFor(side.teamId)?.timeline ??
        runtime.baseTimelines.get(side.teamId) ??
        null;
      const buyer = isBuyerSide(side);
      const seller = isSellerSide(side);
      const isRebuilder = timeline === 'full-tank' || timeline === 'soft-retool';
      const sentFirst = side.outgoingAssets.some((asset) => asset.toLowerCase().includes('1st'));
      const sentDraftAsset = side.outgoingAssets.some(
        (asset) => asset.toLowerCase().includes('pick') || asset.toLowerCase().includes('swap'),
      );
      const oldIncoming = side.incomingPlayers.find((player) => (player.age ?? 0) >= 30);
      if (buyer && isRebuilder) {
        const boughtVet = side.incomingPlayers.find((player) => {
          const age = player.age ?? 0;
          if (age >= 30) return true;
          if (sentDraftAsset && age >= 29) return true;
          return sentFirst && age >= 27;
        });
        if (boughtVet !== undefined) {
          violations.push(
            `${teamName(side.teamId)} (${timeline}) bought ${String(boughtVet.age)}-year-old ${boughtVet.displayName} with draft capital at slot ${String(trade.slot)}`,
          );
        }
      }
      if (buyer) {
        const youngBlock = side.outgoingPlayers.find(
          (player) => (player.age ?? 99) <= 24 && (player.overall ?? 0) >= 72,
        );
        const olderIncoming = side.incomingPlayers.find((player) => (player.age ?? 0) >= 25);
        const sideGames = side.wins + side.losses;
        const sideWinPct = sideGames === 0 ? 0.5 : side.wins / sideGames;
        const mayShedYoungBlocks =
          timeline === 'all-in-contender' ||
          ((side.gmPersonality === 'win-now-desperate' || side.gmPersonality === 'chaos-gm') &&
            (sideWinPct >= 0.55 || last10PctAtSlot(side.teamId, trade.slot) >= 0.6));
        if (youngBlock !== undefined && olderIncoming !== undefined && !mayShedYoungBlocks) {
          violations.push(
            `${teamName(side.teamId)} (${timeline ?? side.gmPersonality}) shed young building block ${youngBlock.displayName} (${String(youngBlock.age)}, ${String(youngBlock.overall)} OVR) for older ${olderIncoming.displayName} (${String(olderIncoming.age)}) at slot ${String(trade.slot)}`,
          );
        }
      }
      if (
        buyer &&
        (timeline === 'all-in-contender' ||
          timeline === 'playoff-hopeful' ||
          timeline === 'stuck-in-the-middle')
      ) {
        const incomingBest = Math.max(
          0,
          ...side.incomingPlayers.map((player) => player.overall ?? 0),
        );
        const nonsensicalDump =
          trade.demandDriven === true
            ? undefined
            : side.outgoingPlayers.find((player) => {
                const overall = player.overall ?? 0;
                const age = player.age ?? 99;
                if (age <= 23 && overall >= 80) return true;
                if (overall >= 88) return true;
                return overall >= 82 && incomingBest < overall - 1;
              });
        if (nonsensicalDump !== undefined) {
          violations.push(
            `${teamName(side.teamId)} (${timeline}) dumped core player ${nonsensicalDump.displayName} in a buy-side deal at slot ${String(trade.slot)}`,
          );
        }
        const veryOldIncoming = side.incomingPlayers.find((player) => (player.age ?? 0) >= 34);
        if (sentFirst && veryOldIncoming !== undefined) {
          violations.push(
            `${teamName(side.teamId)} sent a 1st-round pick for ${String(veryOldIncoming.age)}-year-old ${veryOldIncoming.displayName} at slot ${String(trade.slot)}`,
          );
        }
      }
      if (seller && isRebuilder && oldIncoming !== undefined) {
        violations.push(
          `${teamName(side.teamId)} (${timeline}) took back ${String(oldIncoming.age)}-year-old ${oldIncoming.displayName} in a sell at slot ${String(trade.slot)}`,
        );
      }
    }
  }
  return {
    okay: violations.length === 0,
    checkedTrades: runtime.log.trades.length,
    violations,
  };
}

export interface SanityResult {
  readonly schemaValid: boolean;
  readonly schemaIssues: readonly string[];
  readonly emptyRosterTeams: readonly string[];
  readonly rosterSizeViolations: readonly string[];
  readonly duplicatePlayerIds: readonly string[];
  readonly contractViolations: readonly string[];
  readonly hardCapViolations: readonly string[];
  readonly tradeLegalityIssues: readonly string[];
  readonly postDeadlineTrades: number;
  readonly gamesPlayedViolations: readonly string[];
  readonly repetitiveIdenticalTrades: number;
  readonly maxTradesBetweenPair: number;
  readonly epicWinTeams: readonly string[];
  readonly runawayWinTeams: readonly string[];
  readonly maxWins: number;
  readonly minWins: number;
  readonly hardIssues: readonly string[];
  readonly warnings: readonly string[];
}

function analyzeSanity(
  state: HotSeatState,
  runtime: HotSeatAiExperimentRuntime,
  deadlineSlot: number,
): SanityResult {
  const parsed = hotSeatStateSchema.safeParse(state);
  const schemaIssues = parsed.success
    ? []
    : parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  const emptyRosterTeams: string[] = [];
  const rosterSizeViolations: string[] = [];
  for (const team of state.teams) {
    const roster = state.players.filter((player) => player.teamId === team.teamId);
    const standard = roster.filter((player) => (player.rosterSlot ?? 'standard') !== 'two-way');
    if (roster.length === 0) emptyRosterTeams.push(team.teamId);
    if (standard.length < HOT_SEAT_MIN_ROSTER_SIZE || standard.length > HOT_SEAT_MAX_ROSTER_SIZE) {
      rosterSizeViolations.push(
        `${team.displayName}: ${String(standard.length)} standard players (allowed ${String(HOT_SEAT_MIN_ROSTER_SIZE)}-${String(HOT_SEAT_MAX_ROSTER_SIZE)})`,
      );
    }
  }
  const duplicateSet = new Set<string>();
  const duplicates: string[] = [];
  for (const player of [...state.players, ...state.freeAgentPlayers]) {
    const id = player.playerId as string;
    if (duplicateSet.has(id)) duplicates.push(id);
    duplicateSet.add(id);
  }
  const contractViolations: string[] = [];
  const hardCapViolations: string[] = [];
  for (const team of state.teams) {
    const roster = state.players.filter((player) => player.teamId === team.teamId);
    let payroll = 0;
    for (const player of roster) {
      const salary = player.contract.salaryDollars;
      if (!Number.isFinite(salary) || salary < 0) {
        contractViolations.push(`${player.displayName}: invalid salary ${String(salary)}`);
      }
      if (
        !Number.isInteger(player.contract.yearsRemaining) ||
        player.contract.yearsRemaining < 1 ||
        player.contract.yearsRemaining > 5
      ) {
        contractViolations.push(
          `${player.displayName}: yearsRemaining ${String(player.contract.yearsRemaining)} out of range`,
        );
      }
      payroll += Number.isFinite(salary) ? salary : 0;
    }
    const deadMoney = state.buyouts
      .filter((buyout) => buyout.teamId === team.teamId && buyout.seasonKey === state.seasonKey)
      .reduce((sum, buyout) => sum + buyout.dueThisSeasonDollars, 0);
    const total = payroll + deadMoney;
    const lock = state.hardCapLocks.find(
      (entry) => entry.teamId === team.teamId && entry.seasonKey === state.seasonKey,
    );
    if (lock !== undefined) {
      const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
      const max =
        lock.hardCap === 'second-apron' ? rules.secondApronDollars : rules.firstApronDollars;
      if (total > max) {
        hardCapViolations.push(
          `${team.displayName}: payroll ${String(total)} exceeds ${lock.hardCap} hard cap ${String(max)}`,
        );
      }
    }
  }
  const postDeadlineTrades = runtime.log.trades.filter((trade) => trade.slot > deadlineSlot).length;
  const tradeLegalityIssues = runtime.log.trades
    .filter((trade) => !trade.legal)
    .map((trade) => `${trade.summary} at slot ${String(trade.slot)}`);
  const gamesPlayedViolations: string[] = [];
  for (const team of state.teams) {
    let wins = 0;
    let losses = 0;
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      if (game.homeTeamId === team.teamId) {
        if (game.homePoints > game.awayPoints) wins += 1;
        else losses += 1;
      } else if (game.awayTeamId === team.teamId) {
        if (game.awayPoints > game.homePoints) wins += 1;
        else losses += 1;
      }
    }
    if (wins + losses !== SEASON_GAMES) {
      gamesPlayedViolations.push(
        `${team.displayName}: ${String(wins + losses)} regular-season games (expected ${String(SEASON_GAMES)})`,
      );
    }
  }
  const tradeKeys = new Map<string, number>();
  const pairCounts = new Map<string, number>();
  for (const trade of runtime.log.trades) {
    const key = JSON.stringify(
      trade.sides
        .map((side) => ({
          teamId: side.teamId,
          outgoing: side.outgoingPlayers.map((player) => player.displayName).sort(),
          outgoingAssets: [...side.outgoingAssets].sort(),
        }))
        .sort((left, right) => (left.teamId < right.teamId ? -1 : 1)),
    );
    tradeKeys.set(key, (tradeKeys.get(key) ?? 0) + 1);
    if (trade.sides.length >= 2) {
      const pair = trade.sides
        .slice(0, 2)
        .map((side) => side.teamId)
        .sort()
        .join('|');
      pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1);
    }
  }
  const repetitiveIdenticalTrades = [...tradeKeys.values()].reduce(
    (sum, count) => sum + Math.max(0, count - 1),
    0,
  );
  const maxTradesBetweenPair = Math.max(0, ...pairCounts.values());
  const rows = collectStandingRows(state);
  const maxWins = Math.max(...rows.map((row) => row.wins), 0);
  const minWins = Math.min(...rows.map((row) => row.wins), SEASON_GAMES);
  const epicWinTeams = rows
    .filter((row) => row.wins >= 70 && row.wins < 76)
    .map((row) => `${row.teamName} (${String(row.wins)}-${String(row.losses)})`);
  const runawayWinTeams = rows
    .filter((row) => row.wins >= 76)
    .map((row) => `${row.teamName} (${String(row.wins)}-${String(row.losses)})`);
  const hardIssues: string[] = [];
  if (schemaIssues.length > 0) hardIssues.push('state schema validation failed');
  if (emptyRosterTeams.length > 0) hardIssues.push('empty roster(s)');
  if (rosterSizeViolations.length > 0) hardIssues.push('roster size outside 12-15');
  if (duplicates.length > 0) hardIssues.push('duplicate player ids');
  if (contractViolations.length > 0) hardIssues.push('contract violations');
  if (hardCapViolations.length > 0) hardIssues.push('hard-cap violations');
  if (tradeLegalityIssues.length > 0) hardIssues.push('illegal trade flagged');
  if (postDeadlineTrades > 0) hardIssues.push('trade after deadline');
  if (gamesPlayedViolations.length > 0) hardIssues.push('team season game count mismatch');
  const warnings: string[] = [];
  if (repetitiveIdenticalTrades > 0) warnings.push('repetitive identical trades');
  if (runawayWinTeams.length > 0) warnings.push('runaway win total (76+ wins)');
  return {
    schemaValid: parsed.success,
    schemaIssues,
    emptyRosterTeams,
    rosterSizeViolations,
    duplicatePlayerIds: duplicates,
    contractViolations,
    hardCapViolations,
    tradeLegalityIssues,
    postDeadlineTrades,
    gamesPlayedViolations,
    repetitiveIdenticalTrades,
    maxTradesBetweenPair,
    epicWinTeams,
    runawayWinTeams,
    maxWins,
    minWins,
    hardIssues,
    warnings,
  };
}

export interface ArmAnalysis {
  readonly mode: 'baseline' | 'living';
  readonly finalParity: ParityMetrics;
  readonly deadlineParity: ParityMetrics;
  readonly standings: readonly StandingRow[];
  readonly health: HealthMetrics;
  readonly young: {
    readonly tanking: YoungGroupMetrics;
    readonly contenders: YoungGroupMetrics;
  };
  readonly benchDiversity: BenchDiversityMetrics;
  readonly training: TrainingSummaryMetrics;
  readonly digest: ReturnType<typeof buildDigest>;
  readonly storylines: StorylineCounts;
  readonly tradeVerification: TradeVerification;
  readonly sanity: SanityResult;
}

function analyzeArm(
  initial: HotSeatState,
  arm: ArmRunResult,
  groups: { readonly tanking: readonly string[]; readonly contenders: readonly string[] },
): ArmAnalysis {
  const state = arm.state;
  const runtime = arm.runtime;
  return {
    mode: arm.mode,
    finalParity: summarizeParity(collectStandingRows(state)),
    deadlineParity: summarizeParity(arm.deadlineRows),
    standings: collectStandingRows(state),
    health: analyzeHealth(state, runtime, initial),
    young: youngMinutesForGroups(state, groups),
    benchDiversity: benchDiversity(state),
    training: trainingSummary(state, runtime),
    digest: buildDigest(runtime),
    storylines: analyzeStorylines({
      state,
      runtime,
      initialState: initial,
      deadlineSlot: arm.deadlineSlot,
    }),
    tradeVerification: verifyTrades(state, runtime),
    sanity: analyzeSanity(state, runtime, arm.deadlineSlot),
  };
}

// ---------------------------------------------------------------------------
// Flags, registry payload, text report
// ---------------------------------------------------------------------------

export function parseLivingAiFlags(raw: string | undefined): HotSeatLivingAiFlags {
  const allOn: HotSeatLivingAiFlags = { ...DEFAULT_HOT_SEAT_LIVING_AI_FLAGS };
  if (raw === undefined || raw.trim() === '' || raw.trim() === 'all') return allOn;
  const trimmed = raw.trim();
  if (trimmed === 'none') {
    return {
      rotations: false,
      rest: false,
      training: false,
      injuryCover: false,
      pivots: false,
      trades: false,
    };
  }
  const aliases: Record<string, keyof HotSeatLivingAiFlags> = {
    rotations: 'rotations',
    rest: 'rest',
    training: 'training',
    'injury-cover': 'injuryCover',
    injuryCover: 'injuryCover',
    pivots: 'pivots',
    trades: 'trades',
  };
  const enabled = new Set<keyof HotSeatLivingAiFlags>();
  for (const token of trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)) {
    const key = aliases[token];
    if (key === undefined) {
      throw new UsageError(
        `--flags entries must be comma-separated from ${HOT_SEAT_LIVING_AI_FLAG_IDS.join(', ')} (or all/none); got "${token}"`,
      );
    }
    enabled.add(key);
  }
  return {
    rotations: enabled.has('rotations'),
    rest: enabled.has('rest'),
    training: enabled.has('training'),
    injuryCover: enabled.has('injuryCover'),
    pivots: enabled.has('pivots'),
    trades: enabled.has('trades'),
  };
}

function flagSummary(flags: HotSeatLivingAiFlags): string {
  const enabled = HOT_SEAT_LIVING_AI_FLAG_IDS.filter((id) => flags[id]);
  return enabled.length === 0 ? 'none' : enabled.join(', ');
}

export const labAiManagementPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab ai-management'),
  seed: seedSchema,
  teams: z.number().int().min(6).max(30),
  seasonYear: z.number().int(),
  seasonKey: z.string(),
  deadlineSlot: z.number().int(),
  flags: z.object({
    rotations: z.boolean(),
    rest: z.boolean(),
    training: z.boolean(),
    injuryCover: z.boolean(),
    pivots: z.boolean(),
    trades: z.boolean(),
  }),
  snapshotContract: z.object({
    baseline: z.object({
      version: z.number().int(),
      seasonYear: z.number().int(),
      plans: z.number().int().nonnegative(),
      signedPlayers: z.number().int().nonnegative(),
      callupPlayers: z.number().int().nonnegative(),
      coveredInjuryTeams: z.number().int().nonnegative(),
      proposalKeys: z.number().int().nonnegative(),
      tradePairs: z.number().int().nonnegative(),
      seasonTrades: z.number().int().nonnegative(),
      resumeOk: z.boolean(),
    }),
    living: z.object({
      version: z.number().int(),
      seasonYear: z.number().int(),
      plans: z.number().int().nonnegative(),
      signedPlayers: z.number().int().nonnegative(),
      callupPlayers: z.number().int().nonnegative(),
      coveredInjuryTeams: z.number().int().nonnegative(),
      proposalKeys: z.number().int().nonnegative(),
      tradePairs: z.number().int().nonnegative(),
      seasonTrades: z.number().int().nonnegative(),
      resumeOk: z.boolean(),
    }),
  }),
  baseTimelines: z.array(z.object({ teamId: franchiseIdSchema, timeline: z.string() })),
  trainingGrowth: z.unknown(),
  arms: z.object({
    baseline: z.object({
      finalParity: z.unknown(),
      deadlineParity: z.unknown(),
      standings: z.unknown(),
      health: z.unknown(),
      young: z.unknown(),
      benchDiversity: z.unknown(),
      training: z.unknown(),
      digest: z.unknown(),
      storylines: z.unknown(),
      tradeVerification: z.unknown(),
      sanity: z.unknown(),
    }),
    living: z.object({
      finalParity: z.unknown(),
      deadlineParity: z.unknown(),
      standings: z.unknown(),
      health: z.unknown(),
      young: z.unknown(),
      benchDiversity: z.unknown(),
      training: z.unknown(),
      digest: z.unknown(),
      storylines: z.unknown(),
      tradeVerification: z.unknown(),
      sanity: z.unknown(),
    }),
  }),
});
export type LabAiManagementPayload = z.infer<typeof labAiManagementPayloadSchema>;

export interface LabAiManagementArgs {
  seed?: string;
  teams?: string;
  season?: string;
  flags?: string;
  manifest?: string;
}

function fmt(value: number | null, digits = 1): string {
  return value === null ? 'n/a' : value.toFixed(digits);
}

function fmtSigned(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  return `${rounded >= 0 ? '+' : ''}${rounded.toFixed(digits)}`;
}

function diff(a: number, b: number): number {
  return a - b;
}

export function labAiManagement(args: LabAiManagementArgs = {}): CliReport {
  const seed = resolveSeed(args.seed);
  const teamCount = parseCount(args.teams, '--teams', DEFAULT_TEAMS);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  const seasonYear =
    args.season === undefined || args.season.trim() === '' ? undefined : Number(args.season.trim());
  if (
    args.season !== undefined &&
    (!/^\d{4}$/.test(args.season.trim()) || !Number.isInteger(seasonYear))
  ) {
    throw new UsageError(`--season must be a four-digit year (got "${args.season}")`);
  }
  const flags = parseLivingAiFlags(args.flags);
  const built = buildAiManagementLabLeague({
    ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
    seed,
    teamCount,
    ...(seasonYear === undefined ? {} : { seasonYear }),
  });
  const initial = built.state;
  const baselineRun = runArm({
    initialState: initial,
    packaged: built.packaged,
    eraId: built.eraId,
    mode: 'baseline',
    flags,
  });
  const livingRun = runArm({
    initialState: initial,
    packaged: built.packaged,
    eraId: built.eraId,
    mode: 'living',
    flags,
  });
  const baseTimelines = baselineRun.runtime.baseTimelines;
  const timelineTeams = [...initial.teams].sort((left, right) =>
    left.teamId < right.teamId ? -1 : 1,
  );
  const groups = {
    tanking: timelineTeams
      .filter((team) => baseTimelines.get(team.teamId) === 'full-tank')
      .map((team) => team.teamId as string),
    contenders: timelineTeams
      .filter((team) => baseTimelines.get(team.teamId) === 'all-in-contender')
      .map((team) => team.teamId as string),
  };
  const trainingGrowth = analyzeTrainingGrowth({
    livingState: livingRun.state,
    livingRuntime: livingRun.runtime,
    baselineState: baselineRun.state,
    baselineRuntime: baselineRun.runtime,
  });
  const baseline = analyzeArm(initial, baselineRun, groups);
  const living = analyzeArm(initial, livingRun, groups);
  const deadlineSlot = baselineRun.deadlineSlot;
  const seasonYearOut = built.seasonYear;
  const seasonKey = seasonKeyForYear(seasonYearOut);
  const snapshotContract = {
    baseline: snapshotContractCheck({
      snapshot: baselineRun.snapshot,
      resumeOk: baselineRun.snapshotResumeOk,
    }),
    living: snapshotContractCheck({
      snapshot: livingRun.snapshot,
      resumeOk: livingRun.snapshotResumeOk,
    }),
  };

  const failures: string[] = [];
  for (const [label, analysis] of [
    ['baseline', baseline],
    ['living', living],
  ] as const) {
    if (analysis.sanity.hardIssues.length > 0) {
      failures.push(
        `${label} balance sanity hard issue(s): ${analysis.sanity.hardIssues.join(', ')}`,
      );
    }
  }
  if (!snapshotContract.baseline.resumeOk) {
    failures.push('baseline living-AI snapshot failed resume determinism check');
  }
  if (!snapshotContract.living.resumeOk) {
    failures.push('living living-AI snapshot failed resume determinism check');
  }

  const details: string[] = [];
  details.push(
    `AI Management A/B Lab - ${String(teamCount)} teams - ${String(SEASON_GAMES)}-game regular season - ${String(seasonKey)} - seed ${seed}`,
  );
  details.push(
    `Experimental flags (living arm): ${flagSummary(flags)}. Same seeded initial league cloned into both arms; all teams AI-controlled. Baseline = shipped generic CPU (cpuRotationFor, standard training, no rest, queue-fill minimum signings, shipped AI trade market). Living = timeline + GM personality policies behind flags.`,
  );
  const timelineCounts = new Map<string, number>();
  for (const team of timelineTeams) {
    const timeline = baseTimelines.get(team.teamId) ?? 'stuck-in-the-middle';
    timelineCounts.set(timeline, (timelineCounts.get(timeline) ?? 0) + 1);
  }
  details.push(
    `Initial timelines: ${[...timelineCounts.entries()]
      .map(
        ([timeline, count]) =>
          `${HOT_SEAT_TEAM_TIMELINE_LABELS[timeline as HotSeatTeamTimeline]} ${String(count)}`,
      )
      .join(' | ')}`,
  );
  details.push('');

  details.push('STANDINGS & PARITY DIFF');
  details.push('  Metric | Baseline | Living | Delta');
  const parityRows: Array<[string, string, string, string]> = [
    [
      'Top seed (record)',
      `${baseline.finalParity.topTeamName} ${String(baseline.finalParity.topWins)}-${String(baseline.finalParity.topLosses)} (${fmtSigned(baseline.finalParity.topPointDifferential)})`,
      `${living.finalParity.topTeamName} ${String(living.finalParity.topWins)}-${String(living.finalParity.topLosses)} (${fmtSigned(living.finalParity.topPointDifferential)})`,
      `${String(diff(living.finalParity.topWins, baseline.finalParity.topWins))} W`,
    ],
    [
      'Top-seed strength (wins)',
      String(baseline.finalParity.topWins),
      String(living.finalParity.topWins),
      fmtSigned(diff(living.finalParity.topWins, baseline.finalParity.topWins), 0),
    ],
    [
      'Win spread (top - bottom)',
      String(baseline.finalParity.winSpread),
      String(living.finalParity.winSpread),
      fmtSigned(diff(living.finalParity.winSpread, baseline.finalParity.winSpread), 0),
    ],
    [
      'Tanking floor (worst wins)',
      `${String(baseline.finalParity.worstWins)} (${baseline.finalParity.worstTeamName})`,
      `${String(living.finalParity.worstWins)} (${living.finalParity.worstTeamName})`,
      fmtSigned(diff(living.finalParity.worstWins, baseline.finalParity.worstWins), 0),
    ],
    [
      'Bottom-5 average wins',
      fmt(baseline.finalParity.bottomFiveAvgWins, 1),
      fmt(living.finalParity.bottomFiveAvgWins, 1),
      fmtSigned(
        diff(living.finalParity.bottomFiveAvgWins, baseline.finalParity.bottomFiveAvgWins),
        1,
      ),
    ],
    [
      'Playoff race: bubble teams (<=3W of cutoff)',
      String(baseline.finalParity.bubbleTeams),
      String(living.finalParity.bubbleTeams),
      fmtSigned(diff(living.finalParity.bubbleTeams, baseline.finalParity.bubbleTeams), 0),
    ],
    [
      'Playoff race: cutoff gap (W)',
      fmt(baseline.finalParity.cutoffGap, 1),
      fmt(living.finalParity.cutoffGap, 1),
      fmtSigned(diff(living.finalParity.cutoffGap, baseline.finalParity.cutoffGap), 1),
    ],
    [
      'Deadline top seed (slot ' + String(deadlineSlot) + ')',
      `${baseline.deadlineParity.topTeamName} ${String(baseline.deadlineParity.topWins)}-${String(baseline.deadlineParity.topLosses)}`,
      `${living.deadlineParity.topTeamName} ${String(living.deadlineParity.topWins)}-${String(living.deadlineParity.topLosses)}`,
      `${String(diff(living.deadlineParity.topWins, baseline.deadlineParity.topWins))} W`,
    ],
    [
      'Deadline bubble / cutoff gap',
      `${String(baseline.deadlineParity.bubbleTeams)} / ${fmt(baseline.deadlineParity.cutoffGap, 1)}`,
      `${String(living.deadlineParity.bubbleTeams)} / ${fmt(living.deadlineParity.cutoffGap, 1)}`,
      `${String(diff(living.deadlineParity.bubbleTeams, baseline.deadlineParity.bubbleTeams))} / ${fmtSigned(diff(living.deadlineParity.cutoffGap, baseline.deadlineParity.cutoffGap), 1)}`,
    ],
  ];
  for (const [metric, baseValue, livingValue, delta] of parityRows) {
    details.push(`  ${metric} | ${baseValue} | ${livingValue} | ${delta}`);
  }
  details.push(
    `  Final top 3 (baseline): ${baseline.standings
      .slice(0, 3)
      .map((row) => `${row.teamName} ${String(row.wins)}-${String(row.losses)}`)
      .join(', ')}`,
  );
  details.push(
    `  Final top 3 (living): ${living.standings
      .slice(0, 3)
      .map((row) => `${row.teamName} ${String(row.wins)}-${String(row.losses)}`)
      .join(', ')}`,
  );
  details.push('');

  details.push('ROTATION & HEALTH REALITY CHECK');
  details.push('  Metric | Baseline | Living | Delta');
  const healthRows: Array<[string, string, string, string]> = [
    [
      'Star games played (total)',
      String(baseline.health.starGamesPlayed),
      String(living.health.starGamesPlayed),
      fmtSigned(diff(living.health.starGamesPlayed, baseline.health.starGamesPlayed), 0),
    ],
    [
      'Star injury games missed',
      String(baseline.health.starInjuryGamesMissed),
      String(living.health.starInjuryGamesMissed),
      fmtSigned(
        diff(living.health.starInjuryGamesMissed, baseline.health.starInjuryGamesMissed),
        0,
      ),
    ],
    [
      'Star injury events (games out)',
      `${String(baseline.health.starInjuryEvents)} (${String(baseline.health.starInjuryGamesOut)})`,
      `${String(living.health.starInjuryEvents)} (${String(living.health.starInjuryGamesOut)})`,
      `${String(diff(living.health.starInjuryEvents, baseline.health.starInjuryEvents))} (${String(diff(living.health.starInjuryGamesOut, baseline.health.starInjuryGamesOut))})`,
    ],
    [
      'Star healthy games off (rest/shutdown/DNP)',
      String(baseline.health.starHealthyGamesOff),
      String(living.health.starHealthyGamesOff),
      fmtSigned(diff(living.health.starHealthyGamesOff, baseline.health.starHealthyGamesOff), 0),
    ],
    [
      'Logged star rest games / shutdowns',
      `${String(baseline.health.starRestGames)} / ${String(baseline.health.starShutdowns)}`,
      `${String(living.health.starRestGames)} / ${String(living.health.starShutdowns)}`,
      `${String(diff(living.health.starRestGames, baseline.health.starRestGames))} / ${String(diff(living.health.starShutdowns, baseline.health.starShutdowns))}`,
    ],
    [
      'Contender-cohort stars: GP / injury games missed / rest',
      `${String(baseline.health.contenderStarGamesPlayed)} / ${String(baseline.health.contenderStarInjuryGamesMissed)} / ${String(baseline.health.contenderStarRestGames)}`,
      `${String(living.health.contenderStarGamesPlayed)} / ${String(living.health.contenderStarInjuryGamesMissed)} / ${String(living.health.contenderStarRestGames)}`,
      `${String(diff(living.health.contenderStarGamesPlayed, baseline.health.contenderStarGamesPlayed))} / ${String(diff(living.health.contenderStarInjuryGamesMissed, baseline.health.contenderStarInjuryGamesMissed))} / ${String(diff(living.health.contenderStarRestGames, baseline.health.contenderStarRestGames))}`,
    ],
    [
      'Tanking teams: young (age<=22) MPG / share%',
      `${fmt(baseline.young.tanking.youngMpg)} / ${fmt(baseline.young.tanking.youngMinuteSharePct)}%`,
      `${fmt(living.young.tanking.youngMpg)} / ${fmt(living.young.tanking.youngMinuteSharePct)}%`,
      `${fmtSigned(diff(living.young.tanking.youngMpg ?? 0, baseline.young.tanking.youngMpg ?? 0))} / ${fmtSigned(diff(living.young.tanking.youngMinuteSharePct, baseline.young.tanking.youngMinuteSharePct))}%`,
    ],
    [
      'Tanking teams: rookie (age<=20) MPG',
      fmt(baseline.young.tanking.rookieMpg),
      fmt(living.young.tanking.rookieMpg),
      fmtSigned(diff(living.young.tanking.rookieMpg ?? 0, baseline.young.tanking.rookieMpg ?? 0)),
    ],
    [
      'Contender teams: young (age<=22) MPG / share%',
      `${fmt(baseline.young.contenders.youngMpg)} / ${fmt(baseline.young.contenders.youngMinuteSharePct)}%`,
      `${fmt(living.young.contenders.youngMpg)} / ${fmt(living.young.contenders.youngMinuteSharePct)}%`,
      `${fmtSigned(diff(living.young.contenders.youngMpg ?? 0, baseline.young.contenders.youngMpg ?? 0))} / ${fmtSigned(diff(living.young.contenders.youngMinuteSharePct, baseline.young.contenders.youngMinuteSharePct))}%`,
    ],
    [
      'Contender teams: rookie (age<=20) MPG',
      fmt(baseline.young.contenders.rookieMpg),
      fmt(living.young.contenders.rookieMpg),
      fmtSigned(
        diff(living.young.contenders.rookieMpg ?? 0, baseline.young.contenders.rookieMpg ?? 0),
      ),
    ],
    [
      'Bench role diversity: avg distinct positions (top 9)',
      fmt(baseline.benchDiversity.avgRotationPositions),
      fmt(living.benchDiversity.avgRotationPositions),
      fmtSigned(
        diff(
          living.benchDiversity.avgRotationPositions,
          baseline.benchDiversity.avgRotationPositions,
        ),
        1,
      ),
    ],
    [
      'Bench role diversity: avg distinct bench roles / teams with 4+',
      `${fmt(baseline.benchDiversity.avgBenchRoles)} / ${String(baseline.benchDiversity.teamsWithFourPlusBenchRoles)}`,
      `${fmt(living.benchDiversity.avgBenchRoles)} / ${String(living.benchDiversity.teamsWithFourPlusBenchRoles)}`,
      `${fmtSigned(diff(living.benchDiversity.avgBenchRoles, baseline.benchDiversity.avgBenchRoles), 1)} / ${String(diff(living.benchDiversity.teamsWithFourPlusBenchRoles, baseline.benchDiversity.teamsWithFourPlusBenchRoles))}`,
    ],
  ];
  for (const [metric, baseValue, livingValue, delta] of healthRows) {
    details.push(`  ${metric} | ${baseValue} | ${livingValue} | ${delta}`);
  }
  const livingTraining = living.training;
  const intensity = livingTraining.teamSlotsByIntensity;
  const focus = livingTraining.teamSlotsByFocus;
  const focusEntries = TRAINING_FOCUS_ORDER.map((name) => [name, focus[name] ?? 0] as const);
  const focusTotal = focusEntries.reduce((sum, [, count]) => sum + count, 0);
  const focusText = focusEntries
    .map(
      ([name, count]) =>
        `${name} ${String(count)} (${focusTotal === 0 ? '0.0' : ((count / focusTotal) * 100).toFixed(1)}%)`,
    )
    .join(', ');
  const activeFocusBuckets = focusEntries.filter(([, count]) => count > 0).length;
  const topFocusShare =
    focusTotal === 0 ? 0 : (Math.max(...focusEntries.map(([, count]) => count)) / focusTotal) * 100;
  const livingDevelopmentTeams = livingTraining.finals.filter(
    (entry) => entry.developmentPlayerName !== null,
  ).length;
  details.push(
    `  Smart training focus (living): team-slots light ${String(intensity.light)} / standard ${String(intensity.standard)} / heavy ${String(intensity.heavy)}; focus team-slots ${focusText}; top focus ${topFocusShare.toFixed(1)}% across ${String(activeFocusBuckets)}/6 buckets; ${String(livingDevelopmentTeams)} development focuses active at season end. Baseline: shipped CPU defaults (no living training overrides).`,
  );
  details.push(
    `  Training plan sample (living): ${livingTraining.finals
      .filter((entry) => entry.focus !== null)
      .slice(0, 5)
      .map(
        (entry) =>
          `${entry.teamName} [${entry.timeline ?? 'n/a'}] ${entry.intensity}/${entry.focus}`,
      )
      .join(' | ')}`,
  );
  const growth = trainingGrowth;
  details.push(
    `  Training growth check (one progression pass on cloned final states, ${String(growth.playerCount)} shared players): living avg OVR ${fmtSigned(growth.livingOverallDelta, 2)} vs baseline ${fmtSigned(growth.baselineOverallDelta, 2)}; young (<=25, n=${String(growth.youngPlayerCount)}) ${fmtSigned(growth.livingYoungOverallDelta, 2)} vs ${fmtSigned(growth.baselineYoungOverallDelta, 2)}; retirements living ${String(growth.livingRetirements)} / baseline ${String(growth.baselineRetirements)}.`,
  );
  details.push(
    `  Family growth (living vs baseline): ${PROGRESSION_FAMILIES.map((family) => `${family} ${fmtSigned(growth.livingFamilyDeltas[family], 2)} vs ${fmtSigned(growth.baselineFamilyDeltas[family], 2)}`).join(', ')}.`,
  );
  details.push(
    `  Focused growth by living plan (family delta living vs baseline; OVR delta living vs baseline): ${growth.focusRows.length === 0 ? 'none' : growth.focusRows.map((row) => `${row.focus} [${String(row.teams)} teams, ${row.family} family] ${fmtSigned(row.livingFamilyDelta, 2)} vs ${fmtSigned(row.baselineFamilyDelta, 2)} / OVR ${fmtSigned(row.livingOverallDelta, 2)} vs ${fmtSigned(row.baselineOverallDelta, 2)}`).join(' | ')}`,
  );
  const devTop = growth.developmentPlayers.slice(0, 6);
  details.push(
    `  Development-focus growth (${String(growth.developmentPlayers.length)} players tracked; top ${String(devTop.length)}): ${
      devTop.length === 0
        ? 'none'
        : devTop
            .map(
              (row) =>
                `${row.playerName} (${row.teamName}, age ${String(row.age)}, ${row.focus ?? 'balanced'}${row.focusFamily === null ? '' : `/${row.focusFamily}`}): OVR ${fmtSigned(row.livingOverallDelta, 2)} vs ${fmtSigned(row.baselineOverallDelta, 2)}${row.livingFamilyDelta === null || row.baselineFamilyDelta === null ? '' : `, family ${fmtSigned(row.livingFamilyDelta, 2)} vs ${fmtSigned(row.baselineFamilyDelta, 2)}`}`,
            )
            .join(' | ')
    }`,
  );
  details.push('');

  details.push('TRANSACTION & DEADLINE DIGEST');
  const countLine = (arm: ArmAnalysis): string =>
    `signings ${String(arm.digest.signings.length)} (injury-cover ${String(
      arm.digest.signings.filter((entry) => entry.headline.includes('injury cover')).length,
    )}, roster-minimum ${String(
      arm.digest.signings.filter((entry) => entry.headline.includes('roster minimum')).length,
    )}), call-ups ${String(arm.digest.callups.length)} (first-time ${String(arm.storylines.extras.firstTimeCallups)}, repeat ${String(arm.storylines.extras.repeatCallups)}, distinct players ${String(arm.storylines.extras.distinctCallupPlayers)}), trades ${String(arm.digest.trades.length)}`;
  details.push(`  Baseline counts: ${countLine(baseline)}`);
  details.push(`  Living counts: ${countLine(living)}`);
  const printDigest = (label: string, arm: ArmAnalysis): void => {
    const entries = [...arm.digest.signings, ...arm.digest.callups, ...arm.digest.trades].sort(
      (left, right) =>
        left.slot - right.slot ||
        (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0) ||
        (left.teamName < right.teamName ? -1 : 1),
    );
    details.push(`  ${label} digest (${String(entries.length)} events):`);
    if (entries.length === 0) {
      details.push('    (no notable transactions)');
      return;
    }
    for (const entry of entries) {
      details.push(`    [slot ${String(entry.slot)}] ${entry.headline} | Why: ${entry.why}`);
    }
  };
  printDigest('Baseline', baseline);
  printDigest('Living', living);
  details.push(
    `  Trade sanity (living): ${living.tradeVerification.okay ? 'PASS' : 'FLAG'} - checked ${String(living.tradeVerification.checkedTrades)} trade(s); ${living.tradeVerification.violations.length === 0 ? 'no contender core dumps, no young-building-block sheds, no tanker picks-for-30+ vets.' : living.tradeVerification.violations.join('; ')}`,
  );
  if (!baseline.tradeVerification.okay) {
    details.push(
      `  Trade sanity (baseline observations): ${baseline.tradeVerification.violations.length} flag(s) - ${baseline.tradeVerification.violations.slice(0, 3).join('; ')}`,
    );
  }
  details.push('');

  details.push('STORYLINE DENSITY TEST');
  details.push('  Hook | Baseline | Living');
  details.push(
    `  Surprise sellers | ${String(baseline.storylines.surpriseSellers)} | ${String(living.storylines.surpriseSellers)}`,
  );
  details.push(
    `  Desperate deadline buyers | ${String(baseline.storylines.desperateDeadlineBuyers)} | ${String(living.storylines.desperateDeadlineBuyers)}`,
  );
  details.push(
    `  Next-man-up injury breakouts | ${String(baseline.storylines.nextManUpBreakouts)} | ${String(living.storylines.nextManUpBreakouts)}`,
  );
  details.push(
    `  Rest controversies | ${String(baseline.storylines.restControversies)} | ${String(living.storylines.restControversies)}`,
  );
  details.push(
    `  TOTAL organic hooks | ${String(baseline.storylines.total)} | ${String(living.storylines.total)} | ${fmtSigned(diff(living.storylines.total, baseline.storylines.total), 0)}`,
  );
  details.push(
    `  Star rest heat: prime-time ${String(living.storylines.extras.restPrimeTime)} / notable ${String(living.storylines.extras.restNotable)} / quiet ${String(living.storylines.extras.restQuiet)} (= ${String(living.health.starRestGames)} logged star rest games; engine star set; contender-cohort star rest ${String(living.health.contenderStarRestGames)}); non-star/shutdown rest events ${String(living.storylines.extras.otherRestEvents)}.`,
  );
  details.push(
    `  Living-only extras: timeline pivots ${String(living.storylines.extras.timelinePivots)}, panic upgrades ${String(living.storylines.extras.panicUpgrades)}, veteran shutdowns ${String(living.storylines.extras.veteranShutdowns)}, role cover call-ups ${String(living.storylines.extras.roleCoverCallups)} (first-time ${String(living.storylines.extras.firstTimeCallups)} / repeat ${String(living.storylines.extras.repeatCallups)} / distinct players ${String(living.storylines.extras.distinctCallupPlayers)}), boss-fight games ${String(living.storylines.extras.bossFightGames)} (upsets ${String(living.storylines.extras.bossUpsets)}), demand trades ${String(living.storylines.extras.demandTrades)} / injury-cover trades ${String(living.storylines.extras.injuryCoverTrades)} (formal-demand players at end ${String(living.storylines.extras.formalDemandPlayers)}, press-leak ${String(living.storylines.extras.pressLeakPlayers)})`,
  );
  const printStoryExamples = (label: string, story: StorylineCounts): void => {
    for (const [category, examples] of Object.entries(story.examples)) {
      if (examples.length === 0) continue;
      details.push(`  ${label} ${category}: ${examples.join(' || ')}`);
    }
  };
  printStoryExamples('Baseline', baseline.storylines);
  printStoryExamples('Living', living.storylines);
  details.push('');

  details.push('LIVING-AI SNAPSHOT CONTRACT');
  for (const [label, check] of [
    ['Baseline', snapshotContract.baseline],
    ['Living', snapshotContract.living],
  ] as const) {
    details.push(
      `  ${label}: version ${String(check.version)} · ${String(check.seasonYear)} · ${String(check.plans)} team plan(s) · signed ${String(check.signedPlayers)} · callups ${String(check.callupPlayers)} · covered injury teams ${String(check.coveredInjuryTeams)} · proposal keys ${String(check.proposalKeys)} · trade pairs ${String(check.tradePairs)} · season trades ${String(check.seasonTrades)} · resume determinism ${check.resumeOk ? 'PASS' : 'FAIL'}`,
    );
  }
  details.push('');

  details.push('BALANCE SANITY CHECK');
  for (const [label, arm] of [
    ['Baseline', baseline],
    ['Living', living],
  ] as const) {
    const s = arm.sanity;
    details.push(
      `  ${label}: schema ${s.schemaValid ? 'OK' : 'FAIL'}; empty rosters ${String(s.emptyRosterTeams.length)}; roster-size violations ${String(s.rosterSizeViolations.length)}; duplicate ids ${String(s.duplicatePlayerIds.length)}; contract violations ${String(s.contractViolations.length)}; cap/hard-cap violations ${String(s.hardCapViolations.length)}; illegal trades ${String(s.tradeLegalityIssues.length)}; post-deadline trades ${String(s.postDeadlineTrades)}; game-count violations ${String(s.gamesPlayedViolations.length)}; identical repeated trades ${String(s.repetitiveIdenticalTrades)} (max trades between pair ${String(s.maxTradesBetweenPair)}); max wins ${String(s.maxWins)}, min wins ${String(s.minWins)}; epic 70-75 win teams (kept as boss seasons) ${s.epicWinTeams.length === 0 ? 'none' : s.epicWinTeams.join(', ')}; runaway 76+ win teams ${s.runawayWinTeams.length === 0 ? 'none' : s.runawayWinTeams.join(', ')}`,
    );
    if (s.hardIssues.length > 0)
      details.push(`    HARD FLAGS (${label}): ${s.hardIssues.join(', ')}`);
    if (s.warnings.length > 0) details.push(`    WARNINGS (${label}): ${s.warnings.join(', ')}`);
    if (s.emptyRosterTeams.length > 0)
      details.push(`    Empty rosters: ${s.emptyRosterTeams.join(', ')}`);
    if (s.rosterSizeViolations.length > 0)
      details.push(`    Roster sizes: ${s.rosterSizeViolations.join('; ')}`);
    if (s.hardCapViolations.length > 0)
      details.push(`    Hard cap: ${s.hardCapViolations.join('; ')}`);
    if (s.tradeLegalityIssues.length > 0)
      details.push(`    Trade legality: ${s.tradeLegalityIssues.join('; ')}`);
    if (s.gamesPlayedViolations.length > 0)
      details.push(`    Games: ${s.gamesPlayedViolations.join('; ')}`);
  }
  details.push('');
  details.push(
    'Lab-only prototype: no web UI, no persistence, no shipped defaults changed; all randomness is seeded and experiment state lives only in this process.',
  );

  const payload = labAiManagementPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab ai-management',
    seed,
    teams: teamCount,
    seasonYear: seasonYearOut,
    seasonKey,
    deadlineSlot,
    flags,
    snapshotContract,
    baseTimelines: timelineTeams.map((team) => ({
      teamId: team.teamId,
      timeline: baseTimelines.get(team.teamId) ?? 'stuck-in-the-middle',
    })),
    trainingGrowth,
    arms: {
      baseline: {
        finalParity: baseline.finalParity,
        deadlineParity: baseline.deadlineParity,
        standings: baseline.standings,
        health: baseline.health,
        young: baseline.young,
        benchDiversity: baseline.benchDiversity,
        training: baseline.training,
        digest: baseline.digest,
        storylines: baseline.storylines,
        tradeVerification: baseline.tradeVerification,
        sanity: baseline.sanity,
      },
      living: {
        finalParity: living.finalParity,
        deadlineParity: living.deadlineParity,
        standings: living.standings,
        health: living.health,
        young: living.young,
        benchDiversity: living.benchDiversity,
        training: living.training,
        digest: living.digest,
        storylines: living.storylines,
        tradeVerification: living.tradeVerification,
        sanity: living.sanity,
      },
    },
  });

  return makeReport(
    'lab ai-management',
    {
      seed,
      teams: teamCount,
      ...(args.season === undefined ? {} : { season: seasonYearOut }),
      ...(args.flags === undefined ? {} : { flags: args.flags }),
    },
    { details, payload, failures },
  );
}
