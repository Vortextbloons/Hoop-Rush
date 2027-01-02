import { describe, expect, test } from 'bun:test';
import { buildEraSimulationProfile, buildSeasonDraftCatalog, DEFAULT_ERA_SIM_PROFILE, seedFromString } from '@hoop-rush/test-fixtures';
import type {
  SeasonDraftCandidate,
  SeasonDraftCatalog,
  Seed,
  UniverseEditionArcadeRunState,
  UniverseGameResult,
  UniverseLeagueLock,
  UniverseRules,
  UniverseRulesPatch,
  UniverseEditionArcadeCommand,
} from '@hoop-rush/data-contracts';
import {
  LINEUP_STRUCTURE,
  UNIVERSE_EDITION_FRANCHISE_IDS,
  idSchema,
  seasonKeySchema,
  UNIVERSE_PRESETS,
  UNIVERSE_RULE_DEFINITIONS,
  UNIVERSE_RULE_IDS,
  canonicalJson,
  seasonDraftCatalogSchema,
  seedSchema,
  universeEditionArcadeRunStateSchema,
  universeGameResultSchema,
  universeLeagueLockSchema,
  universeLeagueProjectionSchema,
  universeRulesSchema,
  universeRuleSnapshotSchema,
  validateUniverseRules,
} from '@hoop-rush/data-contracts';
import { createEngineContext } from '../sim/kernel.ts';
import { canPlay } from '../domain/positions.ts';
import { slotRequirement } from '../domain/lineup.ts';
import {
  applyUniverseEditionArcadeCommand,
  applyUniverseRulesEdit,
  buildUniverseClassicCatalog,
  buildUniverseCpuTeams,
  buildUniverseLeagueLock,
  buildUniverseRegularSchedule,
  buildMintedUniverseParticipant,
  classicPickKey,
  computeUniverseStandingsFromResults,
  createUniverseEditionArcadeRun,
  createUniverseGameRunner,
  mintUniverseParticipantId,
  pickUniverseUserFranchise,
  precomputeUniverseCpuGames,
  precomputeUniverseEditionArcadeCpu,
  projectUniverseLeague,
  resolveUniverseRules,
  simulateUniverseLeagueSequential,
  simulateUniversePlayoffs,
  summarizeUniverseEditionArcade,
  universeEditionGameSeed,
  universeEditionScheduleSeed,
  universeRegularPlanDescriptor,
  universeScheduleDigest,
} from './index.ts';

const businessSeed: Seed = seedSchema.parse(seedFromString('universe-edition-test-seed'));
const CATALOG: SeasonDraftCatalog = buildSeasonDraftCatalog({
  franchiseIds: [...UNIVERSE_EDITION_FRANCHISE_IDS],
  eras: ['1990s'],
  playersPerPool: 12,
});
const DATA_VERSION = CATALOG.dataVersion;
const PROFILE = buildEraSimulationProfile({ dataVersion: DATA_VERSION });
const CTX = createEngineContext();
const SEASON_KEY = '1995-96';

function accept(outcome: ReturnType<typeof applyUniverseEditionArcadeCommand>): UniverseEditionArcadeRunState {
  if (!outcome.ok) throw new Error(`command rejected (${outcome.code}): ${outcome.message}`);
  return outcome.state;
}
function runCommand(state: UniverseEditionArcadeRunState, command: UniverseEditionArcadeCommand): UniverseEditionArcadeRunState {
  return accept(applyUniverseEditionArcadeCommand(state, command, CATALOG, CTX));
}
function rejection(outcome: ReturnType<typeof applyUniverseEditionArcadeCommand>): Extract<typeof outcome, { ok: false }> {
  if (outcome.ok) throw new Error('expected command rejection');
  return outcome;
}

function classicPickCandidate(
  state: UniverseEditionArcadeRunState,
  build: ReturnType<typeof buildUniverseClassicCatalog>,
): { playerId: SeasonDraftCandidate['playerId']; slotIndex: 0 | 1 | 2 | 3 | 4 } {
  if (state.draft.kind !== 'classic') throw new Error('not a classic run');
  const draft = state.draft.draft;
  const roll = draft.roll;
  if (roll === null) throw new Error('classic draft has no active roll');
  const entry = build.classicCatalog.find((item) => item.franchiseId === roll.franchiseId && item.eraId === roll.eraId);
  if (entry === undefined) throw new Error('classic catalog missing rolled entry');
  const occupied = new Set(draft.picks.map((pick) => pick.slotIndex));
  for (let slot = 0; slot < 5; slot += 1) {
    if (occupied.has(slot)) continue;
    const requirement = slotRequirement(slot as 0 | 1 | 2 | 3 | 4);
    for (const player of entry.players) {
      if (draft.picks.some((pick) => pick.playerId === player.playerId)) continue;
      if (canPlay(player.positions, requirement)) {
        return { playerId: player.playerId, slotIndex: slot as 0 | 1 | 2 | 3 | 4 };
      }
    }
  }
  throw new Error('classic roll has no legal pick');
}

function draftClassicToCompletion(state: UniverseEditionArcadeRunState): UniverseEditionArcadeRunState {
  const build = buildUniverseClassicCatalog(CATALOG);
  let current = state;
  for (let pick = 0; pick < 5; pick += 1) {
    current = runCommand(current, { kind: 'classic-pick', ...classicPickCandidate(current, build) });
  }
  return current;
}

function candidateForSlot(slot: 0 | 1 | 2 | 3 | 4, exclude: ReadonlySet<string>): SeasonDraftCandidate {
  const requirement = slotRequirement(slot);
  const candidate = CATALOG.candidates.find(
    (entry) => !exclude.has(entry.playerVersionId) && canPlay(entry.positions.playable, requirement),
  );
  if (candidate === undefined) throw new Error(`no fixture candidate for slot ${String(slot)}`);
  return candidate;
}

let cachedSandboxLocked: UniverseEditionArcadeRunState | undefined;
let cachedClassicLocked: UniverseEditionArcadeRunState | undefined;
let cachedSequential: UniverseGameResult[] | undefined;

function sandboxLockedState(): UniverseEditionArcadeRunState {
  if (cachedSandboxLocked !== undefined) return cachedSandboxLocked;
  const rules = resolveUniverseRules('sandbox');
  const userTeamId = pickUniverseUserFranchise(businessSeed);
  let state = createUniverseEditionArcadeRun(
    {
      runId: idSchema.parse('run-sandbox-1'),
      presetId: 'sandbox',
      runSeed: businessSeed,
      seasonKey: seasonKeySchema.parse(SEASON_KEY),
      dataVersion: DATA_VERSION,
      userTeamId,
      profile: PROFILE,
      rules,
    },
    CATALOG,
    CTX,
  );
  const dualGuards = CATALOG.candidates.filter(
    (entry) => entry.positions.playable.includes('PG') && entry.positions.playable.includes('SG'),
  );
  if (dualGuards.length < 2) throw new Error('fixture needs two dual guards');
  // Slot 1 uses the second dual guard; slot 0 is reordered into slot 1 below.
  const slot0 = dualGuards[0];
  const slot1 = dualGuards[1];
  if (slot0 === undefined || slot1 === undefined) throw new Error('missing dual guards');
  const used = new Set<string>([slot0.playerVersionId, slot1.playerVersionId]);
  const slot2 = candidateForSlot(2, used);
  used.add(slot2.playerVersionId);
  const slot3 = candidateForSlot(3, used);
  used.add(slot3.playerVersionId);
  const ordered: Array<{ candidate: SeasonDraftCandidate; slotIndex: 0 | 1 | 2 | 3 | 4 }> = [
    { candidate: slot0, slotIndex: 0 },
    { candidate: slot1, slotIndex: 1 },
    { candidate: slot2, slotIndex: 2 },
    { candidate: slot3, slotIndex: 3 },
  ];
  for (const entry of ordered) {
    state = runCommand(state, { kind: 'sandbox-add', playerVersionId: entry.candidate.playerVersionId, slotIndex: entry.slotIndex });
  }
  state = runCommand(state, { kind: 'sandbox-remove', playerVersionId: ordered[3]?.candidate.playerVersionId ?? '' });
  state = runCommand(state, { kind: 'sandbox-add', playerVersionId: ordered[3]?.candidate.playerVersionId ?? '', slotIndex: 3 });
  state = runCommand(state, { kind: 'sandbox-set-slot', playerVersionId: ordered[3]?.candidate.playerVersionId ?? '', slotIndex: 3 });
  const occupied = rejection(
    applyUniverseEditionArcadeCommand(
      state,
      { kind: 'sandbox-set-slot', playerVersionId: ordered[2]?.candidate.playerVersionId ?? '', slotIndex: 0 },
      CATALOG,
      CTX,
    ),
  );
  expect(occupied.code).toBe('illegal-move');
  state = runCommand(state, { kind: 'sandbox-reorder', playerVersionId: slot0?.playerVersionId ?? '', slotIndex: 1 });
  const slot5 = candidateForSlot(4, new Set(ordered.map((entry) => entry.candidate.playerVersionId)));
  state = runCommand(state, { kind: 'sandbox-add', playerVersionId: slot5.playerVersionId, slotIndex: 4 });
  state = accept(applyUniverseEditionArcadeCommand(state, { kind: 'sandbox-lock' }, CATALOG, CTX));
  cachedSandboxLocked = state;
  return state;
}

function classicLockedState(): UniverseEditionArcadeRunState {
  if (cachedClassicLocked !== undefined) return cachedClassicLocked;
  const rules = resolveUniverseRules('classic');
  const userTeamId = pickUniverseUserFranchise(businessSeed);
  let state = createUniverseEditionArcadeRun(
    {
      runId: idSchema.parse('run-classic-1'),
      presetId: 'classic',
      runSeed: businessSeed,
      seasonKey: seasonKeySchema.parse(SEASON_KEY),
      dataVersion: DATA_VERSION,
      userTeamId,
      profile: PROFILE,
      rules,
    },
    CATALOG,
    CTX,
  );
  state = draftClassicToCompletion(state);
  // Precompute starts during drafting and survives lineup lock because the
  // digest excludes the user's roster.
  state = precomputeUniverseEditionArcadeCpu(state, CATALOG, CTX);
  const precomputedDigest = state.cpuPrecompute?.digest;
  state = accept(applyUniverseEditionArcadeCommand(state, { kind: 'classic-lock' }, CATALOG, CTX));
  expect(state.cpuPrecompute?.digest).toBe(precomputedDigest ?? '');
  cachedClassicLocked = state;
  return state;
}

function sequentialResults(): UniverseGameResult[] {
  if (cachedSequential !== undefined) return cachedSequential;
  const lock = sandboxLockedState().league;
  if (lock === null) throw new Error('missing sandbox lock');
  cachedSequential = simulateUniverseLeagueSequential(lock, CTX);
  return cachedSequential;
}

describe('universe rules and presets', () => {
  test('every rule has stable dot ids and full registry metadata', () => {
    expect(new Set(UNIVERSE_RULE_IDS).size).toBe(UNIVERSE_RULE_IDS.length);
    for (const id of UNIVERSE_RULE_IDS) {
      expect(id).toMatch(/^[a-z]+\.[A-Za-z]+$/);
    }
    const registryIds = UNIVERSE_RULE_DEFINITIONS.map((definition) => definition.id).sort();
    expect(registryIds).toEqual([...UNIVERSE_RULE_IDS].sort());
    for (const definition of UNIVERSE_RULE_DEFINITIONS) {
      expect(definition.label.length).toBeGreaterThan(0);
      expect(definition.validation.length).toBeGreaterThan(0);
      expect(definition.simulationImplications.length).toBeGreaterThan(0);
      expect(definition.editPolicy).toMatch(/^(preset-locked|creation-only|editable)$/);
      expect(definition.effectiveTiming).toMatch(/^(creation-only|next-game|next-new-injury|next-progression)$/);
      expect(definition.persistence).toMatch(/^(frozen-in-run|editable-in-save)$/);
      expect(definition.visibility).toMatch(/^(visible|advanced)$/);
      expect(Array.isArray(definition.dependencies)).toBe(true);
    }
  });

  test('presets resolve to valid frozen snapshots with digests', () => {
    for (const id of ['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush'] as const) {
      const snapshot = resolveUniverseRules(id);
      expect(snapshot.version).toBe('universe-rules-v1');
      expect(snapshot.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(universeRuleSnapshotSchema.safeParse(snapshot).success).toBe(true);
      expect(snapshot.rules).toEqual(UNIVERSE_PRESETS[id].defaultRules);
      expect(validateUniverseRules(snapshot.rules)).toEqual([]);
      const again = resolveUniverseRules(id);
      expect(again.digest).toBe(snapshot.digest);
    }
    expect(UNIVERSE_PRESETS.franchise.launchCategory).toBe('full-roster-persistent');
    expect(UNIVERSE_PRESETS.classic.launchCategory).toBe('five-player-single-season');
    expect(UNIVERSE_PRESETS.sandbox.defaultRules.health.enabled).toBe(false);
    expect(UNIVERSE_PRESETS.havoc.defaultRules.arcade.mutations).toBe(true);
  });

  test('rule dependencies and incompatible combinations are rejected', () => {
    const classic = resolveUniverseRules('classic');
    expect(() => resolveUniverseRules('classic', { roster: { mode: 'full-roster' } })).toThrow(/locked by preset/);
    expect(() => resolveUniverseRules('classic', { simulation: { cpuPrecompute: false } })).toThrow(/locked by preset/);
    const fullRosterPrecompute: UniverseRules = {
      ...classic.rules,
      roster: { mode: 'full-roster', draftFormat: 'none' },
      simulation: { cpuPrecompute: true },
      health: { ...classic.rules.health, enabled: true },
      economy: { ...classic.rules.economy, enabled: true },
      progression: { ...classic.rules.progression, enabled: true, multiSeason: true, historyDrift: 50 },
    };
    expect(universeRulesSchema.safeParse(fullRosterPrecompute).success).toBe(false);
    const classicHealth: UniverseRules = { ...classic.rules, health: { ...classic.rules.health, enabled: true } };
    expect(universeRulesSchema.safeParse(classicHealth).success).toBe(false);
    const havocNoMutations: UniverseRules = {
      ...UNIVERSE_PRESETS.havoc.defaultRules,
      arcade: { mutations: false, comparisonBaseline: true },
    };
    expect(universeRulesSchema.safeParse(havocNoMutations).success).toBe(false);
    const wrongDraft: UniverseRules = { ...UNIVERSE_PRESETS.classic.defaultRules, arcade: { mutations: true, comparisonBaseline: false } };
    expect(universeRulesSchema.safeParse(wrongDraft).success).toBe(false);
    const franchise = resolveUniverseRules('franchise');
    const edited = applyUniverseRulesEdit(franchise, { health: { injuryFrequency: 80 } } as UniverseRulesPatch);
    expect(edited.rules.health.injuryFrequency).toBe(80);
    expect(edited.digest).not.toBe(franchise.digest);
    expect(() => applyUniverseRulesEdit(franchise, { economy: { enabled: false } })).toThrow(/cannot be edited/);
    expect(universeRuleSnapshotSchema.safeParse(edited).success).toBe(true);
  });

  test('playoffTeamsPerConference is preset-locked at 8 (the only supported bracket size)', () => {
    const definition = UNIVERSE_RULE_DEFINITIONS.find((entry) => entry.id === 'league.playoffTeamsPerConference');
    expect(definition?.editPolicy).toBe('preset-locked');
    expect(definition?.options).toEqual([8]);
    expect(definition?.min).toBe(8);
    expect(definition?.max).toBe(8);
    for (const id of ['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush'] as const) {
      expect(UNIVERSE_PRESETS[id].defaultRules.league.playoffTeamsPerConference).toBe(8);
      expect(resolveUniverseRules(id).rules.league.playoffTeamsPerConference).toBe(8);
    }
    expect(() => resolveUniverseRules('classic', { league: { playoffTeamsPerConference: 4 as never } })).toThrow();
    expect(() => resolveUniverseRules('franchise', { league: { playoffTeamsPerConference: 6 as never } })).toThrow();
    const classic = resolveUniverseRules('classic');
    expect(
      universeRulesSchema.safeParse({ ...classic.rules, league: { ...classic.rules.league, playoffTeamsPerConference: 4 } }).success,
    ).toBe(false);
    expect(
      validateUniverseRules({ ...classic.rules, league: { ...classic.rules.league, playoffTeamsPerConference: 5 } }).map((issue) =>
        issue.path.join('.'),
      ),
    ).toContain('league.playoffTeamsPerConference');
    expect(() => applyUniverseRulesEdit(classic, { league: { playoffTeamsPerConference: 7 as never } })).toThrow();
  });
});

describe('universe schedule', () => {
  test('builds the exact 30-team, 82-round, 1230-game balanced schedule', () => {
    const userTeamId = pickUniverseUserFranchise(businessSeed);
    const schedule = buildUniverseRegularSchedule({ runSeed: businessSeed, userTeamId });
    expect(schedule).toHaveLength(1230);
    const bySlot = new Map<number, number>();
    const teamGames = new Map<string, number>();
    const homeGames = new Map<string, number>();
    const awayGames = new Map<string, number>();
    for (const game of schedule) {
      bySlot.set(game.slot, (bySlot.get(game.slot) ?? 0) + 1);
      for (const teamId of [game.homeTeamId, game.awayTeamId]) teamGames.set(teamId, (teamGames.get(teamId) ?? 0) + 1);
      homeGames.set(game.homeTeamId, (homeGames.get(game.homeTeamId) ?? 0) + 1);
      awayGames.set(game.awayTeamId, (awayGames.get(game.awayTeamId) ?? 0) + 1);
    }
    expect(bySlot.size).toBe(82);
    for (let slot = 1; slot <= 82; slot += 1) expect(bySlot.get(slot)).toBe(15);
    expect(teamGames.size).toBe(30);
    for (const count of teamGames.values()) expect(count).toBe(82);
    for (const count of homeGames.values()) expect(count).toBe(41);
    for (const count of awayGames.values()) expect(count).toBe(41);
    expect(schedule.filter((game) => game.isUserGame)).toHaveLength(82);
    expect(schedule.filter((game) => !game.isUserGame)).toHaveLength(1148);
    expect(new Set(schedule.map((game) => game.gameId)).size).toBe(1230);
    expect(new Set(schedule.map((game) => game.seed)).size).toBe(1230);
    for (const game of schedule) {
      expect(game.gameId).toBe(`ug-${String(game.slot)}-${game.homeTeamId}-${game.awayTeamId}`);
      expect(game.seed).toBe(universeEditionGameSeed(businessSeed, game.gameId));
    }
    expect(universeScheduleDigest(schedule)).toBe(
      universeScheduleDigest(buildUniverseRegularSchedule({ runSeed: businessSeed, userTeamId })),
    );
    // Seeds are stable/id-derived, never cursor-derived: changing the user team
    // flips only isUserGame, not the game seeds.
    const otherUser = pickUniverseUserFranchise(seedSchema.parse(seedFromString('other-user')));
    const otherSchedule = buildUniverseRegularSchedule({ runSeed: businessSeed, userTeamId: otherUser });
    expect(otherSchedule.map((game) => [game.gameId, game.seed])).toEqual(schedule.map((game) => [game.gameId, game.seed]));
    expect(universeEditionScheduleSeed(businessSeed)).not.toBe(businessSeed);
  });
});

describe('universe participants and league lock', () => {
  test('mints collision-safe per-run participant identities with source metadata', () => {
    const candidate = CATALOG.candidates[0];
    if (candidate === undefined) throw new Error('empty fixture catalog');
    const base = {
      runSeed: businessSeed,
      sourcePlayerId: candidate.playerId,
      playerVersionId: candidate.playerVersionId,
      franchiseId: candidate.franchiseId,
      eraId: candidate.eraId,
      seasonKey: candidate.seasonKey,
    };
    const first = mintUniverseParticipantId({ ...base, teamId: 'lakers' as never, occurrence: 'slot:0' });
    const otherTeam = mintUniverseParticipantId({ ...base, teamId: 'celtics' as never, occurrence: 'slot:0' });
    const otherOccurrence = mintUniverseParticipantId({ ...base, teamId: 'lakers' as never, occurrence: 'slot:1' });
    const mutated = mintUniverseParticipantId({
      ...base,
      teamId: 'lakers' as never,
      occurrence: 'slot:0',
      mutationIds: ['hot-streak' as never],
    });
    expect(first).toMatch(/^up-[0-9a-f]{32}$/);
    expect(new Set([first, otherTeam, otherOccurrence, mutated]).size).toBe(4);
    const built = buildMintedUniverseParticipant({ runSeed: businessSeed, candidate, teamId: 'lakers' as never, occurrence: 'slot:0' });
    expect(built.participantId).toBe(first);
    expect(built.sourcePlayerId).toBe(candidate.playerId);
    expect(built.playerVersionId).toBe(candidate.playerVersionId);
    expect(built.franchiseId).toBe(candidate.franchiseId);
    expect(built.eraId).toBe(candidate.eraId);
    expect(built.seasonKey).toBe(candidate.seasonKey);
    expect(built.player.playerId).toBe(built.participantId);
    expect(built.mutationIds).toEqual([]);
    // Same historical player cloned onto another team/occurrence never collides.
    const cloneOtherTeam = buildMintedUniverseParticipant({
      runSeed: businessSeed,
      candidate,
      teamId: 'celtics' as never,
      occurrence: 'slot:0',
    });
    expect(cloneOtherTeam.participantId).not.toBe(built.participantId);
    expect(cloneOtherTeam.player.playerId).toBe(cloneOtherTeam.participantId);
  });

  test('builds 29 distinct CPU franchises plus the user team with 150 unique participants', () => {
    const userTeamId = pickUniverseUserFranchise(businessSeed);
    const cpuTeams = buildUniverseCpuTeams({ runSeed: businessSeed, userTeamId, catalog: CATALOG });
    expect(cpuTeams).toHaveLength(29);
    expect(new Set(cpuTeams.map((team) => team.teamId)).size).toBe(29);
    expect(cpuTeams.some((team) => team.teamId === userTeamId)).toBe(false);
    expect(cpuTeams.some((team) => team.isUserTeam)).toBe(false);
    const finalized: Array<{ playerVersionId: string; slotIndex: 0 | 1 | 2 | 3 | 4 }> = [];
    const used = new Set<string>();
    for (const slot of [0, 1, 2, 3, 4] as const) {
      const candidate = candidateForSlot(slot, used);
      used.add(candidate.playerVersionId);
      finalized.push({ playerVersionId: candidate.playerVersionId, slotIndex: slot });
    }
    const rules = resolveUniverseRules('classic');
    const lock = buildUniverseLeagueLock(
      {
        runId: idSchema.parse('run-lock-1'),
        presetId: 'classic',
        rules,
        runSeed: businessSeed,
        seasonKey: seasonKeySchema.parse(SEASON_KEY),
        dataVersion: DATA_VERSION,
        profile: PROFILE,
        userTeamId,
        catalog: CATALOG,
        userRoster: finalized,
      },
      CTX.engineVersion,
    );
    expect(lock.teams).toHaveLength(30);
    expect(lock.teams.filter((team) => team.isUserTeam)).toHaveLength(1);
    expect(lock.userTeamId).toBe(userTeamId);
    const allParticipantIds = lock.teams.flatMap((team) => team.participants.map((participant) => participant.participantId));
    expect(allParticipantIds).toHaveLength(150);
    expect(new Set(allParticipantIds).size).toBe(150);
    expect(lock.schedule).toHaveLength(1230);
    expect(
      lock.teams.flatMap((team) => team.participants).every((participant) => participant.player.playerId === participant.participantId),
    ).toBe(true);
  });
});

describe('classic and sandbox arcade drafts', () => {
  test('classic create, draft, precompute-during-draft, and lock', () => {
    const rules = resolveUniverseRules('classic');
    const userTeamId = pickUniverseUserFranchise(businessSeed);
    let state = createUniverseEditionArcadeRun(
      {
        runId: idSchema.parse('run-classic-lock-test'),
        presetId: 'classic',
        runSeed: businessSeed,
        seasonKey: seasonKeySchema.parse(SEASON_KEY),
        dataVersion: DATA_VERSION,
        userTeamId,
        profile: PROFILE,
        rules,
      },
      CATALOG,
      CTX,
    );
    expect(state.draft.kind).toBe('classic');
    if (state.draft.kind !== 'classic') throw new Error('expected classic draft');
    expect(state.draft.draft.roll).not.toBeNull();
    const build = buildUniverseClassicCatalog(CATALOG);
    for (let pick = 0; pick < 4; pick += 1) {
      state = runCommand(state, { kind: 'classic-pick', ...classicPickCandidate(state, build) });
    }
    const earlyLock = rejection(applyUniverseEditionArcadeCommand(state, { kind: 'classic-lock' }, CATALOG, CTX));
    expect(earlyLock.code).toBe('lock-incomplete');
    state = runCommand(state, { kind: 'classic-pick', ...classicPickCandidate(state, build) });
    if (state.draft.kind !== 'classic') throw new Error('expected classic draft');
    expect(state.draft.draft.status).toBe('complete');
    const precomputed = precomputeUniverseEditionArcadeCpu(state, CATALOG, CTX);
    expect(precomputed.cpuPrecompute?.games).toHaveLength(1148);
    expect(precomputed.cpuPrecompute?.digest).toMatch(/^[0-9a-f]{64}$/);
    const locked = accept(applyUniverseEditionArcadeCommand(precomputed, { kind: 'classic-lock' }, CATALOG, CTX));
    expect(locked.phase).toBe('regular-season');
    expect(locked.league?.teams).toHaveLength(30);
    expect(locked.cpuPrecompute?.digest).toBe(precomputed.cpuPrecompute?.digest);
    expect(universeEditionArcadeRunStateSchema.safeParse(locked).success).toBe(true);
    // User resolved participants match draft pick metadata and lineup positions.
    const userTeam = locked.league?.teams.find((team) => team.isUserTeam);
    if (userTeam === undefined) throw new Error('missing user team');
    expect(userTeam.participants).toHaveLength(5);
    const picks = locked.draft.kind === 'classic' ? locked.draft.draft.picks : [];
    for (const pick of picks) {
      const candidate = build.candidateByPickKey.get(classicPickKey(pick.franchiseId, pick.eraId, pick.playerId));
      expect(candidate).toBeDefined();
      const assignment = userTeam.lineup.assignments.find((entry) => entry.slotIndex === pick.slotIndex);
      const participant = userTeam.participants.find((entry) => entry.participantId === assignment?.playerId);
      expect(participant?.sourcePlayerId).toBe(pick.playerId);
      expect(participant?.playerVersionId).toBe(candidate?.playerVersionId);
    }
    expect(locked.league?.schedule).toHaveLength(1230);
    expect(universeLeagueLockSchema.safeParse(locked.league).success).toBe(true);
  });

  test('sandbox free-build supports add, remove, set-slot, reorder, and lock', () => {
    const locked = sandboxLockedState();
    expect(locked.phase).toBe('regular-season');
    expect(locked.league?.teams).toHaveLength(30);
    expect(locked.cpuPrecompute?.games).toHaveLength(1148);
    if (locked.draft.kind !== 'sandbox') throw new Error('expected sandbox draft');
    expect(locked.draft.draft.placements).toHaveLength(5);
    const slots = locked.draft.draft.placements.map((placement) => placement.slotIndex).sort();
    expect(slots).toEqual([0, 1, 2, 3, 4]);
    const userTeam = locked.league?.teams.find((team) => team.isUserTeam);
    expect(userTeam?.participants).toHaveLength(5);
    expect(userTeam?.lineup.structure).toEqual(LINEUP_STRUCTURE);
    // Rejected states preserve the prior state unchanged.
    const fresh = createUniverseEditionArcadeRun(
      {
        runId: idSchema.parse('run-sandbox-reject'),
        presetId: 'sandbox',
        runSeed: businessSeed,
        seasonKey: seasonKeySchema.parse(SEASON_KEY),
        dataVersion: DATA_VERSION,
        profile: PROFILE,
        rules: resolveUniverseRules('sandbox'),
      },
      CATALOG,
      CTX,
    );
    expect(fresh.draft.kind).toBe('sandbox');
    const bad = applyUniverseEditionArcadeCommand(
      fresh,
      { kind: 'sandbox-add', playerVersionId: CATALOG.candidates[0]?.playerVersionId ?? '', slotIndex: 4 },
      CATALOG,
      CTX,
    );
    if (CATALOG.candidates[0] !== undefined && !CATALOG.candidates[0].positions.playable.includes('C')) {
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.state).toEqual(fresh);
    }
  });
});

describe('universe five-player games, precompute, and projections', () => {
  test('full CPU precompute (1148) + user games (82) equals sequential 1230 outcomes', () => {
    const locked = sandboxLockedState();
    const lock = locked.league;
    if (lock === null) throw new Error('missing sandbox lock');
    const schedule = buildUniverseRegularSchedule({ runSeed: businessSeed, userTeamId: lock.userTeamId });
    const cpuTeams = buildUniverseCpuTeams({ runSeed: businessSeed, userTeamId: lock.userTeamId, catalog: CATALOG });
    const precomputedBeforeRoster = precomputeUniverseCpuGames(
      { rules: lock.rules, profile: lock.profile, dataVersion: lock.dataVersion, schedule, cpuTeams },
      CTX,
    );
    expect(precomputedBeforeRoster.games).toHaveLength(1148);
    expect(precomputedBeforeRoster.digest).toBe(locked.cpuPrecompute?.digest ?? '');
    const precomputedDigestWithoutRoster = precomputedBeforeRoster.digest;
    const sequential = sequentialResults();
    expect(sequential).toHaveLength(1230);
    const runner = createUniverseGameRunner(lock, CTX);
    const userGames = lock.schedule.filter((plan) => plan.isUserGame).map((plan) => runner.simulate(universeRegularPlanDescriptor(plan)));
    expect(userGames).toHaveLength(82);
    const sequentialCpu = sequential.filter((result) => !result.isUserGame);
    const sequentialUser = sequential.filter((result) => result.isUserGame);
    expect(sequentialCpu).toHaveLength(1148);
    expect(sequentialUser).toHaveLength(82);
    const combined = [...precomputedBeforeRoster.games, ...userGames];
    const combinedByGameId = new Map(combined.map((result) => [result.gameId, result]));
    expect(combinedByGameId.size).toBe(1230);
    for (const result of sequential) {
      const match = combinedByGameId.get(result.gameId);
      expect(match).toBeDefined();
      expect(match?.resultDigest).toBe(result.resultDigest);
      expect(match?.home).toEqual(result.home);
      expect(match?.away).toEqual(result.away);
      expect(match?.winnerTeamId).toBe(result.winnerTeamId);
    }
    expect(canonicalJson(combined.map((result) => result.resultDigest).sort())).toBe(
      canonicalJson(sequential.map((result) => result.resultDigest).sort()),
    );
    expect(precomputedDigestWithoutRoster).not.toBe(universeScheduleDigest(schedule));
  });

  test('hidden precomputed future outcomes never leak through round projections', () => {
    const locked = sandboxLockedState();
    const lock = locked.league;
    const precompute = locked.cpuPrecompute;
    if (lock === null || precompute === null) throw new Error('missing sandbox lock or precompute');
    const runner = createUniverseGameRunner(lock, CTX);
    const firstTenUser = lock.schedule
      .filter((plan) => plan.isUserGame && plan.round <= 10)
      .map((plan) => runner.simulate(universeRegularPlanDescriptor(plan)));
    const allResults = [...precompute.games, ...firstTenUser];
    const p0 = projectUniverseLeague({ lock, results: allResults, revealedThroughRound: 0 });
    expect(p0.revealedThroughRound).toBe(0);
    for (const row of [...p0.standings.east, ...p0.standings.west]) {
      expect(row.gamesPlayed).toBe(0);
      expect(row.wins).toBe(0);
      expect(row.losses).toBe(0);
    }
    expect(p0.teamStats.every((row) => row.gamesPlayed === 0 && row.pointsFor === 0)).toBe(true);
    expect(p0.playerStats.every((row) => row.gamesPlayed === 0)).toBe(true);
    expect(p0.leaders.every((board) => board.entries.length === 0)).toBe(true);
    expect(p0.awards).toEqual([]);
    const p10 = projectUniverseLeague({ lock, results: allResults, revealedThroughRound: 10 });
    const totalWins = [...p10.standings.east, ...p10.standings.west].reduce((sum, row) => sum + row.wins, 0);
    expect(totalWins).toBe(150);
    expect([...p10.standings.east, ...p10.standings.west].every((row) => row.gamesPlayed === 10)).toBe(true);
    const visibleOnly = projectUniverseLeague({
      lock,
      results: allResults.filter((result) => result.phase !== 'regular' || result.round <= 10),
      revealedThroughRound: 10,
    });
    expect(visibleOnly.projectionDigest).toBe(p10.projectionDigest);
    expect(visibleOnly.standings).toEqual(p10.standings);
    expect(visibleOnly.awards).toEqual([]);
    expect(universeLeagueProjectionSchema.safeParse(p10).success).toBe(true);
  });

  test('determinism across advance chunk sizes and identical precompute digests', () => {
    const base = sandboxLockedState();
    let chunked = base;
    for (const rounds of [1, 9, 20, 52]) chunked = runCommand(chunked, { kind: 'advance-rounds', rounds });
    const single = runCommand(base, { kind: 'advance-rounds', rounds: 82 });
    expect(chunked.revealedThroughRound).toBe(82);
    expect(single.revealedThroughRound).toBe(82);
    expect(chunked.userResults.map((result) => result.resultDigest)).toEqual(single.userResults.map((result) => result.resultDigest));
    const projectionChunked = projectUniverseLeague({
      lock: chunked.league as UniverseLeagueLock,
      results: [...(chunked.cpuPrecompute?.games ?? []), ...chunked.userResults],
      revealedThroughRound: 82,
    });
    const projectionSingle = projectUniverseLeague({
      lock: single.league as UniverseLeagueLock,
      results: [...(single.cpuPrecompute?.games ?? []), ...single.userResults],
      revealedThroughRound: 82,
    });
    expect(projectionChunked.projectionDigest).toBe(projectionSingle.projectionDigest);
    expect(summarizeUniverseEditionArcade(chunked).projection?.projectionDigest).toBe(
      summarizeUniverseEditionArcade(single).projection?.projectionDigest,
    );
    // Playoff reveal chunks converge on the same bracket and game results.
    let playoffChunked = chunked;
    for (const rounds of [1, 1, 2]) playoffChunked = runCommand(playoffChunked, { kind: 'advance-playoffs', rounds });
    const playoffSingle = runCommand(single, { kind: 'advance-playoffs', rounds: 4 });
    expect(playoffChunked.phase).toBe('complete');
    expect(playoffSingle.phase).toBe('complete');
    expect(playoffChunked.playoffResults.map((result) => result.resultDigest)).toEqual(
      playoffSingle.playoffResults.map((result) => result.resultDigest),
    );
    expect(summarizeUniverseEditionArcade(playoffChunked).projection?.projectionDigest).toBe(
      summarizeUniverseEditionArcade(playoffSingle).projection?.projectionDigest,
    );
  });

  test('standings, tiebreak, playoffs, championship, and awards project deterministically', () => {
    const base = sandboxLockedState();
    const lock = base.league;
    if (lock === null) throw new Error('missing sandbox lock');
    let state = runCommand(base, { kind: 'advance-rounds', rounds: 82 });
    const regular = [...(state.cpuPrecompute?.games ?? []), ...state.userResults];
    const standings = computeUniverseStandingsFromResults(lock, regular);
    const reversed = computeUniverseStandingsFromResults(lock, [...regular].reverse());
    expect(reversed).toEqual(standings);
    expect(standings.east).toHaveLength(15);
    expect(standings.west).toHaveLength(15);
    for (const conference of ['east', 'west'] as const) {
      const rows = standings[conference];
      rows.forEach((row, index) => {
        expect(row.seed).toBe(index + 1);
        expect(row.gamesPlayed).toBe(82);
        expect(row.wins + row.losses).toBe(82);
        expect(row.qualified).toBe(index < 8);
        expect(row.conference).toBe(conference);
        if (index > 0) expect(rows[index - 1]!.wins).toBeGreaterThanOrEqual(row.wins);
      });
    }
    expect([...standings.east, ...standings.west].reduce((sum, row) => sum + row.wins, 0)).toBe(1230);
    const empty = computeUniverseStandingsFromResults(lock, []);
    expect(empty.east.map((row) => row.teamId)).toEqual([...empty.east.map((row) => row.teamId)].sort());
    const regularProjection = projectUniverseLeague({ lock, results: regular, revealedThroughRound: 82 });
    expect(regularProjection.awards.map((award) => award.awardId)).toEqual(['mvp', 'defensive-player', 'scoring-champion']);
    expect(regularProjection.playoffs.complete).toBe(false);
    state = runCommand(state, { kind: 'advance-playoffs', rounds: 4 });
    expect(state.phase).toBe('complete');
    const projection = summarizeUniverseEditionArcade(state).projection;
    if (projection === null) throw new Error('missing final projection');
    expect(projection.playoffs.complete).toBe(true);
    expect(projection.playoffs.series).toHaveLength(15);
    expect(projection.playoffs.championTeamId).not.toBeNull();
    expect(projection.playoffs.runnerUpTeamId).not.toBeNull();
    expect(projection.playoffs.finalsMvpParticipantId).not.toBeNull();
    expect(projection.awards.map((award) => award.awardId)).toEqual(['mvp', 'defensive-player', 'scoring-champion', 'finals-mvp']);
    expect(projection.history.championTeamId).toBe(projection.playoffs.championTeamId);
    expect(projection.history.awards).toHaveLength(4);
    expect(['in-progress', 'missed', 'first-round', 'semifinals', 'conference-finals', 'finals', 'champion']).toContain(
      projection.history.userPlayoffFinish,
    );
    expect(projection.history.userPlayoffFinish).not.toBe('in-progress');
    expect(projection.playerStats).toHaveLength(150);
    expect(projection.leaders).toHaveLength(6);
    expect(projection.playoffs.series.every((series) => series.games.length <= 7)).toBe(true);
    const finals = projection.playoffs.series.find((series) => series.round === 4);
    expect(finals?.complete).toBe(true);
    expect(finals?.winnerTeamId).toBe(projection.playoffs.championTeamId);
    const completedSummary = summarizeUniverseEditionArcade(state);
    const repeated = rejection(applyUniverseEditionArcadeCommand(state, { kind: 'advance-playoffs', rounds: 1 }, CATALOG, CTX));
    expect(repeated.code).toBe('phase-mismatch');
    expect(repeated.state).toEqual(state);
    expect(repeated.state.revision).toBe(state.revision);
    const repeatedSummary = summarizeUniverseEditionArcade(repeated.state);
    expect(repeatedSummary.stateDigest).toBe(completedSummary.stateDigest);
    expect(repeatedSummary.projection?.projectionDigest).toBe(completedSummary.projection?.projectionDigest);
    expect(repeatedSummary.projection?.history).toEqual(completedSummary.projection?.history);
    expect(repeatedSummary.projection?.awards).toEqual(completedSummary.projection?.awards);
  });
});

let cachedSandboxComplete: UniverseEditionArcadeRunState | undefined;

function sandboxCompleteState(): UniverseEditionArcadeRunState {
  if (cachedSandboxComplete !== undefined) return cachedSandboxComplete;
  let state = runCommand(sandboxLockedState(), { kind: 'advance-rounds', rounds: 82 });
  state = runCommand(state, { kind: 'advance-playoffs', rounds: 4 });
  cachedSandboxComplete = state;
  return state;
}

function cloneResults<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function finalsTotalsOf(results: readonly UniverseGameResult[], championTeamId: string, participantId: string) {
  let games = 0;
  let points = 0;
  let rebounds = 0;
  let assists = 0;
  for (const result of results) {
    if (result.phase !== 'playoff' || result.round < 4) continue;
    const box = result.homeTeamId === championTeamId ? result.home : result.away;
    const line = box.players.find((player) => player.participantId === participantId);
    if (line === undefined) continue;
    games += 1;
    points += line.points;
    rebounds += line.rebounds.total;
    assists += line.assists;
  }
  return { games, points, rebounds, assists };
}

describe('finals mvp, honest finish, bracket reveal, and playback', () => {
  test('finals mvp uses only finals-series production, not earlier rounds or the regular season', () => {
    const complete = sandboxCompleteState();
    const lock = complete.league;
    if (lock === null || complete.cpuPrecompute === null) throw new Error('missing sandbox lock');
    const regular = [...complete.cpuPrecompute.games, ...complete.userResults];
    const playoffs = complete.playoffResults;
    const projection = projectUniverseLeague({
      lock,
      results: [...regular, ...playoffs],
      revealedThroughRound: 82,
      revealedThroughPlayoffRound: 4,
    });
    const championTeamId = projection.playoffs.championTeamId;
    if (championTeamId === null) throw new Error('missing champion');
    const award = projection.awards.find((entry) => entry.awardId === 'finals-mvp');
    if (award === undefined || award.participantId === null) throw new Error('missing finals mvp award');
    expect(award.teamId).toBe(championTeamId);
    expect(projection.history.finalsMvpParticipantId).toBe(award.participantId);
    expect(projection.history.finalsMvpDisplayName).toBe(award.displayName);

    const totals = finalsTotalsOf(playoffs, championTeamId, award.participantId);
    expect(totals.games).toBeGreaterThan(0);
    const expectedLine = `${(totals.points / totals.games).toFixed(1)} PPG, ${(totals.rebounds / totals.games).toFixed(1)} RPG, ${(totals.assists / totals.games).toFixed(1)} APG`;
    expect(award.statLine).toBe(expectedLine);

    // Boosting a different champion player in round 1 only must not change the pick:
    // earlier-round production is not Finals production.
    const otherChampionPlayer = playoffs
      .filter((result) => result.round === 1)
      .flatMap((result) => (result.homeTeamId === championTeamId ? result.home : result.away).players)
      .find((player) => player.participantId !== award.participantId);
    if (otherChampionPlayer === undefined) throw new Error('missing other champion player');
    const boostedPlayoffs = cloneResults(playoffs);
    for (const result of boostedPlayoffs) {
      if (result.round !== 1) continue;
      const box = result.homeTeamId === championTeamId ? result.home : result.away;
      for (const line of box.players) {
        if (line.participantId === otherChampionPlayer.participantId) line.points += 200;
      }
    }
    const afterBoost = projectUniverseLeague({
      lock,
      results: [...regular, ...boostedPlayoffs],
      revealedThroughRound: 82,
      revealedThroughPlayoffRound: 4,
    });
    const boostedAward = afterBoost.awards.find((entry) => entry.awardId === 'finals-mvp');
    expect(boostedAward?.participantId).toBe(award.participantId);
    expect(boostedAward?.statLine).toBe(expectedLine);

    // Inflating the MVP's regular-season scoring must not change the Finals line either.
    const inflatedRegular = cloneResults(regular);
    for (const result of inflatedRegular) {
      for (const box of [result.home, result.away]) {
        for (const line of box.players) {
          if (line.participantId === award.participantId) line.points += 999;
        }
      }
    }
    const afterInflation = projectUniverseLeague({
      lock,
      results: [...inflatedRegular, ...playoffs],
      revealedThroughRound: 82,
      revealedThroughPlayoffRound: 4,
    });
    expect(afterInflation.awards.find((entry) => entry.awardId === 'finals-mvp')?.statLine).toBe(expectedLine);
    const regularStats = projection.playerStats.find((player) => player.participantId === award.participantId);
    expect(regularStats).toBeDefined();
    if (regularStats !== undefined) {
      const games = Math.max(1, regularStats.gamesPlayed);
      const regularLine = `${(regularStats.points / games).toFixed(1)} PPG, ${(regularStats.rebounds.total / games).toFixed(1)} RPG, ${(regularStats.assists / games).toFixed(1)} APG`;
      expect(award.statLine).not.toBe(regularLine);
    }
  });

  test('no finals mvp exists before the finals are complete and revealed', () => {
    const complete = sandboxCompleteState();
    const lock = complete.league;
    if (lock === null || complete.cpuPrecompute === null) throw new Error('missing sandbox lock');
    const all = [...complete.cpuPrecompute.games, ...complete.userResults, ...complete.playoffResults];
    for (const reveal of [0, 1, 2, 3]) {
      const projection = projectUniverseLeague({ lock, results: all, revealedThroughRound: 82, revealedThroughPlayoffRound: reveal });
      expect(projection.playoffs.complete).toBe(false);
      expect(projection.playoffs.championTeamId).toBeNull();
      expect(projection.playoffs.finalsMvpParticipantId).toBeNull();
      expect(projection.history.finalsMvpParticipantId).toBeNull();
      expect(projection.awards.map((award) => award.awardId)).not.toContain('finals-mvp');
    }
  });

  test('playoff finish stays in-progress while alive and only settles on elimination or qualification failure', () => {
    const complete = sandboxCompleteState();
    const lock = complete.league;
    if (lock === null || complete.cpuPrecompute === null) throw new Error('missing sandbox lock');
    const regular = [...complete.cpuPrecompute.games, ...complete.userResults];
    const all = [...regular, ...complete.playoffResults];
    const finishAt = (userTeamId: string, through: number, playoffReveal: number) =>
      projectUniverseLeague({
        lock: { ...lock, userTeamId: userTeamId as never },
        results: all,
        revealedThroughRound: through,
        revealedThroughPlayoffRound: playoffReveal,
      });

    // Live regular season: never 'missed'.
    expect(finishAt(lock.userTeamId, 0, 0).history.userPlayoffFinish).toBe('in-progress');
    expect(finishAt(lock.userTeamId, 10, 0).history.userPlayoffFinish).toBe('in-progress');
    expect(finishAt(lock.userTeamId, 81, 0).history.userPlayoffFinish).toBe('in-progress');

    const final = finishAt(lock.userTeamId, 82, 4);
    const standings = final.standings;
    const userRow = [...standings.east, ...standings.west].find((row) => row.teamId === lock.userTeamId);
    if (userRow === undefined) throw new Error('missing user standing');
    // Regular season complete, playoffs unrevealed: qualified teams are still alive.
    expect(finishAt(lock.userTeamId, 82, 0).history.userPlayoffFinish).toBe(userRow.qualified ? 'in-progress' : 'missed');

    const championTeamId = final.playoffs.championTeamId;
    const runnerUpTeamId = final.playoffs.runnerUpTeamId;
    if (championTeamId === null || runnerUpTeamId === null) throw new Error('missing finalist');
    expect(finishAt(championTeamId, 82, 3).history.userPlayoffFinish).toBe('in-progress');
    expect(finishAt(championTeamId, 82, 4).history.userPlayoffFinish).toBe('champion');
    expect(finishAt(runnerUpTeamId, 82, 3).history.userPlayoffFinish).toBe('in-progress');
    expect(finishAt(runnerUpTeamId, 82, 4).history.userPlayoffFinish).toBe('finals');

    const round1 = final.playoffs.series.find((series) => series.round === 1);
    if (round1 === undefined) throw new Error('missing round 1 series');
    const round1Loser = round1.winnerTeamId === round1.highTeamId ? round1.lowTeamId : round1.highTeamId;
    expect(finishAt(round1Loser, 82, 0).history.userPlayoffFinish).toBe('in-progress');
    expect(finishAt(round1Loser, 82, 1).history.userPlayoffFinish).toBe('first-round');

    const nonQualified = [...standings.east, ...standings.west].find((row) => !row.qualified);
    if (nonQualified === undefined) throw new Error('missing non-qualified team');
    expect(finishAt(nonQualified.teamId, 82, 0).history.userPlayoffFinish).toBe('missed');
    expect(finishAt(nonQualified.teamId, 82, 4).history.userPlayoffFinish).toBe('missed');
    expect(finishAt(nonQualified.teamId, 10, 0).history.userPlayoffFinish).toBe('in-progress');
  });

  test('bracket projection reveals only the revealed playoff rounds and no future scores', () => {
    const complete = sandboxCompleteState();
    const lock = complete.league;
    if (lock === null || complete.cpuPrecompute === null) throw new Error('missing sandbox lock');
    const regular = [...complete.cpuPrecompute.games, ...complete.userResults];
    const all = [...regular, ...complete.playoffResults];
    const at = (reveal: number) =>
      projectUniverseLeague({ lock, results: all, revealedThroughRound: 82, revealedThroughPlayoffRound: reveal });

    expect(at(0).playoffs.series).toHaveLength(0);
    const r1 = at(1);
    expect(r1.playoffs.series).toHaveLength(8);
    expect(r1.playoffs.series.every((series) => series.round === 1)).toBe(true);
    expect(r1.playoffs.series.every((series) => series.games.length > 0)).toBe(true);
    const r2 = at(2);
    expect(r2.playoffs.series.every((series) => series.round <= 2)).toBe(true);
    expect(new Set(r2.playoffs.series.map((series) => series.round))).toEqual(new Set([1, 2]));

    // Unrevealed playoff results in the input must not change a round-1 projection at all.
    const truncated = projectUniverseLeague({
      lock,
      results: [...regular, ...complete.playoffResults.filter((result) => result.round <= 1)],
      revealedThroughRound: 82,
      revealedThroughPlayoffRound: 1,
    });
    expect(truncated.projectionDigest).toBe(r1.projectionDigest);
    expect(truncated.playoffs).toEqual(r1.playoffs);
  });

  test('five-player user games embed matching recorded playback; cpu games carry none', () => {
    const sandbox = sandboxLockedState();
    const lock = sandbox.league;
    if (lock === null || sandbox.cpuPrecompute === null) throw new Error('missing sandbox lock');
    expect(sandbox.cpuPrecompute.games.every((result) => result.playback === undefined)).toBe(true);

    const advanced = runCommand(sandbox, { kind: 'advance-rounds', rounds: 2 });
    expect(advanced.userResults).toHaveLength(2);
    for (const result of advanced.userResults) {
      expect(universeGameResultSchema.safeParse(result).success).toBe(true);
      const playback = result.playback;
      if (playback === undefined) throw new Error('missing user-game playback');
      expect(playback.seed).toBe(result.seed);
      expect(playback.dataVersion).toBe(result.dataVersion);
      expect(playback.periodScores.home.reduce((sum, value) => sum + value, 0)).toBe(result.homeScore);
      expect(playback.periodScores.away.reduce((sum, value) => sum + value, 0)).toBe(result.awayScore);
      expect(playback.home.teamId).toBe(result.homeTeamId);
      expect(playback.away.teamId).toBe(result.awayTeamId);
    }

    const classicAdvanced = runCommand(classicLockedState(), { kind: 'advance-rounds', rounds: 1 });
    expect(classicAdvanced.userResults[0]?.playback?.seed).toBe(classicAdvanced.userResults[0]?.seed);

    // Playoff playback via the full simulation entry point, with the champion
    // treated as the user team so user playoff games certainly exist.
    const complete = sandboxCompleteState();
    const championTeamId = summarizeUniverseEditionArcade(complete).projection?.playoffs.championTeamId;
    if (championTeamId === null || championTeamId === undefined) throw new Error('missing champion');
    const regular = [...(complete.cpuPrecompute?.games ?? []), ...complete.userResults];
    const { results: playoffResults } = simulateUniversePlayoffs({ ...lock, userTeamId: championTeamId as never }, regular, CTX, {
      includeUserPlayback: true,
    });
    const userPlayoffGames = playoffResults.filter((result) => result.isUserGame);
    expect(userPlayoffGames.length).toBeGreaterThan(0);
    for (const result of userPlayoffGames) {
      expect(result.playback).toBeDefined();
      expect(result.playback?.seed).toBe(result.seed);
      expect(result.playback?.dataVersion).toBe(result.dataVersion);
      expect(result.playback?.periodScores.home.reduce((sum, value) => sum + value, 0)).toBe(result.homeScore);
    }
    expect(playoffResults.filter((result) => !result.isUserGame).every((result) => result.playback === undefined)).toBe(true);
    // Without the option, no playoff game embeds playback.
    const plain = simulateUniversePlayoffs({ ...lock, userTeamId: championTeamId as never }, regular, CTX);
    expect(plain.results.every((result) => result.playback === undefined)).toBe(true);
  });
});

describe('universe state boundaries', () => {
  test('disabled five-player systems are omitted and rules flags gate behavior', () => {
    const classic = classicLockedState();
    const keys = Object.keys(classic);
    for (const forbidden of [
      'health',
      'injuries',
      'contracts',
      'salaries',
      'economy',
      'progression',
      'development',
      'offseason',
      'draftAssets',
      'hardCapLocks',
    ]) {
      expect(keys).not.toContain(forbidden);
    }
    expect(classic.rules.rules.health.enabled).toBe(false);
    expect(classic.rules.rules.economy.enabled).toBe(false);
    expect(classic.rules.rules.progression.enabled).toBe(false);
    expect(classic.rules.rules.progression.multiSeason).toBe(false);
    expect(classic.rules.rules.roster.mode).toBe('five-player');
    expect(JSON.stringify(classic)).not.toContain('"contracts"');
    expect(JSON.stringify(classic)).not.toContain('"injuryEvents"');
    const summary = summarizeUniverseEditionArcade(classic);
    expect(Object.keys(summary)).not.toContain('health');
    expect(Object.keys(summary)).not.toContain('contracts');
    const userTeam = classic.league?.teams.find((team) => team.isUserTeam);
    const participant = userTeam?.participants[0];
    expect(participant?.mutationIds).toEqual([]);
    expect(Object.keys(participant?.player ?? {})).not.toContain('contract');
    const classicRules = resolveUniverseRules('classic');
    expect(universeRulesSchema.safeParse({ ...classicRules.rules, health: { ...classicRules.rules.health, enabled: true } }).success).toBe(
      false,
    );
    expect(
      universeRulesSchema.safeParse({ ...classicRules.rules, progression: { ...classicRules.rules.progression, enabled: true } }).success,
    ).toBe(false);
    expect(DEFAULT_ERA_SIM_PROFILE.schemaVersion).toBe(1);
    expect(universeGameResultSchema.safeParse(classic.cpuPrecompute?.games[0]).success).toBe(true);
    expect(seasonDraftCatalogSchema.safeParse(CATALOG).success).toBe(true);
  });
});
