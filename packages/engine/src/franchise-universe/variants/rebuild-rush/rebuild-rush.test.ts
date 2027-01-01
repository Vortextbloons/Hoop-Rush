import { describe, expect, test } from 'bun:test';
import {
  OFFSEASON_CAP_LINE_DOLLARS,
  UNIVERSE_MAX_ROSTER_SIZE,
  commandIdSchema,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  rebuildRushChallengeStateSchema,
  rebuildRushGradeForScore,
  rebuildRushPersonalRecordSchema,
  rebuildRushResultSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeSetupSchema,
  universeStateSchema,
  type RebuildRushChallengeState,
  type RebuildRushTimelineEntry,
  type UniverseCommand,
  type UniversePlayerSeasonStats,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../../sim/kernel.ts';
import {
  advanceUniverseNextSeason,
  advanceUniverseOffseason,
  advanceUniverseOffseasonStep,
  advanceUniverseProgression,
  applyUniverseCommand,
  autoCompleteUniverseOffseason,
  autoResolveUniverseTeamOptions,
  decideUniverseOption,
  offerUniverseExtension,
  processRosterExpirations,
  startUniverseOffseason,
  buildHotSeatOutcomeView,
  buildHotSeatSeatOutlook,
  buildRebuildRushResult,
  buildRebuildRushSnapshot,
  buildRebuildRushTimelineEntry,
  buildRebuildRushTracker,
  buildRebuildRushUserRoster,
  buildUniversePatienceBoard,
  createUniverseRuntimeDriver,
  createUniverseState,
  emptyUniversePlayerHealth,
  rebuildRushDefersCompletion,
  rebuildRushDefinitionForAttempt,
  rebuildRushDefinitionForState,
  rebuildRushDraftedPlayerSummary,
  rebuildRushProtectedPlayers,
  rebuildRushScenarioDefinition,
  rebuildRushScenarioDefinitionOrNull,
  reconcileRebuildRushState,
  recordRebuildRushTradeAudit,
  resolveRebuildRushAttemptDefinition,
  REBUILD_RUSH_SCENARIOS,
  universeOffseasonBoard,
  universeTradeBlock,
  type UniverseCommandEnvironment,
  type UniverseHistoricalCatalog,
  type UniverseHistoricalPlayer,
} from '../../index.ts';
import { rebuildRushTeamReboundingStandings } from './evaluation.ts';
import { mergeUniverseStatsRows } from '../../stats-rows.ts';
import { scheduleForState, simulateUniverseGame } from '../../phases/game-sim.ts';

const RUN_SEED = seedSchema.parse(seedFromString('rebuild-rush-engine-test'));
const NOW = '2026-01-01T00:00:00.000Z';

function makePlayer(input: {
  readonly name: string;
  readonly teamId: string;
  readonly seasonKey: string;
  readonly index: number;
  readonly overall?: number;
}): UniverseHistoricalPlayer {
  const base = buildSeasonDraftCandidate({ franchiseId: input.teamId, eraId: '2020s', index: input.index });
  const playerId = playerIdSchema.parse(`p-rr-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  const overall = input.overall ?? 68;
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2020s', input.seasonKey),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    displayName: input.name,
    summaryRatings: { overallRating: overall, offenseRating: overall, defenseRating: overall },
    age: 25,
    draftYear: 2020,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function buildFixtureCatalog(): UniverseHistoricalCatalog {
  const seasonKey = '2026-27';
  const teamDefs: readonly [string, string, 'east' | 'west'][] = [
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
    catalogVersion: 'rr-fixture-v1',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse(seasonKey),
        seasonYear: 2026,
        teams: teamDefs.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${abbreviation} Club`,
          abbreviation,
          conference,
          roster: Array.from({ length: 12 }, (_, index) =>
            makePlayer({ name: `${abbreviation} Player ${String(index + 1)}`, teamId, seasonKey, index, overall: 66 + (index % 10) }),
          ),
        })),
      },
    ],
  };
}

const catalog = buildFixtureCatalog();

function setup(scenarioId: string) {
  return universeSetupSchema.parse({ kind: 'hot-seat', scenarioId });
}

function env(): UniverseCommandEnvironment {
  return { nowIso: NOW, profile: DEFAULT_ERA_SIM_PROFILE, context: createEngineContext(), historicalCatalog: catalog };
}

function command(state: UniverseState, payload: Record<string, unknown>): UniverseCommand {
  return {
    ...payload,
    commandId: commandIdSchema.parse(`cmd-${String(state.revision + 1)}-${String(payload.type).slice(0, 12)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as UniverseCommand;
}

function synthesizeSeason(state: UniverseState, wins: number, champion = false): void {
  const userTeamId = state.userTeamId;
  const opponent = state.teams.find((team) => team.teamId !== userTeamId)!.teamId;
  state.season.completedRegularSlots = 82;
  state.season.games = Array.from({ length: 82 }, (_, index) => {
    const slot = index + 1;
    const userHome = slot % 2 === 0;
    const userWon = slot <= wins;
    const userPoints = userWon ? 108 : 96;
    const opponentPoints = userWon ? 96 : 108;
    return {
      gameId: `synth-${state.runId}-${String(slot)}`,
      phase: 'regular' as const,
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: slot,
      homeTeamId: (userHome ? userTeamId : opponent) as UniverseState['userTeamId'],
      awayTeamId: (userHome ? opponent : userTeamId) as UniverseState['userTeamId'],
      homePoints: userHome ? userPoints : opponentPoints,
      awayPoints: userHome ? opponentPoints : userPoints,
      overtimePeriods: 0,
    };
  });
  state.phase = 'playoffs';
  state.playoffs = {
    totalRounds: 2,
    championTeamId: champion ? userTeamId : (opponent as UniverseState['userTeamId']),
    userFinish: champion ? 'champion' : 'missed',
    series: [
      {
        seriesId: 'r1-e0',
        round: 1,
        seriesSlot: 0,
        highSeed: 1,
        lowSeed: 4,
        highTeamId: userTeamId,
        lowTeamId: opponent,
        games: Array.from({ length: 4 }, (_, index) => ({
          gameId: `rr-series-${String(index)}`,
          gameOrdinal: index + 1,
          homeTeamId: userTeamId,
          awayTeamId: opponent as UniverseState['userTeamId'],
          dayOffset: 200 + index,
          homePoints: 100,
          awayPoints: 90,
          winnerTeamId: userTeamId,
        })),
      },
    ],
  };
}

describe('Rebuild Rush content + initialization', () => {
  test('ships three validated scenarios with legal rosters, locked settings and deterministic custom players', () => {
    expect(REBUILD_RUSH_SCENARIOS.map((definition) => definition.id)).toEqual([
      'start-with-nothing',
      'generational-debt',
      'five-foot-franchise',
    ]);
    for (const definition of REBUILD_RUSH_SCENARIOS) {
      const state = createUniverseState({
        setup: setup(definition.id),
        catalog,
        runId: `run-${definition.id}`,
        runSeed: RUN_SEED,
        nowIso: NOW,
      });
      const again = createUniverseState({
        setup: setup(definition.id),
        catalog,
        runId: `run-${definition.id}`,
        runSeed: RUN_SEED,
        nowIso: NOW,
      });
      expect(again).toEqual(state);
      expect(universeStateSchema.parse(state)).toEqual(state);
      expect(state.challenge?.scenarioId).toBe(definition.id);
      expect(state.universeSettings).toEqual(definition.lockedSettings);
      expect(state.healthSettings?.injuryFrequency).toBe(definition.lockedSettings.injuryFrequency);
      const roster = state.players.filter((player) => player.teamId === state.userTeamId);
      expect(roster).toHaveLength(definition.roster.players.length);
      expect(state.seatAssessments).toEqual([]);
      expect(state.frozenOutcome).toBeNull();
      const primaries = new Set(roster.map((player) => player.positions.primary));
      expect(primaries.size).toBeGreaterThanOrEqual(4);
      for (const player of roster) {
        // Permanent local Faces.js appearance in the scenario club's
        // colors — never an external avatar service.
        expect(player.appearance).toBeDefined();
        expect([...(player.appearance?.teamColors ?? [])]).toEqual([
          definition.theme.primary,
          definition.theme.secondary,
          definition.theme.accent,
        ]);
        expect(JSON.stringify(player.appearance)).not.toContain('dicebear');
      }
    }
  });

  test('Start With Nothing is genuinely the worst safely supported roster', () => {
    const state = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-sw', runSeed: RUN_SEED, nowIso: NOW });
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    expect(roster).toHaveLength(12);
    for (const player of roster) {
      expect(player.summaryRatings.overallRating).toBeLessThanOrEqual(21);
      expect(Math.min(...Object.values(player.detailedRatings))).toBeGreaterThanOrEqual(20);
      expect(Math.max(...Object.values(player.detailedRatings))).toBeLessThanOrEqual(28);
      expect(player.potentialOverall).toBe(player.summaryRatings.overallRating);
      expect(player.contract.yearsRemaining).toBe(1);
      expect(player.contract.contractType).toBe('veteran-minimum');
      expect(player.stamina.rating).toBeGreaterThanOrEqual(45);
      expect(player.durability.rating).toBeGreaterThanOrEqual(45);
    }
    const names = roster.map((player) => player.displayName);
    for (const expected of ['Cam Cash', 'Drew Bricks', 'Cole Slaw', 'Brock Bottom', 'Ben Chwarmer', 'Lou Zing']) {
      expect(names).toContain(expected);
    }
    const payroll = roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    expect(payroll).toBeLessThan(OFFSEASON_CAP_LINE_DOLLARS / 4);
    expect(state.challenge?.baseline.firstRoundPickCount).toBe(5);
  });

  test('Generational Debt carries a deep tax payroll, bad contracts and owed firsts', () => {
    const state = createUniverseState({ setup: setup('generational-debt'), catalog, runId: 'run-gd', runSeed: RUN_SEED, nowIso: NOW });
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    const max = roster.find((player) => player.displayName === 'Max Outlaw')!;
    expect(max.summaryRatings.overallRating).toBe(77);
    expect(max.age).toBe(34);
    expect(max.contract.yearsRemaining).toBe(4);
    expect(max.contract.salaryDollars).toBeLessThanOrEqual(43_750_000);
    const payroll = roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    expect(payroll).toBeGreaterThan(175_000_000);
    expect(state.challenge?.originalPlayers.filter((player) => player.isBadContract).length).toBe(7);
    const ownFirsts = state.draftAssets.filter(
      (asset) =>
        asset.kind === 'pick' && asset.round === 1 && asset.ownerTeamId === state.userTeamId && asset.originalTeamId === state.userTeamId,
    );
    expect(ownFirsts.map((asset) => asset.draftYear).sort()).toEqual([2028, 2031]);
    expect(state.challenge?.objectives.find((objective) => objective.id === 'three-firsts')?.met).toBe(false);
  });

  test('runtime era repricing never rewrites authored scenario contracts', () => {
    for (const definition of REBUILD_RUSH_SCENARIOS) {
      const state = createUniverseState({
        setup: setup(definition.id),
        catalog,
        runId: `run-reprice-${definition.id}`,
        runSeed: RUN_SEED,
        nowIso: NOW,
      });
      const before = state.players.map((player) => player.contract.salaryDollars);
      const driver = createUniverseRuntimeDriver(state);
      driver.prepare?.(state);
      expect(state.players.map((player) => player.contract.salaryDollars)).toEqual(before);
    }
    // Generational Debt's premise is the payroll itself: it must still be a
    // deep-tax number after the production driver's first prepare pass.
    const debt = createUniverseState({
      setup: setup('generational-debt'),
      catalog,
      runId: 'run-reprice-debt',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    createUniverseRuntimeDriver(debt).prepare?.(debt);
    const payroll = debt.players
      .filter((player) => player.teamId === debt.userTeamId)
      .reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    expect(payroll).toBeGreaterThan(175_000_000);
    expect(debt.players.find((player) => player.displayName === 'Max Outlaw')?.contract.salaryDollars).toBe(43_500_000);
  });

  test('Five-Foot Franchise has no traditional bigs and legal emergency coverage', () => {
    const state = createUniverseState({ setup: setup('five-foot-franchise'), catalog, runId: 'run-ff', runSeed: RUN_SEED, nowIso: NOW });
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    expect(Math.max(...roster.map((player) => player.heightInches ?? 0))).toBe(74);
    expect(roster.find((player) => player.displayName === 'Tiny Towers')?.summaryRatings.overallRating).toBe(86);
    const covered = new Set(roster.flatMap((player) => player.positions.playable));
    for (const position of ['PG', 'SG', 'SF', 'PF', 'C']) expect(covered.has(position as never)).toBe(true);
    expect(state.challenge?.objectives.find((objective) => objective.id === 'retain-tiny')?.met).toBe(true);
    // Fixture catalog has 5 own picks plus Sacramento's 2028 first; the
    // shipped 30-team catalog also includes Washington and New Orleans (8).
    expect(state.challenge?.baseline.firstRoundPickCount).toBe(6);
    const bigMike = roster.find((player) => player.displayName === 'Big Mike')!;
    expect(bigMike.heightInches).toBe(74);
  });

  test('locked settings are enforced in setup and in live + legacy settings commands', () => {
    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    expect(() =>
      createUniverseState({
        setup: universeSetupSchema.parse({
          kind: 'hot-seat',
          scenarioId: 'start-with-nothing',
          settings: { ...definition.lockedSettings, fatigueAccumulation: 100 },
        }),
        catalog,
        runId: 'run-locked-setup',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow(/locked/);
    const state = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-locked', runSeed: RUN_SEED, nowIso: NOW });
    const settingsResult = applyUniverseCommand(
      state,
      command(state, { type: 'set-hot-seat-universe-settings', settings: { fatigueAccumulation: 100 } }),
      env(),
    );
    expect(settingsResult.result.status).toBe('rejected');
    expect(settingsResult.result.rejection?.code).toBe('settings-locked');
    const healthResult = applyUniverseCommand(state, command(state, { type: 'set-hot-seat-health-settings', injuryFrequency: 150 }), env());
    expect(healthResult.result.status).toBe('rejected');
    expect(healthResult.result.rejection?.code).toBe('settings-locked');
    // Coaching controls remain available.
    const coachingResult = applyUniverseCommand(
      state,
      command(state, { type: 'set-hot-seat-coaching', trainingIntensity: 'heavy' }),
      env(),
    );
    expect(coachingResult.result.status).toBe('accepted');
    // Scenario content updates never silently alter an existing attempt.
    const staleVersion = structuredClone(state);
    staleVersion.challenge!.contentVersion = 99;
    const staleResult = applyUniverseCommand(
      staleVersion,
      command(staleVersion, { type: 'set-hot-seat-coaching', trainingIntensity: 'light' }),
      env(),
    );
    expect(staleResult.result.status).toBe('rejected');
    expect(staleResult.result.rejection?.code).toBe('challenge-version-unsupported');
  });
});

describe('Rebuild Rush lifecycle + grading', () => {
  test('completion freezes when mandatory objectives are met, then continues ungraded without changing the result', () => {
    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    let state = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-complete', runSeed: RUN_SEED, nowIso: NOW });
    synthesizeSeason(state, 46, true);
    const reconciled = reconcileRebuildRushState(state, definition);
    expect(reconciled.completed).toBe(true);
    expect(state.status).toBe('completed');
    expect(state.challenge?.frozenResult?.grade).toBeTruthy();
    expect(state.challenge?.frozenResult?.objectives.every((objective) => objective.met)).toBe(true);
    expect(universeStateSchema.parse(state)).toEqual(state);
    expect(() => buildHotSeatOutcomeView(state)).not.toThrow();
    expect(() => buildHotSeatSeatOutlook(state)).not.toThrow();
    expect(buildHotSeatOutcomeView(state).challengeResult?.grade).toBe(state.challenge?.frozenResult?.grade);
    const frozen = structuredClone(state.challenge?.frozenResult);
    // Commands are blocked until the player opts into ungraded continuation.
    const blocked = applyUniverseCommand(state, command(state, { type: 'set-hot-seat-coaching', trainingIntensity: 'light' }), env());
    expect(blocked.result.status).toBe('rejected');
    const continued = applyUniverseCommand(state, command(state, { type: 'continue-hot-seat-run' }), env());
    expect(continued.result.status).toBe('accepted');
    state = continued.state;
    expect(state.status).toBe('continued');
    expect(state.challenge?.frozenResult).toEqual(frozen);
    expect(universeStateSchema.parse(state)).toEqual(state);
    const moved = applyUniverseCommand(state, command(state, { type: 'set-hot-seat-coaching', trainingIntensity: 'light' }), env());
    expect(moved.result.status).toBe('accepted');
    expect(moved.state.challenge?.frozenResult).toEqual(frozen);
  });

  test('milestones persist when later seasons regress and open-ended runs pass season four', () => {
    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    const state = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-open', runSeed: RUN_SEED, nowIso: NOW });
    synthesizeSeason(state, 46, false);
    state.playoffs!.userFinish = 'first-round';
    reconcileRebuildRushState(state, definition);
    const win45 = state.challenge?.objectives.find((objective) => objective.id === 'win-45');
    // 46 wins met the win-45 milestone even though the series was not won.
    expect(win45?.met).toBe(true);
    // Pass the legacy 4-season clock: advanceUniverseNextSeason must not freeze the challenge.
    state.history = Array.from({ length: 4 }, (_, index) => ({
      seasonKey: seasonKeySchema.parse(`${String(2022 + index)}-${String(2023 + index).slice(2)}`),
      seasonYear: 2022 + index,
      championTeamId: null,
      championTeamName: null,
      userTeamId: state.userTeamId,
      userRegularWins: 20,
      userRegularLosses: 62,
      userPlayoffFinish: 'missed' as const,
      standings: [],
      playoffs: null,
      awards: [],
      leaders: [],
      retirements: [],
    }));
    state.challenge!.seasonLog = state.history.map((archive) => ({
      seasonKey: archive.seasonKey,
      seasonYear: archive.seasonYear,
      wins: archive.userRegularWins,
      losses: archive.userRegularLosses,
      playoffFinish: 'missed',
      playoffBerth: false,
      seriesWins: 0,
      titles: 0,
      champion: false,
      belowTax: true,
      belowCap: true,
      payrollDollars: 30_000_000,
      salaryCapDollars: 125_000_000,
      taxLineDollars: 140_000_000,
      reboundingRank: 20,
      reboundingAverage: 42,
      headline: '20-62, missed playoffs',
    }));
    state.seasonYear = 2026;
    state.seasonKey = seasonKeySchema.parse('2026-27');
    state.header.startedSeasonYear = 2022;
    const afterProgression = reconcileRebuildRushState(state, definition);
    expect(afterProgression.completed).toBe(false);
    const tracker = buildRebuildRushTracker(state, definition);
    expect(tracker?.seasonsTaken).toBe(5);
    expect(tracker?.speedPoints).toBeLessThan(tracker?.speedMaxPoints ?? 0);
  });

  test('maximum grade is attainable and grade boundaries match the rubric', () => {
    expect(rebuildRushGradeForScore(100)).toBe('S+');
    expect(rebuildRushGradeForScore(97)).toBe('S+');
    expect(rebuildRushGradeForScore(96.9)).toBe('S');
    expect(rebuildRushGradeForScore(90)).toBe('S');
    expect(rebuildRushGradeForScore(89.9)).toBe('A');
    expect(rebuildRushGradeForScore(80)).toBe('A');
    expect(rebuildRushGradeForScore(79.9)).toBe('B');
    expect(rebuildRushGradeForScore(70)).toBe('B');
    expect(rebuildRushGradeForScore(60)).toBe('C');
    expect(rebuildRushGradeForScore(50)).toBe('D');
    expect(rebuildRushGradeForScore(49.9)).toBe('F');

    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    const state = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-max', runSeed: RUN_SEED, nowIso: NOW });
    const challenge = state.challenge as RebuildRushChallengeState;
    for (const bonus of challenge.bonuses) {
      bonus.earned = true;
      bonus.earnedSeasonKey = state.seasonKey;
    }
    // Manufacture a maxed draft-development profile: one 85 OVR builder + 3 drafted 70+ rotation pieces.
    const templatePlayer = state.players.find((player) => player.teamId === state.userTeamId)!;
    const draftedPlayers = Array.from({ length: 3 }, (_, index) => ({
      ...templatePlayer,
      playerId: playerIdSchema.parse(`rr-drafted-max-${String(index)}`),
      playerVersionId: playerVersionId(
        playerIdSchema.parse(`rr-drafted-max-${String(index)}`),
        state.userTeamId,
        'rebuild-rush',
        state.seasonKey,
      ),
      displayName: `Drafted Star ${String(index + 1)}`,
      teamId: state.userTeamId,
      summaryRatings: { ...templatePlayer.summaryRatings, overallRating: index === 0 ? 85 : 74 },
      draftYear: 2026,
      contract: { ...templatePlayer.contract, salaryDollars: 2_500_000, yearsRemaining: 2 },
    }));
    state.players.push(...draftedPlayers);
    for (const [index, player] of draftedPlayers.entries()) {
      state.gmLedger.push({
        kind: 'draft-pick',
        entryId: `rr-max-draft-${String(index)}`,
        seasonKey: state.seasonKey,
        pickId: `rr-max-pick-${String(index)}`,
        pickNumber: index + 1,
        round: 1,
        prospectId: player.playerId,
        prospectName: player.displayName,
        teamId: state.userTeamId,
        teamName: 'DET Club',
        trueOverall: player.summaryRatings.overallRating,
        scoutedOverall: player.summaryRatings.overallRating,
        note: 'max test',
      });
    }
    const timelineEntry: RebuildRushTimelineEntry = {
      seasonKey: state.seasonKey,
      seasonYear: state.seasonYear,
      wins: 60,
      losses: 22,
      playoffFinish: 'champion',
      playoffBerth: true,
      seriesWins: 4,
      titles: 1,
      champion: true,
      belowTax: true,
      belowCap: true,
      payrollDollars: 100_000_000,
      salaryCapDollars: 125_000_000,
      taxLineDollars: 140_000_000,
      reboundingRank: 5,
      reboundingAverage: 47,
      headline: '60-22, NBA champion',
    };
    const after = buildRebuildRushSnapshot(state, challenge);
    const result = buildRebuildRushResult({ state, definition, challenge, timeline: [timelineEntry], seasonsTaken: 1, after });
    expect(result.score).toBe(100);
    expect(result.grade).toBe('S+');
    expect(result.categories.every((category) => category.points === category.maxPoints)).toBe(true);
    expect(result.bonuses.every((bonus) => bonus.earned)).toBe(true);
    expect(result.bonuses.every((bonus) => bonus.status === 'earned')).toBe(true);
  });

  test('same-season combined objectives, clean contract bonuses and financial recovery grade work together', () => {
    const definition = rebuildRushScenarioDefinition('generational-debt');
    const state = createUniverseState({ setup: setup('generational-debt'), catalog, runId: 'run-debt', runSeed: RUN_SEED, nowIso: NOW });
    // Wipe the bad money from the books and win big.
    state.players = state.players.map((player) => ({
      ...player,
      contract: player.teamId === state.userTeamId ? { ...player.contract, salaryDollars: 1_000_000 } : player.contract,
    }));
    state.gmLedger.push({
      kind: 'trade',
      entryId: 'rr-clean-deal',
      seasonKey: state.seasonKey,
      partnerTeamId: franchiseIdSchema.parse('heat'),
      partnerTeamName: 'MIA Club',
      outgoingPlayerNames: ['Max Outlaw'],
      incomingPlayerNames: [],
      outgoingAssetLabels: [],
      incomingAssetLabels: ['2031 2nd-round pick (unprotected)'],
      netValueGain: 2,
      note: 'Moved Max Outlaw without attaching draft assets.',
    });
    synthesizeSeason(state, 50, true);
    const first = reconcileRebuildRushState(state, definition);
    expect(first.completed).toBe(false); // still only two own firsts
    const objectives = new Map(state.challenge!.objectives.map((objective) => [objective.id, objective]));
    expect(objectives.get('below-tax')?.met).toBe(true);
    expect(objectives.get('winning-record')?.met).toBe(true);
    expect(objectives.get('series-below-tax')?.met).toBe(true);
    expect(objectives.get('three-firsts')?.met).toBe(false);
    expect(state.challenge!.bonuses.find((bonus) => bonus.id === 'return-on-investment')?.earned).toBe(true);
    // Day One/No Bailout are current-state/continuous; they show on track until completion.
    expect(state.challenge!.bonuses.find((bonus) => bonus.id === 'no-bailout')?.earned).toBe(false);
    // Acquire a third first-round pick in the next five drafts.
    state.draftAssets = state.draftAssets.map((asset) =>
      asset.kind === 'pick' && asset.originalTeamId === 'lakers' && asset.draftYear === 2027
        ? { ...asset, ownerTeamId: state.userTeamId }
        : asset,
    );
    const second = reconcileRebuildRushState(state, definition);
    expect(second.completed).toBe(true);
    expect(state.status).toBe('completed');
    const result = state.challenge!.frozenResult!;
    expect(result.categories.find((category) => category.metric === 'financial-recovery')?.points).toBeGreaterThan(10);
    expect(result.categories.find((category) => category.metric === 'draft-pick-capital')?.points).toBe(6);
    expect(result.bonuses.find((bonus) => bonus.id === 'return-on-investment')?.earned).toBe(true);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('draft-night trade audit catches first-round pick bailouts and clean bad-contract exits', () => {
    const definition = rebuildRushScenarioDefinition('generational-debt');
    const bailout = createUniverseState({
      setup: setup('generational-debt'),
      catalog,
      runId: 'run-audit-1',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    recordRebuildRushTradeAudit(bailout, bailout, {
      type: 'execute-hot-seat-draft-trade',
      proposal: {
        sides: [
          { teamId: bailout.userTeamId, playerIds: [], assetIds: ['pick-suns-2028-r1'] },
          { teamId: franchiseIdSchema.parse('lakers'), playerIds: [], assetIds: [] },
        ],
      },
    } as unknown as UniverseCommand);
    reconcileRebuildRushState(bailout, definition);
    expect(bailout.challenge!.restrictions.find((entry) => entry.id === 'no-bailout')?.violated).toBe(true);
    expect(bailout.challenge!.bonuses.find((entry) => entry.id === 'no-bailout')?.earned).toBe(false);
    expect(bailout.challenge!.bonuses.find((entry) => entry.id === 'no-bailout')?.status).toBe('permanently-missed');

    const clean = createUniverseState({ setup: setup('generational-debt'), catalog, runId: 'run-audit-2', runSeed: RUN_SEED, nowIso: NOW });
    const maxOutlaw = clean.players.find((player) => player.displayName === 'Max Outlaw')!;
    recordRebuildRushTradeAudit(clean, clean, {
      type: 'execute-hot-seat-draft-trade',
      proposal: {
        sides: [
          { teamId: clean.userTeamId, playerIds: [maxOutlaw.playerId], assetIds: [] },
          { teamId: franchiseIdSchema.parse('lakers'), playerIds: [], assetIds: [] },
        ],
      },
    } as unknown as UniverseCommand);
    reconcileRebuildRushState(clean, definition);
    expect(clean.challenge!.bonuses.find((entry) => entry.id === 'return-on-investment')?.earned).toBe(true);
    expect(clean.challenge!.restrictions.find((entry) => entry.id === 'no-bailout')?.violated).toBe(false);
  });

  test('personal record schema accepts a completed Rebuild Rush record and preserves legacy shape', () => {
    const parsed = rebuildRushPersonalRecordSchema.parse({
      attempts: 2,
      completions: 1,
      attemptRunIds: ['run-1', 'run-2'],
      completedRunIds: ['run-2'],
      bestResult: null,
      fastest: null,
      earnedBonusIds: ['day-one'],
      bestSeasonRecord: { wins: 46, losses: 36, seasonKey: '2027-28', runId: 'run-2' },
      championships: 0,
      updatedAtIso: NOW,
    });
    expect(parsed.attempts).toBe(2);
    const longCompletion = rebuildRushPersonalRecordSchema.parse({
      ...parsed,
      fastest: { seasonsTaken: 65, completedSeasonKey: '2090-91', runId: 'run-long', score: 42, grade: 'F' },
    });
    expect(longCompletion.fastest?.seasonsTaken).toBe(65);
    expect(rebuildRushScenarioDefinitionOrNull('start-with-nothing')?.id).toBe('start-with-nothing');
    expect(rebuildRushScenarioDefinitionOrNull('okc-2012')).toBeNull();
  });

  test('minimum-rated roster survives a full simulated season, draft, offseason and progression', () => {
    let state = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-safety', runSeed: RUN_SEED, nowIso: NOW });
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    expect(buildRebuildRushUserRoster(rebuildRushScenarioDefinition('start-with-nothing')).length).toBe(12);
    expect(roster.every((player) => player.summaryRatings.overallRating <= 23)).toBe(true);
    const e = env();
    // Real floor-rated game simulation must remain schema-valid and accounting-safe.
    const played = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-regular', slots: 2 }), e);
    expect(played.result.status).toBe('accepted');
    state = universeStateSchema.parse(played.state);
    expect(state.season.games.length).toBeGreaterThan(0);
    synthesizeSeason(state, 12, false);
    let result = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-playoffs', finish: true }), e);
    // phase already playoffs; finishing playoffs transitions to lottery-and-draft
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    expect(state.phase).toBe('lottery-and-draft');
    // Run the draft, offseason and progression with the league's worst roster.
    result = applyUniverseCommand(state, command(state, { type: 'run-hot-seat-draft' }), e);
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    result = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-offseason' }), e);
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    if (state.phase === 'options-extensions-fa') {
      result = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-offseason' }), e);
      expect(result.result.status).toBe('accepted');
      state = universeStateSchema.parse(result.state);
    }
    result = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-progression' }), e);
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    result = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-next-season' }), e);
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    expect(state.seasonYear).toBe(2027);
    expect(state.challenge?.frozenResult).toBeNull();
    // Presentation views must stay parseable with 20-overall players in the pool.
    expect(() => buildUniversePatienceBoard(state)).not.toThrow();
    expect(() => universeTradeBlock(state)).not.toThrow();
    expect(() => universeOffseasonBoard(state)).not.toThrow();
  });
});

function timelineEntryFor(seasonYear: number, overrides: Partial<RebuildRushTimelineEntry> = {}): RebuildRushTimelineEntry {
  const seasonKey = seasonKeySchema.parse(`${String(seasonYear)}-${String(seasonYear + 1).slice(2)}`);
  return {
    seasonKey,
    seasonYear,
    wins: 25,
    losses: 57,
    playoffFinish: 'missed',
    playoffBerth: false,
    seriesWins: 0,
    titles: 0,
    champion: false,
    belowTax: false,
    belowCap: false,
    payrollDollars: 130_000_000,
    salaryCapDollars: 125_000_000,
    taxLineDollars: 140_000_000,
    reboundingRank: 30,
    reboundingAverage: 40,
    headline: '25-57, missed playoffs',
    ...overrides,
  };
}

function reloaded(state: UniverseState): UniverseState {
  return universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
}

describe('Rebuild Rush audit regressions', () => {
  test('Five-Foot is balanced across seeded full seasons and keeps its short, interior-poor identity', () => {
    const initial = createUniverseState({
      setup: setup('five-foot-franchise'),
      catalog,
      runId: 'run-ff-balance-init',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const roster = initial.players.filter((player) => player.teamId === initial.userTeamId);
    const byName = new Map(roster.map((player) => [player.displayName, player]));
    expect(byName.get('Tiny Towers')?.summaryRatings.overallRating).toBe(86);
    expect(byName.get('Shorty Buckets')?.summaryRatings.overallRating).toBe(82);
    expect(byName.get('Skip Legday')?.summaryRatings.overallRating).toBe(79);
    expect(byName.get('Archie Handles')?.summaryRatings.overallRating).toBe(76);
    expect(byName.get('Big Mike')?.summaryRatings.overallRating).toBe(73);
    expect(byName.get('Big Mike')?.heightInches).toBe(74);
    for (const player of roster) {
      expect(player.detailedRatings.interiorDefense).toBeLessThanOrEqual(45);
      expect(Math.max(player.detailedRatings.offensiveRebound, player.detailedRatings.defensiveRebound)).toBeLessThanOrEqual(45);
    }

    for (const seedText of ['ff-balance-1', 'ff-balance-2', 'ff-balance-3']) {
      let state = createUniverseState({
        setup: setup('five-foot-franchise'),
        catalog,
        runId: `run-${seedText}`,
        runSeed: seedSchema.parse(seedFromString(seedText)),
        nowIso: NOW,
      });
      const e = env();
      for (let guard = 0; guard < 12 && state.phase === 'regular-season'; guard += 1) {
        const regular = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-regular', slots: 10 }), e);
        expect(regular.result.status).toBe('accepted');
        state = universeStateSchema.parse(regular.state);
      }
      expect(state.phase).toBe('playoffs');
      const playoffs = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-playoffs', finish: true }), e);
      expect(playoffs.result.status).toBe('accepted');
      state = universeStateSchema.parse(playoffs.state);
      const log = state.challenge?.seasonLog[state.challenge.seasonLog.length - 1];
      expect(log).toBeDefined();
      expect(log!.losses).toBeGreaterThan(log!.wins);
      expect(log!.wins).toBeLessThan(45);
      expect(state.playoffs?.championTeamId).not.toBe(state.userTeamId);
      expect(log!.reboundingRank).toBe(state.teams.length);
      expect(log!.reboundingAverage ?? 99).toBeLessThan(42);
      expect(state.status).toBe('active');
      expect(state.challenge?.frozenResult).toBeNull();
    }
  }, 20_000);

  test('protected retained players cannot be traded or waived and survive retirement and career-ending injuries', () => {
    const state = createUniverseState({
      setup: setup('five-foot-franchise'),
      catalog,
      runId: 'run-protected',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const tiny = state.players.find((player) => player.teamId === state.userTeamId && player.displayName === 'Tiny Towers')!;
    expect(rebuildRushProtectedPlayers(state).map((entry) => entry.playerId)).toContain(tiny.playerId);

    const partnerTeamId = state.teams.find((team) => team.teamId !== state.userTeamId)!.teamId;
    const partnerPlayer = state.players.find((player) => player.teamId === partnerTeamId)!;
    const trade = applyUniverseCommand(
      state,
      command(state, {
        type: 'execute-hot-seat-trade',
        proposal: {
          sides: [
            { teamId: state.userTeamId, playerIds: [tiny.playerId], assetIds: [] },
            { teamId: partnerTeamId, playerIds: [partnerPlayer.playerId], assetIds: [] },
          ],
        },
      }),
      env(),
    );
    expect(trade.result.status).toBe('rejected');
    expect(trade.result.rejection?.code).toBe('challenge-player-protected');
    expect(trade.result.rejection?.message).toContain('Tiny Towers');
    expect(state.players.find((player) => player.playerId === tiny.playerId)?.teamId).toBe(state.userTeamId);

    const waived = applyUniverseCommand(
      state,
      command(state, { type: 'waive-hot-seat-player', playerId: tiny.playerId, negotiated: false }),
      env(),
    );
    expect(waived.result.status).toBe('rejected');
    expect(waived.result.rejection?.code).toBe('challenge-player-protected');
    expect(waived.result.rejection?.message).toContain('Tiny Towers');

    const injured = structuredClone(state);
    injured.phase = 'progression-and-retirements';
    const injuryHealth = injured.season.health[injured.userTeamId] ?? { teamId: injured.userTeamId, players: {}, trainingLoad: 20 };
    injured.season.health[injured.userTeamId] = injuryHealth;
    injuryHealth.players[tiny.playerId] = {
      ...emptyUniversePlayerHealth(tiny.playerId),
      careerEnding: true,
      injuryLabel: 'ACL tear',
      injurySeverity: 'season-ending',
      injuryGamesRemaining: 80,
    };
    const injuryRun = advanceUniverseProgression(injured);
    expect(injuryRun.retirements.some((entry) => entry.playerId === tiny.playerId)).toBe(false);
    expect(injured.players.some((player) => player.playerId === tiny.playerId)).toBe(true);
    expect(injured.season.health[injured.userTeamId]?.players[tiny.playerId]?.careerEnding).toBeUndefined();

    const aging = structuredClone(state);
    aging.phase = 'progression-and-retirements';
    aging.players.find((player) => player.playerId === tiny.playerId)!.age = 45;
    const agingRun = advanceUniverseProgression(aging);
    expect(agingRun.retirements.some((entry) => entry.playerId === tiny.playerId)).toBe(false);
    expect(aging.players.some((player) => player.playerId === tiny.playerId)).toBe(true);

    const control = structuredClone(aging);
    control.challenge = undefined;
    const controlRun = advanceUniverseProgression(control);
    expect(controlRun.retirements.some((entry) => entry.playerId === tiny.playerId)).toBe(true);
  });

  test('completion timing is identical for incremental and batch playoff simulation', () => {
    let base = createUniverseState({ setup: setup('start-with-nothing'), catalog, runId: 'run-timing', runSeed: RUN_SEED, nowIso: NOW });
    const e = env();
    for (let guard = 0; guard < 12 && base.phase === 'regular-season'; guard += 1) {
      const regular = applyUniverseCommand(base, command(base, { type: 'advance-hot-seat-regular', slots: 10 }), e);
      expect(regular.result.status).toBe('accepted');
      base = universeStateSchema.parse(regular.state);
    }
    expect(base.phase).toBe('playoffs');
    expect(rebuildRushDefersCompletion(base)).toBe(true);
    const markMandatoryMet = (snapshot: UniverseState): UniverseState => {
      const next = structuredClone(snapshot);
      next.challenge!.objectives = next.challenge!.objectives.map((objective) => ({
        ...objective,
        met: true,
        value: Math.max(objective.value, objective.target),
        detail: 'Test checkpoint met.',
        achievedSeasonKey: next.seasonKey,
      }));
      return next;
    };

    const batch = markMandatoryMet(base);
    const batchOut = applyUniverseCommand(batch, command(batch, { type: 'advance-hot-seat-playoffs', finish: true }), env());
    expect(batchOut.result.status).toBe('accepted');
    const batchDone = universeStateSchema.parse(batchOut.state);
    expect(batchDone.status).toBe('completed');
    expect(batchDone.challenge?.frozenResult).not.toBeNull();
    expect(batchDone.phase).toBe('lottery-and-draft');

    let incremental = markMandatoryMet(base);
    let sawDeferredMidPlayoffs = false;
    for (let guard = 0; guard < 80 && incremental.status === 'active'; guard += 1) {
      const step = applyUniverseCommand(incremental, command(incremental, { type: 'advance-hot-seat-playoffs', maxGames: 3 }), env());
      expect(step.result.status).toBe('accepted');
      incremental = universeStateSchema.parse(step.state);
      if (incremental.phase === 'playoffs' && incremental.playoffs?.championTeamId === null) {
        sawDeferredMidPlayoffs = true;
        expect(incremental.status).toBe('active');
        expect(incremental.challenge?.frozenResult).toBeNull();
      }
    }
    expect(sawDeferredMidPlayoffs).toBe(true);
    expect(incremental.status).toBe('completed');
    expect(incremental.challenge?.frozenResult).toEqual(batchDone.challenge?.frozenResult);
    expect(incremental.challenge?.seasonLog).toEqual(batchDone.challenge?.seasonLog);
  }, 20_000);

  test('Homegrown and draft-development only count drafted players on your roster, while earned Homegrown persists', () => {
    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    let state = createUniverseState({
      setup: setup('start-with-nothing'),
      catalog,
      runId: 'run-homegrown',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const template = state.players.find((player) => player.teamId === state.userTeamId)!;
    const opponentTeamId = state.teams.find((team) => team.teamId !== state.userTeamId)!.teamId;
    const makeDrafted = (index: number, overall: number, teamId: string) => {
      const playerId = playerIdSchema.parse(`rr-homegrown-${String(index)}`);
      return {
        ...template,
        playerId,
        playerVersionId: playerVersionId(playerId, franchiseIdSchema.parse(teamId), 'rebuild-rush', state.seasonKey),
        displayName: `Drafted ${String(index)}`,
        teamId: franchiseIdSchema.parse(teamId),
        summaryRatings: { ...template.summaryRatings, overallRating: overall, offenseRating: overall, defenseRating: overall },
        draftYear: 2026,
        contract: { ...template.contract, salaryDollars: 2_500_000, yearsRemaining: 2 },
      };
    };
    const drafted = [makeDrafted(1, 85, opponentTeamId), makeDrafted(2, 74, opponentTeamId), makeDrafted(3, 71, opponentTeamId)];
    state.players.push(...drafted);
    for (const [index, player] of drafted.entries()) {
      state.gmLedger.push({
        kind: 'draft-pick',
        entryId: `rr-homegrown-draft-${String(index)}`,
        seasonKey: state.seasonKey,
        pickId: `rr-homegrown-pick-${String(index)}`,
        pickNumber: index + 1,
        round: 1,
        prospectId: player.playerId,
        prospectName: player.displayName,
        teamId: state.userTeamId,
        teamName: 'DET Club',
        trueOverall: player.summaryRatings.overallRating,
        scoutedOverall: player.summaryRatings.overallRating,
        note: 'homegrown test',
      });
    }
    reconcileRebuildRushState(state, definition);
    expect(rebuildRushDraftedPlayerSummary(state)).toEqual({ bestOverall: 0, bestName: null, rotationCount: 0 });
    expect(state.challenge!.bonuses.find((bonus) => bonus.id === 'homegrown')?.earned).toBe(false);
    expect(state.challenge!.bonuses.find((bonus) => bonus.id === 'homegrown')?.status).toBe('unmet');

    state = structuredClone(state);
    state.players = state.players.map((player) =>
      drafted.some((entry) => entry.playerId === player.playerId) ? { ...player, teamId: state.userTeamId } : player,
    );
    reconcileRebuildRushState(state, definition);
    expect(rebuildRushDraftedPlayerSummary(state)).toEqual({ bestOverall: 85, bestName: 'Drafted 1', rotationCount: 3 });
    const earned = state.challenge!.bonuses.find((bonus) => bonus.id === 'homegrown')!;
    expect(earned.earned).toBe(true);
    expect(earned.status).toBe('earned');
    expect(earned.value).toBe(85);
    const earnedSeasonKey = earned.earnedSeasonKey;

    state = structuredClone(state);
    state.players = state.players.map((player) =>
      player.playerId === drafted[0]!.playerId ? { ...player, teamId: franchiseIdSchema.parse(opponentTeamId) } : player,
    );
    reconcileRebuildRushState(state, definition);
    expect(rebuildRushDraftedPlayerSummary(state)).toEqual({ bestOverall: 74, bestName: 'Drafted 2', rotationCount: 2 });
    const persisted = state.challenge!.bonuses.find((bonus) => bonus.id === 'homegrown')!;
    expect(persisted.earned).toBe(true);
    expect(persisted.status).toBe('earned');
    expect(persisted.value).toBe(85);
    expect(persisted.earnedSeasonKey).toBe(earnedSeasonKey);
    expect(persisted.detail).toContain('85 OVR');

    const after = buildRebuildRushSnapshot(state, state.challenge!);
    const result = buildRebuildRushResult({
      state,
      definition,
      challenge: state.challenge!,
      timeline: [buildRebuildRushTimelineEntry(state)],
      seasonsTaken: 1,
      after,
    });
    const development = result.categories.find((category) => category.metric === 'draft-development')!;
    expect(development.points).toBeLessThan(20);
    expect(development.detail).toContain('2 drafted 70+');
    expect(result.bonuses.find((bonus) => bonus.id === 'homegrown')?.status).toBe('earned');
  });

  test('playoff-series-below-tax only evaluates finalized season snapshots, not live payroll', () => {
    const definition = rebuildRushScenarioDefinition('generational-debt');
    const state = createUniverseState({
      setup: setup('generational-debt'),
      catalog,
      runId: 'run-financial-timing',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    state.players = state.players.map((player) => ({
      ...player,
      contract: player.teamId === state.userTeamId ? { ...player.contract, salaryDollars: 1_000_000 } : player.contract,
    }));
    synthesizeSeason(state, 50, false);
    state.playoffs!.championTeamId = null;
    state.playoffs!.userFinish = null;
    reconcileRebuildRushState(state, definition);
    const before = state.challenge!.objectives.find((objective) => objective.id === 'series-below-tax')!;
    expect(before.met).toBe(false);
    expect(before.detail).toContain('no finalized below-tax season yet');

    state.playoffs!.championTeamId = state.teams.find((team) => team.teamId !== state.userTeamId)!.teamId;
    reconcileRebuildRushState(state, definition);
    const after = state.challenge!.objectives.find((objective) => objective.id === 'series-below-tax')!;
    expect(after.met).toBe(true);
    expect(after.detail).toContain('below the tax');
    expect(after.achievedSeasonKey).toBe(state.seasonKey);
  });

  test('oversized season logs and result timelines remain valid beyond 60 seasons with full evidence', () => {
    const definition = rebuildRushScenarioDefinition('five-foot-franchise');
    const state = createUniverseState({ setup: setup('five-foot-franchise'), catalog, runId: 'run-long', runSeed: RUN_SEED, nowIso: NOW });
    const seasons = Array.from({ length: 65 }, (_, index) => {
      const year = 2026 + index;
      if (index === 0) {
        return timelineEntryFor(year, {
          wins: 70,
          losses: 12,
          playoffFinish: 'champion',
          playoffBerth: true,
          seriesWins: 4,
          titles: 1,
          champion: true,
          belowTax: true,
          belowCap: true,
          payrollDollars: 100_000_000,
          reboundingRank: 1,
          reboundingAverage: 50,
          headline: '70-12, NBA champion',
        });
      }
      return timelineEntryFor(year);
    });
    state.header.startedSeasonYear = 2026;
    state.seasonYear = 2090;
    state.seasonKey = seasonKeySchema.parse('2090-91');
    state.challenge!.seasonLog = seasons;
    expect(rebuildRushChallengeStateSchema.parse(state.challenge).seasonLog).toHaveLength(65);
    expect(universeStateSchema.parse(state).challenge?.seasonLog).toHaveLength(65);

    const tracker = buildRebuildRushTracker(state, definition);
    expect(tracker?.seasonsTaken).toBe(65);
    expect(tracker?.speedPoints).toBe(0);
    const outlook = buildHotSeatSeatOutlook(state);
    expect(outlook.seasonIndex).toBe(65);

    const after = buildRebuildRushSnapshot(state, state.challenge!);
    const result = buildRebuildRushResult({ state, definition, challenge: state.challenge!, timeline: seasons, seasonsTaken: 65, after });
    expect(rebuildRushResultSchema.parse(result).timeline).toHaveLength(65);
    expect(result.timeline).toHaveLength(65);
    expect(result.timeline[0]?.seasonKey).toBe(seasons[0]?.seasonKey);
    expect(result.categories.find((category) => category.metric === 'speed')?.points).toBe(0);
    const playoffPerformance = result.categories.find((category) => category.metric === 'playoff-run')!;
    expect(playoffPerformance.points).toBe(25);
    expect(playoffPerformance.detail).toContain('NBA championship');
    expect(playoffPerformance.detail).toContain('2026-27');
    expect(result.categories.find((category) => category.metric === 'roster-balance-rebounding')?.detail).toContain('#1');
  });

  test('active attempts resolve exact content versions and archived definitions', () => {
    const current = rebuildRushScenarioDefinition('start-with-nothing');
    const archived = { ...structuredClone(current), contentVersion: 99, title: 'Archived Rules' };
    const resolvedArchived = resolveRebuildRushAttemptDefinition({
      scenarioId: current.id,
      contentVersion: 99,
      currentDefinitions: [current],
      archivedDefinitions: [archived],
    });
    expect(resolvedArchived?.title).toBe('Archived Rules');
    expect(
      resolveRebuildRushAttemptDefinition({
        scenarioId: current.id,
        contentVersion: current.contentVersion,
        currentDefinitions: [current],
        archivedDefinitions: [archived],
      })?.title,
    ).toBe(current.title);
    expect(
      resolveRebuildRushAttemptDefinition({
        scenarioId: current.id,
        contentVersion: 777,
        currentDefinitions: [current],
        archivedDefinitions: [archived],
      }),
    ).toBeNull();
    expect(rebuildRushDefinitionForAttempt(current.id, current.contentVersion)?.id).toBe(current.id);
    expect(rebuildRushDefinitionForAttempt(current.id, 777)).toBeNull();

    const stale = createUniverseState({
      setup: setup('start-with-nothing'),
      catalog,
      runId: 'run-version',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    stale.challenge!.contentVersion = 777;
    expect(rebuildRushDefinitionForState(stale)).toBeNull();
    expect(rebuildRushProtectedPlayers(stale)).toEqual([]);
    expect(() => buildHotSeatOutcomeView(stale)).not.toThrow();
  });

  test('bonus statuses distinguish earned, on-track, unmet and permanently-missed outcomes', () => {
    const start = createUniverseState({
      setup: setup('start-with-nothing'),
      catalog,
      runId: 'run-bonus-status',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const initialStatuses = new Map(start.challenge!.bonuses.map((bonus) => [bonus.id, bonus.status]));
    expect(initialStatuses.get('day-one')).toBe('on-track');
    expect(initialStatuses.get('homegrown')).toBe('unmet');
    expect(initialStatuses.get('from-the-basement')).toBe('unmet');

    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    const withoutOriginals = structuredClone(start);
    const originalIds = new Set(withoutOriginals.challenge!.originalPlayers.map((player) => player.playerId as string));
    withoutOriginals.players = withoutOriginals.players.filter((player) => !originalIds.has(player.playerId));
    withoutOriginals.freeAgentPlayers = withoutOriginals.freeAgentPlayers.filter((player) => !originalIds.has(player.playerId));
    reconcileRebuildRushState(withoutOriginals, definition);
    const missedDayOne = withoutOriginals.challenge!.bonuses.find((bonus) => bonus.id === 'day-one')!;
    expect(missedDayOne.earned).toBe(false);
    expect(missedDayOne.status).toBe('permanently-missed');
    expect(missedDayOne.detail).toContain('No longer achievable');
  });

  test('genuine multi-season save/reload preserves challenge logs, version and locked rules', () => {
    const definition = rebuildRushScenarioDefinition('start-with-nothing');
    let state = createUniverseState({
      setup: setup('start-with-nothing'),
      catalog,
      runId: 'run-multiseason',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    for (let season = 1; season <= 2; season += 1) {
      const e = env();
      for (let guard = 0; guard < 12 && state.phase === 'regular-season'; guard += 1) {
        const regular = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-regular', slots: 10 }), e);
        expect(regular.result.status).toBe('accepted');
        state = universeStateSchema.parse(regular.state);
      }
      expect(state.phase).toBe('playoffs');
      let outcome = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-playoffs', finish: true }), e);
      expect(outcome.result.status).toBe('accepted');
      state = reloaded(outcome.state);
      expect(state.phase).toBe('lottery-and-draft');
      expect(state.challenge?.seasonLog.length).toBe(season);
      expect(state.challenge?.contentVersion).toBe(definition.contentVersion);
      expect(state.universeSettings).toEqual(definition.lockedSettings);

      outcome = applyUniverseCommand(state, command(state, { type: 'run-hot-seat-draft' }), e);
      expect(outcome.result.status).toBe('accepted');
      state = reloaded(outcome.state);
      outcome = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-offseason' }), e);
      expect(outcome.result.status).toBe('accepted');
      state = reloaded(outcome.state);
      if (state.phase === 'options-extensions-fa') {
        outcome = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-offseason' }), e);
        expect(outcome.result.status).toBe('accepted');
        state = reloaded(outcome.state);
      }
      outcome = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-progression' }), e);
      expect(outcome.result.status).toBe('accepted');
      state = reloaded(outcome.state);
      outcome = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-next-season' }), e);
      expect(outcome.result.status).toBe('accepted');
      state = reloaded(outcome.state);
      expect(state.seasonYear).toBe(2026 + season);
      expect(state.challenge?.frozenResult).toBeNull();
    }
    expect(state.challenge?.seasonLog).toHaveLength(2);
    expect(String(state.challenge?.baseline.seasonKey)).toBe('2026-27');
    expect(state.challenge?.scenarioId).toBe('start-with-nothing');
    expect(universeStateSchema.parse(state)).toEqual(state);
  }, 30_000);
});

describe('protected-player contract lifecycle', () => {
  function tinyOf(state: UniverseState) {
    return state.players.find((player) => player.teamId === state.userTeamId && player.displayName === 'Tiny Towers')!;
  }

  function fiveFoot(runId: string): UniverseState {
    return createUniverseState({ setup: setup('five-foot-franchise'), catalog, runId, runSeed: RUN_SEED, nowIso: NOW });
  }

  test('interactive free agency never loses an expiring protected player, across the season roll and into the next summer', () => {
    const state = fiveFoot('run-guarantee-interactive');
    const tiny = tinyOf(state);
    tiny.contract = { ...tiny.contract, yearsRemaining: 1, optionType: 'none' };
    state.phase = 'options-extensions-fa';

    const session = startUniverseOffseason(state);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(session.expiredPlayerIds).not.toContain(tiny.playerId);
    expect(session.freeAgents.some((fa) => fa.player.playerId === tiny.playerId)).toBe(false);
    expect(session.protectedRenewals).toHaveLength(1);
    expect(session.protectedRenewals?.[0]?.reason).toContain('Tiny Towers');
    expect(session.protectedRenewals?.[0]?.reason).toContain('automatically renews');
    expect(tinyOf(state).contract.yearsRemaining).toBe(1);
    expect(String(tinyOf(state).contract.signedSeasonKey)).toBe('2027-28');
    // Control: an unprotected expiring teammate really does reach free agency.
    const smidge = state.players.find((player) => player.displayName === 'Smidge Sanders');
    expect(session.freeAgents.some((fa) => fa.player.displayName === 'Smidge Sanders')).toBe(true);
    expect(smidge).toBeUndefined();

    for (const prompt of [...session.pendingOptions]) {
      decideUniverseOption(state, prompt.playerId as string, true);
    }
    for (let guard = 0; guard < 8 && !session.completed; guard += 1) {
      advanceUniverseOffseasonStep(state);
    }
    expect(session.completed).toBe(true);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(universeStateSchema.parse(state)).toEqual(state);

    state.phase = 'progression-and-retirements';
    advanceUniverseProgression(state);
    state.phase = 'next-season-setup';
    advanceUniverseNextSeason(state);
    expect(state.seasonYear).toBe(2027);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(tinyOf(state).contract.yearsRemaining).toBe(1);

    // The guarantee loops: the renewed deal is final-year again next summer.
    state.phase = 'options-extensions-fa';
    const secondSession = startUniverseOffseason(state);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(secondSession.protectedRenewals).toHaveLength(1);
    expect(secondSession.freeAgents.some((fa) => fa.player.playerId === tiny.playerId)).toBe(false);
    expect(universeStateSchema.parse(state)).toEqual(state);
  }, 20_000);

  test('delegated session and direct automated offseason both retain an expiring protected player', () => {
    const delegated = fiveFoot('run-guarantee-delegated');
    const delegatedTiny = tinyOf(delegated);
    delegatedTiny.contract = { ...delegatedTiny.contract, yearsRemaining: 1, optionType: 'none' };
    delegated.phase = 'options-extensions-fa';
    startUniverseOffseason(delegated);
    autoCompleteUniverseOffseason(delegated);
    expect(tinyOf(delegated).teamId).toBe(delegated.userTeamId);
    expect(delegated.offseason?.protectedRenewals?.length).toBeGreaterThanOrEqual(1);
    expect(delegated.freeAgentPlayers.some((player) => player.playerId === delegatedTiny.playerId)).toBe(false);
    expect(universeStateSchema.parse(delegated)).toEqual(delegated);

    const direct = fiveFoot('run-guarantee-direct');
    const directTiny = tinyOf(direct);
    directTiny.contract = { ...directTiny.contract, yearsRemaining: 1, optionType: 'none' };
    advanceUniverseOffseason(direct);
    expect(tinyOf(direct).teamId).toBe(direct.userTeamId);
    expect(tinyOf(direct).contract.yearsRemaining).toBeGreaterThanOrEqual(1);
    expect(direct.offseason?.expiredPlayerIds).not.toContain(directTiny.playerId);
    expect(direct.offseason?.unsignedPlayerIds).not.toContain(directTiny.playerId);
    expect(direct.freeAgentPlayers.some((player) => player.playerId === directTiny.playerId)).toBe(false);
    // Control: the unprotected expiring teammate is gone from Charlotte's roster.
    expect(direct.players.some((player) => player.displayName === 'Smidge Sanders' && player.teamId === direct.userTeamId)).toBe(false);
    expect(universeStateSchema.parse(direct)).toEqual(direct);

    // When Charlotte cannot keep him (no bird rights, cap-blocked incumbent),
    // the direct-path guarantee fires and is recorded.
    const losing = fiveFoot('run-guarantee-direct-loss');
    const losingTiny = tinyOf(losing);
    losingTiny.contract = {
      ...losingTiny.contract,
      yearsRemaining: 1,
      optionType: 'none',
      birdRights: false,
      contractType: 'room-exception',
    };
    for (const player of losing.players) {
      if (player.teamId === losing.userTeamId && player.playerId !== losingTiny.playerId) {
        player.contract = { ...player.contract, salaryDollars: 40_000_000 };
      }
    }
    advanceUniverseOffseason(losing);
    expect(tinyOf(losing).teamId).toBe(losing.userTeamId);
    expect(losing.offseason?.protectedRenewals?.length).toBeGreaterThanOrEqual(1);
    expect(losing.offseason?.protectedRenewals?.[0]?.reason).toContain('automatically renews');
    expect(universeStateSchema.parse(losing)).toEqual(losing);
  }, 20_000);

  test('declined team or player options cannot shed a protected player, interactively or delegated', () => {
    const state = fiveFoot('run-guarantee-options');
    const tiny = tinyOf(state);
    tiny.contract = { ...tiny.contract, yearsRemaining: 2, optionType: 'team' };
    state.phase = 'options-extensions-fa';
    const session = startUniverseOffseason(state);
    expect(session.pendingOptions.some((prompt) => prompt.playerId === tiny.playerId)).toBe(true);

    const decided = decideUniverseOption(state, tiny.playerId as string, false);
    expect(decided.exercised).toBe(true);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(tinyOf(state).contract.yearsRemaining).toBe(1);
    const tinyDecision = session.optionDecisions.find((decision) => decision.playerId === tiny.playerId);
    expect(tinyDecision?.exercised).toBe(true);
    expect(tinyDecision?.reason).toContain('automatically renews');
    expect(session.protectedRenewals).toHaveLength(1);

    // Control: declining an unprotected teammate's team option frees him.
    const archie = state.players.find((player) => player.displayName === 'Archie Handles')!;
    decideUniverseOption(state, archie.playerId as string, false);
    expect(session.freeAgents.some((fa) => fa.player.playerId === archie.playerId)).toBe(true);

    const delegated = fiveFoot('run-guarantee-options-auto');
    const delegatedTiny = tinyOf(delegated);
    delegatedTiny.contract = { ...delegatedTiny.contract, yearsRemaining: 2, optionType: 'team' };
    delegated.phase = 'options-extensions-fa';
    startUniverseOffseason(delegated);
    autoResolveUniverseTeamOptions(delegated);
    expect(tinyOf(delegated).teamId).toBe(delegated.userTeamId);

    const playerOption = fiveFoot('run-guarantee-player-option');
    const playerTiny = tinyOf(playerOption);
    playerTiny.contract = { ...playerTiny.contract, yearsRemaining: 2, optionType: 'player' };
    playerOption.phase = 'options-extensions-fa';
    const playerSession = startUniverseOffseason(playerOption);
    expect(tinyOf(playerOption).teamId).toBe(playerOption.userTeamId);
    expect(playerSession.freeAgents.some((fa) => fa.player.playerId === playerTiny.playerId)).toBe(false);
    expect(universeStateSchema.parse(state)).toEqual(state);
  }, 20_000);

  test('a declined early extension leaves the protected player on his existing deal', () => {
    const state = fiveFoot('run-guarantee-extension');
    const tiny = tinyOf(state);
    tiny.contract = { ...tiny.contract, yearsRemaining: 2, optionType: 'none' };
    state.phase = 'options-extensions-fa';
    startUniverseOffseason(state);
    offerUniverseExtension(state, tiny.playerId as string, 1_000_000, 2);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(tinyOf(state).contract.yearsRemaining).toBeGreaterThanOrEqual(1);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('a legacy session that already stranded the protected player in free agency is healed on re-entry', () => {
    const state = fiveFoot('run-guarantee-legacy');
    const tiny = tinyOf(state);
    state.phase = 'options-extensions-fa';
    const session = startUniverseOffseason(state);
    const userTeamName = state.teams.find((team) => team.teamId === state.userTeamId)!.displayName;
    state.players = state.players.filter((player) => player.playerId !== tiny.playerId);
    session.freeAgents.push({
      player: tiny,
      incumbentTeamId: state.userTeamId,
      incumbentTeamName: userTeamName,
      birdRights: true,
      motivation: 'loyalist',
      wave: 'wave-1-star',
      expectedSalaryDollars: 28_000_000,
      franchisePatience: 70,
    });
    session.expiredPlayerIds.push(tiny.playerId);

    startUniverseOffseason(state);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    expect(tinyOf(state).contract.yearsRemaining).toBe(1);
    expect(session.freeAgents.some((fa) => fa.player.playerId === tiny.playerId)).toBe(false);
    expect(session.expiredPlayerIds).not.toContain(tiny.playerId);
    expect(session.protectedRenewals).toHaveLength(1);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('ten-day lapse and draft-day trim cannot shed the protected player', () => {
    const state = fiveFoot('run-guarantee-lapses');
    const tiny = tinyOf(state);
    tiny.rosterSlot = 'ten-day';
    tiny.tenDayExpiresAtSlot = 10;
    const bigMike = state.players.find((player) => player.displayName === 'Big Mike')!;
    bigMike.rosterSlot = 'ten-day';
    bigMike.tenDayExpiresAtSlot = 10;
    state.season.completedRegularSlots = 50;
    processRosterExpirations(state);
    expect(state.players.some((player) => player.playerId === tiny.playerId)).toBe(true);
    expect(state.players.some((player) => player.playerId === bigMike.playerId)).toBe(false);
    expect(state.freeAgentPlayers.some((player) => player.playerId === bigMike.playerId)).toBe(true);
  });

  test('draft-night roster trim cuts unprotected players before the protected one', () => {
    let state = fiveFoot('run-guarantee-draft-trim');
    const tiny = tinyOf(state);
    tiny.summaryRatings = { ...tiny.summaryRatings, overallRating: 1 };
    const template = state.players.find((player) => player.teamId === state.userTeamId && player.playerId !== tiny.playerId)!;
    for (let index = 1; index <= 5; index += 1) {
      const playerId = playerIdSchema.parse(`rr-trim-${String(index)}`);
      state.players.push({
        ...template,
        playerId,
        playerVersionId: playerVersionId(playerId, state.userTeamId, 'rebuild-rush', state.seasonKey),
        displayName: `Trim Filler ${String(index)}`,
        summaryRatings: { ...template.summaryRatings, overallRating: 50, offenseRating: 50, defenseRating: 50 },
      });
    }
    synthesizeSeason(state, 20, false);
    const e = env();
    let result = applyUniverseCommand(state, command(state, { type: 'advance-hot-seat-playoffs', finish: true }), e);
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    result = applyUniverseCommand(state, command(state, { type: 'run-hot-seat-draft' }), e);
    expect(result.result.status).toBe('accepted');
    state = universeStateSchema.parse(result.state);
    expect(tinyOf(state).teamId).toBe(state.userTeamId);
    const standardCount = state.players.filter(
      (player) => player.teamId === state.userTeamId && (player.rosterSlot ?? 'standard') === 'standard',
    ).length;
    expect(standardCount).toBeLessThanOrEqual(UNIVERSE_MAX_ROSTER_SIZE);
  }, 20_000);
});

describe('Rebuild Rush rebounding rank trade accounting', () => {
  function statsRow(player: UniverseState['players'][number], teamKey: string, rebounds: number): UniversePlayerSeasonStats {
    return {
      playerId: player.playerId,
      teamId: franchiseIdSchema.parse(teamKey),
      gamesPlayed: 10,
      starts: 0,
      seconds: 12_000,
      points: 0,
      rebounds,
      offRebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fouls: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
    };
  }

  function tenGamesPerTeam(state: UniverseState): void {
    const teamIds = state.teams.map((team) => team.teamId);
    const pairKeys: Array<[string, string]> = [];
    for (let i = 0; i < teamIds.length; i += 1) {
      for (let j = i + 1; j < teamIds.length; j += 1) pairKeys.push([teamIds[i] ?? '', teamIds[j] ?? '']);
    }
    pairKeys.push(
      [teamIds[0] ?? '', teamIds[1] ?? ''],
      [teamIds[2] ?? '', teamIds[3] ?? ''],
      [teamIds[4] ?? '', teamIds[5] ?? ''],
      [teamIds[6] ?? '', teamIds[7] ?? ''],
      [teamIds[0] ?? '', teamIds[2] ?? ''],
      [teamIds[1] ?? '', teamIds[3] ?? ''],
      [teamIds[4] ?? '', teamIds[6] ?? ''],
      [teamIds[5] ?? '', teamIds[7] ?? ''],
      [teamIds[0] ?? '', teamIds[3] ?? ''],
      [teamIds[1] ?? '', teamIds[2] ?? ''],
      [teamIds[4] ?? '', teamIds[5] ?? ''],
      [teamIds[6] ?? '', teamIds[7] ?? ''],
    );
    state.season.games = pairKeys.map(([homeTeamId, awayTeamId], index) => ({
      gameId: `reb-synth-${String(index)}`,
      phase: 'regular' as const,
      slot: 1,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: index,
      homeTeamId: homeTeamId as UniverseState['userTeamId'],
      awayTeamId: awayTeamId as UniverseState['userTeamId'],
      homePoints: 100,
      awayPoints: 90,
      overtimePeriods: 0,
    }));
  }

  test('a deadline acquisition does not import rebounds recorded for his old team', () => {
    const state = createUniverseState({
      setup: setup('five-foot-franchise'),
      catalog,
      runId: 'run-rebound-trade',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const userTeamId = state.userTeamId as string;
    const otherTeamId = state.teams.find((team) => (team.teamId as string) !== userTeamId)!.teamId as string;
    const rebounder = state.players.find((player) => (player.teamId as string) === otherTeamId)!;
    const homeGuard = state.players.find((player) => player.teamId === state.userTeamId && player.playerId !== rebounder.playerId)!;
    tenGamesPerTeam(state);
    const otherTeams = state.teams.filter((team) => (team.teamId as string) !== userTeamId && (team.teamId as string) !== otherTeamId);
    const baselineRows = [
      statsRow(homeGuard, userTeamId, 350),
      ...otherTeams.map((team) => {
        const player = state.players.find((entry) => entry.teamId === team.teamId)!;
        return statsRow(player, team.teamId as string, 450);
      }),
    ];
    const viaUser = [statsRow(rebounder, otherTeamId, 500), statsRow(rebounder, userTeamId, 50)];
    const viaOther = [statsRow(rebounder, userTeamId, 50), statsRow(rebounder, otherTeamId, 500)];

    for (const stints of [viaUser, viaOther]) {
      state.season.playerStats = [...baselineRows, ...stints];
      state.season.regularPlayerStats = undefined;
      const standings = rebuildRushTeamReboundingStandings(state);
      // 400 rebounds over 10 games: the old club keeps its 500 (50.0/game,
      // first) and every other club sits at 45.0, so the user club is last
      // regardless of which stint row sorts last in storage.
      expect(standings).toEqual({ rank: state.teams.length, average: 40 });
      const merged = mergeUniverseStatsRows(state.season.playerStats).find((row) => row.playerId === rebounder.playerId);
      expect(merged?.rebounds).toBe(550);
      expect(merged?.gamesPlayed).toBe(20);
    }
  });

  test('simulated games credit a traded player with one stats row per team stint', () => {
    const state = createUniverseState({
      setup: setup('five-foot-franchise'),
      catalog,
      runId: 'run-stint-rows',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const star = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)[0]!;
    star.summaryRatings = { overallRating: 95, offenseRating: 95, defenseRating: 95 };
    const fixture = scheduleForState(state).find((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)!;
    const opponentTeamId = fixture.homeTeamId === state.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
    const descriptor = {
      gameId: fixture.gameId,
      phase: 'regular' as const,
      slot: fixture.slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: fixture.dayOffset,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
    };
    simulateUniverseGame(state, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    star.teamId = opponentTeamId as typeof star.teamId;
    simulateUniverseGame(state, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    const stints = state.season.playerStats.filter((row) => row.playerId === star.playerId);
    expect(stints.map((row) => row.teamId as string).sort()).toEqual([opponentTeamId as string, state.userTeamId as string].sort());
    expect(stints.every((row) => row.gamesPlayed >= 1)).toBe(true);
    const merged = mergeUniverseStatsRows(state.season.playerStats).find((row) => row.playerId === star.playerId);
    expect(merged?.gamesPlayed).toBe(stints.reduce((sum, row) => sum + row.gamesPlayed, 0));
    expect(merged?.rebounds).toBe(stints.reduce((sum, row) => sum + row.rebounds, 0));
  });
});
