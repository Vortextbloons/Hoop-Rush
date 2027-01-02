import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  UNIVERSE_EDITION_FRANCHISES,
  UNIVERSE_GAME_RESULT_VERSION,
  UNIVERSE_LEAGUE_LOCK_VERSION,
  UNIVERSE_PRESETS,
  canonicalJson,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeEditionArcadeRunStateSchema,
  universeLeagueGameId,
  universeRegularScheduleSchema,
  universeRuleSnapshotSchema,
  universeSetupSchema,
  type FranchiseId,
  type UniverseEditionArcadeRunState,
  type UniverseGameResult,
  type UniverseRuleSnapshot,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import {
  applyUniverseEditionArcadeCommand,
  applyUniverseRulesEdit,
  createEngineContext,
  createUniverseEditionArcadeRun,
  createUniverseRuleSnapshot,
  createUniverseState,
  precomputeUniverseEditionArcadeCpu,
  resolveUniverseRules,
  universeDigest,
  universeGameResultDigest,
  universeRulesDigest,
  type UniverseHistoricalCatalog,
  type UniverseHistoricalPlayer,
} from '@hoop-rush/engine';
import {
  buildEraSimulationProfile,
  buildSeasonDraftCandidate,
  buildSeasonDraftCatalog,
  buildSimulationPlayer,
  DEFAULT_ERA_SIM_PROFILE,
} from '@hoop-rush/test-fixtures';
import {
  universeEditionArcadeStrippedStateSchema,
  universeEditionDigest,
  UNIVERSE_EDITION_DATABASE_NAME,
} from '../schemas/universe-edition-record.ts';
import { SaveConflictError, SaveLoadError, SaveStaleError } from './save-envelope.ts';

// Deliberately not imported from './dexie.ts': statically loading Dexie before
// fake-indexeddb is installed breaks Dexie's IndexedDB dependency capture.
const HOOP_RUSH_DATABASE_NAME = 'hoop-rush-saves-v3';

const NOW = '2026-01-01T00:00:00.000Z';
const LATER = '2026-01-02T00:00:00.000Z';
const RUN_SEED = seedSchema.parse(seedFromString('ue-persistence-test'));
let dbCounter = 0;

async function setupRepository() {
  const fake = await import('fake-indexeddb');
  (globalThis as { indexedDB?: unknown }).indexedDB = fake.indexedDB;
  (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fake.IDBKeyRange;
  const module = await import('./universe-edition.ts');
  dbCounter += 1;
  const db = new module.UniverseEditionDatabase(`hoop-rush-universe-test-${String(dbCounter)}`);
  return { db, repository: new module.DexieUniverseEditionRepository(db), module };
}

/** Counts `leagueGames.bulkPut` payload sizes and per-game `get` calls on a live DB. */
function instrumentLeagueGames(db: Awaited<ReturnType<typeof setupRepository>>['db']): {
  bulkPutSizes: number[];
  leagueGameGets: () => number;
  reset: () => void;
} {
  const bulkPutSizes: number[] = [];
  let gets = 0;
  const table = db.leagueGames as unknown as {
    bulkPut: (...args: never[]) => Promise<unknown>;
    get: (...args: never[]) => Promise<unknown>;
  };
  const originalBulkPut = table.bulkPut.bind(table);
  const originalGet = table.get.bind(table);
  table.bulkPut = async (...args: never[]) => {
    bulkPutSizes.push((args[0] as unknown as unknown[]).length);
    return originalBulkPut(...args);
  };
  table.get = async (...args: never[]) => {
    gets += 1;
    return originalGet(...args);
  };
  return {
    bulkPutSizes,
    leagueGameGets: () => gets,
    reset: () => {
      bulkPutSizes.length = 0;
      gets = 0;
    },
  };
}

function snapshotOf(presetId: 'franchise' | 'rebuild-rush' | 'classic' | 'sandbox'): UniverseRuleSnapshot {
  const rules = UNIVERSE_PRESETS[presetId].defaultRules;
  return universeRuleSnapshotSchema.parse({ version: 'universe-rules-v1', rules, digest: universeRulesDigest(rules) });
}

// --- Full-roster fixtures (mirrors rebuild-rush-record.test.ts) ---

function makePlayer(name: string, teamId: string, index: number): UniverseHistoricalPlayer {
  const base = buildSeasonDraftCandidate({ franchiseId: teamId, eraId: '2020s', index });
  const playerId = playerIdSchema.parse(`p-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, teamId, '2020s', '2026-27'),
    franchiseId: franchiseIdSchema.parse(teamId),
    seasonKey: seasonKeySchema.parse('2026-27'),
    displayName: name,
    summaryRatings: { overallRating: 68, offenseRating: 68, defenseRating: 68 },
    age: 25,
    draftYear: 2020,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function catalogFixture(): UniverseHistoricalCatalog {
  const teams: readonly [string, string, 'east' | 'west'][] = [
    ['pistons', 'DET', 'east'],
    ['hornets', 'CHA', 'east'],
    ['celtics', 'BOS', 'east'],
    ['suns', 'PHX', 'west'],
    ['lakers', 'LAL', 'west'],
    ['kings', 'SAC', 'west'],
    ['rockets', 'HOU', 'west'],
    ['heat', 'MIA', 'east'],
  ];
  return {
    schemaVersion: 1,
    catalogVersion: 'ue-persist-fixture',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse('2026-27'),
        seasonYear: 2026,
        teams: teams.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${abbreviation} Club`,
          abbreviation,
          conference,
          roster: Array.from({ length: 12 }, (_, index) => makePlayer(`${abbreviation} Player ${String(index + 1)}`, teamId, index)),
        })),
      },
    ],
  };
}

function rebuildState(runId: string): UniverseState {
  return createUniverseState({
    setup: universeSetupSchema.parse({ kind: 'hot-seat', scenarioId: 'start-with-nothing' }),
    catalog: catalogFixture(),
    runId,
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

function franchiseState(runId: string): UniverseState {
  return createUniverseState({
    setup: universeSetupSchema.parse({ kind: 'franchise', seasonKey: '2026-27', userTeamId: 'pistons' }),
    catalog: catalogFixture(),
    runId,
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

// --- Arcade fixtures ---

const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const USER_TEAM = 'lakers' as FranchiseId;

interface ParticipantFixture {
  readonly participantId: string;
  readonly displayName: string;
}

function participantIdOf(index: number): string {
  return `up-${(index + 1).toString(16).padStart(32, '0')}`;
}

function buildTeams(): { teams: unknown[]; participantsByTeam: Map<string, ParticipantFixture[]> } {
  const participantsByTeam = new Map<string, ParticipantFixture[]>();
  const teams = UNIVERSE_EDITION_FRANCHISES.map((franchise, teamIndex) => {
    const participants = POSITIONS.map((position, slotIndex) => {
      const n = teamIndex * 5 + slotIndex;
      const participantId = participantIdOf(n);
      const sourcePlayerId = `src-${String(teamIndex)}-${String(slotIndex)}`;
      const player = buildSimulationPlayer({
        playerId: participantId as never,
        playerVersionId: playerVersionId(sourcePlayerId as never, franchise.franchiseId, '2020s', '2026-27'),
        displayName: `${franchise.abbreviation} Player ${String(slotIndex + 1)}`,
        positions: [position],
      });
      return {
        participantId,
        teamId: franchise.franchiseId,
        sourcePlayerId,
        playerVersionId: player.playerVersionId,
        franchiseId: franchise.franchiseId,
        eraId: '2020s',
        seasonKey: '2026-27',
        displayName: player.displayName,
        player,
      };
    });
    participantsByTeam.set(
      franchise.franchiseId,
      participants.map((p) => ({ participantId: p.participantId, displayName: p.displayName })),
    );
    return {
      teamId: franchise.franchiseId,
      displayName: franchise.displayName,
      abbreviation: franchise.abbreviation,
      conference: franchise.conference,
      isUserTeam: franchise.franchiseId === USER_TEAM,
      participants,
      lineup: {
        structure: POSITIONS,
        assignments: participants.map((p, slotIndex) => ({ slotIndex, playerId: p.participantId, positions: [POSITIONS[slotIndex]] })),
      },
    };
  });
  return { teams, participantsByTeam };
}

function playerBox(line: ParticipantFixture, slotIndex: number, home: boolean) {
  return {
    participantId: line.participantId,
    displayName: line.displayName,
    slotIndex,
    minutes: 40,
    points: home ? 5 : 4,
    fieldGoals: { made: 2, attempted: 4 },
    threes: { made: 0, attempted: 1 },
    freeThrows: home ? { made: 1, attempted: 2 } : { made: 0, attempted: 1 },
    rebounds: { total: 3, offensive: 1, defensive: 2 },
    assists: 1,
    steals: 0,
    blocks: 0,
    turnovers: 1,
    fouls: 2,
  };
}

function teamBox(teamId: string, displayName: string, players: ParticipantFixture[], home: boolean) {
  return {
    teamId,
    displayName,
    points: home ? 25 : 20,
    fieldGoals: { made: 10, attempted: 20 },
    threes: { made: 0, attempted: 5 },
    freeThrows: home ? { made: 5, attempted: 10 } : { made: 0, attempted: 5 },
    rebounds: { total: 15, offensive: 5, defensive: 10, team: 0 },
    assists: 5,
    steals: 0,
    blocks: 0,
    turnovers: 5,
    fouls: 10,
    possessions: 100,
    players: players.map((line, index) => playerBox(line, index, home)),
  };
}

interface ArcadeFixture {
  readonly state: UniverseEditionArcadeRunState;
  readonly schedule: readonly {
    gameId: string;
    round: number;
    slot: number;
    homeTeamId: string;
    awayTeamId: string;
    isUserGame: boolean;
    seed: string;
  }[];
  readonly makeResult: (plan: ArcadeFixture['schedule'][number]) => UniverseGameResult;
}

/** Circle-method double round robin plus a mirrored 12-round repeat: 82 rounds, 41 home / 41 away each. */
function buildSchedulePlans() {
  const teamIds = UNIVERSE_EDITION_FRANCHISES.map((f) => f.franchiseId);
  const rotating = teamIds.slice(1);
  const legRounds: Array<Array<readonly [string, string]>> = [];
  for (let round = 0; round < 29; round += 1) {
    const arrangement = [teamIds[0]!, ...rotating.map((_, i) => rotating[(i + round) % rotating.length]!)];
    const pairs: Array<readonly [string, string]> = [];
    for (let i = 0; i < 15; i += 1) {
      const a = arrangement[i]!;
      const b = arrangement[29 - i]!;
      pairs.push((round + i) % 2 === 0 ? [a, b] : [b, a]);
    }
    legRounds.push(pairs);
  }
  const flipped = (rounds: Array<Array<readonly [string, string]>>): Array<Array<readonly [string, string]>> =>
    rounds.map((pairs) => pairs.map(([home, away]) => [away, home] as const));
  const allRounds = [...legRounds, ...flipped(legRounds), ...legRounds.slice(0, 12), ...flipped(legRounds.slice(0, 12))];
  return allRounds.flatMap((pairs, roundIndex) => {
    const slot = roundIndex + 1;
    return pairs.map(([homeTeamId, awayTeamId]) => ({
      phase: 'regular' as const,
      gameId: universeLeagueGameId(slot, homeTeamId, awayTeamId),
      round: slot,
      slot,
      homeTeamId,
      awayTeamId,
      dayOffset: slot,
      isUserGame: homeTeamId === USER_TEAM || awayTeamId === USER_TEAM,
      seed: seedFromString(universeLeagueGameId(slot, homeTeamId, awayTeamId)),
    }));
  });
}

async function arcadeFixture(
  overrides: { readonly phase?: 'regular-season' | 'complete'; readonly runId?: string } = {},
): Promise<ArcadeFixture> {
  const rules = snapshotOf('sandbox');
  const runId = overrides.runId ?? 'arcade-run-1';
  const runSeed = seedSchema.parse(seedFromString('ue-arcade-fixture'));
  const { teams, participantsByTeam } = buildTeams();
  const schedule = buildSchedulePlans().sort((a, b) => a.slot - b.slot || (a.gameId < b.gameId ? -1 : 1));
  const parsedSchedule = universeRegularScheduleSchema.parse(schedule);
  const scheduleDigest = universeEditionDigest(parsedSchedule);
  const displayNameOf = (teamId: string): string => UNIVERSE_EDITION_FRANCHISES.find((f) => f.franchiseId === teamId)!.displayName;
  const makeResult = (plan: ArcadeFixture['schedule'][number]): UniverseGameResult => {
    const homePlayers = participantsByTeam.get(plan.homeTeamId)!;
    const awayPlayers = participantsByTeam.get(plan.awayTeamId)!;
    const base = {
      version: UNIVERSE_GAME_RESULT_VERSION,
      phase: 'regular' as const,
      gameId: plan.gameId,
      round: plan.round,
      slot: plan.slot,
      isUserGame: plan.isUserGame,
      seed: plan.seed,
      engineVersion: 'test-engine-v1',
      dataVersion: 'data-v1',
      profileVersion: DEFAULT_ERA_SIM_PROFILE.profileVersion,
      rulesVersion: rules.version,
      rulesDigest: rules.digest,
      homeTeamId: plan.homeTeamId,
      awayTeamId: plan.awayTeamId,
      homeScore: 25,
      awayScore: 20,
      winnerTeamId: plan.homeTeamId,
      overtimePeriods: 0,
      home: teamBox(plan.homeTeamId, displayNameOf(plan.homeTeamId), homePlayers, true),
      away: teamBox(plan.awayTeamId, displayNameOf(plan.awayTeamId), awayPlayers, false),
    };
    return {
      ...base,
      resultDigest: universeGameResultDigest(base as Parameters<typeof universeGameResultDigest>[0]),
    } as UniverseGameResult;
  };
  const cpuGames = parsedSchedule.filter((plan) => !plan.isUserGame).map(makeResult);
  const userPlans = parsedSchedule.filter((plan) => plan.isUserGame);
  const complete = overrides.phase === 'complete';
  const userResults = (complete ? userPlans : userPlans.slice(0, 2)).map(makeResult);
  const league = {
    version: UNIVERSE_LEAGUE_LOCK_VERSION,
    presetId: 'sandbox',
    rules,
    runId,
    runSeed,
    seasonKey: '2026-27',
    dataVersion: 'data-v1',
    engineVersion: 'test-engine-v1',
    profile: DEFAULT_ERA_SIM_PROFILE,
    userTeamId: USER_TEAM,
    teams,
    schedule: parsedSchedule,
    scheduleDigest,
  };
  const cpuPrecompute = {
    version: 'universe-cpu-precompute-v1' as const,
    rulesVersion: rules.version,
    rulesDigest: rules.digest,
    scheduleDigest,
    engineVersion: 'test-engine-v1',
    dataVersion: 'data-v1',
    profileVersion: DEFAULT_ERA_SIM_PROFILE.profileVersion,
    games: cpuGames,
    digest: universeDigest(
      canonicalJson({
        version: 'universe-cpu-precompute-v1' as const,
        rulesVersion: rules.version,
        rulesDigest: rules.digest,
        scheduleDigest,
        engineVersion: 'test-engine-v1',
        dataVersion: 'data-v1',
        profileVersion: DEFAULT_ERA_SIM_PROFILE.profileVersion,
        games: cpuGames.map((g) => ({ gameId: g.gameId, resultDigest: g.resultDigest })),
      }),
    ),
  };
  const state = universeEditionArcadeRunStateSchema.parse({
    schemaVersion: 1,
    runId,
    revision: 0,
    presetId: 'sandbox',
    runSeed,
    seasonKey: '2026-27',
    dataVersion: 'data-v1',
    userTeamId: USER_TEAM,
    rules,
    profile: DEFAULT_ERA_SIM_PROFILE,
    phase: complete ? 'complete' : 'regular-season',
    draft: { kind: 'sandbox', draft: { schemaVersion: 1, placements: [] } },
    league,
    cpuPrecompute,
    userResults,
    revealedThroughRound: userResults.length,
    playoffResults: [],
    revealedThroughPlayoffRound: 0,
  });
  return { state, schedule: parsedSchedule, makeResult };
}

describe('Universe edition persistence', () => {
  test('uses a fresh database name and never touches the legacy saves database', async () => {
    const fake = await import('fake-indexeddb');
    (globalThis as { indexedDB?: unknown }).indexedDB = fake.indexedDB;
    (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fake.IDBKeyRange;
    const { UniverseEditionDatabase, DexieUniverseEditionRepository } = await import('./universe-edition.ts');
    expect(UNIVERSE_EDITION_DATABASE_NAME).toBe('hoop-rush-universe-v1');
    expect(UNIVERSE_EDITION_DATABASE_NAME).not.toBe(HOOP_RUSH_DATABASE_NAME);
    const db = new UniverseEditionDatabase();
    try {
      expect(db.name).toBe(UNIVERSE_EDITION_DATABASE_NAME);
      const repository = new DexieUniverseEditionRepository(db);
      await repository.loadOrCreateProfile('Isolation', { nowIso: NOW });
      const names = await dbNames();
      if (names !== null) {
        expect(names).toContain(UNIVERSE_EDITION_DATABASE_NAME);
        expect(names).not.toContain(HOOP_RUSH_DATABASE_NAME);
      }
    } finally {
      db.close();
      await db.delete();
    }
  });

  test('full-roster create/load/list/rename/select/CAS/delete with scenario records surviving', async () => {
    const { db, repository } = await setupRepository();
    try {
      const rules = snapshotOf('rebuild-rush');
      const state = rebuildState('ue-rebuild-1');
      const summary = await repository.createFullRosterSlot(state, 'Rebuild One', rules, { nowIso: NOW });
      expect(summary.kind).toBe('rebuild-rush');
      expect(summary.checkpoint).not.toBe('complete');
      await expect(repository.createFullRosterSlot(state, 'Duplicate', rules, { nowIso: NOW })).rejects.toBeInstanceOf(SaveConflictError);

      const loaded = await repository.loadRun('ue-rebuild-1');
      expect(loaded?.mode).toBe('full-roster');
      if (loaded?.mode === 'full-roster') {
        expect(canonicalJson(loaded.state)).toBe(canonicalJson(state));
      }
      const active = await repository.loadActiveRun('full-roster');
      expect(active?.summary.runId as string).toBe('ue-rebuild-1');

      const franchise = franchiseState('ue-franchise-1');
      await repository.createFullRosterSlot(franchise, 'Franchise One', snapshotOf('franchise'), { nowIso: NOW, activate: false });
      expect((await repository.listSummaries({ scope: 'full-roster' })).map((s) => s.runId as string).sort()).toEqual([
        'ue-franchise-1',
        'ue-rebuild-1',
      ]);
      expect(await repository.listSummaries({ kind: 'classic' })).toEqual([]);
      await repository.selectActiveRun('full-roster', 'ue-franchise-1', { nowIso: LATER });
      expect((await repository.loadActiveRun('full-roster'))?.summary.runId as string).toBe('ue-franchise-1');

      await repository.renameRun('ue-rebuild-1', 'Renamed Rebuild');
      expect((await repository.listSummaries()).find((s) => s.runId === 'ue-rebuild-1')?.name).toBe('Renamed Rebuild');

      const next = structuredClone(state);
      next.revision = 1;
      next.updatedAtIso = LATER;
      const saved = await repository.saveFullRosterRun(next, 0, { nowIso: LATER });
      expect(saved.revision).toBe(1);
      // Stale expected revision rejects; wrong advance rejects separately below.
      await expect(repository.saveFullRosterRun(structuredClone(next), 0)).rejects.toBeInstanceOf(SaveStaleError);
      const skip = structuredClone(next);
      skip.revision = 3;
      await expect(repository.saveFullRosterRun(skip, 1)).rejects.toBeInstanceOf(SaveConflictError);
      // Rebuild Rush rules are locked at creation: any rules change conflicts.
      const otherRules = universeRuleSnapshotSchema.parse({
        ...snapshotOf('franchise'),
        rules: {
          ...UNIVERSE_PRESETS.franchise.defaultRules,
          health: { ...UNIVERSE_PRESETS.franchise.defaultRules.health, injuryFrequency: 60 },
        },
      });
      otherRules.digest = universeRulesDigest(otherRules.rules);
      const rev2 = structuredClone(next);
      rev2.revision = 2;
      rev2.updatedAtIso = '2026-01-04T00:00:00.000Z';
      await expect(repository.saveFullRosterRun(rev2, 1, { rules: otherRules })).rejects.toBeInstanceOf(SaveConflictError);

      await repository.upsertScenarioRecord({ scenarioId: 'start-with-nothing', best: null, final: null, updatedAtIso: NOW });
      await repository.deleteRun('ue-rebuild-1');
      expect(await repository.loadRun('ue-rebuild-1')).toBeNull();
      expect((await repository.listSummaries()).map((s) => s.runId as string)).toEqual(['ue-franchise-1']);
      const record = await repository.loadScenarioRecord('start-with-nothing');
      expect(record?.scenarioId).toBe('start-with-nothing');
      expect((await repository.listScenarioRecords()).length).toBe(1);
    } finally {
      db.close();
      await db.delete();
    }
  }, 30_000);

  test('arcade create splits games into rows and round-trips the full state', async () => {
    const { db, repository } = await setupRepository();
    try {
      const fixture = await arcadeFixture();
      const summary = await repository.createRun({ name: 'Sandbox One', kind: 'sandbox', state: fixture.state, nowIso: NOW });
      expect(summary.checkpoint).toBe('regular-season');
      expect(summary.revealedThroughRound).toBe(2);
      expect(summary.teamDisplayName).toBe('Los Angeles Lakers');
      expect((summary.userRecord?.wins ?? 0) + (summary.userRecord?.losses ?? 0)).toBe(2);

      const rawRun = (await db.runs.get(fixture.state.runId as never)) as unknown as Record<string, unknown>;
      const payload = rawRun['payload'] as { state: Record<string, unknown> };
      expect(payload.state['userResults']).toBeUndefined();
      expect(payload.state['playoffResults']).toBeUndefined();
      const cpu = payload.state['cpuPrecompute'] as Record<string, unknown>;
      expect(cpu['games']).toBeUndefined();
      expect(cpu['gameCount']).toBe(1148);
      expect(JSON.stringify(rawRun).length).toBeLessThan(JSON.stringify(fixture.state).length);

      const gameRows = await db.leagueGames
        .where('runId')
        .equals(fixture.state.runId as never)
        .toArray();
      expect(gameRows.length).toBe(1150);

      const loaded = await repository.loadRun(fixture.state.runId);
      expect(loaded?.mode).toBe('arcade');
      if (loaded?.mode === 'arcade') {
        expect(canonicalJson(loaded.state)).toBe(canonicalJson(fixture.state));
      }

      const visible = await repository.listVisibleGames(fixture.state.runId);
      expect(visible.length).toBe(30); // 2 rounds x (14 CPU + 1 user)
      expect(visible.every((row) => row.round <= 2)).toBe(true);
      const all = await repository.listLeagueGames(fixture.state.runId);
      expect(all.length).toBe(1150);
      expect((await repository.listLeagueGames(fixture.state.runId, { userOnly: true })).length).toBe(2);
      expect((await repository.listLeagueGames(fixture.state.runId, { scope: 'cpu', upToRound: 1 })).length).toBe(14);
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);

  test('arcade commit CAS, command replay/conflict, stale and game digest conflict', async () => {
    const { db, repository } = await setupRepository();
    try {
      const fixture = await arcadeFixture();
      await repository.createRun({ name: 'Sandbox Commit', kind: 'sandbox', state: fixture.state, nowIso: NOW });

      const thirdUserPlan = fixture.schedule.find((plan) => plan.isUserGame && plan.round === 3)!;
      const advanced = structuredClone(fixture.state);
      advanced.revision = 1;
      advanced.userResults = [...advanced.userResults, fixture.makeResult(thirdUserPlan)];
      advanced.revealedThroughRound = 3;
      const digest = universeEditionDigest('cmd-payload-1');
      const committed = await repository.commitArcadeRun({
        state: advanced,
        expectedRevision: 0,
        command: { commandId: 'cmd-1', commandType: 'advance-rounds', payloadDigest: digest, result: { ok: true } },
        nowIso: LATER,
      });
      expect(committed.replayed).toBe(false);
      expect(committed.summary.revision).toBe(1);
      expect(
        (
          await db.leagueGames
            .where('runId')
            .equals(fixture.state.runId as never)
            .toArray()
        ).length,
      ).toBe(1151);

      const replayed = await repository.commitArcadeRun({
        state: advanced,
        expectedRevision: 0,
        command: { commandId: 'cmd-1', commandType: 'advance-rounds', payloadDigest: digest, result: { ok: true } },
        nowIso: LATER,
      });
      expect(replayed.replayed).toBe(true);
      expect(replayed.result).toEqual({ ok: true });
      expect(replayed.summary.revision).toBe(1);

      const rev2 = structuredClone(advanced);
      rev2.revision = 2;
      await expect(
        repository.commitArcadeRun({
          state: rev2,
          expectedRevision: 1,
          command: { commandId: 'cmd-1', commandType: 'advance-rounds', payloadDigest: universeEditionDigest('other') },
          nowIso: LATER,
        }),
      ).rejects.toBeInstanceOf(SaveConflictError);

      // Same game id with a different digest conflicts.
      const tampered = structuredClone(advanced);
      tampered.revision = 2;
      tampered.userResults[0] = { ...tampered.userResults[0]!, resultDigest: universeEditionDigest('tampered') };
      await expect(repository.commitArcadeRun({ state: tampered, expectedRevision: 1, nowIso: LATER })).rejects.toBeInstanceOf(
        SaveConflictError,
      );

      // Stale: incoming is exactly one ahead of expected, but stored already moved.
      await expect(
        repository.commitArcadeRun({ state: structuredClone(advanced), expectedRevision: 0, nowIso: LATER }),
      ).rejects.toBeInstanceOf(SaveStaleError);
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);

  test('delta commit writes only the new user game row (one 1-row bulkPut, zero per-game gets)', async () => {
    const { db, repository } = await setupRepository();
    try {
      const fixture = await arcadeFixture();
      await repository.createRun({ name: 'Sandbox Delta', kind: 'sandbox', state: fixture.state, nowIso: NOW });
      const spy = instrumentLeagueGames(db);

      const thirdUserPlan = fixture.schedule.find((plan) => plan.isUserGame && plan.round === 3)!;
      const advanced = structuredClone(fixture.state);
      advanced.revision = 1;
      advanced.userResults = [...advanced.userResults, fixture.makeResult(thirdUserPlan)];
      advanced.revealedThroughRound = 3;
      const started = performance.now();
      const committed = await repository.commitArcadeRun({
        state: advanced,
        expectedRevision: 0,
        command: {
          commandId: 'cmd-delta-1',
          commandType: 'advance-rounds',
          payloadDigest: universeEditionDigest('cmd-delta-1'),
          result: { ok: true },
        },
        nowIso: LATER,
      });
      const elapsedMs = performance.now() - started;
      console.log(
        `[delta-commit] cpuGames=${UNIVERSE_CPU_REGULAR_SEASON_GAMES} elapsedMs=${elapsedMs.toFixed(1)} bulkPutSizes=${JSON.stringify(spy.bulkPutSizes)} leagueGameGets=${spy.leagueGameGets()}`,
      );
      expect(committed.replayed).toBe(false);
      expect(spy.bulkPutSizes).toEqual([1]);
      expect(spy.leagueGameGets()).toBe(0);
      expect(
        (
          await db.leagueGames
            .where('runId')
            .equals(fixture.state.runId as never)
            .toArray()
        ).length,
      ).toBe(1151);
      const loaded = await repository.loadRun(fixture.state.runId);
      expect(loaded?.mode).toBe('arcade');
      if (loaded?.mode === 'arcade') {
        expect(canonicalJson(loaded.state)).toBe(canonicalJson(advanced));
      }
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);

  test('draft CPU attaches once via delta commit; later draft commits write no game rows', async () => {
    const { db, repository } = await setupRepository();
    try {
      const catalog = buildSeasonDraftCatalog({
        franchiseIds: UNIVERSE_EDITION_FRANCHISES.map((franchise) => franchise.franchiseId),
        eras: ['1990s'],
        playersPerPool: 12,
      });
      const profile = buildEraSimulationProfile({ dataVersion: catalog.dataVersion });
      const context = createEngineContext();
      const draft = createUniverseEditionArcadeRun(
        {
          runId: idSchema.parse('arcade-draft-delta-1'),
          presetId: 'sandbox',
          runSeed: RUN_SEED,
          seasonKey: seasonKeySchema.parse('1995-96'),
          dataVersion: catalog.dataVersion,
          userTeamId: franchiseIdSchema.parse('lakers'),
          profile,
          rules: resolveUniverseRules('sandbox'),
        },
        catalog,
        context,
      );
      await repository.createRun({ name: 'Draft Delta', kind: 'sandbox', state: draft, nowIso: NOW });
      const spy = instrumentLeagueGames(db);

      const precomputed = precomputeUniverseEditionArcadeCpu(draft, catalog, context);
      await repository.commitArcadeRun({
        state: precomputed,
        expectedRevision: 0,
        command: {
          commandId: 'cmd-precompute-delta-1',
          commandType: 'precompute-cpu',
          payloadDigest: universeEditionDigest('precompute-delta-1'),
          result: { ok: true, revision: 1 },
        },
        nowIso: LATER,
      });
      expect(spy.bulkPutSizes).toEqual([UNIVERSE_CPU_REGULAR_SEASON_GAMES]);
      expect(spy.leagueGameGets()).toBe(0);

      spy.reset();
      const advanced = structuredClone(precomputed);
      advanced.revision = 2;
      await repository.commitArcadeRun({ state: advanced, expectedRevision: 1, nowIso: LATER });
      expect(spy.bulkPutSizes).toEqual([]);
      expect(spy.leagueGameGets()).toBe(0);

      const loaded = await repository.loadRun(precomputed.runId);
      expect(loaded?.mode).toBe('arcade');
      if (loaded?.mode === 'arcade') {
        expect(canonicalJson(loaded.state)).toBe(canonicalJson(advanced));
      }
    } finally {
      db.close();
      await db.delete();
    }
  }, 120_000);

  test('delta commit rejects CPU header changes and shrinking user results', async () => {
    const { db, repository } = await setupRepository();
    try {
      const fixture = await arcadeFixture();
      await repository.createRun({ name: 'Sandbox Conflict', kind: 'sandbox', state: fixture.state, nowIso: NOW });
      const thirdUserPlan = fixture.schedule.find((plan) => plan.isUserGame && plan.round === 3)!;
      const advanced = structuredClone(fixture.state);
      advanced.revision = 1;
      advanced.userResults = [...advanced.userResults, fixture.makeResult(thirdUserPlan)];
      advanced.revealedThroughRound = 3;
      await repository.commitArcadeRun({ state: advanced, expectedRevision: 0, nowIso: LATER });

      const cpuTampered = structuredClone(advanced);
      cpuTampered.revision = 2;
      cpuTampered.cpuPrecompute = { ...cpuTampered.cpuPrecompute!, digest: universeEditionDigest('tampered-cpu') };
      await expect(repository.commitArcadeRun({ state: cpuTampered, expectedRevision: 1, nowIso: LATER })).rejects.toBeInstanceOf(
        SaveConflictError,
      );

      const shrunk = structuredClone(advanced);
      shrunk.revision = 2;
      shrunk.userResults = shrunk.userResults.slice(0, 1);
      shrunk.revealedThroughRound = 1;
      await expect(repository.commitArcadeRun({ state: shrunk, expectedRevision: 1, nowIso: LATER })).rejects.toBeInstanceOf(
        SaveConflictError,
      );
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);

  test('arcade completion writes history; corrupt rows isolate; unsupported kinds/versions reject', async () => {
    const { db, repository } = await setupRepository();
    try {
      const complete = await arcadeFixture({ phase: 'complete', runId: 'arcade-complete-1' });
      await repository.createRun({ name: 'Sandbox Done', kind: 'sandbox', state: complete.state, nowIso: NOW });
      const history = await repository.listHistory();
      expect(history.map((row) => row.runId as string)).toEqual(['arcade-complete-1']);
      expect((await repository.readHistory('arcade-complete-1'))?.checkpoint).toBe('complete');
      expect((await repository.listSummaries({ kind: 'sandbox' }))[0]?.checkpoint).toBe('complete');

      // Havoc is a supported kind now; a sandbox state under it is a preset conflict.
      await expect(repository.createRun({ name: 'Havoc', kind: 'havoc', state: complete.state, nowIso: NOW })).rejects.toBeInstanceOf(
        SaveConflictError,
      );

      // Corrupt the complete run's summary: listing skips it but the healthy slot remains.
      const other = await arcadeFixture({ runId: 'arcade-healthy-1' });
      await repository.createRun({ name: 'Healthy', kind: 'sandbox', state: other.state, nowIso: LATER, activate: false });
      const summaryRow = await db.summaries.get('arcade-complete-1' as never);
      await db.summaries.put({ ...(summaryRow as unknown as Record<string, unknown>), revision: -1 } as never);
      expect((await repository.listSummaries()).map((s) => s.runId as string)).toEqual(['arcade-healthy-1']);
      await expectSaveError(repository.loadRun('arcade-complete-1'), 'corrupt');

      // Unsupported schema version on the run row.
      const healthyRun = await db.runs.get('arcade-healthy-1' as never);
      await db.runs.put({ ...(healthyRun as unknown as Record<string, unknown>), saveSchemaVersion: 99 } as never);
      await expectSaveError(repository.loadRun('arcade-healthy-1'), 'unsupported');
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);

  test('draft-phase CPU precompute persists via createRun/commitArcadeRun and round-trips', async () => {
    const { db, repository, module } = await setupRepository();
    try {
      const catalog = buildSeasonDraftCatalog({
        franchiseIds: UNIVERSE_EDITION_FRANCHISES.map((franchise) => franchise.franchiseId),
        eras: ['1990s'],
        playersPerPool: 12,
      });
      const profile = buildEraSimulationProfile({ dataVersion: catalog.dataVersion });
      const context = createEngineContext();
      const draft = createUniverseEditionArcadeRun(
        {
          runId: idSchema.parse('arcade-draft-precompute-1'),
          presetId: 'sandbox',
          runSeed: RUN_SEED,
          seasonKey: seasonKeySchema.parse('1995-96'),
          dataVersion: catalog.dataVersion,
          userTeamId: franchiseIdSchema.parse('lakers'),
          profile,
          rules: resolveUniverseRules('sandbox'),
        },
        catalog,
        context,
      );
      expect(draft.phase).toBe('draft');
      expect(draft.cpuPrecompute).toBeNull();

      const precomputed = precomputeUniverseEditionArcadeCpu(draft, catalog, context);
      expect(precomputed.phase).toBe('draft');
      expect(precomputed.league).toBeNull();
      expect(precomputed.userResults).toEqual([]);
      expect(precomputed.playoffResults).toEqual([]);
      expect(precomputed.revision).toBe(1);
      expect(precomputed.cpuPrecompute?.games).toHaveLength(UNIVERSE_CPU_REGULAR_SEASON_GAMES);

      // The stripped at-rest schema accepts the draft header (gameCount capped at 1148)
      // but still rejects a locked league, recorded results, and revealed rounds.
      const stripped = module.stripUniverseEditionArcadeState(precomputed);
      expect(stripped.phase).toBe('draft');
      expect(stripped.cpuPrecompute?.gameCount).toBe(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
      const lockedLeague = (await arcadeFixture({ runId: 'arcade-draft-league-ref' })).state.league;
      expect(() => universeEditionArcadeStrippedStateSchema.parse({ ...stripped, league: lockedLeague })).toThrow();
      expect(() => universeEditionArcadeStrippedStateSchema.parse({ ...stripped, userResultsCount: 1 })).toThrow();
      expect(() => universeEditionArcadeStrippedStateSchema.parse({ ...stripped, playoffResultsCount: 1 })).toThrow();
      expect(() => universeEditionArcadeStrippedStateSchema.parse({ ...stripped, revealedThroughRound: 1 })).toThrow();
      expect(() => universeEditionArcadeStrippedStateSchema.parse({ ...stripped, revealedThroughPlayoffRound: 1 })).toThrow();
      expect(() =>
        universeEditionArcadeStrippedStateSchema.parse({
          ...stripped,
          cpuPrecompute: { ...stripped.cpuPrecompute!, gameCount: UNIVERSE_CPU_REGULAR_SEASON_GAMES + 1 },
        }),
      ).toThrow();

      const summary = await repository.createRun({ name: 'Draft Precompute', kind: 'sandbox', state: precomputed, nowIso: NOW });
      expect(summary.checkpoint).toBe('draft');
      expect(summary.cpuPrecomputeDigest).toBe(precomputed.cpuPrecompute?.digest);
      expect(summary.revealedThroughRound).toBe(0);
      expect(summary.revealedThroughPlayoffRound).toBe(0);

      const rawRun = (await db.runs.get(precomputed.runId as never)) as unknown as Record<string, unknown>;
      const payload = rawRun['payload'] as { state: Record<string, unknown> };
      const cpuHeader = payload.state['cpuPrecompute'] as Record<string, unknown>;
      expect(cpuHeader['games']).toBeUndefined();
      expect(cpuHeader['gameCount']).toBe(UNIVERSE_CPU_REGULAR_SEASON_GAMES);

      const cpuRows = await db.leagueGames
        .where('runId')
        .equals(precomputed.runId as never)
        .toArray();
      expect(cpuRows.length).toBe(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
      expect(cpuRows.every((row) => row.scope === 'cpu')).toBe(true);
      expect((await repository.listLeagueGames(precomputed.runId, { scope: 'cpu' })).length).toBe(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
      expect(await repository.listVisibleGames(precomputed.runId)).toEqual([]);

      const loaded = await repository.loadRun(precomputed.runId);
      expect(loaded?.mode).toBe('arcade');
      if (loaded?.mode === 'arcade') {
        expect(loaded.state.phase).toBe('draft');
        expect(loaded.state.cpuPrecompute?.games).toHaveLength(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
        expect(canonicalJson(loaded.state)).toBe(canonicalJson(precomputed));
      }

      // A subsequent draft-phase commit (still carrying the precompute) also persists.
      const advanced = structuredClone(precomputed);
      advanced.revision = 2;
      const committed = await repository.commitArcadeRun({ state: advanced, expectedRevision: 1, nowIso: LATER });
      expect(committed.replayed).toBe(false);
      expect(committed.summary.checkpoint).toBe('draft');
      expect(committed.summary.cpuPrecomputeDigest).toBe(precomputed.cpuPrecompute?.digest);
      expect(
        (
          await db.leagueGames
            .where('runId')
            .equals(precomputed.runId as never)
            .toArray()
        ).length,
      ).toBe(UNIVERSE_CPU_REGULAR_SEASON_GAMES);
      const reloaded = await repository.loadRun(precomputed.runId);
      if (reloaded?.mode === 'arcade') {
        expect(canonicalJson(reloaded.state)).toBe(canonicalJson(advanced));
      } else {
        throw new Error('expected arcade run after draft commit');
      }
    } finally {
      db.close();
      await db.delete();
    }
  }, 120_000);

  test('full-roster franchise save persists editable rules updates atomically', async () => {
    const { db, repository, module } = await setupRepository();
    try {
      const rulesA = resolveUniverseRules('franchise');
      const state = franchiseState('ue-franchise-rules-1');
      await repository.createFullRosterSlot(state, 'Franchise Rules', rulesA, { nowIso: NOW });

      const rulesB = applyUniverseRulesEdit(rulesA, {
        health: { fatigueAccumulation: 80 },
        economy: { incomingTradeOffers: 20 },
        progression: { playerGrowth: 70 },
      });
      expect(rulesB.rules.health.fatigueAccumulation).not.toBe(rulesA.rules.health.fatigueAccumulation);
      expect(rulesB.rules.economy.incomingTradeOffers).not.toBe(rulesA.rules.economy.incomingTradeOffers);
      expect(rulesB.rules.progression.playerGrowth).not.toBe(rulesA.rules.progression.playerGrowth);
      expect(module.assertEditableFullRosterRulesTransition(rulesA, rulesB, 'franchise').digest).toBe(rulesB.digest);

      const next = structuredClone(state);
      next.revision = 1;
      next.updatedAtIso = LATER;
      next.universeSettings = {
        ...next.universeSettings,
        fatigueAccumulation: rulesB.rules.health.fatigueAccumulation,
        incomingTradeOffers: rulesB.rules.economy.incomingTradeOffers,
        playerGrowth: rulesB.rules.progression.playerGrowth,
      };
      const saved = await repository.saveFullRosterRun(next, 0, { nowIso: LATER, rules: rulesB });
      expect(saved.revision).toBe(1);
      expect(saved.rulesDigest).toBe(rulesB.digest);

      const loaded = await repository.loadRun('ue-franchise-rules-1');
      expect(loaded?.mode).toBe('full-roster');
      if (loaded?.mode === 'full-roster') {
        expect(canonicalJson(loaded.rules)).toBe(canonicalJson(rulesB));
        expect(canonicalJson(loaded.state)).toBe(canonicalJson(next));
        expect(loaded.state.universeSettings?.fatigueAccumulation).toBe(80);
        expect(loaded.state.universeSettings?.incomingTradeOffers).toBe(20);
        expect(loaded.state.universeSettings?.playerGrowth).toBe(70);
      }

      const rawRun = (await db.runs.get('ue-franchise-rules-1' as never)) as unknown as Record<string, unknown>;
      const payload = rawRun['payload'] as { rules: UniverseRuleSnapshot };
      expect(canonicalJson(payload.rules)).toBe(canonicalJson(rulesB));
      expect(rawRun['rulesDigest']).toBe(rulesB.digest);
      expect(rawRun['rulesVersion']).toBe(rulesB.version);
    } finally {
      db.close();
      await db.delete();
    }
  }, 30_000);

  test('full-roster save rejects locked/creation-only rules and digest tampering; rebuild rules never change', async () => {
    const { db, repository } = await setupRepository();
    const expectConflict = async (promise: Promise<unknown>, pattern?: RegExp): Promise<void> => {
      let caught: unknown = null;
      try {
        await promise;
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(SaveConflictError);
      if (pattern !== undefined) expect((caught as Error).message).toMatch(pattern);
    };
    try {
      const rulesA = resolveUniverseRules('franchise');
      const state = franchiseState('ue-franchise-locked-1');
      await repository.createFullRosterSlot(state, 'Franchise Locked', rulesA, { nowIso: NOW });
      const attempt = (rules: UniverseRuleSnapshot): Promise<unknown> => {
        const next = structuredClone(state);
        next.revision = 1;
        next.updatedAtIso = LATER;
        return repository.saveFullRosterRun(next, 0, { nowIso: LATER, rules });
      };

      // Creation-only fields cannot change after creation.
      const drifted = createUniverseRuleSnapshot({
        ...rulesA.rules,
        progression: { ...rulesA.rules.progression, historyDrift: rulesA.rules.progression.historyDrift === 50 ? 60 : 50 },
      });
      await expectConflict(attempt(drifted), /progression\.historyDrift/);
      const draftQuality = createUniverseRuleSnapshot({
        ...rulesA.rules,
        progression: { ...rulesA.rules.progression, draftClassQuality: rulesA.rules.progression.draftClassQuality === 50 ? 60 : 50 },
      });
      await expectConflict(attempt(draftQuality), /progression\.draftClassQuality/);

      // Locked structural fields cannot change either.
      const healthDisabled = createUniverseRuleSnapshot({ ...rulesA.rules, health: { ...rulesA.rules.health, enabled: false } });
      await expectConflict(attempt(healthDisabled), /health\.enabled/);
      const leagueChanged = createUniverseRuleSnapshot({
        ...rulesA.rules,
        league: { ...rulesA.rules.league, playoffSeriesBestOf: rulesA.rules.league.playoffSeriesBestOf === 7 ? 5 : 7 },
      });
      await expectConflict(attempt(leagueChanged), /league\.playoffSeriesBestOf/);

      // A tampered digest is rejected even when the rule change itself is editable.
      const editable = applyUniverseRulesEdit(rulesA, { health: { fatigueAccumulation: 80 } });
      const tampered = universeRuleSnapshotSchema.parse({ ...editable, digest: '0'.repeat(64) });
      await expectConflict(attempt(tampered), /digest/);

      // The stored snapshot is untouched by every rejection; resubmitting it unchanged saves fine.
      const unchanged = structuredClone(state);
      unchanged.revision = 1;
      unchanged.updatedAtIso = LATER;
      const saved = await repository.saveFullRosterRun(unchanged, 0, { nowIso: LATER, rules: rulesA });
      expect(saved.rulesDigest).toBe(rulesA.digest);
      // Omitting rules keeps the stored snapshot (backward compatible).
      const rev2 = structuredClone(unchanged);
      rev2.revision = 2;
      rev2.updatedAtIso = '2026-01-03T00:00:00.000Z';
      const savedAgain = await repository.saveFullRosterRun(rev2, 1, { nowIso: rev2.updatedAtIso });
      expect(savedAgain.rulesDigest).toBe(rulesA.digest);

      // Rebuild Rush: even an otherwise-editable change is rejected; unchanged saves fine.
      const rebuildRules = resolveUniverseRules('rebuild-rush');
      const rebuild = rebuildState('ue-rebuild-locked-1');
      await repository.createFullRosterSlot(rebuild, 'Rebuild Locked', rebuildRules, { nowIso: NOW });
      const rebuildNext = structuredClone(rebuild);
      rebuildNext.revision = 1;
      rebuildNext.updatedAtIso = LATER;
      const rebuildEdited = applyUniverseRulesEdit(rebuildRules, { health: { fatigueAccumulation: 80 } });
      await expectConflict(repository.saveFullRosterRun(rebuildNext, 0, { nowIso: LATER, rules: rebuildEdited }), /rebuild-rush/);
      const rebuildSaved = await repository.saveFullRosterRun(rebuildNext, 0, { nowIso: LATER, rules: rebuildRules });
      expect(rebuildSaved.rulesDigest).toBe(rebuildRules.digest);
      const loadedRebuild = await repository.loadRun('ue-rebuild-locked-1');
      expect(loadedRebuild?.mode).toBe('full-roster');
      if (loadedRebuild?.mode === 'full-roster') {
        expect(canonicalJson(loadedRebuild.rules)).toBe(canonicalJson(rebuildRules));
      }
    } finally {
      db.close();
      await db.delete();
    }
  }, 30_000);

  test('profile create/load/update uses injected timestamps', async () => {
    const { db, repository } = await setupRepository();
    try {
      expect(await repository.loadProfile()).toBeNull();
      await expect(repository.updateProfile('Ada', { nowIso: NOW })).rejects.toBeInstanceOf(SaveConflictError);
      const created = await repository.loadOrCreateProfile('Ada', { nowIso: NOW });
      expect(created.displayName).toBe('Ada');
      expect(created.createdAtIso).toBe(NOW);
      const again = await repository.loadOrCreateProfile('Ignored', { nowIso: LATER });
      expect(again.createdAtIso).toBe(NOW);
      const updated = await repository.updateProfile('Ada L', { nowIso: LATER });
      expect(updated.displayName).toBe('Ada L');
      expect(updated.updatedAtIso).toBe(LATER);
      expect(updated.createdAtIso).toBe(NOW);
    } finally {
      db.close();
      await db.delete();
    }
  });

  test('havoc run persists draft, season, and comparison baseline split into havoc-baseline rows', async () => {
    const { db, repository, module } = await setupRepository();
    try {
      const catalog = buildSeasonDraftCatalog({
        franchiseIds: UNIVERSE_EDITION_FRANCHISES.map((franchise) => franchise.franchiseId),
        eras: ['1990s'],
        playersPerPool: 12,
      });
      const profile = buildEraSimulationProfile({ dataVersion: catalog.dataVersion });
      const context = createEngineContext();
      let commandCounter = 0;
      const applyAndCommit = async (
        state: UniverseEditionArcadeRunState,
        command: Parameters<typeof applyUniverseEditionArcadeCommand>[1],
      ): Promise<UniverseEditionArcadeRunState> => {
        const outcome = applyUniverseEditionArcadeCommand(state, command, catalog, context);
        if (!outcome.ok) throw new Error(`havoc command rejected (${outcome.code}): ${outcome.message}`);
        commandCounter += 1;
        await repository.commitArcadeRun({
          state: outcome.state,
          expectedRevision: state.revision,
          command: { commandId: `cmd-havoc-persist-${String(commandCounter)}`, commandType: command.kind },
          nowIso: LATER,
        });
        return outcome.state;
      };

      let state = createUniverseEditionArcadeRun(
        {
          runId: idSchema.parse('havoc-persist-1'),
          presetId: 'havoc',
          runSeed: RUN_SEED,
          seasonKey: seasonKeySchema.parse('1995-96'),
          dataVersion: catalog.dataVersion,
          userTeamId: franchiseIdSchema.parse('lakers'),
          profile,
          rules: resolveUniverseRules('havoc'),
        },
        catalog,
        context,
      );
      const created = await repository.createRun({ name: 'Havoc Persist', kind: 'havoc', state, nowIso: NOW });
      expect(created.kind).toBe('havoc');
      expect(created.havocComparisonStatus).toBe('not-started');

      const loadedDraft = await repository.loadActiveRun('havoc');
      expect(loadedDraft?.mode).toBe('arcade');
      if (loadedDraft?.mode !== 'arcade') throw new Error('expected arcade havoc load');
      expect(loadedDraft.kind).toBe('havoc');
      expect(loadedDraft.state.havoc).toEqual({ comparisonStatus: 'not-started', baselineUserResults: [], comparison: null });

      // Draft to completion with the first legal card each offer.
      for (let round = 0; round < 5; round += 1) {
        const draft = state.draft.kind === 'havoc' ? state.draft.draft : null;
        if (draft === null || draft.status !== 'drafting') throw new Error('expected an open havoc draft');
        let picked = false;
        for (const card of draft.cards) {
          const outcome = applyUniverseEditionArcadeCommand(state, { kind: 'havoc-pick-card', cardId: card.cardId }, catalog, context);
          if (outcome.ok) {
            commandCounter += 1;
            state = outcome.state;
            await repository.commitArcadeRun({
              state,
              expectedRevision: state.revision - 1,
              command: { commandId: `cmd-havoc-persist-${String(commandCounter)}`, commandType: 'havoc-pick-card' },
              nowIso: LATER,
            });
            picked = true;
            break;
          }
        }
        if (!picked) throw new Error('no legal havoc card in the current offer');
      }

      const precomputed = precomputeUniverseEditionArcadeCpu(state, catalog, context);
      commandCounter += 1;
      await repository.commitArcadeRun({
        state: precomputed,
        expectedRevision: state.revision,
        command: { commandId: `cmd-havoc-persist-${String(commandCounter)}`, commandType: 'precompute-cpu' },
        nowIso: LATER,
      });
      state = await applyAndCommit(precomputed, { kind: 'havoc-lock-lineup' });
      state = await applyAndCommit(state, { kind: 'advance-rounds', rounds: 82 });
      expect(state.revealedThroughRound).toBe(82);

      const instrument = instrumentLeagueGames(db);
      instrument.reset();
      const compared = await applyAndCommit(state, { kind: 'havoc-run-comparison' });
      expect(compared.havoc?.comparisonStatus).toBe('complete');
      expect(compared.havoc?.baselineUserResults).toHaveLength(82);
      // Delta commit writes only the 82 new baseline rows (no CPU/user rewrite).
      expect(instrument.bulkPutSizes).toEqual([82]);
      expect(instrument.leagueGameGets()).toBe(0);

      const baselineRows = await repository.listLeagueGames('havoc-persist-1', { scope: 'havoc-baseline' });
      expect(baselineRows).toHaveLength(82);
      expect(baselineRows.every((row) => row.gameId.startsWith('hb-'))).toBe(true);
      expect(baselineRows.map((row) => row.result.gameId)).toEqual(compared.havoc!.baselineUserResults.map((game) => game.gameId));

      const visible = await repository.listVisibleGames('havoc-persist-1');
      expect(visible.length).toBeGreaterThan(0);
      expect(visible.every((row) => row.scope !== 'havoc-baseline')).toBe(true);

      const loaded = await repository.loadRun('havoc-persist-1');
      if (loaded?.mode !== 'arcade') throw new Error('expected arcade havoc round-trip');
      expect(loaded.kind).toBe('havoc');
      expect(canonicalJson(loaded.state)).toBe(canonicalJson(compared));
      expect(loaded.summary.havocComparisonStatus).toBe('complete');
      let mutatedWins = 0;
      for (const result of compared.userResults) {
        if (result.winnerTeamId === compared.userTeamId) mutatedWins += 1;
      }
      expect(loaded.summary.userRecord).toEqual({ wins: mutatedWins, losses: 82 - mutatedWins });

      // Stripped invariants: classic/sandbox cannot carry havoc state, and a
      // completed comparison requires the full 82-row baseline count.
      const stripped = module.stripUniverseEditionArcadeState(compared);
      expect(stripped.havoc).toEqual({
        comparisonStatus: 'complete',
        baselineUserResultsCount: 82,
        comparison: compared.havoc!.comparison,
      });
      expect(
        universeEditionArcadeStrippedStateSchema.safeParse({
          ...stripped,
          havoc: { comparisonStatus: 'complete', baselineUserResultsCount: 10, comparison: null },
        }).success,
      ).toBe(false);
      expect(
        universeEditionArcadeStrippedStateSchema.safeParse({
          ...stripped,
          presetId: 'classic',
          havoc: { comparisonStatus: 'not-started', baselineUserResultsCount: 0, comparison: null },
        }).success,
      ).toBe(false);

      // Tampering with a stored baseline row corrupts the load.
      const firstBaselineStorageId = baselineRows[0]!.gameId;
      const row = await db.leagueGames.get(['havoc-persist-1', firstBaselineStorageId] as never);
      await db.leagueGames.put({ ...(row as object), resultDigest: '0'.repeat(64) } as never);
      await expectSaveError(repository.loadRun('havoc-persist-1'), 'corrupt');
    } finally {
      db.close();
      await db.delete();
    }
  }, 120_000);

  test('scenario record writes atomically with create/save; stale and conflicted saves leave records untouched', async () => {
    const { db, repository } = await setupRepository();
    try {
      const state = rebuildState('ue-atomic-record-1');
      const attemptRecord = (attempts: number, updatedAtIso: string) =>
        ({
          scenarioId: 'start-with-nothing' as const,
          best: null,
          final: null,
          rebuildRush: {
            attempts,
            completions: 0,
            attemptRunIds: attempts > 0 ? ['ue-atomic-record-1'] : [],
            completedRunIds: [],
            bestResult: null,
            fastest: null,
            earnedBonusIds: [],
            bestSeasonRecord: null,
            championships: 0,
            updatedAtIso,
          },
          updatedAtIso,
        }) as never;

      // Create-attempt record lands atomically with the slot.
      await repository.createFullRosterSlot(state, 'Atomic', snapshotOf('rebuild-rush'), {
        nowIso: NOW,
        scenarioRecord: attemptRecord(1, NOW),
      });
      expect((await repository.loadScenarioRecord('start-with-nothing'))?.rebuildRush?.attempts).toBe(1);

      // Successful save updates the record in the same transaction.
      const rev1 = structuredClone(state);
      rev1.revision = 1;
      rev1.updatedAtIso = LATER;
      await repository.saveFullRosterRun(rev1, 0, { nowIso: LATER, scenarioRecord: attemptRecord(2, LATER) });
      expect((await repository.loadScenarioRecord('start-with-nothing'))?.rebuildRush?.attempts).toBe(2);

      // Stale save (stored already at revision 1) with a different record: untouched.
      await expect(
        repository.saveFullRosterRun(structuredClone(rev1), 0, { nowIso: LATER, scenarioRecord: attemptRecord(99, LATER) }),
      ).rejects.toBeInstanceOf(SaveStaleError);
      expect((await repository.loadScenarioRecord('start-with-nothing'))?.rebuildRush?.attempts).toBe(2);

      // Rules-conflicted save (rebuild rules locked) with a different record: untouched.
      const rev2 = structuredClone(rev1);
      rev2.revision = 2;
      rev2.updatedAtIso = '2026-01-03T00:00:00.000Z';
      const editedRules = createUniverseRuleSnapshot({
        ...snapshotOf('rebuild-rush').rules,
        health: { ...snapshotOf('rebuild-rush').rules.health, fatigueAccumulation: 80 },
      });
      await expect(
        repository.saveFullRosterRun(rev2, 1, {
          nowIso: rev2.updatedAtIso,
          rules: editedRules,
          scenarioRecord: attemptRecord(77, rev2.updatedAtIso),
        }),
      ).rejects.toBeInstanceOf(SaveConflictError);
      expect((await repository.loadScenarioRecord('start-with-nothing'))?.rebuildRush?.attempts).toBe(2);
      expect((await repository.loadRun('ue-atomic-record-1'))?.summary.revision).toBe(1);

      // Duplicate create with a new attempt record conflicts and does not overwrite.
      await expect(
        repository.createFullRosterSlot(state, 'Duplicate', snapshotOf('rebuild-rush'), {
          nowIso: NOW,
          scenarioRecord: attemptRecord(55, NOW),
        }),
      ).rejects.toBeInstanceOf(SaveConflictError);
      expect((await repository.loadScenarioRecord('start-with-nothing'))?.rebuildRush?.attempts).toBe(2);

      // Record survives slot deletion.
      await repository.deleteRun('ue-atomic-record-1');
      expect(await repository.loadRun('ue-atomic-record-1')).toBeNull();
      expect((await repository.loadScenarioRecord('start-with-nothing'))?.rebuildRush?.attempts).toBe(2);
    } finally {
      db.close();
      await db.delete();
    }
  }, 30_000);

  test('digest verification rejects tampered rules, game results, and CPU precompute on create and load', async () => {
    const { db, repository } = await setupRepository();
    try {
      // Tampered full-roster rules digest: create rejected, nothing stored.
      const badRules = { ...snapshotOf('franchise'), digest: '0'.repeat(64) };
      await expect(
        repository.createFullRosterSlot(franchiseState('ue-bad-digest-1'), 'Bad', badRules, { nowIso: NOW }),
      ).rejects.toBeInstanceOf(SaveConflictError);
      expect(await repository.loadRun('ue-bad-digest-1')).toBeNull();

      const fixture = await arcadeFixture({ runId: 'arcade-digest-1' });

      // Tampered user game result digest: create rejected.
      const badGame = structuredClone(fixture.state);
      badGame.userResults[0] = { ...badGame.userResults[0]!, resultDigest: '0'.repeat(64) };
      await expect(repository.createRun({ name: 'Bad Game', kind: 'sandbox', state: badGame, nowIso: NOW })).rejects.toBeInstanceOf(
        SaveConflictError,
      );
      expect(await repository.loadRun('arcade-digest-1')).toBeNull();

      // Tampered CPU precompute digest: create rejected.
      const badCpu = structuredClone(fixture.state);
      badCpu.cpuPrecompute = { ...badCpu.cpuPrecompute!, digest: '0'.repeat(64) };
      await expect(repository.createRun({ name: 'Bad CPU', kind: 'sandbox', state: badCpu, nowIso: NOW })).rejects.toBeInstanceOf(
        SaveConflictError,
      );

      // Valid create round-trips.
      await repository.createRun({ name: 'Digests', kind: 'sandbox', state: fixture.state, nowIso: NOW });
      expect((await repository.loadRun('arcade-digest-1'))?.mode).toBe('arcade');

      // Tamper a stored user game row's contents (resultDigest left stale): load is corrupt.
      const userRow = (await repository.listLeagueGames('arcade-digest-1', { scope: 'user' }))[0]!;
      const rawRow = await db.leagueGames.get(['arcade-digest-1', userRow.gameId] as never);
      const tamperedResult = { ...(rawRow as { result: UniverseGameResult }).result, homeScore: 999 };
      await db.leagueGames.put({ ...(rawRow as object), result: tamperedResult } as never);
      await expectSaveError(repository.loadRun('arcade-digest-1'), 'corrupt');
      await db.leagueGames.put(rawRow as never);
      expect((await repository.loadRun('arcade-digest-1'))?.mode).toBe('arcade');

      // Tamper the stored CPU precompute digest (state digest recomputed so only
      // the engine precompute-digest check can catch it): load is corrupt.
      const runRow = (await db.runs.get('arcade-digest-1' as never)) as unknown as Record<string, unknown>;
      const payload = structuredClone(runRow['payload']) as { state: { cpuPrecompute: { digest: string } } };
      payload.state.cpuPrecompute.digest = '0'.repeat(64);
      const newStateDigest = universeEditionDigest(payload);
      await db.runs.put({ ...runRow, payload, stateDigest: newStateDigest } as never);
      const summaryRow = await db.summaries.get('arcade-digest-1' as never);
      await db.summaries.put({ ...(summaryRow as object), stateDigest: newStateDigest } as never);
      await expectSaveError(repository.loadRun('arcade-digest-1'), 'corrupt');
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);

  test('duplicate storage game id across CPU/user scopes is rejected instead of silently overwriting', async () => {
    const { db, repository, module } = await setupRepository();
    try {
      const fixture = await arcadeFixture({ runId: 'arcade-collision-1' });
      const collided = structuredClone(fixture.state);
      const cpuGameId = collided.cpuPrecompute!.games[0]!.gameId;
      const user = { ...collided.userResults[0]!, gameId: cpuGameId };
      collided.userResults[0] = { ...user, resultDigest: universeGameResultDigest(user) };
      expect(() => module.universeEditionLeagueGameRowsOf(collided)).toThrow(SaveConflictError);
      await expect(repository.createRun({ name: 'Collision', kind: 'sandbox', state: collided, nowIso: NOW })).rejects.toBeInstanceOf(
        SaveConflictError,
      );
      expect(await repository.loadRun('arcade-collision-1')).toBeNull();
      expect(
        await db.leagueGames
          .where('runId')
          .equals('arcade-collision-1' as never)
          .count(),
      ).toBe(0);
    } finally {
      db.close();
      await db.delete();
    }
  }, 60_000);
});

async function expectSaveError(promise: Promise<unknown>, kind: 'corrupt' | 'unsupported'): Promise<void> {
  let caught: unknown = null;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(SaveLoadError);
  expect((caught as SaveLoadError).kind).toBe(kind);
}

async function dbNames(): Promise<string[] | null> {
  const factory = (globalThis as { indexedDB?: { databases?: () => Promise<Array<{ name?: string }>> } }).indexedDB;
  if (typeof factory?.databases === 'function') {
    return (await factory.databases()).map((entry) => entry.name ?? '');
  }
  const dexieModule = await import('dexie').catch(() => null);
  const getDatabaseNames = (dexieModule as { default?: { getDatabaseNames?: unknown } } | null)?.default?.getDatabaseNames;
  if (typeof getDatabaseNames === 'function') {
    return (await (getDatabaseNames as () => Promise<string[]>)()).slice();
  }
  return null;
}
