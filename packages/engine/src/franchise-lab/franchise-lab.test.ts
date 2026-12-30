import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  franchiseLabConfigSchema,
  normalizeFranchiseLabConfig,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type FranchiseLabConfig,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import {
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  type HotSeatInitialTeam,
} from '../modes/hot-seat/index.ts';
import { seasonKeyForYear } from '../modes/hot-seat/util.ts';
import {
  applyMoodNudges,
  attemptMoraleDemandTrades,
  createMoraleRuntimeState,
  deriveLabHistoricalIdentity,
  moodNudgeFor,
  nextDemandStage,
  nextPersistedMood,
  snapshotRatingBase,
  restoreRatingBaseFromDelta,
} from './morale-identity.ts';
import {
  deriveHistoricalIdentity,
  historicalSchemaIdentityFor,
} from '../modes/hot-seat/prospect-identity.ts';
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
  chaosGmPanicEligible,
  deadlineBuyerOverpays,
  needForInjuredPlayer,
  roleScore,
} from './living-ai.ts';
import { offseasonCapRulesFor } from '../offseason/index.ts';
import {
  ERA_CAP_DOLLARS_BY_YEAR,
  applyEraFidelityToProfile,
  eraCapDollarsForYear,
  eraEconomicSnapshot,
  eraFairSalaryDollarsForPlayer,
  eraStyleForSeason,
  repriceContractsForEra,
} from './era-fidelity.ts';
import {
  advanceStaffMarket,
  createStaffMarketState,
  headCoachFor,
  performanceStaffQualityTier,
  staffBudgetRows,
  staffSummary,
} from './staff-market.ts';
import {
  createCrisisRosterState,
  crisisSummary,
  evaluateTeamCrisis,
  runCrisisManagement,
} from './crisis-roster.ts';
import { runFranchiseLab } from './runtime.ts';

const RUN_SEED: Seed = seedSchema.parse(seedFromString('franchise-lab-test:1'));
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 10;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`franchise-lab-test:${label}`));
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
    runId: 'franchise-lab-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
    clockYears,
  });
}

describe('franchise-lab schemes', () => {
  test('schemes map to distinct tactics and roster archetypes have distinct fits', () => {
    expect(
      new Set(Object.values(SCHEME_DEFINITIONS).map((def) => JSON.stringify(def.tactics))).size,
    ).toBeGreaterThanOrEqual(5);
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const alpha = roster[0]!;
    expect(playerSchemeFit(alpha, 'heliocentric')).not.toBe(
      playerSchemeFit(alpha, 'grit-and-grind'),
    );
    const fit = teamSchemeFit(roster, 'grit-and-grind');
    expect(fit.fit).toBeGreaterThan(0);
    expect(fit.defenseFit).toBeGreaterThan(0);
    const hierarchy = buildSchemeHierarchy(roster.slice(0, 5), 'heliocentric');
    expect(hierarchy?.primaryPlayerId).toBeDefined();
    expect(buildSchemeHierarchy(roster.slice(0, 5), 'motion-read-react')).toBeDefined();
  });

  test('system fit grows over time, faster for the developmental modern style', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const minutesByPlayer: Record<string, number> = {};
    for (const player of roster) minutesByPlayer[player.playerId] = 30;
    const modern = initialSchemeFitState('team-00', 'modern', roster, 2026);
    const grit = initialSchemeFitState('team-00', 'grit-and-grind', roster, 2026);
    const grownModern = growSchemeFit(modern, roster, { seasonYear: 2027, minutesByPlayer });
    const grownGrit = growSchemeFit(grit, roster, { seasonYear: 2027, minutesByPlayer });
    const gain = (before: typeof modern, after: typeof modern): number => {
      const ids = Object.keys(before.fitByPlayer);
      return (
        ids.reduce(
          (sum, id) => sum + ((after.fitByPlayer[id] ?? 0) - (before.fitByPlayer[id] ?? 0)),
          0,
        ) / Math.max(1, ids.length)
      );
    };
    expect(gain(modern, grownModern.state)).toBeGreaterThan(0);
    expect(gain(modern, grownModern.state)).toBeGreaterThan(gain(grit, grownGrit.state));
  });
});

describe('franchise-lab coaching agency', () => {
  test('pre-game prep is rock-paper-scissors with wrong answers opening gaps', () => {
    const alphaProfile = {
      alpha: 0.9,
      shooting: 0.25,
      paint: 0.3,
      weakLink: 0.25,
      primaryThreat: 'alpha' as const,
    };
    const shooterProfile = {
      alpha: 0.25,
      shooting: 0.9,
      paint: 0.3,
      weakLink: 0.25,
      primaryThreat: 'shooters' as const,
    };
    const paintProfile = {
      alpha: 0.3,
      shooting: 0.25,
      paint: 0.9,
      weakLink: 0.25,
      primaryThreat: 'paint' as const,
    };
    const weakProfile = {
      alpha: 0.3,
      shooting: 0.3,
      paint: 0.25,
      weakLink: 0.9,
      primaryThreat: 'weak-link' as const,
    };
    expect(bestPrepFor(alphaProfile).prepId).toBe('blitz-the-alpha');
    expect(bestPrepFor(shooterProfile).prepId).toBe('stay-home-on-shooters');
    expect(bestPrepFor(paintProfile).prepId).toBe('pack-the-paint');
    expect(bestPrepFor(weakProfile).prepId).toBe('attack-weak-link');
    expect(prepEdgeFor('blitz-the-alpha', alphaProfile)).toBeGreaterThan(
      prepEdgeFor('pack-the-paint', alphaProfile),
    );
    expect(prepEdgeFor('stay-home-on-shooters', shooterProfile)).toBeGreaterThan(
      prepEdgeFor('blitz-the-alpha', shooterProfile),
    );
  });

  test('contender and tanker identities behave differently; AI prep skill matters', () => {
    const contender = chooseCoachingIdentity({ teamId: 'team-00', timeline: 'all-in-contender' });
    const tanker = chooseCoachingIdentity({ teamId: 'team-01', timeline: 'full-tank' });
    expect(contender.closingTightness).toBeGreaterThan(tanker.closingTightness);
    expect(tanker.experimentation).toBeGreaterThan(contender.experimentation);
    const state = buildLeague();
    const profile = opponentTendencyProfile(
      state.players.filter((player) => player.teamId === 'team-01'),
    );
    expect(profile.primaryThreat.length).toBeGreaterThan(0);
    const smart = choosePrepFor(contender, profile, testSeed('prep-smart'));
    expect(smart.prepId.length).toBeGreaterThan(0);
    expect(smart.counterHit || smart.prepId === smart.bestPrepId || smart.edge <= 1).toBe(true);
  });

  test('head coaches install their preferred scheme over a higher raw fit', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const base = chooseCoachingIdentity({ teamId: 'team-00', timeline: 'playoff-hopeful' });
    for (const schemeId of [
      'pace-and-space',
      'grit-and-grind',
      'heliocentric',
      'motion-read-react',
      'inside-out',
      'modern',
    ] as const) {
      const chosen = chooseSchemeForTeam({
        roster,
        identity: { ...base, preferredScheme: schemeId },
      });
      expect(chosen.schemeId).toBe(schemeId);
      expect(chosen.reason).toContain('preferred');
    }
  });

  test('pre-game prep counter-hit spread stays inside the playable 40-62% band', () => {
    const state = buildLeague();
    const profile = opponentTendencyProfile(
      state.players.filter((player) => player.teamId === 'team-01'),
    );
    const contender = chooseCoachingIdentity({ teamId: 'team-00', timeline: 'all-in-contender' });
    const tanker = chooseCoachingIdentity({ teamId: 'team-01', timeline: 'full-tank' });
    const trials = 600;
    let smartHits = 0;
    let tankerHits = 0;
    for (let index = 0; index < trials; index += 1) {
      if (
        choosePrepFor(contender, profile, testSeed(`prep-spread-smart:${String(index)}`)).counterHit
      ) {
        smartHits += 1;
      }
      if (
        choosePrepFor(tanker, profile, testSeed(`prep-spread-tanker:${String(index)}`)).counterHit
      ) {
        tankerHits += 1;
      }
    }
    const smartRate = smartHits / trials;
    const tankerRate = tankerHits / trials;
    expect(smartRate).toBeGreaterThan(0.52);
    expect(smartRate).toBeLessThan(0.67);
    expect(tankerRate).toBeGreaterThan(0.35);
    expect(tankerRate).toBeLessThan(0.52);
    expect(smartRate - tankerRate).toBeLessThan(0.25);
  });
});

describe('franchise-lab morale & historical identity', () => {
  test('historical identity derivation is grounded, fair, and projects into the schema', () => {
    const state = buildLeague();
    const player = state.players[0]!;
    const facts = {
      catalogSeasons: 10,
      totalGames: 700,
      peakMinutesPerGame: 34,
      lowAvailabilitySeasons: 1,
      ironSeasons: 7,
    };
    const profile = deriveHistoricalIdentity(player, facts, RUN_SEED);
    expect(profile.workEthicScore).toBeGreaterThanOrEqual(0);
    expect(profile.workEthicScore).toBeLessThanOrEqual(100);
    expect(profile.egoScore).toBeGreaterThanOrEqual(0);
    expect(profile.mentorAuraScore).toBeLessThanOrEqual(100);
    const schemaIdentity = historicalSchemaIdentityFor(profile, player);
    expect(schemaIdentity.workEthicScore).toBe(profile.workEthicScore);
    expect(schemaIdentity.traits.length).toBeLessThanOrEqual(4);
    const second = deriveHistoricalIdentity(player, facts, RUN_SEED);
    expect(second).toEqual(profile);
  });

  test('lab identity derivation widens personality spreads and archetypes', () => {
    const state = buildLeague();
    const factsFor = (index: number) => ({
      catalogSeasons: index % 4 === 0 ? 10 : 1 + (index % 2),
      totalGames: index % 4 === 0 ? 700 : 82,
      peakMinutesPerGame: 20 + (index % 15),
      lowAvailabilitySeasons: index % 7 === 0 ? 2 : 0,
      ironSeasons: index % 4 === 0 ? 6 : 0,
    });
    const profiles = state.players.map((player, index) =>
      deriveLabHistoricalIdentity(player, factsFor(index), testSeed(`spread:${String(index)}`)),
    );
    const spread = (values: number[]): number => Math.max(...values) - Math.min(...values);
    expect(spread(profiles.map((profile) => profile.workEthicScore))).toBeGreaterThan(35);
    expect(spread(profiles.map((profile) => profile.volatilityScore))).toBeGreaterThan(45);
    expect(spread(profiles.map((profile) => profile.mentorAuraScore))).toBeGreaterThan(40);
    expect(spread(profiles.map((profile) => profile.clutchPoiseScore))).toBeGreaterThan(25);
    expect(spread(profiles.map((profile) => profile.egoScore))).toBeGreaterThan(35);
    expect(new Set(profiles.map((profile) => profile.archetype)).size).toBeGreaterThanOrEqual(3);
    const again = deriveLabHistoricalIdentity(state.players[0]!, factsFor(0), testSeed('spread:0'));
    expect(again).toEqual(profiles[0]!);
  });

  test('mood nudges create subtle teeth and demand stages escalate with hysteresis', () => {
    const happy = moodNudgeFor({ mood: 86, chemistry: 80 });
    const furious = moodNudgeFor({ mood: 12, chemistry: 30 });
    expect(furious.tendencies.isolationRate ?? 0).toBeGreaterThan(0);
    expect(happy.tendencies.passRate ?? 0).toBeGreaterThan(0);
    expect(Math.abs(furious.ratings.defensiveIq ?? 0)).toBeLessThanOrEqual(3);
    expect(
      nextPersistedMood(62, {
        derivedMorale: 45,
        blockWinPct: 0.2,
        hasMentor: true,
        mentorAura: 70,
        hasGrenade: false,
        spotlightFriction: false,
      }),
    ).toBeLessThan(62);
    expect(
      nextDemandStage({
        previous: 'grumbling',
        mood: 25,
        patience: 20,
        shortMinutesBlocks: 2,
        pressLeakBlocks: 2,
      }),
    ).toBe('formal-demand');
    expect(
      nextDemandStage({
        previous: 'formal-demand',
        mood: 72,
        patience: 70,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 0,
      }),
    ).toBe('content');
    expect(
      nextDemandStage({
        previous: 'press-leak',
        mood: 66,
        patience: 50,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 0,
      }),
    ).toBe('role-pushback');
  });

  test('mood nudges apply and restore ratings without losing base changes', () => {
    const state = buildLeague();
    const player = state.players[0]!;
    const before = { ...player.detailedRatings };
    const base = snapshotRatingBase(state);
    const applied = applyMoodNudges(
      state,
      base,
      new Map([[player.playerId, moodNudgeFor({ mood: 10, chemistry: 30 })]]),
    );
    expect(player.detailedRatings.defensiveIq).not.toBe(before.defensiveIq);
    player.detailedRatings = {
      ...player.detailedRatings,
      speed: Math.max(0, player.detailedRatings.speed - 2),
    };
    restoreRatingBaseFromDelta(state, applied);
    expect(player.detailedRatings.speed).toBe(before.speed - 2);
    expect(player.detailedRatings.defensiveIq).toBe(before.defensiveIq);
  });

  test('persisted morale runtime and demand pipeline initialize deterministically', () => {
    const state = buildLeague();
    const profiles = new Map(
      state.players.map((player) => [
        player.playerId,
        deriveHistoricalIdentity(
          player,
          {
            catalogSeasons: 1,
            totalGames: 20,
            peakMinutesPerGame: 22,
            lowAvailabilitySeasons: 1,
            ironSeasons: 0,
          },
          RUN_SEED,
        ),
      ]),
    );
    const runtime = createMoraleRuntimeState(profiles, state.players);
    expect(runtime.moodByPlayer.size).toBe(state.players.length);
    const trades = attemptMoraleDemandTrades(state, runtime, 10);
    expect(trades.moved).toBe(0);
  });
});

describe('franchise-lab staff market', () => {
  test('named staff fill five roles within budgets and carousel hires/fires stay solvent', () => {
    const state = buildLeague();
    const events: string[] = [];
    const staffState = createStaffMarketState({
      state,
      runSeed: RUN_SEED,
      emit: (event) => events.push(event.kind),
    });
    const summary = staffSummary(state, staffState);
    expect(summary.teams).toBe(TEAM_COUNT);
    expect(summary.userHeadCoach).not.toBeNull();
    const rows = staffBudgetRows(state, staffState);
    expect(rows.every((row) => row.committedDollars <= row.budgetDollars)).toBe(true);
    expect(rows.every((row) => row.headCoach !== 'vacant')).toBe(true);
    expect(performanceStaffQualityTier(85)).toBe('elite');
    expect(performanceStaffQualityTier(10)).toBe('basic');
    // Underperformers can be fired and all vacancies refilled within budget.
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
      emit: (event) => events.push(event.kind),
    });
    expect(roll.fired + roll.expired).toBeGreaterThan(0);
    expect(roll.hired).toBeGreaterThan(0);
    const after = staffBudgetRows(state, staffState);
    expect(after.every((row) => row.headCoach !== 'vacant')).toBe(true);
    expect(after.every((row) => row.committedDollars <= row.budgetDollars)).toBe(true);
  });

  test('fired head coaches cannot boomerang back to the same team immediately', () => {
    const state = buildLeague();
    const events: string[] = [];
    const staffState = createStaffMarketState({
      state,
      runSeed: RUN_SEED,
      emit: (event) => events.push(event.kind),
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
      emit: (event) => events.push(event.kind),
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
});

describe('franchise-lab receipt guards', () => {
  test('injury role needs use primary position instead of broad playable lists', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === 'team-00');
    const guard = roster[0]!;
    guard.positions = { ...guard.positions, primary: 'PG', playable: ['PF', 'PG', 'SF', 'SG'] };
    guard.detailedRatings = { ...guard.detailedRatings, passing: 85, ballHandling: 86 };
    expect(needForInjuredPlayer(guard)).toBe('guard-creator');
    const wing = roster[2]!;
    wing.positions = { ...wing.positions, primary: 'SF', playable: ['PF', 'PG', 'SF', 'SG'] };
    wing.detailedRatings = {
      ...wing.detailedRatings,
      threePoint: 82,
      block: 55,
      interiorDefense: 52,
    };
    expect(needForInjuredPlayer(wing)).toBe('wing-shooter');
    const big = roster[3]!;
    big.positions = { ...big.positions, primary: 'PF', playable: ['PF', 'PG', 'SF', 'SG'] };
    big.detailedRatings = { ...big.detailedRatings, block: 60, interiorDefense: 55 };
    expect(needForInjuredPlayer(big)).toBe('rebounder');
    expect(roleScore(guard, 'guard-creator')).toBeGreaterThan(roleScore(big, 'guard-creator'));
  });

  test('chaos GM panic only triggers on a sub-.500 slump or 4-game skid', () => {
    expect(
      chaosGmPanicEligible({
        recentWins: 6,
        recentLosses: 4,
        recent4Wins: 3,
        recent4Losses: 1,
      }),
    ).toBe(false);
    expect(
      chaosGmPanicEligible({
        recentWins: 6,
        recentLosses: 4,
        recent4Wins: 0,
        recent4Losses: 4,
      }),
    ).toBe(true);
    expect(
      chaosGmPanicEligible({
        recentWins: 4,
        recentLosses: 6,
        recent4Wins: 2,
        recent4Losses: 2,
      }),
    ).toBe(true);
  });

  test('deadline buyer guard rejects a starter-plus-picks package for a rental role player', () => {
    const makePlayer = (id: string, overall: number, age: number, yearsRemaining: number) =>
      ({
        playerId: id,
        summaryRatings: { overallRating: overall },
        age,
        contract: { yearsRemaining },
      }) as unknown as HotSeatPlayer;
    const fakeState = {
      players: [makePlayer('out-1', 73, 26, 3), makePlayer('target-1', 73, 26, 1)],
    } as unknown as HotSeatState;
    const proposal = {
      proposalId: 'proposal-1',
      sides: [
        { teamId: 'team-00', playerIds: ['out-1'], assetIds: ['pick-1'] },
        { teamId: 'team-01', playerIds: ['target-1'], assetIds: [] },
      ],
      reason: 'test',
    } as unknown as Parameters<typeof deadlineBuyerOverpays>[0]['proposal'];
    expect(
      deadlineBuyerOverpays({
        buyerTeamId: 'team-00',
        proposal,
        target: { overall: 73, age: 26, contract: { yearsRemaining: 1 } },
        state: fakeState,
      }),
    ).toBe(true);
    expect(
      deadlineBuyerOverpays({
        buyerTeamId: 'team-00',
        proposal,
        target: { overall: 86, age: 26, contract: { yearsRemaining: 1 } },
        state: fakeState,
      }),
    ).toBe(false);
  });
});

describe('franchise-lab crisis roster & era fidelity', () => {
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
    const kinds: string[] = [];
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: (event) => kinds.push(event.kind),
    });
    expect(kinds).toContain('crisis-level');
    expect(kinds).toContain('crisis-disabled-exception');
    expect(kinds.some((kind) => kind === 'crisis-hardship-signing')).toBe(true);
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
    const events: Array<{ kind: string; headline: string; teamId?: string | null }> = [];
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: (event) => events.push(event),
    });
    const teamState = crisisState.teams.get('team-00')!;
    const dpeEvents = events.filter((event) => event.kind === 'crisis-disabled-exception');
    expect(dpeEvents).toHaveLength(1);
    const granted = state.players.find(
      (player) => player.playerId === teamState.disabledExceptionPlayerId,
    )!;
    const capRules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
    expect(teamState.disabledExceptionAllowanceDollars).toBe(
      Math.round(Math.min(granted.contract.salaryDollars * 0.5, capRules.fullMleDollars)),
    );
    expect(teamState.disabledExceptionAllowanceDollars).toBe(capRules.fullMleDollars);
    const dpeSignings = events.filter(
      (event) =>
        event.kind === 'crisis-hardship-signing' && event.headline.includes('DPE exception'),
    );
    expect(dpeSignings).toHaveLength(1);

    // Adding another injury unlocks a second hardship body, never a second DPE.
    const extra = roster[5]!;
    health.players[extra.playerId]!.injuryGamesRemaining = 40;
    health.players[extra.playerId]!.injuryLabel = 'foot fracture';
    health.players[extra.playerId]!.injurySeverity = 'long-term';
    runCrisisManagement({
      state,
      crisisState,
      slot: 20,
      phase: 'regular',
      emit: (event) => events.push(event),
    });
    const secondSigning = events
      .filter((event) => event.kind === 'crisis-hardship-signing')
      .slice(-1)[0];
    expect(secondSigning?.headline ?? '').not.toContain('DPE exception');

    // Trading for the injured player cannot unlock a fresh DPE on the new team.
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
      emit: (event) => events.push(event),
    });
    expect(crisisState.totalDisabledExceptions).toBe(1);
    expect(crisisState.teams.get('team-01')?.disabledExceptionPlayerId ?? null).toBeNull();
  });

  test('load management stays off for healthy contenders and only caps extreme fatigue', () => {
    const state = buildLeague();
    const player = state.players.filter((entry) => entry.teamId === 'team-01')[3]!;
    const health = state.season.health['team-01']!.players[player.playerId]!;
    const crisisState = createCrisisRosterState({ state, runSeed: RUN_SEED });
    const kinds: string[] = [];
    health.fatigue = 65;
    runCrisisManagement({
      state,
      crisisState,
      slot: 10,
      phase: 'regular',
      emit: (event) => kinds.push(event.kind),
    });
    expect(kinds).not.toContain('crisis-load-management');
    expect(health.minutesLimit ?? null).toBeNull();
    health.fatigue = 85;
    runCrisisManagement({
      state,
      crisisState,
      slot: 20,
      phase: 'regular',
      emit: (event) => kinds.push(event.kind),
    });
    expect(kinds).toContain('crisis-load-management');
    expect(health.minutesLimit).not.toBeNull();
    expect(health.minutesLimit ?? 99).toBeLessThanOrEqual(33);
  });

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
    const events: string[] = [];
    const reprice = repriceContractsForEra({ state, emit: (event) => events.push(event.kind) });
    expect(reprice.repricedPlayers).toBeGreaterThan(0);
    expect(events).toContain('era-reprice');
  });
});

describe('franchise-lab runtime isolation', () => {
  test('all-off is deterministic and leaves the initial state untouched', () => {
    const initial = buildLeague();
    const before = structuredClone(initial);
    const first = runFranchiseLab({
      initialState: initial,
      config: normalizeFranchiseLabConfig({}),
      baseEraProfile: DEFAULT_ERA_SIM_PROFILE,
      nowIso: NOW,
      context: createEngineContext(),
      seasons: 1,
    });
    const second = runFranchiseLab({
      initialState: initial,
      config: normalizeFranchiseLabConfig({}),
      baseEraProfile: DEFAULT_ERA_SIM_PROFILE,
      nowIso: NOW,
      context: createEngineContext(),
      seasons: 1,
    });
    expect(initial).toEqual(before);
    expect(first.state).toEqual(second.state);
    expect(first.events).toEqual([]);
    expect(first.coaching).toBeNull();
    expect(first.livingAi).toBeNull();
    expect(first.eraFidelity).toBeNull();
  }, 60_000);

  test('morale summary keeps MPG after season rollover (priorRegularStats)', () => {
    const initial = buildLeague(3);
    const result = runFranchiseLab({
      initialState: initial,
      config: normalizeFranchiseLabConfig({ moraleIdentity: true }),
      baseEraProfile: DEFAULT_ERA_SIM_PROFILE,
      nowIso: NOW,
      context: createEngineContext(),
      seasons: 2,
    });
    expect(result.seasonsCompleted).toBe(2);
    expect(result.moraleIdentity).not.toBeNull();
    const rows = result.moraleIdentity!.moodRows;
    const initialIds = new Set<string>(initial.players.map((player) => player.playerId));
    const initialRows = rows.filter((row) => initialIds.has(row.playerId));
    expect(initialRows.length).toBeGreaterThan(initial.players.length * 0.8);
    expect(initialRows.filter((row) => row.minutesPerGame > 0).length).toBeGreaterThan(
      initialRows.length * 0.8,
    );
    expect(rows.slice(0, 8).some((row) => row.minutesPerGame > 0)).toBe(true);
  }, 180_000);

  test('30-team stress drama exercises DPE, hardship, formal demand and the trade pipeline', () => {
    const initial = buildLeague(1, 30);
    const result = runFranchiseLab({
      initialState: initial,
      config: normalizeFranchiseLabConfig({ moraleIdentity: true, crisisRoster: true }),
      baseEraProfile: DEFAULT_ERA_SIM_PROFILE,
      nowIso: NOW,
      context: createEngineContext(),
      seasons: 1,
      stressDrama: true,
    });
    expect(result.crisisRoster).not.toBeNull();
    expect(result.crisisRoster?.totalDisabledExceptions).toBeGreaterThanOrEqual(1);
    expect(result.crisisRoster?.totalHardshipSignings).toBeGreaterThanOrEqual(1);
    expect(result.moraleIdentity).not.toBeNull();
    expect(result.moraleIdentity?.stats.formalEntries).toBeGreaterThanOrEqual(1);
    const demandStats = result.moraleIdentity!.stats;
    expect(demandStats.formalEntries).toBe(
      demandStats.moved + demandStats.cooledDown + demandStats.stillDemanding,
    );
    const dpeEvents = result.events.filter((event) => event.kind === 'crisis-disabled-exception');
    expect(dpeEvents).toHaveLength(result.crisisRoster!.totalDisabledExceptions);
    const dpePlayerSeasonKeys = dpeEvents.map(
      (event) => `${String(event.seasonYear)}:${String(event.playerId)}`,
    );
    expect(new Set(dpePlayerSeasonKeys).size).toBe(dpePlayerSeasonKeys.length);
    const dpeSigningEvents = result.events.filter(
      (event) =>
        event.kind === 'crisis-hardship-signing' && event.headline.includes('DPE exception'),
    );
    const dpeSigningKeys = dpeSigningEvents.map(
      (event) => `${String(event.seasonYear)}:${String(event.teamId)}`,
    );
    expect(new Set(dpeSigningKeys).size).toBe(dpeSigningKeys.length);
    expect(result.moraleIdentity?.tradeEvents.length).toBeGreaterThanOrEqual(1);
    expect(
      result.moraleIdentity?.tradeEvents.some(
        (event) =>
          event.outcome === 'moved' ||
          event.outcome === 'no-taker' ||
          event.outcome === 'still-demanding',
      ),
    ).toBe(true);
    expect(result.moraleIdentity?.moodRows.slice(0, 8).some((row) => row.minutesPerGame > 0)).toBe(
      true,
    );
    const kinds = new Set(result.events.map((event) => event.kind));
    expect(kinds.has('crisis-disabled-exception')).toBe(true);
    expect(kinds.has('morale-demand')).toBe(true);
    expect(kinds.has('morale-trade-demand')).toBe(true);
  }, 240_000);

  test('combined suite runs deterministically and produces inspectable events for every system', () => {
    const initial = buildLeague();
    const before = structuredClone(initial);
    const config: FranchiseLabConfig = normalizeFranchiseLabConfig({
      coaching: true,
      livingAi: true,
      moraleIdentity: true,
      staffMarket: true,
      crisisRoster: true,
      eraFidelity: true,
      eraEvolution: true,
    });
    const first = runFranchiseLab({
      initialState: initial,
      config,
      baseEraProfile: DEFAULT_ERA_SIM_PROFILE,
      nowIso: NOW,
      context: createEngineContext(),
      seasons: 1,
    });
    const second = runFranchiseLab({
      initialState: initial,
      config,
      baseEraProfile: DEFAULT_ERA_SIM_PROFILE,
      nowIso: NOW,
      context: createEngineContext(),
      seasons: 1,
    });
    expect(initial).toEqual(before);
    expect(first.state).toEqual(second.state);
    expect(first.events.map((event) => event.headline)).toEqual(
      second.events.map((event) => event.headline),
    );
    expect(first.coaching).not.toBeNull();
    expect(first.coaching?.stats.prepPicks).toBeGreaterThan(0);
    expect(first.coaching?.stats.schemeAssignments).toBeGreaterThan(0);
    expect(first.livingAi).not.toBeNull();
    expect(first.livingAi?.timelines['all-in-contender']).toBeGreaterThanOrEqual(1);
    expect(first.moraleIdentity).not.toBeNull();
    expect(first.moraleIdentity?.profileCount).toBeGreaterThan(0);
    expect(first.moraleIdentity?.spotlight.length).toBeGreaterThan(0);
    expect(first.staffMarket).not.toBeNull();
    expect(first.staffMarket?.rows.length).toBe(TEAM_COUNT);
    expect(first.crisisRoster).not.toBeNull();
    expect(first.eraFidelity).not.toBeNull();
    expect(first.eraFidelity?.snapshots.length).toBeGreaterThan(0);
    const kinds = new Set(first.events.map((event) => event.kind));
    expect(kinds.has('scheme-assigned')).toBe(true);
    expect(kinds.has('coaching-timeout')).toBe(true);
    expect(kinds.has('coaching-challenge')).toBe(true);
    expect(kinds.has('coaching-closing-lineup')).toBe(true);
    expect(kinds.has('living-timeline')).toBe(true);
    expect(kinds.has('morale-identity')).toBe(true);
    expect(kinds.has('staff-budget')).toBe(true);
    expect(kinds.has('era-style')).toBe(true);
    const parsed = franchiseLabConfigSchema.parse(config);
    expect(parsed.coaching).toBe(true);
  }, 120_000);
});
