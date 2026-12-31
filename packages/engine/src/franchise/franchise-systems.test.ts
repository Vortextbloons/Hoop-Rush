import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type FranchiseId,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import {
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  hotSeatCpuTimelineForTeam,
  type HotSeatInitialTeam,
} from '../modes/hot-seat/index.ts';
import { hotSeatCpuTimelineForTeam as exportedTimeline } from '../modes/hot-seat/game-plan.ts';
import { hotSeatTeamSchemeFor, hotSeatTeamCoachingFor } from '../modes/hot-seat/game-plan.ts';
import { seasonKeyForYear } from '../modes/hot-seat/util.ts';
import { offseasonCapRulesFor } from '../offseason/index.ts';
import {
  SCHEME_DEFINITIONS,
  buildSchemeHierarchy,
  growSchemeFit,
  initialSchemeFitState,
  playerSchemeFit,
  teamSchemeFit,
} from './schemes.ts';
import {
  bestPrepFor,
  chooseCoachingIdentity,
  choosePrepFor,
  chooseSchemeForTeam,
  opponentTendencyProfile,
  prepEdgeFor,
} from './coaching.ts';
import {
  ERA_CAP_DOLLARS_BY_YEAR,
  applyEraFidelityToProfile,
  eraCapDollarsForYear,
  eraEconomicSnapshot,
  eraFairSalaryDollarsForPlayer,
  eraStyleForSeason,
  hotSeatEraProfileForSeason,
  repriceContractsForEra,
} from './era-fidelity.ts';
import {
  advanceStaffMarket,
  createStaffMarketState,
  headCoachFor,
  hydrateStaffMarketState,
  performanceStaffQualityTier,
  serializeStaffMarketState,
  staffBudgetRows,
  staffSummary,
} from './staff-market.ts';
import {
  createCrisisRosterState,
  crisisNeedForInjuredPlayer,
  crisisRoleScore,
  crisisSummary,
  evaluateTeamCrisis,
  hydrateCrisisRosterState,
  runCrisisManagement,
  serializeCrisisRosterState,
} from './crisis-roster.ts';
import { NO_FRANCHISE_EVENTS } from './events.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('franchise lab test:1'));
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 10;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`franchise lab test:${label}`));
}

function buildLeague(clockYears = 1, teamCount = TEAM_COUNT): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: teamCount }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-${String(teamIndex).padStart(2, '0')}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < teamCount / 2 ? 'east' : 'west',
  }));
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: HotSeatPlayer[] = [];
  for (const [teamIndex, team] of teams.entries()) {
    for (let playerIndex = 0; playerIndex < ROSTER_SIZE; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primaryPosition = positions[playerIndex % positions.length] ?? 'SF';
      const teamBias = teamIndex % 10;
      const overall =
        playerIndex === 0
          ? 90 - teamBias
          : playerIndex === 1
            ? 83 - teamBias
            : 76 - teamBias + ((playerIndex * 3) % 8);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.displayName} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age: 21 + ((playerIndex * 2 + teamBias) % 13),
          primaryPosition,
          playablePositions: [primaryPosition],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 2_500_000 + overall * 120_000,
            yearsRemaining: 1 + ((playerIndex + 1) % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'franchise-systems-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
    clockYears,
  });
}

describe('franchise schemes and coaching', () => {
  test('schemes map to distinct tactics and roster archetypes have distinct fits', () => {
    expect(
      new Set(Object.values(SCHEME_DEFINITIONS).map((def) => JSON.stringify(def.tactics))).size,
    ).toBeGreaterThanOrEqual(5);
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const shooter = roster.find((player) => player.positions.primary === 'SG')!;
    const big = roster.find((player) => player.positions.primary === 'C')!;
    const shooterWithRange = {
      ...shooter,
      detailedRatings: { ...shooter.detailedRatings, threePoint: 95 },
      tendencies: { ...shooter.tendencies, spotUpRate: 90 },
    };
    const bigWithoutRange = {
      ...big,
      detailedRatings: { ...big.detailedRatings, threePoint: 35 },
      tendencies: { ...big.tendencies, postUpRate: 85 },
    };
    expect(playerSchemeFit(shooterWithRange, 'pace-and-space')).toBeGreaterThan(
      playerSchemeFit(bigWithoutRange, 'pace-and-space'),
    );
    const fit = teamSchemeFit(roster, 'pace-and-space');
    expect(fit.fit).toBeGreaterThanOrEqual(5);
    expect(fit.fit).toBeLessThanOrEqual(99);
    expect(buildSchemeHierarchy(roster, 'heliocentric')).toBeDefined();
    const state2 = state;
    const grown = growSchemeFit(initialSchemeFitState('team-00', 'modern', roster, 2026), roster, {
      seasonYear: 2027,
      minutesByPlayer: Object.fromEntries(roster.map((player) => [player.playerId, 32])),
    });
    expect(grown.state.seasonsInScheme).toBe(1);
    expect(state2.teams).toHaveLength(TEAM_COUNT);
  });

  test('coaching identity, prep choice, and scheme choice respond to roster and staff', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const profile = opponentTendencyProfile(roster);
    expect(profile.primaryThreat).toBeTruthy();
    const best = bestPrepFor(profile);
    expect(prepEdgeFor(best.prepId, profile)).toBeGreaterThanOrEqual(-1);
    const identity = chooseCoachingIdentity({
      teamId: 'team-00',
      timeline: 'playoff-hopeful',
      staff: null,
    });
    const prep = choosePrepFor(identity, profile, testSeed('prep'));
    expect(prep.edge).toBeGreaterThanOrEqual(-1);
    expect(prep.edge).toBeLessThanOrEqual(1);
    const chosen = chooseSchemeForTeam({ roster, identity });
    expect(SCHEME_DEFINITIONS[chosen.schemeId]).toBeDefined();
    expect(chosen.fit).toBeGreaterThanOrEqual(5);
  });
});

describe('franchise staff market', () => {
  test('named staff fill five roles within budgets and carousel hires/fires stay solvent', () => {
    const state = buildLeague();
    const staffState = createStaffMarketState({
      state,
      runSeed: RUN_SEED,
      emit: NO_FRANCHISE_EVENTS,
    });
    const summary = staffSummary(state, staffState);
    expect(summary.teams).toBe(TEAM_COUNT);
    expect(summary.userHeadCoach).not.toBeNull();
    const rows = staffBudgetRows(state, staffState);
    expect(rows.every((row) => row.committedDollars <= row.budgetDollars)).toBe(true);
    expect(rows.every((row) => row.headCoach !== 'vacant')).toBe(true);
    expect(performanceStaffQualityTier(85)).toBe('elite');
    expect(performanceStaffQualityTier(10)).toBe('basic');
    const winsByTeam = new Map(
      state.teams.map((team) => [team.teamId, { wins: 5, losses: 77 }] as const),
    );
    const timelines = new Map(
      state.teams.map((team) => [team.teamId, 'all-in-contender' as const]),
    );
    const roll = advanceStaffMarket({
      state,
      staffState,
      timelines,
      winsByTeam,
      emit: NO_FRANCHISE_EVENTS,
    });
    expect(roll.fired + roll.expired).toBeGreaterThan(0);
    expect(roll.hired).toBeGreaterThan(0);
    const after = staffBudgetRows(state, staffState);
    expect(after.every((row) => row.headCoach !== 'vacant')).toBe(true);
    expect(after.every((row) => row.committedDollars <= row.budgetDollars)).toBe(true);
  });

  test('fired head coaches cannot boomerang back to the same team immediately', () => {
    const state = buildLeague();
    const staffState = createStaffMarketState({
      state,
      runSeed: RUN_SEED,
      emit: NO_FRANCHISE_EVENTS,
    });
    const originalHead = headCoachFor(staffState, 'team-00')!;
    const winsByTeam = new Map(
      state.teams.map((team) => [team.teamId, { wins: 5, losses: 77 }] as const),
    );
    const timelines = new Map(
      state.teams.map((team) => [team.teamId, 'all-in-contender' as const]),
    );
    const roll = advanceStaffMarket({
      state,
      staffState,
      timelines,
      winsByTeam,
      emit: NO_FRANCHISE_EVENTS,
    });
    expect(roll.fired).toBeGreaterThan(0);
    const newHead = headCoachFor(staffState, 'team-00')!;
    expect(newHead.staffId).not.toBe(originalHead.staffId);
    expect(staffState.coachCooldowns.get(`team-00:${originalHead.staffId}`)).toBe(
      state.seasonYear + 3,
    );
    const hireForTeam = staffState.hireLog
      .filter((entry) => entry.teamId === 'team-00' && entry.role === 'head-coach')
      .slice(-1)[0];
    expect(hireForTeam?.staffId).not.toBe(originalHead.staffId);
  });

  test('staff snapshot round-trips and feeds coaching staff identity', () => {
    const state = buildLeague();
    const staffState = createStaffMarketState({
      state,
      runSeed: RUN_SEED,
      emit: NO_FRANCHISE_EVENTS,
    });
    staffState.lastRolledSeasonYear = state.seasonYear;
    const snapshot = serializeStaffMarketState(staffState);
    const hydrated = hydrateStaffMarketState(snapshot);
    expect(staffBudgetRows(state, hydrated)).toEqual(staffBudgetRows(state, staffState));
    expect(headCoachFor(hydrated, 'team-00')?.displayName).toBe(
      headCoachFor(staffState, 'team-00')?.displayName,
    );
    const withStaff: HotSeatState = {
      ...state,
      franchiseSystems: { staff: snapshot },
    };
    const head = headCoachFor(staffState, 'team-01')!;
    const scheme = hotSeatTeamSchemeFor(withStaff, 'team-01');
    if (
      head.preferredScheme !== null &&
      ['pace-and-space', 'grit-and-grind', 'heliocentric', 'motion-read-react', 'inside-out'].includes(
        head.preferredScheme,
      )
    ) {
      expect(scheme).toBe(head.preferredScheme);
    }
    const coaching = hotSeatTeamCoachingFor(withStaff, 'team-01');
    expect(coaching.identity.staffId).toBe(head.staffId);
    expect(hotSeatStateSchema.parse(withStaff).franchiseSystems?.staff?.version).toBe(1);
  });
});

describe('franchise crisis roster', () => {
  test('injury role needs use primary position instead of broad playable lists', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const guard = roster[0]!;
    guard.positions = { ...guard.positions, primary: 'PG', playable: ['PF', 'PG', 'SF', 'SG'] };
    guard.detailedRatings = { ...guard.detailedRatings, passing: 85, ballHandling: 86 };
    expect(crisisNeedForInjuredPlayer(guard)).toBe('guard-creator');
    const wing = roster[2]!;
    wing.positions = { ...wing.positions, primary: 'SF', playable: ['PF', 'PG', 'SF', 'SG'] };
    wing.detailedRatings = {
      ...wing.detailedRatings,
      threePoint: 82,
      block: 55,
      interiorDefense: 52,
    };
    expect(crisisNeedForInjuredPlayer(wing)).toBe('wing-shooter');
    const big = roster[3]!;
    big.positions = { ...big.positions, primary: 'PF', playable: ['PF', 'PG', 'SF', 'SG'] };
    big.detailedRatings = { ...big.detailedRatings, block: 60, interiorDefense: 55 };
    expect(crisisNeedForInjuredPlayer(big)).toBe('rebounder');
    expect(crisisRoleScore(guard, 'guard-creator')).toBeGreaterThan(
      crisisRoleScore(big, 'guard-creator'),
    );
  });

  test('crisis evaluation detects hardship and load management caps heavy legs', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const health = state.season.health['team-00']!;
    for (const player of roster.slice(0, 5)) {
      health.players[player.playerId]!.injuryGamesRemaining = 40;
      health.players[player.playerId]!.injuryLabel = 'foot fracture';
      health.players[player.playerId]!.injurySeverity = 'long-term';
    }
    const evaluation = evaluateTeamCrisis(state, 'team-00');
    expect(evaluation.level).toBe('hardship');
    expect(evaluation.disabledPlayer).not.toBeNull();
    const crisisState = createCrisisRosterState({ state, runSeed: RUN_SEED });
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    const summary = crisisSummary({ state, crisisState });
    expect(summary.totalHardshipSignings).toBeGreaterThan(0);
    expect(summary.totalDisabledExceptions).toBeGreaterThan(0);
    expect(summary.rows.some((row) => row.disabledException)).toBe(true);
  });

  test('DPE is one contract, salary-capped, and cannot be granted twice for one player', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const top = roster[0]!;
    top.contract = { ...top.contract, salaryDollars: 40_000_000 };
    const health = state.season.health['team-00']!;
    for (const player of roster.slice(0, 5)) {
      health.players[player.playerId]!.injuryGamesRemaining = 40;
      health.players[player.playerId]!.injuryLabel = 'foot fracture';
      health.players[player.playerId]!.injurySeverity = 'long-term';
    }
    const crisisState = createCrisisRosterState({ state, runSeed: RUN_SEED });
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    const teamState = crisisState.teams.get('team-00')!;
    const granted = state.players.find(
      (player) => player.playerId === teamState.disabledExceptionPlayerId,
    )!;
    const capRules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
    expect(teamState.disabledExceptionAllowanceDollars).toBe(
      Math.round(Math.min(granted.contract.salaryDollars * 0.5, capRules.fullMleDollars)),
    );
    expect(teamState.disabledExceptionAllowanceDollars).toBe(capRules.fullMleDollars);

    const extra = roster[5]!;
    health.players[extra.playerId]!.injuryGamesRemaining = 40;
    health.players[extra.playerId]!.injuryLabel = 'foot fracture';
    health.players[extra.playerId]!.injurySeverity = 'long-term';
    runCrisisManagement({
      state,
      crisisState,
      slot: 20,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    const tradedId = teamState.disabledExceptionPlayerId!;
    const traded = state.players.find((player) => player.playerId === tradedId)!;
    const tradedHealth = health.players[tradedId]!;
    delete health.players[tradedId];
    state.season.health['team-01']!.players[tradedId] = tradedHealth;
    traded.teamId = 'team-01' as HotSeatPlayer['teamId'];
    runCrisisManagement({
      state,
      crisisState,
      slot: 30,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    expect(crisisState.totalDisabledExceptions).toBe(1);
    expect(crisisState.teams.get('team-01')?.disabledExceptionPlayerId ?? null).toBeNull();
  });

  test('load management stays off for healthy contenders and only caps extreme fatigue', () => {
    const state = buildLeague();
    const player = state.players.filter((entry) => entry.teamId === 'team-01')[3]!;
    const health = state.season.health['team-01']!.players[player.playerId]!;
    const crisisState = createCrisisRosterState({ state, runSeed: RUN_SEED });
    health.fatigue = 65;
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    expect(health.minutesLimit ?? null).toBeNull();
    health.fatigue = 85;
    runCrisisManagement({
      state,
      crisisState,
      slot: 20,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    expect(health.minutesLimit).not.toBeNull();
    expect(health.minutesLimit ?? 99).toBeLessThanOrEqual(33);
  });

  test('crisis snapshot round-trips', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const health = state.season.health['team-00']!;
    for (const player of roster.slice(0, 4)) {
      health.players[player.playerId]!.injuryGamesRemaining = 30;
      health.players[player.playerId]!.injuryLabel = 'stress fracture';
      health.players[player.playerId]!.injurySeverity = 'long-term';
    }
    const crisisState = createCrisisRosterState({ state, runSeed: RUN_SEED });
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: NO_FRANCHISE_EVENTS,
    });
    const snapshot = serializeCrisisRosterState(crisisState);
    const hydrated = hydrateCrisisRosterState(snapshot, RUN_SEED);
    expect(crisisSummary({ state, crisisState: hydrated })).toEqual(
      crisisSummary({ state, crisisState }),
    );
    expect(hydrated.totalDisabledExceptions).toBe(crisisState.totalDisabledExceptions);
  });
});

describe('franchise era fidelity', () => {
  test('era cap table, style interpolation, evolution, salary model and profile transform', () => {
    expect(Object.keys(ERA_CAP_DOLLARS_BY_YEAR).length).toBeGreaterThanOrEqual(24);
    expect(eraCapDollarsForYear(2012)).toBe(58_044_000);
    expect(eraCapDollarsForYear(2016)).toBe(94_143_000);
    expect(eraCapDollarsForYear(2023)).toBe(136_021_000);
    expect(eraCapDollarsForYear(2026)).toBe(165_000_000);
    const fixed2012 = eraStyleForSeason({
      seasonYear: 2012,
      baseSeasonYear: 2012,
      eraEvolution: false,
    });
    const evolved2026 = eraStyleForSeason({
      seasonYear: 2026,
      baseSeasonYear: 2026,
      eraEvolution: true,
    });
    expect(fixed2012.evolved).toBe(false);
    expect(evolved2026.evolved).toBe(false);
    const evolvedAfter = eraStyleForSeason({
      seasonYear: 2030,
      baseSeasonYear: 2026,
      eraEvolution: true,
    });
    expect(evolvedAfter.evolved).toBe(true);
    expect(evolvedAfter.style.league3PARate).toBeGreaterThan(0.4);
    const snapshot = eraEconomicSnapshot({
      seasonYear: 2026,
      baseSeasonYear: 2026,
      eraEvolution: true,
    });
    expect(snapshot.salaryCapDollars).toBe(165_000_000);
    expect(snapshot.capLineSimulationDollars).toBe(125_000_000);
    const state = buildLeague();
    const player = state.players[0]!;
    const salary = eraFairSalaryDollarsForPlayer(player, {
      seasonYear: 2012,
      baseSeasonYear: 2012,
    });
    expect(salary).toBeGreaterThan(0);
    const profile = applyEraFidelityToProfile({
      profile: DEFAULT_ERA_SIM_PROFILE,
      seasonYear: 2013,
      baseSeasonYear: 2012,
      eraFidelity: true,
      eraEvolution: false,
    });
    expect(profile.profileVersion).not.toBe(DEFAULT_ERA_SIM_PROFILE.profileVersion);
    expect(profile.parameters.league3PARate).toBeGreaterThan(0.15);
    const seasonProfile = hotSeatEraProfileForSeason(DEFAULT_ERA_SIM_PROFILE, {
      seasonYear: 2030,
      baseSeasonYear: 2026,
    });
    expect(seasonProfile.profileVersion).toContain('+era');
    expect(seasonProfile.parameters.source).toContain('+ evolution');
    const reprice = repriceContractsForEra({ state, emit: NO_FRANCHISE_EVENTS });
    expect(reprice.repricedPlayers).toBeGreaterThan(0);
  });
});
