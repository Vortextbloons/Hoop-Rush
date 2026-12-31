import { z } from 'zod';
import {
  UNIVERSE_TRADE_DEADLINE_SLOT,
  franchiseIdSchema,
  universeGmLedgerEntrySchema,
  universeHeaderSchema,
  universeLivingAiSnapshotSchema,
  universeReportCardSchema,
  universeSeasonArchiveSchema,
  universeStateSchema,
  universeRunVariantSchema,
  universeDestinyModeSchema,
  playerVersionId as makePlayerVersionId,
  seedFromString,
  seedSchema,
  type UniverseCommand,
  type UniverseLivingAiSnapshot,
  type UniversePlayer,
  type UniverseState,
  type UniverseRunVariant,
  type UniverseDestinyMode,
  type Position,
  type Seed,
  type TradePlayer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  applyUniverseCommand,
  assignProgressionTrajectory,
  buildCareerArcIndex,
  historicalCatalogFromDraftCatalog,
  resolvePlayerDestiny,
  buildUniverseReportCard,
  buildTradeLeagueSnapshot,
  championHistoryOf,
  buildUniversePatienceBoard,
  createEngineContext,
  createUniverseRuntimeDriver,
  evaluateUniverseMorale,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  universeEraProfileForSeason,
  universeTradeOffersForPlayer,
  universeTradeOffersForUserBestPlayer,
  patienceBandFor,
  seasonKeyForYear,
  tradeProspectsFromDraftCatalog,
  type UniverseCommandEnvironment,
  type UniverseInitialTeam,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile } from './data-loader.ts';
import {
  createUniverseDiagnosticsCollector,
  universeDiagnosticsSchema,
  type UniverseDiagnostics,
  type UniverseDiagnosticsCollector,
} from './lab-franchise-universe-diagnostics.ts';
import { buildCustomUniverseLeague, loadCustomRosterFile } from './lab-franchise-universe-roster.ts';
import {
  HOT_SEAT_SCENARIO_IDS,
  buildHotSeatScenarioRun,
  formatHotSeatScenarioDollars,
  parseUniverseLabScenarioId,
  type UniverseLabScenarioId,
} from './lab-franchise-universe-scenarios.ts';

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const UNIVERSE_DEFAULT_TEAMS = 30;
const UNIVERSE_DEFAULT_YEARS = 4;

export function resolveUniverseSeed(raw: string | undefined): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString('hoop-rush-hot-seat:1'));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  return seedSchema.parse(seedFromString(`hoop-rush-hot-seat:${trimmed}`));
}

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
  const playable = [...new Set([candidate.positions.primary, ...candidate.positions.playable])].sort();
  const secondary = [...new Set(candidate.positions.secondary)].filter((position) => position !== candidate.positions.primary);
  return { primary: candidate.positions.primary, secondary: secondary.slice(0, 4), playable };
}

export function buildInitialUniverseLeague(args: {
  manifest?: string;
  seed: Seed;
  teamCount: number;
  years: 4 | 5;
  userTeamId?: string;
  variant?: UniverseRunVariant;
  persistedMorale?: boolean;
  destiny?: UniverseDestinyMode;
}): { state: UniverseState; packaged: ReturnType<typeof createPackagedData>; eraId: string } {
  const packaged = createPackagedData(args.manifest);
  const catalog = packaged.draftCatalog();
  const careerArcs = args.destiny === undefined ? undefined : buildCareerArcIndex(historicalCatalogFromDraftCatalog(catalog));
  const seasonYear = latestCatalogSeasonYear(catalog.candidates);
  const slots = packaged.manifest.modernFranchiseSlots.slice(0, args.teamCount);
  if (slots.length !== args.teamCount) {
    throw new UsageError(
      `manifest has only ${String(packaged.manifest.modernFranchiseSlots.length)} franchise slots; cannot build ${String(args.teamCount)} teams`,
    );
  }
  const half = args.teamCount / 2;
  const selectedTeams: UniverseInitialTeam[] = slots.map((slot, index) => ({
    teamId: franchiseIdSchema.parse(slot.franchiseId),
    displayName: slot.displayName,
    abbreviation: slot.franchiseId.slice(0, 3).toUpperCase(),
    conference: index < half ? 'east' : 'west',
  }));
  const userTeamId =
    args.userTeamId !== undefined
      ? franchiseIdSchema.parse(args.userTeamId)
      : (selectedTeams[0]?.teamId ?? franchiseIdSchema.parse('hawks'));
  if (!selectedTeams.some((team) => team.teamId === userTeamId)) {
    throw new UsageError(`--team ${String(args.userTeamId)} is not in the selected league field`);
  }
  const snapshot = buildTradeLeagueSnapshot({
    seasonYear,
    seed: args.seed,
    teams: selectedTeams.map((team) => ({ teamId: team.teamId, displayName: team.displayName })),
    prospects: tradeProspectsFromDraftCatalog(catalog),
    rosterSize: 10,
  });
  const candidateByPlayer = new Map<string, (typeof catalog.candidates)[number]>();
  for (const candidate of catalog.candidates) {
    const candidateYear = Number(candidate.seasonKey.slice(0, 4));
    if (!Number.isInteger(candidateYear) || candidateYear > seasonYear) continue;
    const existing = candidateByPlayer.get(candidate.playerId);
    if (
      existing === undefined ||
      candidate.seasonKey > existing.seasonKey ||
      (candidate.seasonKey === existing.seasonKey && candidate.summaryRatings.overallRating > existing.summaryRatings.overallRating)
    ) {
      candidateByPlayer.set(candidate.playerId, candidate);
    }
  }
  const initialSeasonKey = seasonKeyForYear(seasonYear);
  const players: UniversePlayer[] = snapshot.players.map((tradePlayer: TradePlayer) => {
    const candidate = candidateByPlayer.get(tradePlayer.playerId);
    const careerSeed = seedSchema.parse(seedFromString(`hoop-rush-hot-seat:career:${args.seed}:${tradePlayer.playerId}`));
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
    if (candidate !== undefined) {
      const positions = candidatePositions(candidate);
      const overall = Math.max(40, Math.min(100, tradePlayer.overall));
      const careerArc = careerArcs?.get(tradePlayer.playerId);
      const destiny =
        args.destiny === undefined
          ? undefined
          : resolvePlayerDestiny({
              runSeed: args.seed,
              playerId: tradePlayer.playerId,
              age: tradePlayer.age,
              overall,
              seasonYear,
              destiny: args.destiny,
              ...(careerArc === undefined ? {} : { arc: careerArc }),
            });
      const trajectory = destiny?.trajectory ?? assignProgressionTrajectory(careerSeed, tradePlayer.playerId);
      const headroom = tradePlayer.age <= 21 ? 12 : tradePlayer.age <= 24 ? 7 : tradePlayer.age <= 27 ? 3 : 0;
      return {
        playerId: tradePlayer.playerId,
        playerVersionId: candidate.playerVersionId,
        displayName: tradePlayer.displayName,
        teamId: tradePlayer.teamId,
        age: tradePlayer.age,
        positions,
        heightInches: candidate.heightInches,
        weightLbs: candidate.weightLbs,
        summaryRatings: candidate.summaryRatings,
        detailedRatings: candidate.detailedRatings,
        tendencies: candidate.tendencies,
        stamina: candidate.stamina,
        durability: candidate.durability,
        ...(candidate.anchors === undefined ? {} : { anchors: candidate.anchors }),
        ...(candidate.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: candidate.reconstructedThreePoint }),
        isRookie: false,
        draftYear: null,
        trajectory,
        ...(destiny?.boomOrBustOutcome == null ? {} : { boomOrBustOutcome: destiny.boomOrBustOutcome }),
        peakOverall: Math.max(overall, candidate.summaryRatings.overallRating),
        potentialOverall: destiny?.potentialOverall ?? Math.min(99, overall + headroom),
        starPatience: 70,
        contract,
      };
    }
    const profileSeed = seedSchema.parse(seedFromString(`hoop-rush-hot-seat:profile:${args.seed}:${tradePlayer.playerId}`));
    return createSyntheticUniversePlayer({
      playerId: tradePlayer.playerId,
      playerVersionId: makePlayerVersionId(tradePlayer.playerId, tradePlayer.teamId, 'hot-seat', initialSeasonKey),
      displayName: tradePlayer.displayName,
      teamId: tradePlayer.teamId,
      age: tradePlayer.age,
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
  const state = createUniverseBaseState({
    runId: `hot-seat-${args.seed.slice(0, 12)}`,
    runSeed: args.seed,
    nowIso: LAB_NOW_ISO,
    seasonYear,
    userTeamId,
    clockYears: args.years,
    teams: selectedTeams,
    players,
    ...(args.variant === undefined ? {} : { variant: args.variant }),
    // Default to the shipped persisted-morale path; pass persistedMorale: false
    // (--legacy-morale) to reproduce the old derived-only behavior for comparison.
    persistedMorale: args.persistedMorale ?? true,
  });
  return { state, packaged, eraId: eraIdForSeasonYear(packaged, seasonYear) };
}

export const labUniversePlayerReactionSchema = z.object({
  playerId: z.string().min(1).max(80),
  displayName: z.string().min(1).max(96),
  overall: z.number(),
  age: z.number().int(),
  starPatience: z.number().int().min(0).max(100),
  patienceBand: z.enum(['content', 'restless', 'extension-refusal', 'trade-demand']),
  persistedMood: z.number().int().min(0).max(100).nullable(),
  demandStage: z.enum(['content', 'grumbling', 'role-pushback', 'press-leak', 'formal-demand']).nullable(),
  trajectory: z.string().min(1).max(48),
  potentialOverall: z.number(),
  salaryDollars: z.number().int().nonnegative(),
  contractYearsRemaining: z.number().int(),
  expectedRole: z.string().min(1).max(48),
  expectedMinutes: z.number(),
  actualMinutes: z.number(),
  minutesRatio: z.number(),
  expectedUsage: z.number(),
  actualUsage: z.number().nullable(),
  morale: z.number().int().min(0).max(100),
  teammateChemistry: z.number().int(),
  coachChemistry: z.number().int(),
  promiseStatus: z.string().min(1).max(48),
  promisedMinutes: z.number().nullable(),
  publicDemand: z.boolean(),
  demandDestinationTeamName: z.string().min(1).max(96).nullable(),
  reasons: z.array(z.string().min(1).max(240)).max(12),
});
export type LabUniversePlayerReaction = z.infer<typeof labUniversePlayerReactionSchema>;

export const labUniverseReactionsSchema = z.object({
  userTeam: z.array(labUniversePlayerReactionSchema),
  starAlerts: z.array(
    z.object({
      playerId: z.string().min(1).max(80),
      displayName: z.string().min(1).max(96),
      teamId: franchiseIdSchema,
      teamName: z.string().min(1).max(96),
      overall: z.number(),
      patience: z.number().int().min(0).max(100),
      band: z.enum(['restless', 'extension-refusal', 'trade-demand']),
      tradeDemanded: z.boolean(),
      extensionRefused: z.boolean(),
      summary: z.string().min(1).max(240),
    }),
  ),
  counts: z.object({
    userTeamPlayers: z.number().int().nonnegative(),
    publicDemands: z.number().int().nonnegative(),
    brokenPromises: z.number().int().nonnegative(),
    tradeDemands: z.number().int().nonnegative(),
    extensionRefusals: z.number().int().nonnegative(),
  }),
});
export type LabUniverseReactions = z.infer<typeof labUniverseReactionsSchema>;

export function buildPlayerReactions(state: UniverseState): LabUniverseReactions {
  const board = evaluateUniverseMorale(state, state.userTeamId);
  const playerById = new Map(state.players.map((player) => [player.playerId as string, player]));
  const userTeam: LabUniversePlayerReaction[] = board.players.map((assessment) => {
    const player = playerById.get(assessment.playerId);
    const patience = player?.starPatience ?? 70;
    return {
      playerId: assessment.playerId,
      displayName: assessment.displayName,
      overall: assessment.overall,
      age: assessment.age,
      starPatience: patience,
      patienceBand: patienceBandFor(patience),
      persistedMood: player?.persistedMood ?? null,
      demandStage: player?.demandStage ?? null,
      trajectory: player?.trajectory ?? 'unknown',
      potentialOverall: player?.potentialOverall ?? assessment.overall,
      salaryDollars: player?.contract.salaryDollars ?? 0,
      contractYearsRemaining: player?.contract.yearsRemaining ?? 0,
      expectedRole: assessment.expectedRole,
      expectedMinutes: assessment.expectedMinutes,
      actualMinutes: assessment.actualMinutes,
      minutesRatio: assessment.minutesRatio,
      expectedUsage: assessment.expectedUsage,
      actualUsage: assessment.actualUsage,
      morale: assessment.morale,
      teammateChemistry: assessment.teammateChemistry,
      coachChemistry: assessment.coachChemistry,
      promiseStatus: assessment.promiseStatus,
      promisedMinutes: assessment.promisedMinutes,
      publicDemand: assessment.publicDemand,
      demandDestinationTeamName: assessment.demandDestinationTeamName,
      reasons: assessment.reasons.slice(0, 12),
    };
  });
  const patienceBoard = buildUniversePatienceBoard(state);
  const starAlerts = patienceBoard.players
    .filter((entry) => entry.band !== 'content')
    .map((entry) => ({
      playerId: entry.playerId,
      displayName: entry.displayName,
      teamId: entry.teamId,
      teamName: entry.teamName,
      overall: entry.overall,
      patience: entry.patience,
      band: entry.band as 'restless' | 'extension-refusal' | 'trade-demand',
      tradeDemanded: entry.tradeDemanded,
      extensionRefused: entry.extensionRefused,
      summary: entry.summary,
    }));
  return labUniverseReactionsSchema.parse({
    userTeam,
    starAlerts,
    counts: {
      userTeamPlayers: userTeam.length,
      publicDemands: board.publicDemands.length,
      brokenPromises: board.brokenPromises.length,
      tradeDemands: starAlerts.filter((alert) => alert.tradeDemanded).length,
      extensionRefusals: starAlerts.filter((alert) => alert.extensionRefused && !alert.tradeDemanded).length,
    },
  });
}

export const labUniversePayloadSchema = z.object({
  schemaVersion: z.literal(2),
  command: z.literal('lab hot seat'),
  seed: seedSchema,
  years: z.number().int().min(1).max(5),
  teamCount: z.number().int().min(6).max(30),
  userTeamId: franchiseIdSchema,
  seasonKey: z.string().min(1).max(16),
  scenario: z.enum(HOT_SEAT_SCENARIO_IDS).nullable(),
  variant: universeRunVariantSchema,
  persistedMorale: z.boolean(),
  status: z.enum(['active', 'completed', 'fired', 'continued']),
  seasonsCompleted: z.number().int().nonnegative(),
  playerCount: z.number().int().positive(),
  commandCount: z.number().int().nonnegative(),
  tradeDeadlineSlot: z.number().int().min(50).max(55),
  tradesExecuted: z.number().int().nonnegative(),
  draftPicksLogged: z.number().int().nonnegative(),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  durationMs: z.number().nonnegative(),
  livingAi: universeLivingAiSnapshotSchema.nullable(),
  header: universeHeaderSchema,
  gmLedger: z.array(universeGmLedgerEntrySchema),
  history: z.array(universeSeasonArchiveSchema),
  reportCard: universeReportCardSchema,
  diagnostics: universeDiagnosticsSchema,
  champions: z.array(z.object({ seasonKey: z.string().min(1).max(16), teamId: franchiseIdSchema, teamName: z.string().min(1).max(96) })),
  playerReactions: labUniverseReactionsSchema,
  customRoster: z
    .object({
      path: z.string().min(1).max(512),
      customPlayerCount: z.number().int().nonnegative(),
      filledPlayerCount: z.number().int().nonnegative(),
      protectedPlayerCount: z.number().int().nonnegative(),
    })
    .nullable(),
});
export type LabUniversePayload = z.infer<typeof labUniversePayloadSchema>;

export interface LabUniverseArgs {
  seed?: string;
  years?: string;
  teams?: string;
  team?: string;
  roster?: string;
  scenario?: string;
  scenarioCatalog?: string;
  manifest?: string;
  variant?: string;
  destiny?: string;
  legacyMorale?: boolean;
  verbose?: boolean;
}

type UniverseCommandDraft =
  | { type: 'advance-hot-seat-regular'; slots: number }
  | { type: 'advance-hot-seat-playoffs' }
  | { type: 'run-hot-seat-draft' }
  | { type: 'make-hot-seat-draft-pick'; prospectId: string }
  | { type: 'advance-hot-seat-offseason' }
  | { type: 'advance-hot-seat-progression' }
  | { type: 'advance-hot-seat-next-season' }
  | { type: 'execute-hot-seat-trade'; proposal: TradeProposal };

export interface RunUniverseLabOptions {
  env?: UniverseCommandEnvironment;
  manifest?: string;
  attemptTrades?: boolean;
  protectedPlayerIds?: readonly string[];
  corePlayerNames?: readonly string[];
  goalLabel?: string | null;
  maxGuard?: number;
  collector?: UniverseDiagnosticsCollector;
  stopAfterSeasons?: number;
}

export interface RunUniverseLabResult {
  state: UniverseState;
  reportCard: ReturnType<typeof buildUniverseReportCard>;
  diagnostics: UniverseDiagnostics;
  commandCount: number;
  commandNotes: string[];
}

function defaultRunUniverseEnv(manifest?: string, seasonYear?: number): UniverseCommandEnvironment {
  const packaged = createPackagedData(manifest);
  const eraId =
    seasonYear === undefined ? (packaged.manifest.eraSimulationProfiles[0]?.eraId ?? 'modern') : eraIdForSeasonYear(packaged, seasonYear);
  return { nowIso: LAB_NOW_ISO, profile: resolveEraProfile(packaged, undefined, eraId), context: createEngineContext() };
}

export function runUniverseLab(initialState: UniverseState, options: RunUniverseLabOptions = {}): RunUniverseLabResult {
  const env = options.env ?? defaultRunUniverseEnv(options.manifest, initialState.seasonYear);
  const collector = options.collector ?? createUniverseDiagnosticsCollector({ corePlayerNames: options.corePlayerNames ?? [] });
  let state: UniverseState = structuredClone(initialState);
  let commandCounter = 0;
  const commandNotes: string[] = [];
  const baseProfile = env.profile;
  const commandEnv = (): UniverseCommandEnvironment => ({
    ...env,
    profile: universeEraProfileForSeason(baseProfile, { seasonYear: state.seasonYear, baseSeasonYear: state.header.startedSeasonYear }),
    experiment: createUniverseRuntimeDriver(state),
  });
  const ungradedVariant = state.variant === 'franchise' || state.variant === 'fantasy-draft';
  const runCommand = (command: UniverseCommandDraft) => {
    commandCounter += 1;
    const fullCommand = {
      ...command,
      commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
      runId: state.runId,
      expectedRevision: state.revision,
    } as UniverseCommand;
    const outcome = applyUniverseCommand(state, fullCommand, commandEnv());
    if (outcome.result.status !== 'accepted') {
      throw new Error(
        `lab hot seat: command ${fullCommand.type} rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
      );
    }
    state = outcome.state;
    commandNotes.push(`${fullCommand.type}: ${outcome.result.summary}`);
    return outcome.result;
  };
  const attemptedTradeSeasons = new Set<number>();
  const maxGuard = options.maxGuard ?? 400;
  let guard = 0;
  const stoppedAfterSeasons = (): boolean =>
    ungradedVariant && options.stopAfterSeasons !== undefined && state.history.length >= options.stopAfterSeasons;
  while (state.status === 'active' && guard < maxGuard && !stoppedAfterSeasons()) {
    guard += 1;
    if (state.phase === 'regular-season' && state.season.completedRegularSlots === 0) {
      collector.record(state, 'season-start');
    }
    if (state.phase === 'lottery-and-draft') {
      collector.record(state, 'season-end');
    }
    switch (state.phase) {
      case 'regular-season': {
        if (
          options.attemptTrades !== false &&
          !attemptedTradeSeasons.has(state.seasonYear) &&
          state.season.completedRegularSlots < state.header.tradeDeadlineSlot
        ) {
          attemptedTradeSeasons.add(state.seasonYear);
          const protectedIds = new Set(options.protectedPlayerIds ?? []);
          const offers =
            protectedIds.size === 0
              ? universeTradeOffersForUserBestPlayer(state)
              : state.players
                  .filter((player) => player.teamId === state.userTeamId && !protectedIds.has(player.playerId))
                  .sort(
                    (a, b) =>
                      b.summaryRatings.overallRating - a.summaryRatings.overallRating ||
                      (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0),
                  )
                  .slice(0, 3)
                  .flatMap((player) => universeTradeOffersForPlayer(state, player.playerId));
          for (const offer of offers.slice(0, 3)) {
            const userSide = offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
            if (userSide !== undefined && userSide.playerIds.some((playerId) => protectedIds.has(playerId))) {
              continue;
            }
            commandCounter += 1;
            const command = {
              type: 'execute-hot-seat-trade',
              commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
              runId: state.runId,
              expectedRevision: state.revision,
              proposal: offer.proposal,
            } as UniverseCommand;
            const outcome = applyUniverseCommand(state, command, commandEnv());
            if (outcome.result.status === 'accepted') {
              state = outcome.state;
              commandNotes.push(`${command.type}: ${outcome.result.summary}`);
              break;
            }
          }
        }
        const remaining = 82 - state.season.completedRegularSlots;
        runCommand({ type: 'advance-hot-seat-regular', slots: Math.max(1, Math.min(10, remaining)) });
        break;
      }
      case 'playoffs': {
        runCommand({ type: 'advance-hot-seat-playoffs' });
        const afterPlayoffs: UniverseState = state;
        if (afterPlayoffs.phase === 'lottery-and-draft' || afterPlayoffs.status !== 'active') {
          collector.record(afterPlayoffs, 'season-end');
        }
        break;
      }
      case 'lottery-and-draft':
        runCommand({ type: 'run-hot-seat-draft' });
        break;
      case 'options-extensions-fa':
        runCommand({ type: 'advance-hot-seat-offseason' });
        break;
      case 'progression-and-retirements':
        runCommand({ type: 'advance-hot-seat-progression' });
        break;
      case 'next-season-setup':
        collector.record(state, 'season-end');
        runCommand({ type: 'advance-hot-seat-next-season' });
        break;
    }
  }
  if (state.status !== 'active') {
    collector.record(state, 'season-end');
  }
  const validated = universeStateSchema.parse(state);
  const reportCard = buildUniverseReportCard(validated);
  return {
    state: validated,
    reportCard,
    diagnostics: collector.build(validated, reportCard, { goalLabel: options.goalLabel ?? null }),
    commandCount: commandCounter,
    commandNotes,
  };
}

export function labUniverse(args: LabUniverseArgs = {}): CliReport {
  const started = performance.now();
  const seed = resolveUniverseSeed(args.seed);
  const scenarioId: UniverseLabScenarioId | null = args.scenario !== undefined ? parseUniverseLabScenarioId(args.scenario) : null;
  if (scenarioId !== null) {
    if (args.years !== undefined && parseCount(args.years, '--years', 4) !== 4) {
      throw new UsageError('--scenario runs use the fixed 4-year scenario clock; --years must be 4');
    }
    if (args.teams !== undefined) {
      throw new UsageError('--teams cannot be combined with --scenario (the scenario league is fixed at 30 teams)');
    }
    if (args.team !== undefined) {
      throw new UsageError('--team cannot be combined with --scenario (the user team is defined by the scenario)');
    }
    if (args.variant !== undefined) {
      throw new UsageError('--variant cannot be combined with --scenario');
    }
  }
  if (args.roster !== undefined) {
    if (scenarioId !== null) {
      throw new UsageError('--roster cannot be combined with --scenario (the roster file defines the league)');
    }
    if (args.teams !== undefined) {
      throw new UsageError('--teams cannot be combined with --roster (set teamCount/teams in the roster file)');
    }
    if (args.team !== undefined) {
      throw new UsageError('--team cannot be combined with --roster (set userTeamId in the roster file)');
    }
  }
  let requestedVariant: UniverseRunVariant | undefined;
  if (args.variant !== undefined) {
    const parsedVariant = universeRunVariantSchema.safeParse(args.variant.trim().toLowerCase());
    if (!parsedVariant.success) {
      throw new UsageError(`--variant must be hot-seat, franchise, or fantasy-draft (got "${args.variant}")`);
    }
    requestedVariant = parsedVariant.data === 'hot-seat' ? undefined : parsedVariant.data;
  }
  let requestedDestiny: UniverseDestinyMode | undefined;
  if (args.destiny !== undefined) {
    const parsedDestiny = universeDestinyModeSchema.safeParse(args.destiny.trim().toLowerCase());
    if (!parsedDestiny.success) {
      throw new UsageError(`--destiny must be true-history, alternate-timeline, or wild-card (got "${args.destiny}")`);
    }
    requestedDestiny = parsedDestiny.data;
  }
  const ungradedVariant = requestedVariant === 'franchise' || requestedVariant === 'fantasy-draft';
  const years = parseCount(args.years, '--years', UNIVERSE_DEFAULT_YEARS);
  if (ungradedVariant) {
    if (years < 1 || years > 5) {
      throw new UsageError(`--years must be between 1 and 5 for ${String(requestedVariant)} (got ${String(years)})`);
    }
  } else if (years !== 4 && years !== 5) {
    throw new UsageError(`--years is the Hot Seat clock and must be 4 or 5 (got ${String(years)})`);
  }
  const persistedMorale = args.legacyMorale !== true;
  const teamCount = parseCount(args.teams, '--teams', UNIVERSE_DEFAULT_TEAMS);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  if (teamCount / 2 < 3) {
    throw new UsageError('--teams must provide at least 3 teams per conference');
  }
  if (args.team !== undefined) {
    const parsedTeam = franchiseIdSchema.safeParse(args.team);
    if (!parsedTeam.success) {
      throw new UsageError(`--team must be a franchise id (got "${args.team}")`);
    }
  }
  let initialState: UniverseState;
  let env: UniverseCommandEnvironment;
  let packaged: ReturnType<typeof createPackagedData>;
  let protectedPlayerIds: readonly string[] = [];
  let corePlayerNames: readonly string[] = [];
  let goalLabel: string | null = null;
  let scenarioMeta: { eraId: string; catalogVersion: string; title: string; goalLabel: string; protectedCount: number } | null = null;
  let customRosterMeta: { path: string; customPlayerCount: number; filledPlayerCount: number; protectedPlayerCount: number } | null = null;
  if (scenarioId !== null) {
    const built = buildHotSeatScenarioRun({
      scenarioId,
      seed,
      nowIso: LAB_NOW_ISO,
      ...(args.scenarioCatalog === undefined ? {} : { catalogPath: args.scenarioCatalog }),
      ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
      ...(requestedDestiny === undefined ? {} : { destiny: requestedDestiny }),
    });
    initialState = built.initialState;
    env = built.env;
    packaged = built.packaged;
    protectedPlayerIds = built.protectedPlayerIds;
    corePlayerNames = built.featuredPlayerNames;
    goalLabel = built.goalLabel;
    scenarioMeta = {
      eraId: built.eraId,
      catalogVersion: built.catalogVersion,
      title: built.title,
      goalLabel: built.goalLabel,
      protectedCount: built.protectedPlayerIds.length,
    };
  } else if (args.roster !== undefined) {
    const rosterFile = loadCustomRosterFile(args.roster);
    const built = buildCustomUniverseLeague({
      roster: rosterFile,
      seed,
      ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
      years,
      ...(requestedVariant === undefined ? {} : { variant: requestedVariant }),
      ...(requestedDestiny === undefined ? {} : { destiny: requestedDestiny }),
      persistedMorale,
      nowIso: LAB_NOW_ISO,
    });
    initialState = built.state;
    packaged = built.packaged;
    protectedPlayerIds = built.protectedPlayerIds;
    corePlayerNames = built.protectedPlayerNames;
    customRosterMeta = {
      path: args.roster,
      customPlayerCount: built.customPlayerCount,
      filledPlayerCount: built.filledPlayerCount,
      protectedPlayerCount: built.protectedPlayerIds.length,
    };
    const profile = resolveEraProfile(packaged, undefined, built.eraId);
    const context = createEngineContext();
    env = { nowIso: LAB_NOW_ISO, profile, context };
  } else {
    const built = buildInitialUniverseLeague({
      manifest: args.manifest,
      seed,
      teamCount,
      years: years as 4 | 5,
      ...(args.team === undefined ? {} : { userTeamId: args.team }),
      ...(requestedVariant === undefined ? {} : { variant: requestedVariant }),
      ...(requestedDestiny === undefined ? {} : { destiny: requestedDestiny }),
      persistedMorale,
    });
    initialState = built.state;
    packaged = built.packaged;
    const profile = resolveEraProfile(packaged, undefined, built.eraId);
    const context = createEngineContext();
    env = { nowIso: LAB_NOW_ISO, profile, context };
  }
  if (args.legacyMorale === true && initialState.persistedMorale !== undefined) {
    const legacyState = structuredClone(initialState);
    delete legacyState.persistedMorale;
    initialState = legacyState;
  }
  const run = runUniverseLab(initialState, {
    env,
    protectedPlayerIds,
    corePlayerNames,
    goalLabel,
    ...(ungradedVariant ? { stopAfterSeasons: years } : {}),
  });
  const validated = run.state;
  const reportCard = run.reportCard;
  const commandCounter = run.commandCount;
  const diagnostics = run.diagnostics;
  const effectiveVariant = validated.variant ?? 'hot-seat';
  const effectiveUngraded = effectiveVariant === 'franchise' || effectiveVariant === 'fantasy-draft';
  const hasPersistedMorale = validated.persistedMorale !== undefined;
  const livingAi: UniverseLivingAiSnapshot | null = validated.livingAi ?? null;
  const userTeam = validated.teams.find((team) => team.teamId === validated.userTeamId);
  const tradesExecuted = validated.gmLedger.filter((entry) => entry.kind === 'trade').length;
  const draftPicksLogged = validated.gmLedger.filter((entry) => entry.kind === 'draft-pick').length;
  const failures: string[] = [];
  if (!effectiveUngraded && validated.status === 'active') {
    failures.push(`Hot Seat did not finish its ${String(validated.header.clockYears)}-year clock (phase ${validated.phase}).`);
  }
  if (effectiveUngraded && validated.history.length < years) {
    failures.push(`${effectiveVariant} variant completed ${String(validated.history.length)}/${String(years)} requested season(s).`);
  }
  if (validated.status === 'completed' && validated.history.length !== validated.header.clockYears) {
    failures.push(`Expected ${String(validated.header.clockYears)} archived seasons, got ${String(validated.history.length)}.`);
  }
  if (validated.status === 'fired' && validated.history.length === 0) {
    failures.push('Hot Seat fired outcome carries no archived seasons.');
  }
  if (livingAi !== null && livingAi.plans.length === 0) {
    failures.push(`${effectiveVariant} variant produced a living-AI snapshot with zero team plans.`);
  }
  const durationMs = Math.round((performance.now() - started) * 10) / 10;
  const engineVersion = env.context.engineVersion;
  const dataVersion = packaged.manifest.dataVersion;
  const playerReactions = buildPlayerReactions(validated);
  const payload = labUniversePayloadSchema.parse({
    schemaVersion: 2,
    command: 'lab hot seat',
    seed,
    years: validated.header.clockYears,
    teamCount: validated.teams.length,
    userTeamId: validated.userTeamId,
    seasonKey: validated.seasonKey,
    scenario: scenarioId,
    variant: effectiveVariant,
    persistedMorale: hasPersistedMorale,
    status: validated.status,
    seasonsCompleted: validated.history.length,
    playerCount: validated.players.length,
    commandCount: commandCounter,
    tradeDeadlineSlot: validated.header.tradeDeadlineSlot,
    tradesExecuted,
    draftPicksLogged,
    engineVersion,
    dataVersion,
    durationMs,
    livingAi,
    header: validated.header,
    gmLedger: validated.gmLedger,
    history: validated.history,
    reportCard,
    diagnostics,
    champions: championHistoryOf(validated),
    playerReactions,
    customRoster: customRosterMeta,
  });
  const details: string[] = [
    `Hot Seat — ${userTeam?.displayName ?? validated.userTeamId} · clock ${String(validated.header.clockYears)} years · ${String(validated.history.length)}/${String(validated.header.clockYears)} seasons · ${validated.status} · variant ${effectiveVariant}`,
    `seed ${seed} · teams ${String(validated.teams.length)} · trade deadline slot ${String(validated.header.tradeDeadlineSlot)} (constant ${String(UNIVERSE_TRADE_DEADLINE_SLOT)}) · persisted morale ${hasPersistedMorale ? 'on' : 'off (legacy-derived)'}`,
    `engine ${engineVersion} · data ${dataVersion} · ${durationMs.toFixed(1)} ms · ${String(commandCounter)} command(s)`,
    `Owner mandate: ${validated.header.ownerMandate.label} · ${validated.header.ownerMandate.description}`,
    ...(scenarioId === null || scenarioMeta === null
      ? []
      : [
          `Scenario: ${scenarioId} · ${scenarioMeta.title} · goal ${scenarioMeta.goalLabel} · era ${scenarioMeta.eraId} · historical catalog ${scenarioMeta.catalogVersion} · auto-GM protects ${String(scenarioMeta.protectedCount)} featured player(s) from trade offers`,
        ]),
    ...(customRosterMeta === null
      ? []
      : [
          `Custom roster: ${customRosterMeta.path} · ${String(customRosterMeta.customPlayerCount)} custom player(s), ${String(customRosterMeta.filledPlayerCount)} seeded filler(s), ${String(customRosterMeta.protectedPlayerCount)} protected from auto-GM trade offers`,
        ]),
    `Stretch badge: ${validated.header.stretchBadge === null ? 'none' : `${validated.header.stretchBadge.label} (${validated.header.stretchBadge.detail})`}`,
    `GM ledger: ${String(tradesExecuted)} trade(s), ${String(draftPicksLogged)} draft pick(s)`,
    ...(livingAi === null
      ? []
      : [
          `Living AI snapshot: season ${String(livingAi.seasonYear)} · ${String(livingAi.plans.length)} team plan(s) · ${String(livingAi.signedPlayerIds.length)} signing(s) · ${String(livingAi.callupCounts.length)} call-up player(s) · ${String(livingAi.coveredInjuries.length)} covered injury team(s) · ${String(livingAi.lastRestSlots.length)} rest slot(s) · ${String(livingAi.tradePairs.length)} trade pair(s) · ${String(livingAi.seasonTradeCount)} season trade(s)`,
          ...(args.verbose === true
            ? livingAi.plans
                .slice()
                .sort((left, right) => (left.teamId < right.teamId ? -1 : left.teamId > right.teamId ? 1 : 0))
                .map((plan) => {
                  const teamName = validated.teams.find((team) => team.teamId === plan.teamId)?.displayName ?? plan.teamId;
                  return `  ${teamName} | ${plan.timeline} | GM ${plan.gmPersonality} | training ${plan.trainingIntensity}${plan.trainingFocus === null ? '' : `/${plan.trainingFocus}`} | rotation ${String(plan.rotationSize)} | ${plan.buyer ? 'buyer' : plan.seller ? 'seller' : 'neutral'} | ${String(plan.wins)}-${String(plan.losses)}`;
                })
            : []),
        ]),
    `Report card: ${reportCard.grade} (${reportCard.score.toFixed(1)}) · ${reportCard.headline}`,
    `  ${reportCard.summary}`,
    'Receipts:',
    ...reportCard.receipts.map((receipt) => `  - [${receipt.label}] ${receipt.detail} (${receipt.stat})`),
    'Seasons:',
    ...validated.history.map((archive) => {
      const champion = archive.championTeamName ?? archive.championTeamId ?? 'no champion';
      return `  - ${archive.seasonKey}: champion ${champion} · user ${String(archive.userRegularWins)}-${String(archive.userRegularLosses)}, ${archive.userPlayoffFinish} · awards ${String(archive.awards.length)} · retired ${String(archive.retirements.length)}`;
    }),
    'Player reactions (final state):',
    `  user team mood/patience snapshot · public demands ${String(playerReactions.counts.publicDemands)} · broken promises ${String(playerReactions.counts.brokenPromises)} · league trade demands ${String(playerReactions.counts.tradeDemands)} · extension refusals ${String(playerReactions.counts.extensionRefusals)}`,
    ...playerReactions.userTeam.map(
      (reaction) =>
        `  - ${reaction.displayName} (${String(reaction.overall)} OVR) patience ${String(reaction.starPatience)} ${reaction.patienceBand}${reaction.persistedMood === null ? '' : ` · mood ${String(reaction.persistedMood)}`}${reaction.demandStage === null || reaction.demandStage === 'content' ? '' : ` · ${reaction.demandStage}`} · morale ${String(reaction.morale)} · expected ${reaction.expectedRole} ${Math.round(reaction.expectedMinutes)}min, actual ${reaction.actualMinutes.toFixed(1)} · ${reaction.promiseStatus === 'none' ? 'no promise' : `promise ${reaction.promiseStatus}`}${reaction.publicDemand ? ` · PUBLIC DEMAND${reaction.demandDestinationTeamName === null ? '' : ` -> ${reaction.demandDestinationTeamName}`}` : ''}${reaction.reasons.length === 0 ? '' : ` · ${reaction.reasons.join('; ')}`}`,
    ),
    ...(playerReactions.starAlerts.length === 0
      ? ['  disgruntled stars (league): none']
      : [
          `  disgruntled stars (league): ${String(playerReactions.starAlerts.length)}`,
          ...playerReactions.starAlerts
            .slice()
            .sort((a, b) => a.patience - b.patience)
            .slice(0, 12)
            .map((alert) => `  - ${alert.displayName} (${alert.teamName}, ${String(alert.overall)} OVR): ${alert.summary}`),
        ]),
    'Diagnostics:',
    `  captures ${String(diagnostics.summary.captureCount)} (starts ${String(diagnostics.summary.seasonStartCount)}, ends ${String(diagnostics.summary.seasonEndCount)}) · status ${diagnostics.summary.runStatus} · salary units ${diagnostics.summary.salaryUnits} · contract anomalies ${String(diagnostics.summary.contractAnomalyCount)} · rookie cohorts ${String(diagnostics.rookieCohorts.length)} · demand events ${String(diagnostics.summary.demandEventsTotal)} · AI trades ${String(diagnostics.summary.aiTradesTotal)}${diagnostics.summary.unevaluatedSeasonKeys.length === 0 ? '' : ` · patience unevaluated: ${diagnostics.summary.unevaluatedSeasonKeys.join(', ')} (clock ended before summer)`}${diagnostics.summary.coreRetention === null ? '' : ` · core retained ${String(diagnostics.summary.coreRetention.retainedAtLastCapture)}/${String(diagnostics.summary.coreRetention.tracked)}${diagnostics.summary.coreRetention.departedNames.length === 0 ? '' : ` (departed: ${diagnostics.summary.coreRetention.departedNames.join(', ')})`}`}`,
    ...diagnostics.seasons
      .filter((season) => season.capture === 'season-end')
      .map(
        (season) =>
          `  - ${season.seasonKey} end: players ${String(season.playerCount)} · roster ${String(season.rosterSizes.min)}-${String(season.rosterSizes.max)} · OVR mean ${season.ovr.mean.toFixed(1)} · payroll ${scenarioId === null ? `$${(season.payroll.leagueTotalDollars / 1_000_000).toFixed(1)}M sim-$` : `${formatHotSeatScenarioDollars(season.payroll.leagueTotalDollars, scenarioId)} display-$`} · star band demands ${String(season.stars.tradeDemand)} · demand events ${String(season.patienceEvents.tradeDemandInSeason)} · rookies ${String(season.rookies.count)}${season.rookies.meanMinutesPerGame === null ? '' : ` @ ${season.rookies.meanMinutesPerGame.toFixed(1)} MPG`} · user trades cum. ${String(season.tradesCumulative)} · AI trades cum. ${String(season.aiTrades.cumulative)}${season.core.tracked === 0 ? '' : ` · core ${String(season.core.retainedOnUserTeam)}/${String(season.core.tracked)} retained`}`,
      ),
  ];
  return makeReport(
    'lab hot seat',
    {
      seed,
      years: validated.header.clockYears,
      teams: validated.teams.length,
      team: validated.userTeamId,
      variant: effectiveVariant,
      persistedMorale: hasPersistedMorale,
      ...(scenarioId === null ? {} : { scenario: scenarioId }),
      ...(customRosterMeta === null ? {} : { roster: customRosterMeta.path, customPlayers: customRosterMeta.customPlayerCount }),
    },
    { details, payload, failures },
  );
}
