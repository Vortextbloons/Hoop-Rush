import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_DEFAULT_HEALTH_SETTINGS,
  franchiseIdSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type UniversePlayer,
  type UniverseState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import { createRng } from '../sim/rng.ts';
import {
  applyUniverseCommand,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  universeDurabilityProfile,
  universeHealthSettingsOf,
  universeInjuryProbabilityFor,
  universeRotationProjection,
  universeTrainingProfileOf,
  sampleUniverseInjury,
  type UniverseCommandEnvironment,
} from './index.ts';
import { ensureHealthForRoster, scheduleForState, simulateUniverseGame } from './phases/game-sim.ts';
import { advanceUniverseProgression } from './phases/progression.ts';
import { applyPermanentInjuryWear, carryOverUniverseHealthForNewSeason } from './health.ts';
import { buildProspectIdentity } from './prospect-identity.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-health-test:${label}`));
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new Error(`health test: expected ${label} to be defined`);
  return value;
}

function healthEntry(state: UniverseState, teamId: UniverseState['userTeamId'], playerId: UniversePlayer['playerId']) {
  return must(must(state.season.health[teamId], 'team health').players[playerId], 'health entry');
}

function buildLeague(): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    { teamId: USER_TEAM, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25 + (index % 6),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 1 + (index % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'hot-seat-health-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
  // Health records are lazy now; materialize them like the first game sim does.
  ensureHealthForRoster(state);
  return state;
}

const ENV: UniverseCommandEnvironment = { nowIso: NOW, profile: DEFAULT_ERA_SIM_PROFILE, context: createEngineContext() };

function apply(state: UniverseState, payload: Record<string, unknown>) {
  return applyUniverseCommand(
    state,
    { ...payload, commandId: `cmd-${String(state.revision + 1)}`, runId: state.runId, expectedRevision: state.revision } as never,
    ENV,
  );
}

function userRoster(state: UniverseState): UniversePlayer[] {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => (left.playerId < right.playerId ? -1 : 1));
}

function nextUserDescriptor(state: UniverseState) {
  const fixture = scheduleForState(state).find(
    (game) =>
      game.slot > state.season.completedRegularSlots && (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
  );
  if (fixture === undefined) throw new Error('missing user fixture');
  return {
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
}

describe('hot seat health controls and depth', () => {
  test('new runs expose realistic health defaults and settings commands persist', () => {
    const state = buildLeague();
    expect(state.healthSettings).toEqual(UNIVERSE_DEFAULT_HEALTH_SETTINGS);
    expect(universeHealthSettingsOf(state).injuryFrequency).toBe(100);
    expect(universeHealthSettingsOf(state).trainingStaffQuality).toBe('standard');

    const updated = apply(state, { type: 'set-hot-seat-health-settings', injuryFrequency: 25, trainingStaffQuality: 'elite' });
    expect(updated.result.status).toBe('accepted');
    expect(universeHealthSettingsOf(updated.state)).toEqual({ injuryFrequency: 25, trainingStaffQuality: 'elite' });
    expect(universeStateSchema.parse(updated.state)).toEqual(updated.state);

    const light = universeTrainingProfileOf({
      coaching: { trainingIntensity: 'light' },
      healthSettings: { injuryFrequency: 25, trainingStaffQuality: 'elite' },
    });
    const heavy = universeTrainingProfileOf({
      coaching: { trainingIntensity: 'heavy' },
      healthSettings: { injuryFrequency: 25, trainingStaffQuality: 'basic' },
    });
    expect(light.injuryRiskScale).toBeLessThan(heavy.injuryRiskScale);
    expect(light.recoveryScale).toBeGreaterThan(heavy.recoveryScale);
    expect(light.rustScale).toBeLessThan(heavy.rustScale);
  });

  test('rest days remove a player from the rotation and expire after the game', () => {
    const state = buildLeague();
    const star = must(userRoster(state)[0], 'first user player');
    const rested = apply(state, { type: 'set-hot-seat-rest', playerId: star.playerId, restDays: 1 });
    expect(rested.result.status).toBe('accepted');
    const health = rested.state.season.health[USER_TEAM]?.players[star.playerId];
    expect(health?.restUntilDay).not.toBeNull();
    const projection = universeRotationProjection(rested.state);
    const row = projection.players.find((player) => player.playerId === star.playerId);
    expect(row?.resting).toBe(true);
    expect(row?.projectedMinutes).toBe(0);
    expect(projection.warnings.some((warning) => warning.includes('Resting projected starter'))).toBe(true);

    const before = structuredClone(rested.state);
    const descriptor = nextUserDescriptor(before);
    const simulated = simulateUniverseGame(before, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    const box = simulated.result.homeTeamId === USER_TEAM ? simulated.result.home : simulated.result.away;
    expect(box.players.some((line) => line.playerId === star.playerId && line.seconds > 0)).toBe(false);
    const after = before.season.health[USER_TEAM]?.players[star.playerId];
    expect(after?.restUntilDay).toBeNull();
    expect(after?.gamesMissed).toBe(0);

    const cleared = apply(rested.state, { type: 'set-hot-seat-rest', playerId: star.playerId, restDays: 0 });
    expect(cleared.result.status).toBe('accepted');
    expect(cleared.state.season.health[USER_TEAM]?.players[star.playerId]?.restUntilDay).toBeNull();
    const invalid = apply(rested.state, { type: 'set-hot-seat-rest', playerId: 'not-on-roster', restDays: 1 });
    expect(invalid.result.status).toBe('rejected');
    expect(invalid.result.rejection?.code).toBe('rest-invalid');
  });

  test('injured players return with rust and minutes limits that decay over games', () => {
    const base = buildLeague();
    base.healthSettings = { injuryFrequency: 0, trainingStaffQuality: 'standard' };
    const star = must(userRoster(base)[0], 'first user player');
    const state = structuredClone(base);
    const entry = healthEntry(state, USER_TEAM, star.playerId);
    entry.injuryGamesRemaining = 1;
    entry.injuryLabel = 'hamstring strain';
    entry.injurySeverity = 'short-term';

    const firstDescriptor = nextUserDescriptor(state);
    const first = simulateUniverseGame(state, firstDescriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    const firstBox = first.result.homeTeamId === USER_TEAM ? first.result.home : first.result.away;
    expect(firstBox.players.some((line) => line.playerId === star.playerId && line.seconds > 0)).toBe(false);
    const recovered = healthEntry(state, USER_TEAM, star.playerId);
    expect(recovered.injuryGamesRemaining).toBe(0);
    expect(recovered.injuryLabel).toBeNull();
    expect(recovered.injurySeverity).toBeNull();
    expect(recovered.returnGamesRemaining ?? 0).toBeGreaterThan(0);
    expect(recovered.minutesLimit ?? 0).toBeGreaterThan(0);
    expect(recovered.returnRust ?? 0).toBeGreaterThan(0);

    const projection = universeRotationProjection(state);
    const row = projection.players.find((player) => player.playerId === star.playerId);
    expect(row?.returnGamesRemaining ?? 0).toBeGreaterThan(0);
    expect(row?.minutesLimit ?? 0).toBeGreaterThan(0);
    expect(row?.projectedMinutes ?? 0).toBeLessThanOrEqual(row?.minutesLimit ?? 0);
    expect(projection.warnings.some((warning) => warning.includes('Returning from injury'))).toBe(true);

    state.season.completedRegularSlots = firstDescriptor.slot;
    const limit = recovered.minutesLimit ?? 0;
    let guard = 0;
    while (guard < 6 && (healthEntry(state, USER_TEAM, star.playerId).returnGamesRemaining ?? 0) > 0) {
      guard += 1;
      const descriptor = nextUserDescriptor(state);
      const simulated = simulateUniverseGame(state, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
      const box = simulated.result.homeTeamId === USER_TEAM ? simulated.result.home : simulated.result.away;
      const line = box.players.find((player) => player.playerId === star.playerId);
      if (line !== undefined && line.seconds > 0) {
        const overtimeAllowance = simulated.result.overtimePeriods * 5;
        expect(line.seconds / 60).toBeLessThanOrEqual(limit + overtimeAllowance + 0.01);
      }
      state.season.completedRegularSlots = descriptor.slot;
    }
    const settled = healthEntry(state, USER_TEAM, star.playerId);
    expect(settled.returnGamesRemaining ?? 0).toBe(0);
    expect(settled.returnRust ?? 0).toBe(0);
    expect(settled.minutesLimit ?? null).toBeNull();
  });

  test('cpu opponents also return under minutes limits', () => {
    const base = buildLeague();
    base.healthSettings = { injuryFrequency: 0, trainingStaffQuality: 'standard' };
    const oppStar = must(
      base.players.filter((player) => player.teamId === OPP_TEAM).sort((left, right) => (left.playerId < right.playerId ? -1 : 1))[0],
      'first opponent player',
    );
    const state = structuredClone(base);
    const entry = healthEntry(state, OPP_TEAM, oppStar.playerId);
    entry.injuryGamesRemaining = 1;
    entry.injuryLabel = 'calf strain';
    entry.injurySeverity = 'short-term';

    const firstDescriptor = nextUserDescriptor(state);
    simulateUniverseGame(state, firstDescriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    const recovered = healthEntry(state, OPP_TEAM, oppStar.playerId);
    expect(recovered.injuryGamesRemaining).toBe(0);
    expect(recovered.returnGamesRemaining ?? 0).toBeGreaterThan(0);
    const limit = recovered.minutesLimit ?? 0;
    expect(limit).toBeGreaterThan(0);

    state.season.completedRegularSlots = firstDescriptor.slot;
    let guard = 0;
    let sawMinutes = false;
    while (guard < 6 && (healthEntry(state, OPP_TEAM, oppStar.playerId).returnGamesRemaining ?? 0) > 0) {
      guard += 1;
      const descriptor = nextUserDescriptor(state);
      const simulated = simulateUniverseGame(state, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
      const box = simulated.result.homeTeamId === OPP_TEAM ? simulated.result.home : simulated.result.away;
      const line = box.players.find((player) => player.playerId === oppStar.playerId);
      if (line !== undefined && line.seconds > 0) {
        sawMinutes = true;
        expect(line.seconds / 60).toBeLessThanOrEqual(limit + simulated.result.overtimePeriods * 5 + 0.01);
      }
      state.season.completedRegularSlots = descriptor.slot;
    }
    expect(sawMinutes).toBe(true);
    const settled = healthEntry(state, OPP_TEAM, oppStar.playerId);
    expect(settled.returnGamesRemaining ?? 0).toBe(0);
    expect(settled.minutesLimit ?? null).toBeNull();
  });

  test('injury history durability, seeding, and staff/training modifiers change risk', () => {
    const state = buildLeague();
    const basePlayer = must(userRoster(state)[0], 'first user player');
    const baseIdentity = buildProspectIdentity({
      primaryPosition: basePlayer.positions.primary,
      skills: { shooting: 72, creation: 72, defense: 72, rebounding: 72, athleticism: 72 },
      detailedRatings: basePlayer.detailedRatings,
      heightInches: basePlayer.heightInches,
      weightLbs: basePlayer.weightLbs,
      durabilityRating: basePlayer.durability.rating,
      staminaRating: basePlayer.stamina.rating,
      draftYear: 2025,
      age: basePlayer.age,
      seed: testSeed('durability-identity'),
    });
    const cleanIdentity = { ...baseIdentity, injuryHistoryTier: 'clean' as const, injuryGamesMissed: 0, traits: [] };
    const fragileIdentity = { ...baseIdentity, injuryHistoryTier: 'major-red-flag' as const, injuryGamesMissed: 140, traits: [] };
    const clean = { ...basePlayer, identity: cleanIdentity };
    const fragile = { ...basePlayer, identity: fragileIdentity };
    const cleanDurability = universeDurabilityProfile(clean);
    const fragileDurability = universeDurabilityProfile(fragile);
    expect(fragileDurability.effectiveRating).toBeLessThan(cleanDurability.effectiveRating);
    expect(fragileDurability.severityScale).toBeGreaterThan(cleanDurability.severityScale);

    const health = healthEntry(state, USER_TEAM, basePlayer.playerId);
    const context = {
      state: { ...state, healthSettings: { injuryFrequency: 55, trainingStaffQuality: 'standard' as const } },
      health: { ...health, fatigue: 50 },
      minutes: 32,
      gapDays: 1,
      trainingLoadHigh: true,
      dayOffset: 10,
      teamControlled: true,
    };
    expect(universeInjuryProbabilityFor({ ...context, player: fragile })).toBeGreaterThan(
      universeInjuryProbabilityFor({ ...context, player: clean }),
    );

    const elite = universeInjuryProbabilityFor({
      ...context,
      player: clean,
      state: { ...state, healthSettings: { injuryFrequency: 55, trainingStaffQuality: 'elite' } },
    });
    const basic = universeInjuryProbabilityFor({
      ...context,
      player: clean,
      state: { ...state, healthSettings: { injuryFrequency: 55, trainingStaffQuality: 'basic' } },
    });
    expect(elite).toBeLessThan(basic);

    const off = universeInjuryProbabilityFor({
      ...context,
      player: clean,
      state: { ...state, healthSettings: { injuryFrequency: 0, trainingStaffQuality: 'standard' } },
    });
    expect(off).toBe(0);

    const rngA = createRng('hot-seat-health-sample');
    const rngB = createRng('hot-seat-health-sample');
    const seen = new Set<string>();
    for (let index = 0; index < 500; index += 1) {
      const first = sampleUniverseInjury(rngA, { state, player: fragile, phase: 'regular' });
      const second = sampleUniverseInjury(rngB, { state, player: fragile, phase: 'regular' });
      expect(first).toEqual(second);
      seen.add(first.severity);
    }
    expect(seen.has('day-to-day')).toBe(true);
    expect(seen.has('short-term')).toBe(true);
    expect(seen.has('long-term')).toBe(true);
  });

  test('watched games record in-game injuries with substitution tape and box accounting', () => {
    const state = buildLeague();
    state.healthSettings = { injuryFrequency: 150, trainingStaffQuality: 'basic' };
    state.coaching.trainingIntensity = 'heavy';
    const health = must(state.season.health[USER_TEAM], 'user team health');
    health.trainingLoad = 95;
    for (const player of userRoster(state)) {
      player.durability = { ...player.durability, rating: 45 };
      const entry = must(health.players[player.playerId], 'health entry');
      entry.fatigue = 90;
      entry.recentLoads = [
        { dayOffset: 1, minutes: 44 },
        { dayOffset: 4, minutes: 44 },
        { dayOffset: 7, minutes: 44 },
      ];
    }

    let found: {
      event: UniverseState['injuryEvents'][number];
      state: UniverseState;
      result: ReturnType<typeof simulateUniverseGame>['result'];
      playback: NonNullable<ReturnType<typeof simulateUniverseGame>['playback']>;
    } | null = null;
    for (let gameIndex = 0; gameIndex < 10 && found === null; gameIndex += 1) {
      const descriptor = nextUserDescriptor(state);
      const simulated = simulateUniverseGame(state, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), { record: true });
      state.season.completedRegularSlots = descriptor.slot;
      const event = state.injuryEvents.find((entry) => entry.inGame === true && entry.teamId === USER_TEAM);
      if (event !== undefined && simulated.playback !== null) {
        found = { event, state: structuredClone(state), result: simulated.result, playback: simulated.playback };
      }
    }
    if (found === null) throw new Error('expected a deterministic in-game injury within ten games');
    const { event, result, playback } = found;
    expect(event.severity).toBeDefined();
    expect(event.period).not.toBeNull();
    expect(event.clockSeconds).not.toBeNull();
    expect(event.gamesOut).toBeGreaterThanOrEqual(1);
    expect(event.gamesOut).toBeLessThanOrEqual(82);

    const box = result.homeTeamId === USER_TEAM ? result.home : result.away;
    const line = box.players.find((player) => player.playerId === event.playerId);
    expect(line?.injuredInGame).toBe(true);
    expect(line?.seconds ?? 0).toBeGreaterThan(0);
    expect(
      playback.tape.some(
        (tapeEvent) => tapeEvent.kind === 'substitution' && tapeEvent.reason === 'injury' && tapeEvent.outPlayerId === event.playerId,
      ),
    ).toBe(true);
    expect(
      playback.result.home.players.some((player) => player.playerId === event.playerId && player.injuredInGame === true) ||
        playback.result.away.players.some((player) => player.playerId === event.playerId && player.injuredInGame === true),
    ).toBe(true);

    const healthAfter = found.state.season.health[USER_TEAM]?.players[event.playerId];
    expect(healthAfter?.injuryGamesRemaining ?? 0).toBeGreaterThan(0);
    expect(healthAfter?.injuryLabel).toBe(event.injuryLabel);
    expect(universeStateSchema.parse(found.state)).toEqual(found.state);
    const totalPoints = box.players.reduce((sum, player) => sum + player.points, 0);
    expect(totalPoints).toBe(result.homeTeamId === USER_TEAM ? result.homePoints : result.awayPoints);
  });

  test('offseason rehab carries over severe injuries, preserves schema bounds, and retires career-enders', () => {
    const state = buildLeague();
    const roster = userRoster(state);
    const star = must(roster[0], 'star');
    const vet = must(roster[1], 'vet');
    const initialDurability = star.durability.rating;
    applyPermanentInjuryWear(
      star,
      { severity: 'season-ending', gamesOut: 82, seasonEnding: true, label: 'torn Achilles' },
      createRng('wear-test'),
    );
    expect(star.durability.rating).toBeLessThanOrEqual(initialDurability);
    expect(star.durability.rating).toBeGreaterThanOrEqual(45);
    expect(star.durability.rating).toBeLessThanOrEqual(95);

    const lateSeason = carryOverUniverseHealthForNewSeason(
      {
        playerId: star.playerId,
        fatigue: 80,
        injuryGamesRemaining: 70,
        injuryLabel: 'torn Achilles',
        injurySeverity: 'season-ending',
        gamesMissed: 12,
        totalMinutes: 300,
        gamesPlayed: 10,
      },
      star.playerId,
    );
    expect(lateSeason.injuryGamesRemaining).toBe(22);
    expect(lateSeason.injurySeverity).toBe('season-ending');

    const recovered = carryOverUniverseHealthForNewSeason(
      {
        playerId: star.playerId,
        fatigue: 40,
        injuryGamesRemaining: 20,
        injuryLabel: 'torn ACL',
        injurySeverity: 'season-ending',
        gamesMissed: 62,
        totalMinutes: 0,
        gamesPlayed: 0,
      },
      star.playerId,
    );
    expect(recovered.injuryGamesRemaining).toBe(0);
    expect(recovered.returnGamesRemaining).toBeGreaterThan(0);
    expect(recovered.returnRust).toBeGreaterThan(0);

    const teamHealth = must(state.season.health[USER_TEAM], 'user team health');
    teamHealth.players[vet.playerId] = {
      playerId: vet.playerId,
      fatigue: 20,
      injuryGamesRemaining: 82,
      injuryLabel: 'torn Achilles',
      injurySeverity: 'season-ending',
      careerEnding: true,
      gamesMissed: 10,
      totalMinutes: 100,
      gamesPlayed: 5,
    };
    const { retirements } = advanceUniverseProgression(state);
    const forced = retirements.find((entry) => entry.playerId === vet.playerId);
    expect(forced).toBeDefined();
    expect(forced?.reason).toContain('Career-ending');
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('progression records season-by-season development snapshots', () => {
    const state = buildLeague();
    const star = must(userRoster(state)[0], 'star');
    const before = {
      seasonYear: state.seasonYear,
      seasonKey: state.seasonKey,
      age: star.age,
      overallRating: star.summaryRatings.overallRating,
      offenseRating: star.summaryRatings.offenseRating,
      defenseRating: star.summaryRatings.defenseRating,
      potentialOverall: star.potentialOverall,
    };
    expect(star.developmentHistory).toBeUndefined();

    advanceUniverseProgression(state);
    const afterFirst = must(
      state.players.find((entry) => entry.playerId === star.playerId),
      'star after first progression',
    );
    expect(afterFirst.developmentHistory).toHaveLength(1);
    expect(afterFirst.developmentHistory?.[0]).toEqual({
      seasonYear: before.seasonYear,
      seasonKey: before.seasonKey,
      age: before.age,
      overall: Math.round(before.overallRating),
      offense: Math.round(before.offenseRating),
      defense: Math.round(before.defenseRating),
      potentialOverall: Math.round(before.potentialOverall),
    });

    // Next offseason (season advanced the way next-season setup does):
    // the snapshot is the overall carried through that second season.
    const overallAfterFirst = afterFirst.summaryRatings.overallRating;
    state.seasonYear += 1;
    state.seasonKey = seasonKeyForYear(state.seasonYear);
    advanceUniverseProgression(state);
    const afterSecond = must(
      state.players.find((entry) => entry.playerId === star.playerId),
      'star after second progression',
    );
    expect(afterSecond.developmentHistory).toHaveLength(2);
    expect(afterSecond.developmentHistory?.[1]?.overall).toBe(Math.round(overallAfterFirst));
    expect(afterSecond.developmentHistory?.[1]?.seasonKey).toBe(state.seasonKey);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('progression snapshots the completed season stat line into development history', () => {
    const state = buildLeague();
    const star = must(userRoster(state)[0], 'star');
    state.season.playerStats.push({
      playerId: star.playerId,
      teamId: star.teamId,
      gamesPlayed: 20,
      starts: 18,
      seconds: 20 * 34 * 60,
      points: 482,
      rebounds: 126,
      offRebounds: 22,
      assists: 104,
      steals: 26,
      blocks: 12,
      turnovers: 42,
      fouls: 36,
      fgm: 170,
      fga: 350,
      tpm: 50,
      tpa: 140,
      ftm: 92,
      fta: 100,
    });
    advanceUniverseProgression(state);
    const after = must(
      state.players.find((entry) => entry.playerId === star.playerId),
      'star after progression with stats',
    );
    expect(after.developmentHistory?.[0]?.stats).toEqual({
      gamesPlayed: 20,
      starts: 18,
      minutesPerGame: 34,
      pointsPerGame: 24.1,
      reboundsPerGame: 6.3,
      assistsPerGame: 5.2,
      stealsPerGame: 1.3,
      blocksPerGame: 0.6,
      turnoversPerGame: 2.1,
      fgPct: 0.486,
      tpPct: 0.357,
      ftPct: 0.92,
      trueShootingPct: 0.612,
      impact: null,
      impactOffense: null,
      impactDefense: null,
    });
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('progression never ages stamina below the 45 schema floor', () => {
    const state = buildLeague();
    // Every player is a 39-year-old veteran sitting just above the stamina
    // floor: aging subtracts 2/season at this age, and a former 40 floor
    // produced 44s that failed universeStateSchema.parse — bricking the
    // save at the first offseason rollover (surfaced in free agency).
    for (const player of state.players) {
      player.age = 39;
      player.stamina = { ...player.stamina, rating: 46 };
    }
    advanceUniverseProgression(state);
    const pool = [...state.players, ...state.freeAgentPlayers];
    expect(pool.length).toBeGreaterThan(0);
    for (const player of pool) {
      expect(player.stamina.rating).toBeGreaterThanOrEqual(45);
      expect(player.durability.rating).toBeGreaterThanOrEqual(45);
    }
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('loading a save written with sub-45 health ratings repairs them to the schema floor', () => {
    const state = buildLeague();
    // Simulate the stored row from a save written by the old progression:
    // a free agent whose stamina aged to 40, below the schema minimum.
    const stored = JSON.parse(JSON.stringify(state)) as UniverseState;
    const freeAgent = must(stored.players[0], 'free agent');
    stored.players = stored.players.slice(1);
    freeAgent.stamina = { ...freeAgent.stamina, rating: 40 };
    stored.freeAgentPlayers = [freeAgent];
    const rostered = must(stored.players[0], 'rostered player');
    rostered.durability = { ...rostered.durability, rating: 41 };
    rostered.stamina = { ...rostered.stamina, rating: 99 };

    const repaired = universeStateSchema.parse(stored);
    expect(repaired.freeAgentPlayers[0]?.stamina.rating).toBe(45);
    expect(repaired.players[0]?.durability.rating).toBe(45);
    expect(repaired.players[0]?.stamina.rating).toBe(95);
    // Idempotent: the repaired save parses to itself on the next load.
    expect(universeStateSchema.parse(repaired)).toEqual(repaired);
  });
});
