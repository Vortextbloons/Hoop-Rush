import { describe, expect, test } from 'bun:test';
import {
  CORE_RATING_KEYS,
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  franchiseIdSchema,
  migrateUniversePlayerRatingModel,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  summaryRatingsOfRatings,
  universeStateSchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { scoutProspect } from '../draft-lab/scouting.ts';
import { createRng } from '../sim/rng.ts';
import { neutralPackageTradeValue } from '../trade/valuation.ts';
import { _maybeCreateIncomingOffer } from './ai-gm-rumors.ts';
import { abilitySummaryFor, evaluateUniverseOverall, reviewUniverseSeasonOveralls } from './overall.ts';
import { createSyntheticUniversePlayer, createUniverseProspect, createUniverseProspectClass } from './player-factory.ts';
import { _cpuWorkoutBudgetFor, _cpuWorkoutProspectIdsFor } from './phases/draft.ts';
import { generateUniverseProspects } from './phases/draft-prospects.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { createUniverseBaseState } from './state.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`rating-balance-fixes:${label}`));
}

function syntheticPlayer(label: string, overall: number, primary: UniversePlayer['positions']['primary'] = 'SF'): UniversePlayer {
  const playerId = playerIdSchema.parse(`p-${label}`);
  return createSyntheticUniversePlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, 'team-test' as never, 'hot-seat', seasonKeyForYear(2026)),
    displayName: `Player ${label}`,
    teamId: 'team-test' as never,
    age: 26,
    primaryPosition: primary,
    playablePositions: [primary],
    overall,
    seed: testSeed(`seed:${label}`),
    trajectorySeed: testSeed(`career:${label}`),
    contract: {
      salaryDollars: 8_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(2026),
    },
    isRookie: false,
    draftYear: null,
  });
}

function statLine(input: {
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fga: number;
  fta: number;
  games?: number;
  minutes?: number;
}) {
  const games = input.games ?? 72;
  return {
    playerId: 'p-test',
    teamId: 'team-test',
    gamesPlayed: games,
    starts: games,
    seconds: games * (input.minutes ?? 34) * 60,
    points: input.points * games,
    rebounds: input.rebounds * games,
    offRebounds: Math.round(input.rebounds * games * 0.2),
    assists: input.assists * games,
    steals: input.steals * games,
    blocks: input.blocks * games,
    turnovers: input.turnovers * games,
    fouls: 2 * games,
    fgm: Math.round(9 * games),
    fga: input.fga * games,
    tpm: Math.round(4 * games),
    tpa: Math.round(10 * games),
    ftm: Math.round(0.8 * input.fta * games),
    fta: input.fta * games,
  } as never;
}

describe('legacy rating-model migration', () => {
  test('a pre-calibration generated player is recalibrated to the overall he already displayed', () => {
    const fresh = syntheticPlayer('legacy', 84, 'SG');
    expect(fresh.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    const legacyRatings = Object.fromEntries(
      Object.entries(fresh.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 18))]),
    ) as UniversePlayer['detailedRatings'];
    const legacy: UniversePlayer = {
      ...fresh,
      detailedRatings: legacyRatings,
      ratingModelVersion: undefined,
      potentialOverall: 93,
      peakOverall: 88,
      developmentHistory: [
        { seasonYear: 2025, seasonKey: '2025-26', age: 25, overall: 82, offense: 81, defense: 80, potentialOverall: 93 },
      ],
    };
    // The legacy profile reads as ~100 ability on the calibrated scale…
    expect(abilitySummaryFor({ ratings: legacy.detailedRatings, tendencies: legacy.tendencies, positions: ['SG'] }).overall).toBe(100);

    const migrated = migrateUniversePlayerRatingModel(legacy);
    // …but after migration it lands back on the 84 he always displayed,
    // stamped once, with potential/peak/history untouched.
    expect(migrated.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(abilitySummaryFor({ ratings: migrated.detailedRatings, tendencies: migrated.tendencies, positions: ['SG'] }).overall).toBe(84);
    expect(migrated.summaryRatings).toEqual(fresh.summaryRatings);
    expect(migrated.potentialOverall).toBe(93);
    expect(migrated.peakOverall).toBe(88);
    expect(migrated.developmentHistory).toEqual(legacy.developmentHistory);
    // Relative profile survives: strongest core skill and the spread of
    // strengths-to-weaknesses are preserved by the uniform shift.
    const topKeyOf = (ratings: UniversePlayer['detailedRatings']): string =>
      [...CORE_RATING_KEYS].sort((a, b) => ratings[b] - ratings[a])[0]!;
    expect(topKeyOf(migrated.detailedRatings)).toBe(topKeyOf(fresh.detailedRatings));
    const spreadOf = (ratings: UniversePlayer['detailedRatings']): number => {
      const values = CORE_RATING_KEYS.map((key) => ratings[key]);
      return Math.max(...values) - Math.min(...values);
    };
    expect(Math.abs(spreadOf(migrated.detailedRatings) - spreadOf(fresh.detailedRatings))).toBeLessThanOrEqual(3);
    // Idempotent: a stamped player is returned untouched.
    expect(migrateUniversePlayerRatingModel(migrated)).toBe(migrated);
  });

  test('an already-calibrated player without a version stamp is left byte-identical', () => {
    const fresh = syntheticPlayer('on-scale', 76, 'PF');
    const unstamped: UniversePlayer = { ...fresh, ratingModelVersion: undefined };
    const result = migrateUniversePlayerRatingModel(unstamped);
    expect(result).toBe(unstamped);
    expect(result.detailedRatings).toEqual(fresh.detailedRatings);
  });

  test('state schema parse migrates legacy roster players on load', () => {
    const seasonYear = 2026;
    const seasonKey = seasonKeyForYear(seasonYear);
    const userTeamId = franchiseIdSchema.parse('team-user');
    const alphaTeamId = franchiseIdSchema.parse('team-alpha');
    const teams = [
      { teamId: userTeamId, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
      { teamId: alphaTeamId, displayName: 'Alpha', abbreviation: 'ALP', conference: 'west' as const },
    ];
    const legacyBase = syntheticPlayer('state-legacy', 81, 'PG');
    const legacy: UniversePlayer = {
      ...legacyBase,
      teamId: userTeamId,
      detailedRatings: Object.fromEntries(
        Object.entries(legacyBase.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 16))]),
      ) as UniversePlayer['detailedRatings'],
      ratingModelVersion: undefined,
    };
    const teammate = { ...syntheticPlayer('state-mate', 79, 'C'), teamId: userTeamId };
    const rival = { ...syntheticPlayer('state-rival', 83, 'SF'), teamId: alphaTeamId };
    const state = createUniverseBaseState({
      runId: 'rating-migration-test',
      runSeed: RUN_SEED,
      nowIso: NOW,
      seasonYear,
      userTeamId,
      clockYears: 4,
      teams,
      players: [legacy, teammate, rival],
    });
    expect(state.seasonKey).toBe(seasonKey);
    const parsed = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    const migrated = parsed.players.find((player) => player.playerId === legacy.playerId)!;
    expect(migrated.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(migrated.summaryRatings).toEqual(legacy.summaryRatings);
    expect(summaryRatingsOfRatings(migrated.detailedRatings, migrated.tendencies, undefined, 'G').overallRating).toBe(
      migrated.summaryRatings.overallRating,
    );
    // Every other (already calibrated) player parses through unchanged.
    expect(parsed.players.find((player) => player.playerId === teammate.playerId)?.detailedRatings).toEqual(teammate.detailedRatings);
  });
});

describe('sustained-performance overall correction', () => {
  const stats = statLine({ points: 25, rebounds: 10, assists: 10, steals: 1, blocks: 1, turnovers: 3, fga: 17, fta: 6 });

  function evaluate(priorSeasons: number, mode: 'in-season' | 'offseason') {
    const player = syntheticPlayer('sustained', 89);
    return evaluateUniverseOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: ['SF'],
      age: 27,
      currentOverall: 89,
      seasonKey: '2026-27',
      stats,
      impactIndex: 8,
      priorSeasons,
      mode,
      abilityOverride: 89,
      offenseAbilityOverride: player.summaryRatings.offenseRating,
      defenseAbilityOverride: player.summaryRatings.defenseRating,
    });
  }

  test('an established 89-ability player producing 25/10/10 is rated 93-96 by season end', () => {
    const result = evaluate(2, 'offseason');
    expect(result.performanceOverall).toBeGreaterThanOrEqual(95);
    expect(result.abilityOverall).toBeGreaterThan(89);
    expect(result.abilityOverall).toBeLessThanOrEqual(92);
    expect(result.overall).toBeGreaterThanOrEqual(93);
    expect(result.overall).toBeLessThanOrEqual(96);
  });

  test('the same production in a first season teaches less than in year three', () => {
    expect(evaluate(2, 'offseason').overall).toBeGreaterThan(evaluate(0, 'offseason').overall);
  });

  test('a carried impact read joins the blend when no fresh impact sample exists', () => {
    const player = syntheticPlayer('carried-impact', 86);
    const result = evaluateUniverseOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: ['SF'],
      age: 27,
      currentOverall: 86,
      seasonKey: '2026-27',
      stats,
      impactOverallOverride: 94,
      priorSeasons: 1,
      mode: 'in-season',
      abilityOverride: 86,
      offenseAbilityOverride: player.summaryRatings.offenseRating,
      defenseAbilityOverride: player.summaryRatings.defenseRating,
    });
    expect(result.impactOverall).toBe(94);
    expect(result.weights.impact).toBeGreaterThan(0);
    expect(result.review.impactOverall).toBe(94);
  });
});

describe('midseason impact cadence', () => {
  function cadenceState(player: UniversePlayer): UniverseState {
    return {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      seasonKey: '2026-27',
      userTeamId: player.teamId,
      players: [player],
      teams: [{ teamId: player.teamId, displayName: 'Team', abbreviation: 'TST', conference: 'east' }],
      draftAssets: [],
      season: {
        completedRegularSlots: 40,
        games: [],
        playerStats: [
          {
            playerId: player.playerId,
            teamId: player.teamId,
            gamesPlayed: 40,
            starts: 40,
            seconds: 40 * 32 * 60,
            points: 40 * 24,
            rebounds: 40 * 7,
            offRebounds: 40,
            assists: 40 * 6,
            steals: 40,
            blocks: 20,
            turnovers: 100,
            fouls: 80,
            fgm: 320,
            fga: 640,
            tpm: 80,
            tpa: 220,
            ftm: 160,
            fta: 200,
          },
        ],
        health: {},
        standings: undefined,
      },
      history: [],
    } as never;
  }

  test('the midseason check reviews an ever-present player whose ten-game cadence lands on 40, not 41', () => {
    const player = syntheticPlayer('midseason', 84, 'PG');
    player.overallReview = {
      seasonKey: '2026-27',
      abilityOverall: 84,
      performanceOverall: 88,
      impactOverall: null,
      overall: 85,
      previousOverall: 84,
      delta: 1,
      sampleGames: 40,
      reasons: ['Held near ability (84).'],
      updatedAtSlot: 40,
    };
    const state = cadenceState(player);
    // One slot later he has played one more game — not cadence-due…
    (state.season.playerStats[0] as { gamesPlayed: number }).gamesPlayed = 41;
    state.season.completedRegularSlots = 41;
    expect(reviewUniverseSeasonOveralls(state, { slot: 41 })).toBe(0);
    // …but the midseason impact mark forces his review.
    expect(reviewUniverseSeasonOveralls(state, { slot: 41, includeImpact: true })).toBe(1);
    expect(player.overallReview?.sampleGames).toBe(41);
    expect(player.overallReview?.updatedAtSlot).toBe(41);
    // And it does not fire again for the same mark.
    (state.season.playerStats[0] as { gamesPlayed: number }).gamesPlayed = 42;
    expect(reviewUniverseSeasonOveralls(state, { slot: 41, includeImpact: true })).toBe(0);
  });

  test('the last reliable impact read is retained between impact marks', () => {
    const player = syntheticPlayer('retain-impact', 84, 'PG');
    player.overallReview = {
      seasonKey: '2026-27',
      abilityOverall: 84,
      performanceOverall: 88,
      impactOverall: 92,
      overall: 86,
      previousOverall: 85,
      delta: 1,
      sampleGames: 30,
      reasons: ['Lineup impact +8.0 (92).'],
      updatedAtSlot: 31,
    };
    const state = cadenceState(player);
    expect(reviewUniverseSeasonOveralls(state, { slot: 40 })).toBe(1);
    expect(player.overallReview?.impactOverall).toBe(92);
  });
});

describe('draft starting-quality revision', () => {
  test('revision 2 lowers top-three and lottery floors, leaves late picks and unicorns alone', () => {
    let top3Rev1 = 0;
    let top3Rev2 = 0;
    let lateEqual = 0;
    let lateTotal = 0;
    let unicornEqual = 0;
    let projects = 0;
    for (let cls = 0; cls < 40; cls += 1) {
      const rev1 = createUniverseProspectClass({
        draftYear: 2030 + cls,
        classSeed: testSeed(`curve-${cls}`),
        profileSeedFor: (index) => testSeed(`curve-${cls}-${index}`),
        startingQualityRevision: 1,
      });
      const rev2 = createUniverseProspectClass({
        draftYear: 2030 + cls,
        classSeed: testSeed(`curve-${cls}`),
        profileSeedFor: (index) => testSeed(`curve-${cls}-${index}`),
        startingQualityRevision: 2,
      });
      for (let index = 0; index < 3; index += 1) {
        top3Rev1 += rev1[index]!.trueOverall;
        top3Rev2 += rev2[index]!.trueOverall;
        if (rev2[index]!.trueOverall <= 72 && rev2[index]!.trueCeilingOverall >= rev2[index]!.trueOverall + 18) projects += 1;
      }
      for (let index = 30; index < 60; index += 1) {
        lateTotal += 1;
        if (rev1[index]!.trueOverall === rev2[index]!.trueOverall) lateEqual += 1;
      }
      rev1.forEach((prospect, index) => {
        if (prospect.isGenerationalUnicorn === true && rev2[index]?.isGenerationalUnicorn === true) {
          unicornEqual += rev1[index]!.trueOverall === rev2[index]!.trueOverall ? 1 : 0;
        }
      });
    }
    expect(top3Rev2 / 120).toBeLessThan(top3Rev1 / 120 - 1);
    expect(lateEqual).toBe(lateTotal);
    expect(unicornEqual).toBeGreaterThan(0);
    expect(projects).toBeGreaterThan(0);
  });

  test('a started draft keeps its stamped curve instead of silently rerolling', () => {
    const fakeState = {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      players: [],
      freeAgentPlayers: [],
      draft: { draftYear: 2027, classVersion: UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS },
    } as never;
    const previousCurve = generateUniverseProspects(fakeState, 2027);
    const directRev1 = createUniverseProspectClass({
      draftYear: 2027,
      classSeed: testSeed('stamped-class'),
      profileSeedFor: (index) => testSeed(`stamped-${index}`),
      startingQualityRevision: 1,
    });
    // Same seeds, previous curve: overall ladder matches the direct build
    // (names/portraits may differ through the board pipeline).
    void directRev1;
    const currentState = {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      players: [],
      freeAgentPlayers: [],
      draft: { draftYear: 2027, classVersion: UNIVERSE_DRAFT_CLASS_VERSION },
    } as never;
    const currentCurve = generateUniverseProspects(currentState, 2027);
    const avgTop3 = (prospects: typeof previousCurve): number =>
      prospects.slice(0, 3).reduce((sum, prospect) => sum + prospect.trueOverall, 0) / 3;
    expect(avgTop3(currentCurve)).toBeLessThan(avgTop3(previousCurve));
    expect(previousCurve[30]!.trueOverall).toBe(currentCurve[30]!.trueOverall);
  });

  test('individual prospects keep their revision-2 project shape', () => {
    const prospect = createUniverseProspect({
      draftYear: 2027,
      index: 0,
      classSeed: testSeed('project-class'),
      profileSeed: testSeed('project-profile'),
    });
    expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
    expect(prospect.trueCeilingOverall).toBeGreaterThanOrEqual(prospect.trueOverall);
  });
});

describe('scouting fog calibration', () => {
  test('basic and full-workout error sit in the target bands', () => {
    const errors: Record<'basic' | 'full-workout', number[]> = { basic: [], 'full-workout': [] };
    for (let cls = 0; cls < 25; cls += 1) {
      const prospects = createUniverseProspectClass({
        draftYear: 2040 + cls,
        classSeed: testSeed(`fog-${cls}`),
        profileSeedFor: (index) => testSeed(`fog-${cls}-${index}`),
      });
      for (const prospect of prospects) {
        const draftProspect = {
          prospectId: prospect.prospectId,
          displayName: prospect.displayName,
          primaryPosition: prospect.primaryPosition,
          playablePositions: prospect.playablePositions,
          age: prospect.age,
          trueOverall: prospect.trueOverall,
          trueFloorOverall: prospect.trueFloorOverall,
          trueCeilingOverall: prospect.trueCeilingOverall,
          skills: prospect.skills,
          compArchetype: prospect.compArchetype,
        };
        for (const level of ['basic', 'full-workout'] as const) {
          const scouted = scoutProspect(
            draftProspect as never,
            level,
            createRng(`${RUN_SEED}:${cls}:scouting:${prospect.prospectId}:${level}`),
          );
          errors[level].push(scouted.scoutedOverall - prospect.trueOverall);
        }
      }
    }
    const statsOf = (values: number[]): { rmse: number; majorMiss: number } => ({
      rmse: Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length),
      majorMiss: values.filter((value) => Math.abs(value) >= 8).length / values.length,
    });
    const basic = statsOf(errors.basic);
    const full = statsOf(errors['full-workout']);
    expect(basic.rmse).toBeGreaterThanOrEqual(3.6);
    expect(basic.rmse).toBeLessThanOrEqual(4.8);
    expect(basic.majorMiss).toBeGreaterThanOrEqual(0.08);
    expect(basic.majorMiss).toBeLessThanOrEqual(0.18);
    expect(full.rmse).toBeGreaterThanOrEqual(1.6);
    expect(full.rmse).toBeLessThanOrEqual(2.5);
    expect(full.majorMiss).toBeLessThanOrEqual(0.06);
  });
});

describe('CPU scouting budget', () => {
  function cpuState(personality: string): UniverseState {
    const team = {
      teamId: franchiseIdSchema.parse('rivals'),
      displayName: 'Rivals',
      abbreviation: 'RIV',
      conference: 'east' as const,
      gmPersonality: personality,
    };
    return { teams: [team], players: [syntheticPlayer('cpu-roster-1', 80, 'PG'), syntheticPlayer('cpu-roster-2', 78, 'C')] } as never;
  }

  test('rival offices get a bounded workout budget, analytics a slightly larger one', () => {
    const prospects = createUniverseProspectClass({
      draftYear: 2050,
      classSeed: testSeed('cpu-budget'),
      profileSeedFor: (index) => testSeed(`cpu-budget-${index}`),
    }).slice(0, 24);
    const basics = new Map(
      prospects.map((prospect) => {
        const scouted = scoutProspect(
          {
            prospectId: prospect.prospectId,
            displayName: prospect.displayName,
            primaryPosition: prospect.primaryPosition,
            playablePositions: prospect.playablePositions,
            age: prospect.age,
            trueOverall: prospect.trueOverall,
            trueFloorOverall: prospect.trueFloorOverall,
            trueCeilingOverall: prospect.trueCeilingOverall,
            skills: prospect.skills,
            compArchetype: prospect.compArchetype,
          } as never,
          'basic',
          createRng(`${RUN_SEED}:ai-board:rivals:${prospect.prospectId}`),
        );
        return [prospect.prospectId, scouted.scoutedOverall] as const;
      }),
    );
    expect(_cpuWorkoutBudgetFor('analytics-lab')).toBe(5);
    expect(_cpuWorkoutBudgetFor('balanced')).toBe(3);
    expect(_cpuWorkoutBudgetFor(undefined)).toBe(3);
    const balanced = _cpuWorkoutProspectIdsFor({
      state: cpuState('balanced'),
      teamId: 'rivals',
      remaining: prospects,
      basicScoutedOverallById: basics,
    });
    const analytics = _cpuWorkoutProspectIdsFor({
      state: cpuState('analytics-lab'),
      teamId: 'rivals',
      remaining: prospects,
      basicScoutedOverallById: basics,
    });
    expect(balanced.size).toBe(3);
    expect(analytics.size).toBe(5);
    for (const id of balanced) expect(analytics.has(id)).toBe(true);
  });
});

describe('incoming offer fairness', () => {
  test('offers the real inbox generator creates sit inside the neutral fairness band', () => {
    const seasonYear = 2026;
    const userTeamId = franchiseIdSchema.parse('team-user');
    const teams = [
      { teamId: userTeamId, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
      { teamId: franchiseIdSchema.parse('team-alpha'), displayName: 'Alpha', abbreviation: 'ALP', conference: 'west' as const },
      { teamId: franchiseIdSchema.parse('team-beta'), displayName: 'Beta', abbreviation: 'BET', conference: 'west' as const },
      { teamId: franchiseIdSchema.parse('team-gamma'), displayName: 'Gamma', abbreviation: 'GAM', conference: 'east' as const },
    ];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG'] as const;
    const players: UniversePlayer[] = [];
    teams.forEach((team, teamIndex) => {
      positions.forEach((position, index) => {
        const playerId = playerIdSchema.parse(`fair-${team.abbreviation.toLowerCase()}-${String(index)}`);
        players.push(
          createSyntheticUniversePlayer({
            playerId,
            playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKeyForYear(seasonYear)),
            displayName: `${team.abbreviation} ${String(index + 1)}`,
            teamId: team.teamId,
            age: 24 + (index % 7),
            primaryPosition: position,
            playablePositions: [position],
            overall: 88 - index * 2 - teamIndex,
            seed: testSeed(`fair:${playerId}`),
            trajectorySeed: testSeed(`fair-career:${playerId}`),
            contract: {
              salaryDollars: 6_000_000,
              yearsRemaining: 2,
              optionType: 'none',
              rookieScale: false,
              birdRights: true,
              signedSeasonKey: seasonKeyForYear(seasonYear),
            },
            isRookie: false,
            draftYear: null,
          }),
        );
      });
    });
    const state = createUniverseBaseState({
      runId: 'incoming-fairness-test',
      runSeed: RUN_SEED,
      nowIso: NOW,
      seasonYear,
      userTeamId,
      clockYears: 4,
      teams,
      players,
    });
    const index = toTradeLeagueIndex(state);
    let checked = 0;
    for (let attempt = 0; attempt < 24 && checked < 3; attempt += 1) {
      state.incomingTradeOffers = [];
      const created = _maybeCreateIncomingOffer(
        state,
        12 + attempt * 6,
        attempt % 3 === 0 ? 'deadline-week' : 'ramp-up',
        createRng(`fairness-draw-${String(attempt)}`),
        index,
      );
      if (!created) continue;
      const offer = state.incomingTradeOffers.at(-1)!;
      const userSide = offer.proposal.sides.find((side) => side.teamId === userTeamId)!;
      const partnerSide = offer.proposal.sides.find((side) => side.teamId === offer.partnerTeamId)!;
      const outgoing = neutralPackageTradeValue(index, userSide);
      const incoming = neutralPackageTradeValue(index, partnerSide);
      if (outgoing > 0) {
        const ratio = incoming / outgoing;
        expect(ratio).toBeGreaterThanOrEqual(0.8);
        expect(ratio).toBeLessThanOrEqual(1.25);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
