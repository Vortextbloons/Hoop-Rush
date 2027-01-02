import type {
  ClassicDraftCatalog,
  ClassicDraftCatalogEntry,
  ClassicDraftState,
  FranchiseId,
  SeasonDraftCandidate,
  SeasonDraftCatalog,
  UniverseCpuPrecompute,
  UniverseEditionArcadeCommand,
  UniverseEditionArcadeCommandResult,
  UniverseEditionArcadeCreateInput,
  UniverseEditionArcadeRejectionCode,
  UniverseEditionArcadeRunState,
  UniverseEditionArcadeSummary,
  UniverseEditionSandboxDraftState,
  UniverseLeagueLock,
  HavocDraftState,
  UniverseEditionArcadeHavocState,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../sim/kernel.ts';
import {
  UNIVERSE_ARCADE_STATE_VERSION,
  UNIVERSE_MAX_DRAFT_PICKS,
  canonicalJson,
  playerIdSchema,
  seasonDraftCatalogSchema,
  universeEditionArcadeCommandResultSchema,
  universeEditionArcadeCommandSchema,
  universeEditionArcadeCreateInputSchema,
  universeEditionArcadeRunStateSchema,
  universeEditionArcadeSummarySchema,
  universeEditionSandboxDraftStateSchema,
  universeRuleSnapshotSchema,
} from '@hoop-rush/data-contracts';
import { applyClassicBuilderCommand, createClassicDraft } from '../modes/classic/draft.ts';
import { planLineupReposition } from '../domain/lineup-reposition.ts';
import { canPlay } from '../domain/positions.ts';
import { slotRequirement } from '../domain/lineup.ts';
import { buildUniverseCpuTeams, buildUniverseLeagueLock, pickUniverseUserFranchise } from './league.ts';
import { buildUniverseRegularSchedule, universeUserGameForRound } from './schedule.ts';
import { createUniverseGameRunner, precomputeUniverseCpuGames, precomputeUniverseCpuGamesForLock } from './game.ts';
import { projectUniverseLeague } from './projection.ts';
import { simulateUniversePlayoffs } from './playoffs.ts';
import { universeClassicDraftSeed } from './seeds.ts';
import { universeDigest } from './digest.ts';
import {
  UniverseHavocRejection,
  applyUniverseHavocDraftAction,
  createUniverseHavocDraftState,
  createUniverseHavocGameRunner,
  lockUniverseHavocLeague,
  simulateUniverseHavocComparison,
} from './havoc.ts';

export interface UniverseClassicCatalogBuild {
  readonly classicCatalog: ClassicDraftCatalog;
  readonly candidateByPickKey: ReadonlyMap<string, SeasonDraftCandidate>;
  readonly candidateByVersion: ReadonlyMap<string, SeasonDraftCandidate>;
}

export function classicPickKey(franchiseId: string, eraId: string, playerId: string): string {
  return `${franchiseId}|${eraId}|${playerId}`;
}

export function buildUniverseClassicCatalog(catalog: SeasonDraftCatalog): UniverseClassicCatalogBuild {
  const parsed = seasonDraftCatalogSchema.parse(catalog);
  const byVersion = new Map<string, SeasonDraftCandidate>();
  const grouped = new Map<string, Map<string, Map<string, SeasonDraftCandidate[]>>>();
  for (const candidate of parsed.candidates) {
    byVersion.set(candidate.playerVersionId, candidate);
    let franchise = grouped.get(candidate.franchiseId);
    if (franchise === undefined) {
      franchise = new Map();
      grouped.set(candidate.franchiseId, franchise);
    }
    let era = franchise.get(candidate.eraId);
    if (era === undefined) {
      era = new Map();
      franchise.set(candidate.eraId, era);
    }
    const list = era.get(candidate.playerId) ?? [];
    list.push(candidate);
    era.set(candidate.playerId, list);
  }
  const entries: ClassicDraftCatalogEntry[] = [];
  const pickKeyCandidates = new Map<string, SeasonDraftCandidate>();
  const franchiseIds = [...grouped.keys()].sort();
  for (const franchiseId of franchiseIds) {
    const eras = grouped.get(franchiseId) ?? new Map();
    for (const eraId of [...eras.keys()].sort()) {
      const players = eras.get(eraId) ?? new Map();
      const entryPlayers: ClassicDraftCatalogEntry['players'] = [];
      for (const playerId of [...players.keys()].sort()) {
        const candidates = [...(players.get(playerId) ?? [])].sort(
          (left, right) => left.seasonKey.localeCompare(right.seasonKey) || left.playerVersionId.localeCompare(right.playerVersionId),
        );
        const chosen = candidates[0];
        if (chosen === undefined) continue;
        entryPlayers.push({ playerId: chosen.playerId, positions: chosen.positions.playable });
        pickKeyCandidates.set(classicPickKey(franchiseId, eraId, playerId), chosen);
      }
      entries.push({
        franchiseId: franchiseId as ClassicDraftCatalogEntry['franchiseId'],
        eraId: eraId as ClassicDraftCatalogEntry['eraId'],
        players: entryPlayers,
      });
    }
  }
  return { classicCatalog: entries, candidateByPickKey: pickKeyCandidates, candidateByVersion: byVersion };
}

class ArcadeRejection extends Error {
  readonly code: UniverseEditionArcadeRejectionCode;
  constructor(code: UniverseEditionArcadeRejectionCode, message: string) {
    super(message);
    this.code = code;
  }
}

function reject(code: UniverseEditionArcadeRejectionCode, message: string): never {
  throw new ArcadeRejection(code, message);
}

function baseState(input: {
  readonly runId: string;
  readonly revision: number;
  readonly presetId: 'classic' | 'sandbox' | 'havoc';
  readonly runSeed: string;
  readonly seasonKey: string;
  readonly dataVersion: string;
  readonly userTeamId: FranchiseId;
  readonly rules: UniverseEditionArcadeRunState['rules'];
  readonly profile: UniverseEditionArcadeRunState['profile'];
  readonly draft: UniverseEditionArcadeRunState['draft'];
  readonly league?: UniverseLeagueLock | null;
  readonly cpuPrecompute?: UniverseCpuPrecompute | null;
  readonly phase?: UniverseEditionArcadeRunState['phase'];
  readonly userResults?: UniverseEditionArcadeRunState['userResults'];
  readonly revealedThroughRound?: number;
  readonly playoffResults?: UniverseEditionArcadeRunState['playoffResults'];
  readonly revealedThroughPlayoffRound?: number;
  readonly havoc?: UniverseEditionArcadeHavocState;
}): UniverseEditionArcadeRunState {
  return universeEditionArcadeRunStateSchema.parse({
    schemaVersion: UNIVERSE_ARCADE_STATE_VERSION,
    runId: input.runId,
    revision: input.revision,
    presetId: input.presetId,
    runSeed: input.runSeed,
    seasonKey: input.seasonKey,
    dataVersion: input.dataVersion,
    userTeamId: input.userTeamId,
    rules: input.rules,
    profile: input.profile,
    phase: input.phase ?? 'draft',
    draft: input.draft,
    league: input.league ?? null,
    cpuPrecompute: input.cpuPrecompute ?? null,
    userResults: input.userResults ?? [],
    revealedThroughRound: input.revealedThroughRound ?? 0,
    playoffResults: input.playoffResults ?? [],
    revealedThroughPlayoffRound: input.revealedThroughPlayoffRound ?? 0,
    ...(input.havoc === undefined ? {} : { havoc: input.havoc }),
  });
}

function assertFivePlayerRun(input: UniverseEditionArcadeCreateInput, catalog: SeasonDraftCatalog): void {
  const rules = universeRuleSnapshotSchema.parse(input.rules);
  if (rules.rules.roster.mode !== 'five-player') {
    reject('invalid-state', `${input.presetId} requires five-player rules`);
  }
  if (input.presetId === 'classic' && rules.rules.roster.draftFormat !== 'classic-roll') {
    reject('invalid-state', 'classic runs require the classic-roll draft format');
  }
  if (input.presetId === 'sandbox' && rules.rules.roster.draftFormat !== 'free-build') {
    reject('invalid-state', 'sandbox runs require the free-build draft format');
  }
  if (input.presetId === 'havoc') {
    if (rules.rules.roster.draftFormat !== 'havoc-roll') {
      reject('invalid-state', 'havoc runs require the havoc-roll draft format');
    }
    if (!rules.rules.arcade.mutations) {
      reject('invalid-state', 'havoc runs require arcade mutations');
    }
  }
  seasonDraftCatalogSchema.parse(catalog);
}

export function createUniverseEditionArcadeRun(
  input: UniverseEditionArcadeCreateInput,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const parsedInput = universeEditionArcadeCreateInputSchema.parse(input);
  assertFivePlayerRun(parsedInput, catalog);
  if (parsedInput.profile.dataVersion !== parsedInput.dataVersion) {
    reject('invalid-state', `profile dataVersion ${parsedInput.profile.dataVersion} does not match ${parsedInput.dataVersion}`);
  }
  const userTeamId = parsedInput.userTeamId ?? pickUniverseUserFranchise(parsedInput.runSeed);
  let draft: UniverseEditionArcadeRunState['draft'];
  let havoc: UniverseEditionArcadeHavocState | undefined;
  if (parsedInput.presetId === 'classic') {
    const build = buildUniverseClassicCatalog(catalog);
    const classicDraft = createClassicDraft(
      {
        draftId: `${parsedInput.runId}-classic`,
        variant: parsedInput.classicVariant ?? 'ratings',
        seed: universeClassicDraftSeed(parsedInput.runSeed),
        dataVersion: parsedInput.dataVersion,
        catalog: build.classicCatalog,
      },
      context,
    );
    draft = { kind: 'classic', draft: classicDraft };
  } else if (parsedInput.presetId === 'havoc') {
    const havocDraft = createUniverseHavocDraftState(
      { runId: parsedInput.runId, runSeed: parsedInput.runSeed, userTeamId, profile: parsedInput.profile, catalog },
      context,
    );
    draft = { kind: 'havoc', draft: havocDraft };
    havoc = {
      comparisonStatus: parsedInput.rules.rules.arcade.comparisonBaseline ? 'not-started' : 'unavailable',
      baselineUserResults: [],
      comparison: null,
    };
  } else {
    draft = { kind: 'sandbox', draft: { schemaVersion: UNIVERSE_ARCADE_STATE_VERSION, placements: [] } };
  }
  return baseState({
    runId: parsedInput.runId,
    revision: 0,
    presetId: parsedInput.presetId,
    runSeed: parsedInput.runSeed,
    seasonKey: parsedInput.seasonKey,
    dataVersion: parsedInput.dataVersion,
    userTeamId,
    rules: parsedInput.rules,
    profile: parsedInput.profile,
    draft,
    ...(havoc === undefined ? {} : { havoc }),
  });
}

export function universeEditionArcadeStateDigest(state: UniverseEditionArcadeRunState): string {
  return universeDigest(canonicalJson(universeEditionArcadeRunStateSchema.parse(state)));
}

function withRevision(
  state: UniverseEditionArcadeRunState,
  changes: Partial<UniverseEditionArcadeRunState>,
): UniverseEditionArcadeRunState {
  return universeEditionArcadeRunStateSchema.parse({ ...state, ...changes, revision: state.revision + 1 });
}

function lockLeagueFromSelections(
  state: UniverseEditionArcadeRunState,
  selections: readonly { playerVersionId: string; slotIndex: 0 | 1 | 2 | 3 | 4 }[],
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): { league: UniverseLeagueLock; cpuPrecompute: UniverseCpuPrecompute } {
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
      userRoster: selections,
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

export function precomputeUniverseEditionArcadeCpu(
  state: UniverseEditionArcadeRunState,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const parsed = universeEditionArcadeRunStateSchema.parse(state);
  if (parsed.phase !== 'draft') reject('phase-mismatch', 'CPU precompute can start during drafting before lock');
  if (parsed.cpuPrecompute !== null) reject('invalid-state', 'CPU precompute is already attached');
  seasonDraftCatalogSchema.parse(catalog);
  const schedule = buildUniverseRegularSchedule({ runSeed: parsed.runSeed, userTeamId: parsed.userTeamId });
  const cpuTeams = buildUniverseCpuTeams({ runSeed: parsed.runSeed, userTeamId: parsed.userTeamId, catalog });
  const cpuPrecompute = precomputeUniverseCpuGames(
    { rules: parsed.rules, profile: parsed.profile, dataVersion: parsed.dataVersion, schedule, cpuTeams },
    context,
  );
  return withRevision(parsed, { cpuPrecompute });
}

function sandboxOrThrow(state: UniverseEditionArcadeRunState): UniverseEditionSandboxDraftState {
  if (state.draft.kind !== 'sandbox') reject('wrong-draft', 'sandbox command requires a sandbox draft');
  return state.draft.draft;
}

function classicOrThrow(state: UniverseEditionArcadeRunState): ClassicDraftState {
  if (state.draft.kind !== 'classic') reject('wrong-draft', 'classic command requires a classic draft');
  return state.draft.draft;
}

function havocOrThrow(state: UniverseEditionArcadeRunState): HavocDraftState {
  if (state.draft.kind !== 'havoc') reject('wrong-draft', 'havoc command requires a havoc draft');
  return state.draft.draft;
}

function candidatesOf(catalog: SeasonDraftCatalog): Map<string, SeasonDraftCandidate> {
  const index = new Map<string, SeasonDraftCandidate>();
  for (const candidate of seasonDraftCatalogSchema.parse(catalog).candidates) {
    index.set(candidate.playerVersionId, candidate);
  }
  return index;
}

function lockClassic(
  state: UniverseEditionArcadeRunState,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const draft = classicOrThrow(state);
  if (draft.status !== 'complete' || draft.picks.length !== UNIVERSE_MAX_DRAFT_PICKS) {
    reject('lock-incomplete', 'classic lineup requires five drafted players before lock');
  }
  const build = buildUniverseClassicCatalog(catalog);
  const selections = draft.picks.map((pick) => {
    const candidate = build.candidateByPickKey.get(classicPickKey(pick.franchiseId, pick.eraId, pick.playerId));
    if (candidate === undefined) reject('catalog-missing', `catalog is missing ${pick.playerId} from ${pick.franchiseId}/${pick.eraId}`);
    return { playerVersionId: candidate.playerVersionId, slotIndex: pick.slotIndex as 0 | 1 | 2 | 3 | 4 };
  });
  const { league, cpuPrecompute } = lockLeagueFromSelections(state, selections, catalog, context);
  return withRevision(state, { league, cpuPrecompute, phase: 'regular-season' });
}

function lockSandbox(
  state: UniverseEditionArcadeRunState,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const draft = sandboxOrThrow(state);
  if (draft.placements.length !== UNIVERSE_MAX_DRAFT_PICKS) {
    reject('lock-incomplete', 'sandbox lineup requires five players before lock');
  }
  if (new Set(draft.placements.map((entry) => entry.slotIndex)).size !== UNIVERSE_MAX_DRAFT_PICKS) {
    reject('lock-illegal', 'sandbox lineup must fill every slot exactly once');
  }
  const index = candidatesOf(catalog);
  const selections = [...draft.placements]
    .sort((left, right) => left.slotIndex - right.slotIndex)
    .map((placement) => {
      const candidate = index.get(placement.playerVersionId);
      if (candidate === undefined) reject('catalog-missing', `catalog is missing player version ${placement.playerVersionId}`);
      if (!canPlay(candidate.positions.playable, slotRequirement(placement.slotIndex))) {
        reject('lock-illegal', `${candidate.displayName} cannot play slot ${String(placement.slotIndex)}`);
      }
      return { playerVersionId: placement.playerVersionId, slotIndex: placement.slotIndex as 0 | 1 | 2 | 3 | 4 };
    });
  const { league, cpuPrecompute } = lockLeagueFromSelections(state, selections, catalog, context);
  return withRevision(state, { league, cpuPrecompute, phase: 'regular-season' });
}

function applySandboxCommand(
  state: UniverseEditionArcadeRunState,
  command: Extract<UniverseEditionArcadeCommand, { kind: `sandbox-${string}` }>,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const draft = sandboxOrThrow(state);
  const index = candidatesOf(catalog);
  const candidateOf = (playerVersionId: string): SeasonDraftCandidate => {
    const candidate = index.get(playerVersionId);
    if (candidate === undefined) reject('catalog-missing', `catalog is missing player version ${playerVersionId}`);
    return candidate;
  };
  const placements = [...draft.placements];
  switch (command.kind) {
    case 'sandbox-add': {
      const candidate = candidateOf(command.playerVersionId);
      if (placements.some((entry) => entry.playerVersionId === command.playerVersionId)) {
        reject('illegal-move', 'player version is already in the sandbox lineup');
      }
      if (placements.some((entry) => entry.slotIndex === command.slotIndex)) {
        reject('illegal-move', `slot ${String(command.slotIndex)} is already occupied`);
      }
      if (!canPlay(candidate.positions.playable, slotRequirement(command.slotIndex))) {
        reject('illegal-move', `${candidate.displayName} cannot play slot ${String(command.slotIndex)}`);
      }
      placements.push({ playerVersionId: command.playerVersionId, slotIndex: command.slotIndex });
      break;
    }
    case 'sandbox-remove': {
      const index = placements.findIndex((entry) => entry.playerVersionId === command.playerVersionId);
      if (index < 0) reject('illegal-move', `player version ${command.playerVersionId} is not in the sandbox lineup`);
      placements.splice(index, 1);
      break;
    }
    case 'sandbox-set-slot': {
      const entry = placements.find((item) => item.playerVersionId === command.playerVersionId);
      if (entry === undefined) reject('illegal-move', `player version ${command.playerVersionId} is not in the sandbox lineup`);
      const candidate = candidateOf(command.playerVersionId);
      if (!canPlay(candidate.positions.playable, slotRequirement(command.slotIndex))) {
        reject('illegal-move', `${candidate.displayName} cannot play slot ${String(command.slotIndex)}`);
      }
      const occupant = placements.find((item) => item.slotIndex === command.slotIndex && item.playerVersionId !== command.playerVersionId);
      if (occupant !== undefined) reject('illegal-move', `slot ${String(command.slotIndex)} is already occupied`);
      entry.slotIndex = command.slotIndex;
      break;
    }
    case 'sandbox-reorder': {
      const entry = placements.find((item) => item.playerVersionId === command.playerVersionId);
      if (entry === undefined) reject('illegal-move', `player version ${command.playerVersionId} is not in the sandbox lineup`);
      const subjectCandidate = candidateOf(command.playerVersionId);
      const lineupPlayers = placements.map((item) => {
        const candidate = candidateOf(item.playerVersionId);
        return {
          playerId: playerIdSchema.parse(item.playerVersionId),
          positions: [...candidate.positions.playable],
          slotIndex: item.slotIndex,
        };
      });
      const plan = planLineupReposition(
        lineupPlayers,
        { playerId: playerIdSchema.parse(command.playerVersionId), positions: [...subjectCandidate.positions.playable] },
        command.slotIndex,
      );
      if (plan === null)
        reject('illegal-move', `no legal reorder for ${subjectCandidate.displayName} to slot ${String(command.slotIndex)}`);
      const slotByPlayerId = new Map(plan.placements.map((placement) => [placement.playerId as string, placement.slotIndex]));
      for (const item of placements) {
        const nextSlot = slotByPlayerId.get(item.playerVersionId);
        if (nextSlot === undefined) reject('illegal-move', 'reorder plan omitted a lineup player');
        item.slotIndex = nextSlot;
      }
      break;
    }
    case 'sandbox-lock':
      return lockSandbox(state, catalog, context);
  }
  placements.sort((left, right) => left.slotIndex - right.slotIndex);
  const nextDraft = universeEditionSandboxDraftStateSchema.parse({ schemaVersion: UNIVERSE_ARCADE_STATE_VERSION, placements });
  return withRevision(state, { draft: { kind: 'sandbox', draft: nextDraft } });
}

function applyHavocCommand(
  state: UniverseEditionArcadeRunState,
  command: Extract<UniverseEditionArcadeCommand, { kind: `havoc-${string}` }>,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const draft = havocOrThrow(state);
  void draft;
  if (command.kind === 'havoc-lock-lineup') {
    const { league, cpuPrecompute } = lockUniverseHavocLeague(state, catalog, context);
    return withRevision(state, { league, cpuPrecompute, phase: 'regular-season' });
  }
  if (command.kind === 'havoc-reroll-offer' || command.kind === 'havoc-pick-card') {
    const nextDraft = applyUniverseHavocDraftAction(state, command, catalog, context);
    return withRevision(state, { draft: { kind: 'havoc', draft: nextDraft } });
  }
  reject('illegal-move', `havoc command ${command.kind} is not a draft command`);
}

function applyClassicCommand(
  state: UniverseEditionArcadeRunState,
  command: Extract<UniverseEditionArcadeCommand, { kind: `classic-${string}` }>,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeRunState {
  const draft = classicOrThrow(state);
  const build = buildUniverseClassicCatalog(catalog);
  if (command.kind === 'classic-lock') return lockClassic(state, catalog, context);
  let next: ClassicDraftState;
  if (command.kind === 'classic-reroll') {
    next = applyClassicBuilderCommand(draft, build.classicCatalog, { kind: 'reroll', axis: command.axis }, context);
  } else if (command.kind === 'classic-pick') {
    next = applyClassicBuilderCommand(
      draft,
      build.classicCatalog,
      { kind: 'classic-pick', playerId: command.playerId, slotIndex: command.slotIndex },
      context,
    );
  } else {
    next = applyClassicBuilderCommand(
      draft,
      build.classicCatalog,
      { kind: 'classic-reposition', playerId: command.playerId, slotIndex: command.slotIndex },
      context,
    );
  }
  return withRevision(state, { draft: { kind: 'classic', draft: next } });
}

function combinedResults(state: UniverseEditionArcadeRunState) {
  return [...(state.cpuPrecompute?.games ?? []), ...state.userResults, ...state.playoffResults];
}

function advanceRounds(state: UniverseEditionArcadeRunState, rounds: number, context: EngineContext): UniverseEditionArcadeRunState {
  if (state.phase !== 'regular-season') reject('phase-mismatch', 'advance-rounds requires the regular season');
  if (state.league === null || state.cpuPrecompute === null)
    reject('invalid-state', 'regular season requires a locked league and precompute');
  const target = state.revealedThroughRound + rounds;
  if (target > 82) reject('phase-mismatch', `cannot reveal past round 82 (requested ${String(target)})`);
  const runner =
    state.presetId === 'havoc' ? createUniverseHavocGameRunner(state, context) : createUniverseGameRunner(state.league, context);
  const userResults = [...state.userResults];
  for (let round = state.revealedThroughRound + 1; round <= target; round += 1) {
    const plan = universeUserGameForRound(state.league.schedule, round);
    // Five-player user games embed the raw GameResult as playback. Havoc user
    // games are simulated from a summary game with no compatible raw result,
    // so they intentionally carry no playback (see havoc.ts).
    userResults.push(runner.simulate({ ...plan, phase: 'regular' }, state.presetId === 'havoc' ? {} : { includePlayback: true }));
  }
  return withRevision(state, { userResults, revealedThroughRound: target, phase: target === 82 ? 'playoffs' : 'regular-season' });
}

function advancePlayoffs(state: UniverseEditionArcadeRunState, rounds: number, context: EngineContext): UniverseEditionArcadeRunState {
  if (state.phase === 'complete') {
    reject('phase-mismatch', 'playoffs are already complete');
  }
  if (state.phase !== 'playoffs') {
    reject('phase-mismatch', 'advance-playoffs requires a completed regular season');
  }
  if (state.league === null || state.cpuPrecompute === null) reject('invalid-state', 'playoffs require a locked league and precompute');
  let playoffResults = state.playoffResults;
  if (playoffResults.length === 0) {
    const regular = [...state.cpuPrecompute.games, ...state.userResults];
    const runner = state.presetId === 'havoc' ? createUniverseHavocGameRunner(state, context) : undefined;
    // Five-player: user playoff games embed playback. Havoc: the runner's
    // summary simulation has no raw GameResult to embed, so no playback.
    playoffResults = simulateUniversePlayoffs(
      state.league,
      regular,
      context,
      runner === undefined ? { includeUserPlayback: true } : { runner },
    ).results;
  }
  const target = Math.min(4, state.revealedThroughPlayoffRound + rounds);
  const bracket = projectUniverseLeague({
    lock: state.league,
    results: [...state.cpuPrecompute.games, ...state.userResults, ...playoffResults],
    revealedThroughRound: 82,
    revealedThroughPlayoffRound: target,
  }).playoffs;
  return withRevision(state, {
    playoffResults,
    revealedThroughPlayoffRound: target,
    phase: target >= 4 && bracket.complete ? 'complete' : 'playoffs',
  });
}

export function applyUniverseEditionArcadeCommand(
  state: UniverseEditionArcadeRunState,
  command: UniverseEditionArcadeCommand,
  catalog: SeasonDraftCatalog,
  context: EngineContext,
): UniverseEditionArcadeCommandResult {
  const parsedState = universeEditionArcadeRunStateSchema.parse(state);
  const parsedCommand = universeEditionArcadeCommandSchema.parse(command);
  try {
    let next: UniverseEditionArcadeRunState;
    if (parsedCommand.kind === 'advance-rounds') {
      next = advanceRounds(parsedState, parsedCommand.rounds, context);
    } else if (parsedCommand.kind === 'advance-playoffs') {
      next = advancePlayoffs(parsedState, parsedCommand.rounds, context);
    } else if (parsedCommand.kind === 'havoc-run-comparison') {
      if (parsedState.presetId !== 'havoc' || parsedState.draft.kind !== 'havoc') {
        reject('wrong-draft', 'havoc comparison requires a havoc run');
      }
      next = simulateUniverseHavocComparison(parsedState, context);
    } else {
      if (parsedState.phase !== 'draft') reject('phase-mismatch', 'draft commands require a drafting run');
      if (parsedCommand.kind.startsWith('classic-')) {
        if (parsedState.draft.kind !== 'classic') reject('wrong-draft', 'classic commands require a classic draft');
        next = applyClassicCommand(
          parsedState,
          parsedCommand as Extract<UniverseEditionArcadeCommand, { kind: `classic-${string}` }>,
          catalog,
          context,
        );
      } else if (parsedCommand.kind.startsWith('sandbox-')) {
        if (parsedState.draft.kind !== 'sandbox') reject('wrong-draft', 'sandbox commands require a sandbox draft');
        next = applySandboxCommand(
          parsedState,
          parsedCommand as Extract<UniverseEditionArcadeCommand, { kind: `sandbox-${string}` }>,
          catalog,
          context,
        );
      } else {
        if (parsedState.draft.kind !== 'havoc') reject('wrong-draft', 'havoc commands require a havoc draft');
        next = applyHavocCommand(
          parsedState,
          parsedCommand as Extract<UniverseEditionArcadeCommand, { kind: `havoc-${string}` }>,
          catalog,
          context,
        );
      }
    }
    return universeEditionArcadeCommandResultSchema.parse({ ok: true, state: next });
  } catch (error) {
    if (error instanceof ArcadeRejection || error instanceof UniverseHavocRejection) {
      return universeEditionArcadeCommandResultSchema.parse({
        ok: false,
        code: error.code,
        message: error.message.slice(0, 320),
        state: parsedState,
      });
    }
    throw error;
  }
}

export function summarizeUniverseEditionArcade(state: UniverseEditionArcadeRunState): UniverseEditionArcadeSummary {
  const parsed = universeEditionArcadeRunStateSchema.parse(state);
  const userResults = parsed.userResults;
  const wins = userResults.filter((result) =>
    result.homeTeamId === parsed.userTeamId ? result.homeScore > result.awayScore : result.awayScore > result.homeScore,
  ).length;
  const projection =
    parsed.league === null || parsed.cpuPrecompute === null
      ? null
      : projectUniverseLeague({
          lock: parsed.league,
          results: combinedResults(parsed),
          revealedThroughRound: parsed.revealedThroughRound,
          revealedThroughPlayoffRound: parsed.revealedThroughPlayoffRound,
        });
  const nextUserGame =
    parsed.phase === 'regular-season' && parsed.league !== null && parsed.revealedThroughRound < 82
      ? universeUserGameForRound(parsed.league.schedule, parsed.revealedThroughRound + 1)
      : null;
  return universeEditionArcadeSummarySchema.parse({
    runId: parsed.runId,
    revision: parsed.revision,
    presetId: parsed.presetId,
    phase: parsed.phase,
    seasonKey: parsed.seasonKey,
    userTeamId: parsed.userTeamId,
    revealedThroughRound: parsed.revealedThroughRound,
    revealedThroughPlayoffRound: parsed.revealedThroughPlayoffRound,
    userRecord: { wins, losses: userResults.length - wins },
    nextUserGame,
    projection,
    cpuPrecomputeDigest: parsed.cpuPrecompute?.digest ?? null,
    ...(parsed.presetId === 'havoc' && parsed.havoc !== undefined
      ? { havoc: { comparisonStatus: parsed.havoc.comparisonStatus, comparison: parsed.havoc.comparison } }
      : {}),
    stateDigest: universeEditionArcadeStateDigest(parsed),
  });
}
