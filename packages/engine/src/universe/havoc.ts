import type {
  EraSimulationProfile,
  FranchiseId,
  HavocCatalog,
  HavocCatalogSource,
  HavocCreateDraftCommand,
  HavocDraftState,
  HavocEffectiveProfile,
  HavocGameInput,
  HavocGameResult,
  HavocParticipant,
  HavocTeamInput,
  HavocTeamResult,
  HavocVersionSet,
  Position,
  SeasonDraftCatalog,
  Seed,
  SimulationPlayer,
  SlotIndex,
  UniverseCpuPrecompute,
  UniverseEditionArcadeCommand,
  UniverseEditionArcadeRejectionCode,
  UniverseEditionArcadeRunState,
  UniverseEditionHavocArmSummary,
  UniverseEditionHavocComparison,
  UniverseEditionHavocMatchedGame,
  UniverseEditionHavocParticipantComparison,
  UniverseEditionHavocParticipantTotals,
  UniverseEditionHavocStatDelta,
  UniverseGamePlayerBox,
  UniverseGameResult,
  UniverseGameTeamBox,
  UniverseLeagueLock,
  UniverseLeagueTeam,
  UniverseParticipant,
} from '@hoop-rush/data-contracts';
import {
  HAVOC_MUTATION_CATALOG_VERSION,
  HAVOC_RULES_VERSION,
  HAVOC_SCHEMA_VERSION,
  HAVOC_SEED_DERIVATION_VERSION,
  LINEUP_STRUCTURE,
  POSITIONS,
  UNIVERSE_ARCADE_STATE_VERSION,
  UNIVERSE_GAME_RESULT_VERSION,
  UNIVERSE_REGULAR_SEASON_ROUNDS,
  canonicalJson,
  contentHashSchema,
  havocCatalogSourceSchema,
  havocCreateDraftCommandSchema,
  havocGameInputSchema,
  havocInstanceIdSchema,
  havocInstanceSeed,
  havocRunStateSchema,
  havocSourcePlayerSchema,
  havocTeamInputSchema,
  havocVersionSetSchema,
  commandIdSchema,
  seasonCatalogSourceOf,
  seasonDraftCatalogSchema,
  seasonDigestHex,
  slotGroupOf,
  summaryRatingsOfRatings,
  universeEditionArcadeRunStateSchema,
  universeEditionFranchiseOf,
  universeGameResultSchema,
  universeLeagueTeamSchema,
  universeMutationIdSchema,
  universeParticipantSchema,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../sim/kernel.ts';
import { canPlay } from '../domain/positions.ts';
import { slotRequirement, validateLineup } from '../domain/lineup.ts';
import { AdaptHavocCatalog } from '../modes/havoc/catalog.ts';
import { createHavocCommandEnvironment, CreateHavocRunState, applyHavocDraftCommand } from '../modes/havoc/draft-commands.ts';
import type { HavocCommandEnvironment } from '../modes/havoc/draft-commands.ts';
import { buildHavocHumanTeam } from '../modes/havoc/opponents.ts';
import { simulateHavocSummaryGame } from '../modes/havoc/game.ts';
import { havocGameResultDigest } from '../modes/havoc/digests.ts';
import { applyHavocMutationPackage } from '../modes/havoc/transform.ts';
import { HAVOC_MUTATION_DEFINITIONS } from '../modes/havoc/mutations.ts';
import { zeroHavocSeasonAggregate } from '../modes/havoc/aggregate.ts';
import { buildUniverseLeagueLock, universeCandidateIndex } from './league.ts';
import {
  createUniverseGameRunner,
  precomputeUniverseCpuGamesForLock,
  universeGameResultDigest,
  universeRegularPlanDescriptor,
  type UniverseGamePlanDescriptor,
  type UniverseGameRunner,
} from './game.ts';
import { universeUserGameForRound } from './schedule.ts';
import { universeHavocBaselineSeed } from './seeds.ts';
import { universeDigest } from './digest.ts';
import { mintUniverseParticipantId } from './identity.ts';

export class UniverseHavocRejection extends Error {
  readonly code: UniverseEditionArcadeRejectionCode;
  constructor(code: UniverseEditionArcadeRejectionCode, message: string) {
    super(message);
    this.name = 'UniverseHavocRejection';
    this.code = code;
  }
}

function reject(code: UniverseEditionArcadeRejectionCode, message: string): never {
  throw new UniverseHavocRejection(code, message);
}

export interface UniverseHavocCatalogBuild {
  readonly catalog: SeasonDraftCatalog;
  readonly source: HavocCatalogSource;
  readonly adapted: HavocCatalog;
}

function catalogHashOf(catalog: SeasonDraftCatalog): string {
  return contentHashSchema.parse(universeDigest(canonicalJson(catalog)));
}

export function buildUniverseHavocCatalog(catalog: SeasonDraftCatalog): UniverseHavocCatalogBuild {
  const parsed = seasonDraftCatalogSchema.parse(catalog);
  const source = havocCatalogSourceSchema.parse(seasonCatalogSourceOf(parsed, catalogHashOf(parsed)));
  const adapted = AdaptHavocCatalog(parsed, source);
  return { catalog: parsed, source, adapted };
}

export function buildUniverseHavocVersionSet(input: {
  readonly runSeed: Seed;
  readonly userTeamId: FranchiseId;
  readonly profile: EraSimulationProfile;
  readonly catalog: SeasonDraftCatalog;
  readonly source: HavocCatalogSource;
  readonly engineVersion: string;
}): HavocVersionSet {
  const profileHash = contentHashSchema.parse(universeDigest(canonicalJson(input.profile)));
  const bracketHash = contentHashSchema.parse(
    universeDigest(canonicalJson({ version: 'universe-havoc-bracket-v1', runSeed: input.runSeed, userTeamId: input.userTeamId })),
  );
  return havocVersionSetSchema.parse({
    schemaVersion: HAVOC_SCHEMA_VERSION,
    rulesVersion: HAVOC_RULES_VERSION,
    mutationCatalogVersion: HAVOC_MUTATION_CATALOG_VERSION,
    seedDerivationVersion: HAVOC_SEED_DERIVATION_VERSION,
    engineVersion: input.engineVersion,
    profileVersion: input.profile.profileVersion,
    dataVersion: input.catalog.dataVersion,
    catalogVersion: input.catalog.catalogVersion,
    catalogHash: input.source.catalogHash,
    bracketHash,
    profileHash,
  });
}

function havocEnvironmentOf(build: UniverseHavocCatalogBuild, context: EngineContext): HavocCommandEnvironment {
  return createHavocCommandEnvironment(build.adapted, { rngFactory: context.rngFactory, definitions: HAVOC_MUTATION_DEFINITIONS });
}

export interface UniverseHavocDraftInput {
  readonly runId: string;
  readonly runSeed: Seed;
  readonly userTeamId: FranchiseId;
  readonly profile: EraSimulationProfile;
  readonly catalog: SeasonDraftCatalog;
}

export function createUniverseHavocDraftState(input: UniverseHavocDraftInput, context: EngineContext): HavocDraftState {
  const build = buildUniverseHavocCatalog(input.catalog);
  const versionSet = buildUniverseHavocVersionSet({
    runSeed: input.runSeed,
    userTeamId: input.userTeamId,
    profile: input.profile,
    catalog: build.catalog,
    source: build.source,
    engineVersion: context.engineVersion,
  });
  const command = havocCreateDraftCommandSchema.parse({
    schemaVersion: HAVOC_SCHEMA_VERSION,
    commandId: commandIdSchema.parse(`havoc-create-${seasonDigestHex(input.runId).slice(0, 24)}`),
    runId: input.runId,
    command: 'create-havoc-draft',
    runSeed: input.runSeed,
    versionSet,
    catalog: build.source,
  }) satisfies HavocCreateDraftCommand;
  const runState = CreateHavocRunState(command, build.adapted, havocEnvironmentOf(build, context));
  if (runState.draft === null) throw new Error('universe havoc: create did not produce a draft state');
  return runState.draft;
}

function mapHavocDraftRejection(code: string): UniverseEditionArcadeRejectionCode {
  switch (code) {
    case 'not-a-draft':
    case 'not-drafting':
    case 'phase-mismatch':
      return 'phase-mismatch';
    case 'offer-mismatch':
    case 'stale-revision':
      return 'revision-mismatch';
    case 'run-mismatch':
      return 'invalid-state';
    default:
      return 'illegal-move';
  }
}

function havocOrReject(state: UniverseEditionArcadeRunState): HavocDraftState {
  if (state.draft.kind !== 'havoc') reject('wrong-draft', 'havoc command requires a havoc draft');
  return state.draft.draft;
}

export function applyUniverseHavocDraftAction(
  state: UniverseEditionArcadeRunState,
  command: Extract<UniverseEditionArcadeCommand, { kind: 'havoc-reroll-offer' | 'havoc-pick-card' }>,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): HavocDraftState {
  const draft = havocOrReject(state);
  if (draft.runId !== state.runId || draft.runSeed !== state.runSeed) {
    reject('invalid-state', 'havoc draft identity does not match the run');
  }
  const build = buildUniverseHavocCatalog(catalog);
  const environment = havocEnvironmentOf(build, context);
  const wrapper = havocRunStateSchema.parse({
    schemaVersion: HAVOC_SCHEMA_VERSION,
    runId: state.runId,
    revision: draft.revision,
    runSeed: state.runSeed,
    versionSet: draft.versionSet,
    phase: 'draft',
    draft,
    locked: null,
    havocCursor: 0,
    normalCursor: 0,
    havocAggregate: zeroHavocSeasonAggregate(),
    normalAggregate: zeroHavocSeasonAggregate(),
    perfectSeason: false,
    comparisonStatus: 'not-started',
    completionState: 'draft',
  });
  const offerId = command.offerId ?? draft.offerId;
  const commandId = commandIdSchema.parse(`havoc-${command.kind === 'havoc-reroll-offer' ? 'reroll' : 'pick'}-${String(state.revision)}`);
  const legacyCommand =
    command.kind === 'havoc-reroll-offer'
      ? ({
          schemaVersion: HAVOC_SCHEMA_VERSION,
          commandId,
          runId: state.runId,
          expectedRevision: draft.revision,
          command: 'reroll-havoc-offer',
          offerId,
        } as const)
      : ({
          schemaVersion: HAVOC_SCHEMA_VERSION,
          commandId,
          runId: state.runId,
          expectedRevision: draft.revision,
          command: 'pick-havoc-card',
          offerId,
          cardId: command.cardId,
        } as const);
  const outcome = applyHavocDraftCommand(wrapper, legacyCommand, environment, { bracket: undefined as never, profile: state.profile });
  if (outcome.result.status === 'rejected') {
    const rejection = outcome.result.rejection;
    reject(mapHavocDraftRejection(rejection?.code ?? 'illegal-move'), rejection?.message ?? 'havoc draft command was rejected');
  }
  if (outcome.state.draft === null) reject('invalid-state', 'havoc draft command returned no draft state');
  return outcome.state.draft;
}

function clampSnapshotHeight(inches: number): number {
  return Math.min(96, Math.max(59, inches));
}

function copyEffectiveSnapshot(source: HavocParticipant['source'], effective: HavocEffectiveProfile, candidateWeight: number | null) {
  return {
    ratings: { ...effective.ratings },
    tendencies: { ...effective.tendencies },
    heightInches: clampSnapshotHeight(effective.physical.heightInches),
    weightLbs: effective.physical.weightLbs ?? candidateWeight,
    ...(source.profile.anchors === undefined ? {} : { anchors: { ...source.profile.anchors } }),
    ...(source.profile.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: source.profile.reconstructedThreePoint }),
  };
}

function orderedHavocPicks(draft: HavocDraftState) {
  const picks = [...draft.picks].sort((left, right) => left.pickOrdinal - right.pickOrdinal);
  if (picks.length !== POSITIONS.length) reject('lock-incomplete', 'havoc lineup requires five drafted players before lock');
  for (const [slotIndex, position] of POSITIONS.entries()) {
    const pick = picks[slotIndex];
    if (pick === undefined || pick.slot !== position) {
      reject('lock-illegal', `havoc draft pick ${String(slotIndex + 1)} must fill ${position}`);
    }
  }
  return picks;
}

export function buildUniverseHavocUserTeam(input: {
  readonly runSeed: Seed;
  readonly userTeamId: FranchiseId;
  readonly catalog: SeasonDraftCatalog;
  readonly draft: HavocDraftState;
}): { readonly team: UniverseLeagueTeam; readonly starterBySlot: ReadonlyMap<number, UniverseParticipant> } {
  const picks = orderedHavocPicks(input.draft);
  const index = universeCandidateIndex(input.catalog);
  const franchise = universeEditionFranchiseOf(input.userTeamId);
  const participants: UniverseParticipant[] = [];
  const starterBySlot = new Map<number, UniverseParticipant>();
  for (const [slotIndex, pick] of picks.entries()) {
    const playerVersionId = pick.card.source.playerVersionId;
    if (playerVersionId === null) reject('catalog-missing', `havoc card ${pick.card.cardId} has no catalog player version`);
    const candidate = index.get(playerVersionId);
    if (candidate === undefined) reject('catalog-missing', `catalog is missing player version ${playerVersionId}`);
    if (
      candidate.playerId !== pick.card.source.playerId ||
      candidate.seasonKey !== pick.card.source.seasonKey ||
      candidate.franchiseId !== pick.card.source.franchiseId ||
      candidate.eraId !== pick.card.source.eraId
    ) {
      reject('catalog-missing', `catalog entry ${playerVersionId} does not match havoc card ${pick.card.cardId}`);
    }
    if (candidate.franchiseId === null) reject('catalog-missing', `catalog entry ${playerVersionId} has no franchise`);
    const mutationIds = pick.card.mutations.map((entry) => universeMutationIdSchema.parse(entry.mutationId));
    const participantId = mintUniverseParticipantId({
      runSeed: input.runSeed,
      teamId: input.userTeamId,
      occurrence: `havoc:user:starter:${String(slotIndex)}`,
      sourcePlayerId: candidate.playerId,
      playerVersionId: candidate.playerVersionId,
      franchiseId: candidate.franchiseId,
      eraId: candidate.eraId,
      seasonKey: candidate.seasonKey,
      mutationIds,
    });
    const snapshot = copyEffectiveSnapshot(pick.card.source, pick.card.effective, candidate.weightLbs);
    const player: SimulationPlayer = {
      playerId: participantId,
      playerVersionId: candidate.playerVersionId,
      displayName: pick.card.source.displayName,
      positions: [...pick.card.source.positions],
      ...snapshot,
      overall: pick.card.source.originalOverall,
    };
    const participant = universeParticipantSchema.parse({
      participantId,
      teamId: input.userTeamId,
      sourcePlayerId: candidate.playerId,
      playerVersionId: candidate.playerVersionId,
      franchiseId: candidate.franchiseId,
      eraId: candidate.eraId,
      seasonKey: candidate.seasonKey,
      displayName: pick.card.source.displayName,
      mutationIds,
      player,
    });
    if (!canPlay(participant.player.positions, slotRequirement(slotIndex as SlotIndex))) {
      reject('lock-illegal', `${participant.displayName} cannot play slot ${String(slotIndex)}`);
    }
    participants.push(participant);
    starterBySlot.set(slotIndex, participant);
  }
  const assignments = picks.map((pick, slotIndex) => {
    const participant = participants[slotIndex];
    if (participant === undefined) throw new Error('universe havoc: missing lineup participant');
    return { slotIndex: slotIndex as SlotIndex, playerId: participant.participantId, positions: [...participant.player.positions] };
  });
  const lineup = { structure: LINEUP_STRUCTURE, assignments };
  const validation = validateLineup(lineup);
  if (!validation.ok) {
    reject('lock-illegal', `havoc lineup is illegal: ${validation.issues.map((issue) => issue.message).join('; ')}`);
  }
  const team = universeLeagueTeamSchema.parse({
    teamId: input.userTeamId,
    displayName: franchise.displayName,
    abbreviation: franchise.abbreviation,
    conference: franchise.conference,
    isUserTeam: true,
    participants,
    lineup,
  });
  return { team, starterBySlot };
}

export function lockUniverseHavocLeague(
  state: UniverseEditionArcadeRunState,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): { readonly league: UniverseLeagueLock; readonly cpuPrecompute: UniverseCpuPrecompute } {
  const draft = havocOrReject(state);
  if (draft.status !== 'complete' || draft.picks.length !== POSITIONS.length) {
    reject('lock-incomplete', 'havoc lineup requires five drafted players before lock');
  }
  const { team } = buildUniverseHavocUserTeam({ runSeed: state.runSeed, userTeamId: state.userTeamId, catalog, draft });
  const lock = buildUniverseLeagueLock(
    {
      runId: state.runId,
      presetId: state.presetId,
      rules: state.rules,
      runSeed: state.runSeed,
      seasonKey: state.seasonKey,
      dataVersion: state.dataVersion,
      profile: state.profile,
      userTeamId: state.userTeamId,
      catalog,
      userRoster: [],
      userTeam: team,
    },
    context.engineVersion,
  );
  let cpuPrecompute: UniverseCpuPrecompute;
  if (state.cpuPrecompute !== null) {
    if (state.cpuPrecompute.scheduleDigest !== lock.scheduleDigest) {
      reject('invalid-state', 'precomputed CPU results do not match the locked league schedule');
    }
    cpuPrecompute = state.cpuPrecompute;
  } else {
    cpuPrecompute = precomputeUniverseCpuGamesForLock(lock, context);
  }
  return { league: lock, cpuPrecompute };
}

function lineupParticipantsBySlot(team: UniverseLeagueTeam): Map<number, UniverseParticipant> {
  const byId = new Map(team.participants.map((participant) => [participant.participantId, participant]));
  const bySlot = new Map<number, UniverseParticipant>();
  for (const assignment of [...team.lineup.assignments].sort((left, right) => left.slotIndex - right.slotIndex)) {
    const participant = byId.get(assignment.playerId);
    if (participant === undefined) {
      throw new Error(`universe havoc: ${team.teamId} lineup references missing participant ${assignment.playerId}`);
    }
    bySlot.set(assignment.slotIndex, participant);
  }
  return bySlot;
}

function sourceOfUniverseParticipant(
  participant: UniverseParticipant,
  slot: Position,
  profile: EraSimulationProfile,
): HavocParticipant['source'] {
  const player = participant.player;
  const fallback = summaryRatingsOfRatings(player.ratings, player.tendencies, profile.parameters.league3PARate, slotGroupOf(slot));
  return havocSourcePlayerSchema.parse({
    playerId: participant.sourcePlayerId,
    playerVersionId: participant.playerVersionId,
    displayName: player.displayName,
    franchiseId: participant.franchiseId,
    eraId: participant.eraId,
    seasonKey: participant.seasonKey,
    positions: [...player.positions],
    originalOverall: player.overall ?? fallback.overallRating,
    overallSource: player.overall === undefined ? 'derived' : 'catalog',
    profile: {
      ratings: { ...player.ratings },
      tendencies: { ...player.tendencies },
      ...(player.anchors === undefined ? {} : { anchors: { ...player.anchors } }),
      ...(player.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: player.reconstructedThreePoint }),
    },
    physical: { heightInches: player.heightInches, weightLbs: player.weightLbs },
  });
}

function instanceIdOf(seed: Seed, purpose: string, ...keys: readonly (string | number)[]): string {
  return havocInstanceIdSchema.parse(`hvi-${havocInstanceSeed(seed, purpose, ...keys)}`);
}

interface OpponentHavocTeam {
  readonly teamInput: HavocTeamInput;
  readonly uidByInstance: ReadonlyMap<string, string>;
  readonly participantByUid: ReadonlyMap<string, UniverseParticipant>;
  readonly metaByUid: ReadonlyMap<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>;
}

function buildOpponentHavocTeam(runSeed: Seed, team: UniverseLeagueTeam, profile: EraSimulationProfile): OpponentHavocTeam {
  const bySlot = lineupParticipantsBySlot(team);
  const starters: HavocParticipant[] = [];
  const replacements: HavocParticipant[] = [];
  const uidByInstance = new Map<string, string>();
  const participantByUid = new Map<string, UniverseParticipant>();
  const metaByUid = new Map<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>();
  for (let slotIndex = 0; slotIndex < POSITIONS.length; slotIndex += 1) {
    const slot = POSITIONS[slotIndex] as Position;
    const participant = bySlot.get(slotIndex);
    if (participant === undefined) throw new Error(`universe havoc: opponent ${team.teamId} is missing slot ${slot}`);
    const source = sourceOfUniverseParticipant(participant, slot, profile);
    const effective = applyHavocMutationPackage(source, [], { slot });
    const starterInstanceId = instanceIdOf(runSeed, 'universe-opponent-starter', team.teamId, slotIndex);
    const replacementInstanceId = instanceIdOf(runSeed, 'universe-opponent-replacement', team.teamId, slotIndex);
    starters.push({ instanceId: starterInstanceId, kind: 'starter', slot, ownerInstanceId: null, mutationPackage: [], source, effective });
    replacements.push({
      instanceId: replacementInstanceId,
      kind: 'replacement',
      slot,
      ownerInstanceId: starterInstanceId,
      mutationPackage: [],
      source,
      effective,
    });
    uidByInstance.set(starterInstanceId, participant.participantId);
    uidByInstance.set(replacementInstanceId, participant.participantId);
    participantByUid.set(participant.participantId, participant);
    metaByUid.set(participant.participantId, { displayName: participant.displayName, slotIndex: slotIndex as SlotIndex });
  }
  const teamInput = havocTeamInputSchema.parse({
    side: 'opponent',
    teamId: team.teamId,
    displayName: team.displayName,
    starters,
    replacements,
    clones: [],
  });
  return { teamInput, uidByInstance, participantByUid, metaByUid };
}

function ownerUidMap(teamInput: HavocTeamInput, starterUidBySlot: ReadonlyMap<Position, string>): Map<string, string> {
  const starterByInstance = new Map<string, string>();
  for (const starter of teamInput.starters) {
    const uid = starterUidBySlot.get(starter.slot);
    if (uid === undefined) throw new Error(`universe havoc: missing starter identity for slot ${starter.slot}`);
    starterByInstance.set(starter.instanceId, uid);
  }
  const map = new Map<string, string>(starterByInstance);
  for (const extra of [...teamInput.replacements, ...teamInput.clones]) {
    const owner = extra.ownerInstanceId === null ? undefined : starterByInstance.get(extra.ownerInstanceId);
    if (owner === undefined) {
      throw new Error(`universe havoc: participant ${extra.instanceId} has no mapped starter owner`);
    }
    map.set(extra.instanceId, owner);
  }
  return map;
}

function unmutatedHavocParticipant(participant: HavocParticipant): HavocParticipant {
  const source = participant.source;
  const physical = participant.effective.physical;
  const effective: HavocEffectiveProfile = {
    ratings: { ...source.profile.ratings },
    tendencies: { ...source.profile.tendencies },
    physical: {
      baselineHeightInches: physical.baselineHeightInches,
      baselineHeightSource: physical.baselineHeightSource,
      heightInches: physical.baselineHeightInches,
      weightLbs: source.physical.weightLbs,
      wingspanDeltaInches: 0,
      reachUnits: 0,
    },
    authoritativeChannels: [],
  };
  return { ...participant, mutationPackage: [], effective };
}

function unmutatedHavocTeam(team: HavocTeamInput): HavocTeamInput {
  return {
    ...team,
    clones: [],
    starters: team.starters.map(unmutatedHavocParticipant),
    replacements: team.replacements.map(unmutatedHavocParticipant),
  };
}

function baselineStarterIdOf(input: {
  readonly runSeed: Seed;
  readonly teamId: FranchiseId;
  readonly slotIndex: SlotIndex;
  readonly starter: UniverseParticipant;
}): string {
  return mintUniverseParticipantId({
    runSeed: input.runSeed,
    teamId: input.teamId,
    occurrence: `havoc:baseline:starter:${String(input.slotIndex)}`,
    sourcePlayerId: input.starter.sourcePlayerId,
    playerVersionId: input.starter.playerVersionId,
    franchiseId: input.starter.franchiseId,
    eraId: input.starter.eraId,
    seasonKey: input.starter.seasonKey,
  });
}

interface HavocRuntime {
  readonly state: UniverseEditionArcadeRunState;
  readonly lock: UniverseLeagueLock;
  readonly draft: HavocDraftState;
  readonly userTeamId: FranchiseId;
  readonly userTeam: UniverseLeagueTeam;
  readonly userStarterBySlot: ReadonlyMap<number, UniverseParticipant>;
  readonly mutatedHumanTeam: HavocTeamInput;
  readonly baselineHumanTeam: HavocTeamInput;
  readonly mutatedUidByInstance: ReadonlyMap<string, string>;
  readonly baselineUidByInstance: ReadonlyMap<string, string>;
  readonly baselineStarterUidBySlot: ReadonlyMap<number, string>;
  readonly mutatedMetaByUid: ReadonlyMap<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>;
  readonly baselineMetaByUid: ReadonlyMap<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>;
  readonly standardRunner: UniverseGameRunner;
  readonly opponents: Map<string, OpponentHavocTeam>;
  readonly context: EngineContext;
}

function createHavocRuntime(state: UniverseEditionArcadeRunState, context: EngineContext): HavocRuntime {
  if (state.presetId !== 'havoc' || state.draft.kind !== 'havoc' || state.havoc === undefined) {
    reject('wrong-draft', 'havoc runtime requires a havoc run');
  }
  if (state.league === null || state.cpuPrecompute === null) {
    reject('invalid-state', 'havoc runtime requires a locked league and CPU precompute');
  }
  const lock = state.league;
  const draft = state.draft.draft;
  if (draft.status !== 'complete' || draft.picks.length !== POSITIONS.length) {
    reject('lock-incomplete', 'havoc runtime requires a completed draft');
  }
  const userTeam = lock.teams.find((team) => team.isUserTeam);
  if (userTeam === undefined) throw new Error('universe havoc: locked league has no user team');
  const userStarterBySlot = lineupParticipantsBySlot(userTeam);
  const starterUidByPosition = new Map<Position, string>();
  const baselineStarterUidBySlot = new Map<number, string>();
  const mutatedMetaByUid = new Map<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>();
  const baselineMetaByUid = new Map<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>();
  for (let slotIndex = 0; slotIndex < POSITIONS.length; slotIndex += 1) {
    const slot = POSITIONS[slotIndex] as Position;
    const starter = userStarterBySlot.get(slotIndex);
    if (starter === undefined) throw new Error(`universe havoc: user team is missing slot ${slot}`);
    starterUidByPosition.set(slot, starter.participantId);
    const baselineId = baselineStarterIdOf({ runSeed: state.runSeed, teamId: lock.userTeamId, slotIndex: slotIndex as SlotIndex, starter });
    baselineStarterUidBySlot.set(slotIndex, baselineId);
    mutatedMetaByUid.set(starter.participantId, { displayName: starter.displayName, slotIndex: slotIndex as SlotIndex });
    baselineMetaByUid.set(baselineId, { displayName: starter.displayName, slotIndex: slotIndex as SlotIndex });
  }
  const mutatedHumanTeam = buildHavocHumanTeam({ runSeed: state.runSeed, picks: orderedHavocPicks(draft) });
  const baselineHumanTeam = unmutatedHavocTeam(mutatedHumanTeam);
  const baselineStarterUidByPosition = new Map<Position, string>();
  for (let slotIndex = 0; slotIndex < POSITIONS.length; slotIndex += 1) {
    const slot = POSITIONS[slotIndex] as Position;
    const baselineId = baselineStarterUidBySlot.get(slotIndex);
    if (baselineId === undefined) throw new Error('universe havoc: missing baseline starter id');
    baselineStarterUidByPosition.set(slot, baselineId);
  }
  return {
    state,
    lock,
    draft,
    userTeamId: lock.userTeamId,
    userTeam,
    userStarterBySlot,
    mutatedHumanTeam,
    baselineHumanTeam,
    mutatedUidByInstance: ownerUidMap(mutatedHumanTeam, starterUidByPosition),
    baselineUidByInstance: ownerUidMap(baselineHumanTeam, baselineStarterUidByPosition),
    baselineStarterUidBySlot,
    mutatedMetaByUid,
    baselineMetaByUid,
    standardRunner: createUniverseGameRunner(lock, context),
    opponents: new Map(),
    context,
  };
}

function opponentOf(runtime: HavocRuntime, teamId: FranchiseId): OpponentHavocTeam {
  const cached = runtime.opponents.get(teamId);
  if (cached !== undefined) return cached;
  const team = runtime.lock.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`universe havoc: unknown opponent ${teamId}`);
  if (team.isUserTeam) throw new Error(`universe havoc: opponent ${teamId} is the user team`);
  const built = buildOpponentHavocTeam(runtime.state.runSeed, team, runtime.lock.profile);
  runtime.opponents.set(teamId, built);
  return built;
}

function possessionsOf(team: HavocTeamResult): number {
  const estimate = team.fieldGoals.attempted + team.turnovers + 0.44 * team.freeThrows.attempted - team.rebounds.offensive;
  return Math.max(0, Math.round(estimate));
}

function normalizeHavocTeamBox(input: {
  readonly team: UniverseLeagueTeam;
  readonly result: HavocTeamResult;
  readonly uidByInstance: ReadonlyMap<string, string>;
  readonly metaByUid: ReadonlyMap<string, { readonly displayName: string; readonly slotIndex: SlotIndex }>;
}): UniverseGameTeamBox {
  const accum = new Map<string, UniverseGamePlayerBox>();
  for (const line of input.result.participants) {
    const uid = input.uidByInstance.get(line.instanceId);
    if (uid === undefined) throw new Error(`universe havoc: result line ${line.instanceId} has no universe participant`);
    const meta = input.metaByUid.get(uid);
    if (meta === undefined) throw new Error(`universe havoc: no metadata for participant ${uid}`);
    let entry = accum.get(uid);
    if (entry === undefined) {
      entry = {
        participantId: uid as UniverseGamePlayerBox['participantId'],
        displayName: meta.displayName,
        slotIndex: meta.slotIndex,
        minutes: 0,
        points: 0,
        fieldGoals: { made: 0, attempted: 0 },
        threes: { made: 0, attempted: 0 },
        freeThrows: { made: 0, attempted: 0 },
        rebounds: { total: 0, offensive: 0, defensive: 0 },
        assists: 0,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        fouls: 0,
        adjustments: 0,
      };
      accum.set(uid, entry);
    }
    entry.minutes += line.minutes;
    entry.points += line.points;
    entry.fieldGoals.made += line.fieldGoals.made;
    entry.fieldGoals.attempted += line.fieldGoals.attempted;
    entry.threes.made += line.threes.made;
    entry.threes.attempted += line.threes.attempted;
    entry.freeThrows.made += line.freeThrows.made;
    entry.freeThrows.attempted += line.freeThrows.attempted;
    entry.rebounds.total += line.rebounds.total;
    entry.rebounds.offensive += line.rebounds.offensive;
    entry.rebounds.defensive += line.rebounds.defensive;
    entry.assists += line.assists;
    entry.steals += line.steals;
    entry.blocks += line.blocks;
    entry.turnovers += line.turnovers;
    entry.fouls += line.fouls;
    entry.adjustments = (entry.adjustments ?? 0) + line.adjustments;
  }
  const players = [...accum.values()].sort((left, right) => (left.slotIndex ?? 0) - (right.slotIndex ?? 0));
  return {
    teamId: input.team.teamId,
    displayName: input.team.displayName,
    points: input.result.points,
    fieldGoals: { ...input.result.fieldGoals },
    threes: { ...input.result.threes },
    freeThrows: { ...input.result.freeThrows },
    rebounds: { ...input.result.rebounds },
    assists: input.result.assists,
    steals: input.result.steals,
    blocks: input.result.blocks,
    turnovers: input.result.turnovers,
    fouls: input.result.fouls,
    possessions: possessionsOf(input.result),
    players,
    adjustments: input.result.adjustments,
    teamBonusPoints: input.result.teamBonusPoints,
  };
}

function normalizeHavocGame(input: {
  readonly runtime: HavocRuntime;
  readonly plan: UniverseGamePlanDescriptor;
  readonly variant: 'havoc' | 'normal';
  readonly havocInput: HavocGameInput;
  readonly havocResult: HavocGameResult;
  readonly opponent: OpponentHavocTeam;
  readonly opponentTeam: UniverseLeagueTeam;
}): UniverseGameResult {
  const { runtime, plan, variant, havocInput, havocResult, opponent, opponentTeam } = input;
  const humanTeamResult = havocResult.humanSide === 'home' ? havocResult.home : havocResult.away;
  const opponentTeamResult = havocResult.humanSide === 'home' ? havocResult.away : havocResult.home;
  const userUidByInstance = variant === 'havoc' ? runtime.mutatedUidByInstance : runtime.baselineUidByInstance;
  const userMetaByUid = variant === 'havoc' ? runtime.mutatedMetaByUid : runtime.baselineMetaByUid;
  const userBox = normalizeHavocTeamBox({
    team: runtime.userTeam,
    result: humanTeamResult,
    uidByInstance: userUidByInstance,
    metaByUid: userMetaByUid,
  });
  const opponentBox = normalizeHavocTeamBox({
    team: opponentTeam,
    result: opponentTeamResult,
    uidByInstance: opponent.uidByInstance,
    metaByUid: opponent.metaByUid,
  });
  const userHome = plan.homeTeamId === runtime.userTeamId;
  const home = userHome ? userBox : opponentBox;
  const away = userHome ? opponentBox : userBox;
  if (home.teamId !== plan.homeTeamId || away.teamId !== plan.awayTeamId) {
    throw new Error(`universe havoc: ${plan.gameId} box teams do not match the plan`);
  }
  const homeScore = home.points;
  const awayScore = away.points;
  if (homeScore === awayScore) throw new Error(`universe havoc: ${plan.gameId} ended tied`);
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
    seed: havocInput.seed,
    engineVersion: runtime.state.league?.engineVersion ?? havocResult.engineVersion,
    dataVersion: runtime.state.dataVersion,
    profileVersion: havocResult.profileVersion,
    rulesVersion: runtime.state.rules.version,
    rulesDigest: runtime.state.rules.digest,
    homeTeamId: plan.homeTeamId,
    awayTeamId: plan.awayTeamId,
    homeScore,
    awayScore,
    winnerTeamId,
    overtimePeriods: havocResult.overtimePeriods,
    home,
    away,
    havoc: {
      variant,
      humanSide: havocInput.humanSide,
      seed: havocInput.seed,
      inputDigest: havocResult.inputDigest,
      resultDigest: havocGameResultDigest(havocResult),
      rollups: havocResult.rollups,
      highlights: havocResult.highlights,
    },
  };
  return universeGameResultSchema.parse({ ...base, resultDigest: universeGameResultDigest(base) });
}

function simulateHavocPlan(
  runtime: HavocRuntime,
  plan: UniverseGamePlanDescriptor,
  variant: 'havoc' | 'normal',
  options?: { readonly includePlayback?: boolean },
): UniverseGameResult {
  if (!plan.isUserGame) {
    return runtime.standardRunner.simulate(plan, options);
  }
  if (plan.homeTeamId !== runtime.userTeamId && plan.awayTeamId !== runtime.userTeamId) {
    throw new Error(`universe havoc: user game ${plan.gameId} does not include the user team`);
  }
  const userHome = plan.homeTeamId === runtime.userTeamId;
  const opponentTeamId = (userHome ? plan.awayTeamId : plan.homeTeamId) as FranchiseId;
  const opponent = opponentOf(runtime, opponentTeamId);
  const opponentTeam = runtime.lock.teams.find((team) => team.teamId === opponentTeamId);
  if (opponentTeam === undefined) throw new Error(`universe havoc: missing opponent team ${opponentTeamId}`);
  const humanTeam = variant === 'havoc' ? runtime.mutatedHumanTeam : runtime.baselineHumanTeam;
  const humanSide = userHome ? 'home' : 'away';
  const home = userHome ? humanTeam : opponent.teamInput;
  const away = userHome ? opponent.teamInput : humanTeam;
  const gameNumber = plan.phase === 'regular' ? plan.slot : (plan.gameOrdinal ?? 1);
  const input = havocGameInputSchema.parse({
    schemaVersion: HAVOC_SCHEMA_VERSION,
    rulesVersion: HAVOC_RULES_VERSION,
    mutationCatalogVersion: HAVOC_MUTATION_CATALOG_VERSION,
    gameNumber,
    variant,
    seed: plan.seed,
    profile: runtime.lock.profile,
    humanSide,
    home,
    away,
    versionSet: runtime.draft.versionSet,
  });
  const { result } = simulateHavocSummaryGame(input, runtime.context);
  // No playback is attached: the Havoc summary game produces no legacy raw
  // GameResult, and UniverseGameResult.playback requires one. Requesting
  // includePlayback here would embed a mismatched/fake tape, so it is ignored
  // for user games (CPU games delegate to the standard runner, which honors it).
  return normalizeHavocGame({ runtime, plan, variant, havocInput: input, havocResult: result, opponent, opponentTeam });
}

export function createUniverseHavocGameRunner(state: UniverseEditionArcadeRunState, context: EngineContext): UniverseGameRunner {
  const runtime = createHavocRuntime(state, context);
  return {
    simulate(plan, options) {
      return simulateHavocPlan(runtime, plan, 'havoc', options);
    },
  };
}

function zeroParticipantTotals(): UniverseEditionHavocParticipantTotals {
  return {
    gamesPlayed: 0,
    minutes: 0,
    points: 0,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    adjustments: 0,
  };
}

function addPlayerBox(totals: UniverseEditionHavocParticipantTotals, line: UniverseGamePlayerBox): void {
  totals.gamesPlayed += 1;
  totals.minutes += line.minutes;
  totals.points += line.points;
  totals.fieldGoals.made += line.fieldGoals.made;
  totals.fieldGoals.attempted += line.fieldGoals.attempted;
  totals.threes.made += line.threes.made;
  totals.threes.attempted += line.threes.attempted;
  totals.freeThrows.made += line.freeThrows.made;
  totals.freeThrows.attempted += line.freeThrows.attempted;
  totals.rebounds.total += line.rebounds.total;
  totals.rebounds.offensive += line.rebounds.offensive;
  totals.rebounds.defensive += line.rebounds.defensive;
  totals.assists += line.assists;
  totals.steals += line.steals;
  totals.blocks += line.blocks;
  totals.turnovers += line.turnovers;
  totals.fouls += line.fouls;
  totals.adjustments += line.adjustments ?? 0;
}

function participantDelta(
  mutated: UniverseEditionHavocParticipantTotals,
  baseline: UniverseEditionHavocParticipantTotals,
): UniverseEditionHavocStatDelta {
  return {
    gamesPlayed: mutated.gamesPlayed - baseline.gamesPlayed,
    minutes: mutated.minutes - baseline.minutes,
    points: mutated.points - baseline.points,
    fieldGoals: {
      made: mutated.fieldGoals.made - baseline.fieldGoals.made,
      attempted: mutated.fieldGoals.attempted - baseline.fieldGoals.attempted,
    },
    threes: { made: mutated.threes.made - baseline.threes.made, attempted: mutated.threes.attempted - baseline.threes.attempted },
    freeThrows: {
      made: mutated.freeThrows.made - baseline.freeThrows.made,
      attempted: mutated.freeThrows.attempted - baseline.freeThrows.attempted,
    },
    rebounds: {
      total: mutated.rebounds.total - baseline.rebounds.total,
      offensive: mutated.rebounds.offensive - baseline.rebounds.offensive,
      defensive: mutated.rebounds.defensive - baseline.rebounds.defensive,
    },
    assists: mutated.assists - baseline.assists,
    steals: mutated.steals - baseline.steals,
    blocks: mutated.blocks - baseline.blocks,
    turnovers: mutated.turnovers - baseline.turnovers,
    fouls: mutated.fouls - baseline.fouls,
    adjustments: mutated.adjustments - baseline.adjustments,
  };
}

function userSideBox(result: UniverseGameResult, userTeamId: FranchiseId): UniverseGameTeamBox {
  return result.homeTeamId === userTeamId ? result.home : result.away;
}

function armSummary(results: readonly UniverseGameResult[], userTeamId: FranchiseId): UniverseEditionHavocArmSummary {
  let wins = 0;
  let losses = 0;
  let pointsFor = 0;
  let pointsAgainst = 0;
  let adjustments = 0;
  for (const result of results) {
    const userHome = result.homeTeamId === userTeamId;
    const userScore = userHome ? result.homeScore : result.awayScore;
    const opponentScore = userHome ? result.awayScore : result.homeScore;
    if (userScore > opponentScore) wins += 1;
    else losses += 1;
    pointsFor += userScore;
    pointsAgainst += opponentScore;
    adjustments += userSideBox(result, userTeamId).adjustments ?? 0;
  }
  return { wins, losses, pointsFor, pointsAgainst, differential: pointsFor - pointsAgainst, adjustments };
}

function comparisonSummaryOf(input: {
  readonly runtime: HavocRuntime;
  readonly mutatedResults: readonly UniverseGameResult[];
  readonly baselineResults: readonly UniverseGameResult[];
}): UniverseEditionHavocComparison {
  const { runtime, mutatedResults, baselineResults } = input;
  if (mutatedResults.length !== UNIVERSE_REGULAR_SEASON_ROUNDS || baselineResults.length !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
    throw new Error('universe havoc comparison: both arms require 82 games');
  }
  const games: UniverseEditionHavocMatchedGame[] = [];
  for (let index = 0; index < UNIVERSE_REGULAR_SEASON_ROUNDS; index += 1) {
    const mutated = mutatedResults[index];
    const baseline = baselineResults[index];
    if (mutated === undefined || baseline === undefined) throw new Error('universe havoc comparison: missing paired game');
    if (
      mutated.gameId !== baseline.gameId ||
      mutated.round !== baseline.round ||
      mutated.seed !== baseline.seed ||
      mutated.homeTeamId !== baseline.homeTeamId ||
      mutated.awayTeamId !== baseline.awayTeamId
    ) {
      throw new Error(`universe havoc comparison: game ${String(mutated.gameId)} pairing does not share schedule and seed`);
    }
    const userHome = mutated.homeTeamId === runtime.userTeamId;
    const mutatedUserScore = userHome ? mutated.homeScore : mutated.awayScore;
    const mutatedOpponentScore = userHome ? mutated.awayScore : mutated.homeScore;
    const baselineUserScore = userHome ? baseline.homeScore : baseline.awayScore;
    const baselineOpponentScore = userHome ? baseline.awayScore : baseline.homeScore;
    const mutatedOutcome = mutatedUserScore > mutatedOpponentScore ? 'win' : 'loss';
    const baselineOutcome = baselineUserScore > baselineOpponentScore ? 'win' : 'loss';
    const mutatedMargin = mutatedUserScore - mutatedOpponentScore;
    const baselineMargin = baselineUserScore - baselineOpponentScore;
    games.push({
      round: mutated.round,
      gameId: mutated.gameId,
      opponentTeamId: userHome ? mutated.awayTeamId : mutated.homeTeamId,
      userHome,
      seed: mutated.seed,
      mutated: {
        userScore: mutatedUserScore,
        opponentScore: mutatedOpponentScore,
        outcome: mutatedOutcome,
        resultDigest: mutated.resultDigest,
      },
      baseline: {
        userScore: baselineUserScore,
        opponentScore: baselineOpponentScore,
        outcome: baselineOutcome,
        resultDigest: baseline.resultDigest,
      },
      deltas: {
        pointsFor: mutatedUserScore - baselineUserScore,
        pointsAgainst: mutatedOpponentScore - baselineOpponentScore,
        margin: mutatedMargin - baselineMargin,
      },
      flips: {
        mutatedWinBaselineLoss: mutatedOutcome === 'win' && baselineOutcome === 'loss',
        baselineWinMutatedLoss: baselineOutcome === 'win' && mutatedOutcome === 'loss',
      },
    });
  }
  const participants: UniverseEditionHavocParticipantComparison[] = [];
  for (let slotIndex = 0; slotIndex < POSITIONS.length; slotIndex += 1) {
    const slot = POSITIONS[slotIndex] as Position;
    const starter = runtime.userStarterBySlot.get(slotIndex);
    const baselineId = runtime.baselineStarterUidBySlot.get(slotIndex);
    if (starter === undefined || baselineId === undefined) {
      throw new Error(`universe havoc comparison: missing slot ${slot} participant`);
    }
    const mutatedTotals = zeroParticipantTotals();
    const baselineTotals = zeroParticipantTotals();
    for (const result of mutatedResults) {
      const line = userSideBox(result, runtime.userTeamId).players.find((player) => player.participantId === starter.participantId);
      if (line !== undefined) addPlayerBox(mutatedTotals, line);
    }
    for (const result of baselineResults) {
      const line = userSideBox(result, runtime.userTeamId).players.find((player) => player.participantId === baselineId);
      if (line !== undefined) addPlayerBox(baselineTotals, line);
    }
    participants.push({
      slotIndex: slotIndex as SlotIndex,
      slot,
      sourcePlayerId: starter.sourcePlayerId,
      playerVersionId: starter.playerVersionId,
      displayName: starter.displayName,
      mutationIds: [...starter.mutationIds],
      mutatedParticipantId: starter.participantId,
      baselineParticipantId: baselineId as UniverseEditionHavocParticipantComparison['baselineParticipantId'],
      mutated: mutatedTotals,
      baseline: baselineTotals,
      deltas: participantDelta(mutatedTotals, baselineTotals),
    });
  }
  const mutated = armSummary(mutatedResults, runtime.userTeamId);
  const baseline = armSummary(baselineResults, runtime.userTeamId);
  return {
    version: UNIVERSE_ARCADE_STATE_VERSION,
    mutated,
    baseline,
    winsDelta: mutated.wins - baseline.wins,
    differentialDelta: mutated.differential - baseline.differential,
    games,
    participants,
  };
}

function simulateHavocBaselineGames(runtime: HavocRuntime): UniverseGameResult[] {
  const results: UniverseGameResult[] = [];
  for (let round = 1; round <= UNIVERSE_REGULAR_SEASON_ROUNDS; round += 1) {
    const plan = universeUserGameForRound(runtime.lock.schedule, round);
    const baselinePlan = { ...universeRegularPlanDescriptor(plan), seed: universeHavocBaselineSeed(runtime.state.runSeed, plan.gameId) };
    if (baselinePlan.seed !== plan.seed) {
      throw new Error(`universe havoc: baseline seed for ${plan.gameId} must equal the schedule seed`);
    }
    results.push(simulateHavocPlan(runtime, baselinePlan, 'normal'));
  }
  return results;
}

export function simulateUniverseHavocComparison(
  state: UniverseEditionArcadeRunState,
  context: EngineContext,
): UniverseEditionArcadeRunState;
export function simulateUniverseHavocComparison(
  state: UniverseEditionArcadeRunState,
  catalog: SeasonDraftCatalog | undefined,
  context: EngineContext,
): UniverseEditionArcadeRunState;
export function simulateUniverseHavocComparison(
  state: UniverseEditionArcadeRunState,
  contextOrCatalog: EngineContext | SeasonDraftCatalog | undefined,
  maybeContext?: EngineContext,
): UniverseEditionArcadeRunState {
  const context = contextOrCatalog !== undefined && 'engineVersion' in contextOrCatalog ? contextOrCatalog : maybeContext;
  if (context === undefined) throw new Error('universe havoc comparison: an engine context is required');
  const parsed = universeEditionArcadeRunStateSchema.parse(state);
  if (parsed.presetId !== 'havoc' || parsed.draft.kind !== 'havoc' || parsed.havoc === undefined) {
    reject('wrong-draft', 'havoc comparison requires a havoc run');
  }
  if (!parsed.rules.rules.arcade.comparisonBaseline) {
    reject('invalid-state', 'havoc comparison baseline is disabled by the run rules');
  }
  if (parsed.havoc.comparisonStatus === 'complete') {
    reject('phase-mismatch', 'havoc comparison is already complete');
  }
  if (parsed.havoc.comparisonStatus === 'unavailable') {
    reject('invalid-state', 'havoc comparison is unavailable for this run');
  }
  if (parsed.phase === 'draft' || parsed.revealedThroughRound !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
    reject('phase-mismatch', 'havoc comparison requires a completed regular season');
  }
  if (parsed.league === null || parsed.cpuPrecompute === null) {
    reject('invalid-state', 'havoc comparison requires a locked league and CPU precompute');
  }
  const runtime = createHavocRuntime(parsed, context);
  const baselineResults = simulateHavocBaselineGames(runtime);
  const comparison = comparisonSummaryOf({ runtime, mutatedResults: parsed.userResults, baselineResults });
  return universeEditionArcadeRunStateSchema.parse({
    ...parsed,
    revision: parsed.revision + 1,
    havoc: { ...parsed.havoc, comparisonStatus: 'complete', baselineUserResults: baselineResults, comparison },
  });
}
